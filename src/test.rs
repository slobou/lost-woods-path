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
    assert_eq!(run.hearts, HEARTS_START);
    assert_eq!(run.lantern, LANTERN_START);
    assert!(run.omen >= 1 && run.omen <= 3);
    player
}

#[test]
fn start_run_crea_caminata() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    assert_eq!(run.chamber, 0);
    assert_eq!(client.steps_to_clear(), STEPS_TO_CLEAR);
}

#[test]
fn camino_como_u32_no_trampa() {
    // Regression: path must be plain u32 0/1/2 (integer), not a symbol vec.
    // Sending a valid u32 must never trap with WasmVm InvalidAction.
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    let correct = derive_correct_path(run.seed, run.step);
    let next = client.choose_path(&player, &correct);
    assert_eq!(next.streak, 1);
    assert_eq!(next.gems, 1);
    assert!(next.lantern > 0);
}

#[test]
fn path_invalido_falla() {
    let (env, client) = setup();
    let player = start(&env, &client);
    assert_eq!(
        client.try_choose_path(&player, &3u32),
        Err(Ok(Error::InvalidPath))
    );
}

#[test]
fn camino_incorrecto_resta_corazon() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let run = client.get_run(&player);
    let wrong = (derive_correct_path(run.seed, run.step) + 1) % 3;
    let next = client.choose_path(&player, &wrong);
    assert_eq!(next.hearts, HEARTS_START - 1);
    assert_eq!(next.status, RunStatus::Walking);
    assert_eq!(next.streak, 0);
}

#[test]
fn tres_fallos_pierden() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    for _ in 0..HEARTS_START {
        let wrong = (derive_correct_path(run.seed, run.step) + 1) % 3;
        run = client.choose_path(&player, &wrong);
    }
    assert_eq!(run.status, RunStatus::Lost);
    assert_eq!(run.hearts, 0);
}

#[test]
fn racha_limpia_el_guardian() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    for _ in 0..STEPS_TO_CLEAR {
        let correct = derive_correct_path(run.seed, run.step);
        run = client.choose_path(&player, &correct);
    }
    assert_eq!(run.status, RunStatus::Cleared);
    assert_eq!(run.chamber, 3);
    assert_eq!(run.gems, STEPS_TO_CLEAR);
    let score = client.get_score(&player);
    assert_eq!(score.clears, 1);
    assert_eq!(client.global_best(), STEPS_TO_CLEAR);
}

#[test]
fn bank_guarda_progreso() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    let correct = derive_correct_path(run.seed, run.step);
    run = client.choose_path(&player, &correct);
    assert_eq!(run.streak, 1);
    let banked = client.bank_run(&player);
    assert_eq!(banked.status, RunStatus::Banked);
    let score = client.get_score(&player);
    assert_eq!(score.banks, 1);
    assert_eq!(score.best_streak, 1);
}

#[test]
fn bank_vacio_falla() {
    let (env, client) = setup();
    let player = start(&env, &client);
    assert_eq!(client.try_bank_run(&player), Err(Ok(Error::NothingToBank)));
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
}

#[test]
fn derive_y_omen_deterministas() {
    assert_eq!(derive_correct_path(42, 0), derive_correct_path(42, 0));
    let o = make_omen(99, 0, 1);
    assert!(o >= 1 && o <= 3);
    assert_eq!(chamber_for(0), 0);
    assert_eq!(chamber_for(2), 1);
    assert_eq!(chamber_for(4), 2);
    assert_eq!(chamber_for(5), 3);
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
    client.choose_path(&player, &derive_correct_path(run.seed, run.step));
    let ttl = env.as_contract(&client.address, || {
        env.storage()
            .temporary()
            .get_ttl(&DataKey::Run(player.clone()))
    });
    assert_eq!(ttl, RUN_TTL_EXTEND_TO);
}

#[test]
fn ttl_largo_tras_limpiar() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let mut run = client.get_run(&player);
    for _ in 0..STEPS_TO_CLEAR {
        let correct = derive_correct_path(run.seed, run.step);
        run = client.choose_path(&player, &correct);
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
    let seq = env.ledger().sequence();
    env.ledger().set(LedgerInfo {
        sequence_number: seq + RUN_TTL_EXTEND_TO + 1,
        ..env.ledger().get()
    });
    assert_eq!(client.try_get_run(&player), Err(Ok(Error::NoActiveRun)));
}

#[test]
#[should_panic]
fn start_sin_auth_falla() {
    let (env, client) = setup();
    let player = Address::generate(&env);
    client.start_run(&player);
}

#[test]
fn farol_se_quema_y_restaura() {
    let (env, client) = setup();
    let player = start(&env, &client);
    let before = client.get_run(&player).lantern;
    let run = client.get_run(&player);
    let next = client.choose_path(&player, &derive_correct_path(run.seed, run.step));
    // burn 1, restore 2 → net +1 (capped at MAX)
    assert_eq!(next.lantern, (before - 1 + LANTERN_RESTORE).min(LANTERN_MAX));
}
