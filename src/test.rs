use super::*;
use soroban_sdk::testutils::storage::{Persistent as _, Temporary as _};
use soroban_sdk::testutils::{Address as _, Ledger, LedgerInfo};

fn setup() -> (Env, LostWoodsPathClient<'static>) {
    let env = Env::default();
    let id = env.register(LostWoodsPath, ());
    let client = LostWoodsPathClient::new(&env, &id);
    (env, client)
}

fn start(env: &Env, client: &LostWoodsPathClient<'static>) -> Address {
    env.mock_all_auths();
    let player = Address::generate(env);
    let run = client.start_run(&player);
    assert_eq!(run.status, RunStatus::Walking);
    assert_eq!(run.streak, 0);
    assert_eq!(run.step, 0);
    player
}

fn path_from(n: u32) -> Path {
    match n {
        0 => Path::Left,
        1 => Path::Center,
        _ => Path::Right,
    }
}

#[test]
fn start_run_crea_caminata() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    assert_eq!(run.status, RunStatus::Walking);
    assert_eq!(client.paths_to_clear(), PATHS_TO_CLEAR);
}

#[test]
fn camino_correcto_aumenta_racha() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    let correct = derive_correct_path(run.seed, run.step);
    let next = client.choose_path(&player, &path_from(correct));
    assert_eq!(next.streak, 1);
    assert_eq!(next.step, 1);
    assert_eq!(next.status, RunStatus::Walking);
}

#[test]
fn camino_incorrecto_pierde() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    let correct = derive_correct_path(run.seed, run.step);
    let wrong = (correct + 1) % 3;
    let lost = client.choose_path(&player, &path_from(wrong));
    assert_eq!(lost.status, RunStatus::Lost);
    assert_eq!(lost.streak, 0);
    assert_eq!(
        client.try_choose_path(&player, &Path::Left),
        Err(Ok(Error::RunFinished))
    );
}

#[test]
fn racha_limpia_el_bosque() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    for _ in 0..PATHS_TO_CLEAR {
        assert_eq!(run.status, RunStatus::Walking);
        let correct = derive_correct_path(run.seed, run.step);
        run = client.choose_path(&player, &path_from(correct));
    }
    assert_eq!(run.status, RunStatus::Cleared);
    assert_eq!(run.streak, PATHS_TO_CLEAR);
    let score = client.get_score(&player);
    assert_eq!(score.clears, 1);
    assert_eq!(score.best_streak, PATHS_TO_CLEAR);
    assert_eq!(client.global_best(), PATHS_TO_CLEAR);
}

#[test]
fn no_dos_caminatas_a_la_vez() {
    let (env, client) = setup();
    let player = start(&env, &client);
    assert_eq!(
        client.try_start_run(&player),
        Err(Ok(Error::AlreadyWalking))
    );
}

#[test]
fn sin_corrida_activa_falla() {
    let (env, client) = setup();
    env.mock_all_auths();
    let player = Address::generate(&env);
    assert_eq!(client.try_get_run(&player), Err(Ok(Error::NoActiveRun)));
    assert_eq!(
        client.try_choose_path(&player, &Path::Center),
        Err(Ok(Error::NoActiveRun))
    );
}

#[test]
fn derive_path_es_determinista() {
    assert_eq!(derive_correct_path(42, 0), derive_correct_path(42, 0));
    assert_ne!(derive_correct_path(42, 0), derive_correct_path(42, 1));
    for step in 0..20 {
        assert!(derive_correct_path(7, step) < 3);
    }
}

#[test]
fn ttl_corto_en_corrida_activa() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let ttl = env.as_contract(&client.address, || {
        env.storage()
            .temporary()
            .get_ttl(&DataKey::Run(player.clone()))
    });
    assert_eq!(ttl, RUN_TTL_EXTEND_TO);
}

#[test]
fn ttl_se_renueva_al_acertar() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    let correct = derive_correct_path(run.seed, run.step);
    client.choose_path(&player, &path_from(correct));
    let ttl = env.as_contract(&client.address, || {
        env.storage()
            .temporary()
            .get_ttl(&DataKey::Run(player.clone()))
    });
    assert_eq!(ttl, RUN_TTL_EXTEND_TO);
}

#[test]
fn ttl_largo_en_puntaje_tras_limpiar() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    for _ in 0..PATHS_TO_CLEAR {
        let correct = derive_correct_path(run.seed, run.step);
        run = client.choose_path(&player, &path_from(correct));
    }
    let ttl = env.as_contract(&client.address, || {
        env.storage()
            .persistent()
            .get_ttl(&DataKey::Score(player.clone()))
    });
    assert_eq!(ttl, SCORE_TTL_EXTEND_TO);
}

#[test]
fn corrida_expira_con_el_fog() {
    let (env, client) = setup();
    let player = start(&env, &client);
    assert!(client.try_get_run(&player).is_ok());

    // Advance past the temporary live_until so the fog erases the run.
    let seq = env.ledger().sequence();
    env.ledger().set(LedgerInfo {
        sequence_number: seq + RUN_TTL_EXTEND_TO + 1,
        ..env.ledger().get()
    });

    assert_eq!(client.try_get_run(&player), Err(Ok(Error::NoActiveRun)));
    assert_eq!(
        client.try_choose_path(&player, &Path::Left),
        Err(Ok(Error::NoActiveRun))
    );
}

#[test]
#[should_panic]
fn start_sin_auth_falla() {
    let (env, client) = setup();
    let player = Address::generate(&env);
    client.start_run(&player);
}

#[test]
fn mejor_racha_parcial_se_guarda() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    for _ in 0..2 {
        let correct = derive_correct_path(run.seed, run.step);
        run = client.choose_path(&player, &path_from(correct));
    }
    let wrong = (derive_correct_path(run.seed, run.step) + 1) % 3;
    client.choose_path(&player, &path_from(wrong));
    let score = client.get_score(&player);
    assert_eq!(score.best_streak, 2);
    assert_eq!(score.clears, 0);
}
