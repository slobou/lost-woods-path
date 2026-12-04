use super::*;
use soroban_sdk::testutils::storage::Temporary as _;
use soroban_sdk::testutils::{Address as _, Ledger, LedgerInfo};
use soroban_sdk::vec;
extern crate alloc;

fn setup() -> (Env, LostWoodsPathClient<'static>) {
    let env = Env::default();
    let id = env.register(LostWoodsPath, ());
    let client = LostWoodsPathClient::new(&env, &id);
    (env, client)
}

fn start(env: &Env, client: &LostWoodsPathClient<'static>) -> (Address, u64) {
    env.mock_all_auths();
    let player = Address::generate(env);
    let run = client.start_run(&player);
    assert_eq!(run.status, RunStatus::Active);
    (player, run.seed)
}

fn to_soroban_vec(env: &Env, v: &alloc::vec::Vec<u32>) -> soroban_sdk::Vec<u32> {
    let mut out = vec![env];
    for &a in v {
        out.push_back(a);
    }
    out
}

#[test]
fn start_locks_seed() {
    let (env, client) = setup();
    let (player, seed) = start(&env, &client);
    assert_eq!(client.get_run(&player).seed, seed);
    assert_eq!(client.max_actions(), MAX_ACTIONS);
}

#[test]
fn rejects_bad_actions() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    assert_eq!(
        client.try_submit_run(&player, &vec![&env]),
        Err(Ok(Error::EmptyActions))
    );
    assert_eq!(
        client.try_submit_run(&player, &vec![&env, 9u32]),
        Err(Ok(Error::BadAction))
    );
}

#[test]
fn rejects_too_many() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    let mut a = vec![&env];
    for _ in 0..(MAX_ACTIONS + 1) {
        a.push_back(1u32);
    }
    assert_eq!(client.try_submit_run(&player, &a), Err(Ok(Error::TooManyActions)));
}

#[test]
fn walk_into_water_is_safe_replay() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    let res = client.submit_run(&player, &vec![&env, ACT_N, ACT_N, ACT_N, ACT_N]);
    assert!(!res.won);
}

#[test]
fn map_helpers() {
    let seed = 42u64;
    assert!(is_water_border(0, 0));
    assert!(can_walk(seed, 2, 2, false));
    assert!(!can_walk(seed, DOOR_X as i32, 5, false));
    assert!(can_walk(seed, DOOR_X as i32, 5, true));
    let (zx, _zy) = zelda_pos();
    assert!(zx > DOOR_X as i32);
    assert_eq!(
        score_of(2, 3, 10, true, true),
        2 * 50 + 3 * 30 + (MAX_ACTIONS - 10) * 2 + 500 + 1000
    );
}

#[test]
fn checkpoint_ttl() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    client.checkpoint(&player);
    let ttl = env.as_contract(&client.address, || {
        env.storage()
            .temporary()
            .get_ttl(&DataKey::Run(player.clone()))
    });
    assert_eq!(ttl, RUN_TTL_EXTEND_TO);
}

#[test]
fn fog_expiry() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    let seq = env.ledger().sequence();
    env.ledger().set(LedgerInfo {
        sequence_number: seq + RUN_TTL_EXTEND_TO + 1,
        ..env.ledger().get()
    });
    assert_eq!(client.try_get_run(&player), Err(Ok(Error::NoActiveRun)));
}

#[test]
fn can_rescue_zelda_with_autoplay() {
    let (env, client) = setup();
    env.mock_all_auths();
    let mut ok = false;
    for _ in 0..40 {
        let player = Address::generate(&env);
        let seq = env.ledger().sequence();
        env.ledger().set(LedgerInfo {
            sequence_number: seq + 5,
            ..env.ledger().get()
        });
        let run = client.start_run(&player);
        let acts = autoplay_actions_vec(run.seed);
        if acts.is_empty() || acts.len() > MAX_ACTIONS as usize {
            continue;
        }
        let res = client.submit_run(&player, &to_soroban_vec(&env, &acts));
        if res.won && res.rescued && res.boss_down {
            ok = true;
            assert!(client.get_score(&player).clears >= 1);
            let ttl = env.as_contract(&client.address, || {
                env.storage()
                    .temporary()
                    .get_ttl(&DataKey::Run(player.clone()))
            });
            assert!(ttl > 0);
            break;
        }
    }
    assert!(ok, "autoplay should rescue Zelda on some seed");
}

#[test]
fn no_double_active() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    assert_eq!(
        client.try_start_run(&player),
        Err(Ok(Error::AlreadyActive))
    );
}

#[test]
#[should_panic]
fn auth_required() {
    let (env, client) = setup();
    client.start_run(&Address::generate(&env));
}
