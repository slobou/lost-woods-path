use super::*;
use soroban_sdk::testutils::storage::{Persistent as _, Temporary as _};
use soroban_sdk::testutils::{Address as _, Ledger, LedgerInfo};
use soroban_sdk::vec;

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

/// Offline BFS that collects gems then walks to exit, avoiding traps when possible.
fn build_clearing_moves(env: &Env, seed: u64) -> soroban_sdk::Vec<u32> {
    let (ex, ey) = exit_pos(seed);
    let mut gem_cells = [(0u32, 0u32); GEM_COUNT as usize];
    for i in 0..GEM_COUNT {
        // Reuse public helpers via probing every cell.
        for y in 1..MAP_H - 1 {
            for x in 1..MAP_W - 1 {
                if gem_index_at(seed, x, y) == Some(i) {
                    gem_cells[i as usize] = (x, y);
                }
            }
        }
    }

    let mut x = 1i32;
    let mut y = 1i32;
    let mut collected: u64 = 0;
    let mut gems = 0u32;
    let mut out = vec![env];

    let mut targets: [(i32, i32); 8] = [(0, 0); 8];
    let mut tlen = 0usize;
    for i in 0..GEM_COUNT as usize {
        let (gx, gy) = gem_cells[i];
        if gx != 0 || gy != 0 {
            targets[tlen] = (gx as i32, gy as i32);
            tlen += 1;
        }
    }
    targets[tlen] = (ex, ey);
    tlen += 1;

    for ti in 0..tlen {
        let (tx, ty) = targets[ti];
        // Skip already collected gems
        if ti < GEM_COUNT as usize {
            if let Some(gi) = gem_index_at(seed, tx as u32, ty as u32) {
                if collected & (1u64 << gi) != 0 {
                    continue;
                }
            }
            if gems >= GEMS_TO_CLEAR {
                // jump to exit target (last)
                continue;
            }
        } else if gems < GEMS_TO_CLEAR {
            continue;
        }

        if let Some(path) = bfs(seed, x, y, tx, ty, true) {
            for dir in path {
                out.push_back(dir);
                let (dx, dy) = dir_delta(dir);
                let nx = x + dx;
                let ny = y + dy;
                if !is_wall(seed, nx as u32, ny as u32) {
                    x = nx;
                    y = ny;
                }
                if let Some(gi) = gem_index_at(seed, x as u32, y as u32) {
                    let bit = 1u64 << gi;
                    if collected & bit == 0 {
                        collected |= bit;
                        gems += 1;
                    }
                }
            }
        } else if let Some(path) = bfs(seed, x, y, tx, ty, false) {
            for dir in path {
                out.push_back(dir);
                let (dx, dy) = dir_delta(dir);
                let nx = x + dx;
                let ny = y + dy;
                if !is_wall(seed, nx as u32, ny as u32) {
                    x = nx;
                    y = ny;
                }
                if let Some(gi) = gem_index_at(seed, x as u32, y as u32) {
                    let bit = 1u64 << gi;
                    if collected & bit == 0 {
                        collected |= bit;
                        gems += 1;
                    }
                }
            }
        }
        if x == ex && y == ey && gems >= GEMS_TO_CLEAR {
            break;
        }
    }
    out
}

fn dir_delta(dir: u32) -> (i32, i32) {
    match dir {
        0 => (0, -1),
        1 => (1, 0),
        2 => (0, 1),
        _ => (-1, 0),
    }
}

fn bfs(
    seed: u64,
    sx: i32,
    sy: i32,
    tx: i32,
    ty: i32,
    avoid_traps: bool,
) -> Option<alloc::vec::Vec<u32>> {
    // soroban tests allow std via testutils? Actually #![no_std] — use fixed arrays.
    const N: usize = (MAP_W * MAP_H) as usize;
    let mut seen = [false; N];
    let mut prev = [-1i16; N];
    let mut pdir = [255u8; N];
    let mut q = [0usize; N];
    let mut qh = 0usize;
    let mut qt = 0usize;
    let s = (sy as u32 * MAP_W + sx as u32) as usize;
    seen[s] = true;
    q[qt] = s;
    qt += 1;
    let goal = (ty as u32 * MAP_W + tx as u32) as usize;
    while qh < qt {
        let cur = q[qh];
        qh += 1;
        if cur == goal {
            let mut path = alloc::vec::Vec::new();
            let mut c = cur;
            while c != s {
                path.push(pdir[c] as u32);
                c = prev[c] as usize;
            }
            path.reverse();
            return Some(path);
        }
        let cx = (cur as u32 % MAP_W) as i32;
        let cy = (cur as u32 / MAP_W) as i32;
        for (dir, dx, dy) in [(0u32, 0, -1), (1, 1, 0), (2, 0, 1), (3, -1, 0)] {
            let nx = cx + dx;
            let ny = cy + dy;
            if nx < 0 || ny < 0 || nx >= MAP_W as i32 || ny >= MAP_H as i32 {
                continue;
            }
            if is_wall(seed, nx as u32, ny as u32) {
                continue;
            }
            if avoid_traps && is_trap(seed, nx as u32, ny as u32) && !(nx == tx && ny == ty) {
                continue;
            }
            let ni = (ny as u32 * MAP_W + nx as u32) as usize;
            if seen[ni] {
                continue;
            }
            seen[ni] = true;
            prev[ni] = cur as i16;
            pdir[ni] = dir as u8;
            q[qt] = ni;
            qt += 1;
        }
    }
    None
}

// alloc in no_std tests: soroban test harness provides it via std feature of testutils.
extern crate alloc;

#[test]
fn start_run_locks_seed() {
    let (env, client) = setup();
    let (player, seed) = start(&env, &client);
    let run = client.get_run(&player);
    assert_eq!(run.seed, seed);
    assert_eq!(client.max_steps(), MAX_STEPS);
    assert_eq!(client.gems_to_clear(), GEMS_TO_CLEAR);
}

#[test]
fn empty_moves_fail() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    assert_eq!(
        client.try_submit_run(&player, &vec![&env]),
        Err(Ok(Error::EmptyMoves))
    );
}

#[test]
fn bad_move_code_fails() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    assert_eq!(
        client.try_submit_run(&player, &vec![&env, 9u32]),
        Err(Ok(Error::BadMove))
    );
}

#[test]
fn too_many_moves_fail() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    let mut moves = vec![&env];
    for _ in 0..(MAX_STEPS + 1) {
        moves.push_back(1u32);
    }
    assert_eq!(
        client.try_submit_run(&player, &moves),
        Err(Ok(Error::TooManyMoves))
    );
}

#[test]
fn wall_bump_replays_safely() {
    let (env, client) = setup();
    let (player, _) = start(&env, &client);
    let res = client.submit_run(&player, &vec![&env, 0u32, 0u32, 0u32, 0u32]);
    assert!(!res.won);
    assert_eq!(res.status, RunStatus::Lost);
}

#[test]
fn can_clear_with_bfs_path() {
    let (env, client) = setup();
    env.mock_all_auths();
    let mut cleared = false;
    for _ in 0..40 {
        let player = Address::generate(&env);
        let seq = env.ledger().sequence();
        env.ledger().set(LedgerInfo {
            sequence_number: seq + 3,
            ..env.ledger().get()
        });
        let run = client.start_run(&player);
        let moves = build_clearing_moves(&env, run.seed);
        if moves.is_empty() {
            continue;
        }
        let res = client.submit_run(&player, &moves);
        if res.won {
            cleared = true;
            assert!(res.gems >= GEMS_TO_CLEAR);
            assert_eq!(res.status, RunStatus::Cleared);
            assert!(client.get_score(&player).clears >= 1);
            break;
        }
    }
    assert!(cleared, "BFS should clear at least one seed");
}

#[test]
fn checkpoint_extends_ttl() {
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
fn map_helpers_stable() {
    let seed = 42u64;
    assert!(is_wall(seed, 0, 0));
    assert!(!is_wall(seed, 1, 1));
    let (ex, ey) = exit_pos(seed);
    assert!(!is_wall(seed, ex as u32, ey as u32));
    assert_eq!(
        score_of(3, 10, 2),
        3 * 100 + (MAX_STEPS - 10) * 5 + 2 * 40
    );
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
fn start_needs_auth() {
    let (env, client) = setup();
    let player = Address::generate(&env);
    client.start_run(&player);
}

#[test]
fn ttl_long_after_clear() {
    let (env, client) = setup();
    env.mock_all_auths();
    let mut won_player = None;
    for _ in 0..40 {
        let player = Address::generate(&env);
        let seq = env.ledger().sequence();
        env.ledger().set(LedgerInfo {
            sequence_number: seq + 2,
            ..env.ledger().get()
        });
        let run = client.start_run(&player);
        let moves = build_clearing_moves(&env, run.seed);
        if moves.is_empty() {
            continue;
        }
        let res = client.submit_run(&player, &moves);
        if res.won {
            won_player = Some(player);
            break;
        }
    }
    let player = won_player.expect("need a win");
    let ttl = env.as_contract(&client.address, || {
        env.storage()
            .persistent()
            .get_ttl(&DataKey::Score(player.clone()))
    });
    assert_eq!(ttl, SCORE_TTL_EXTEND_TO);
}
