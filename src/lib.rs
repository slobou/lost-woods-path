//! Lost Woods Dash — Pura Vida Arcade (Zelda-flavored educational demo)
//!
//! Real-time maze run in the browser; the contract owns the rules.
//! `start_run` locks a ledger-seeded run (short temporary TTL). The player
//! moves client-side. `submit_run` replays the move list against that seed
//! and awards score / clear on persistent storage (long TTL).
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, Vec};

pub const MAP_W: u32 = 12;
pub const MAP_H: u32 = 9;
pub const MAX_STEPS: u32 = 90;
pub const HEARTS_START: u32 = 3;
pub const GEMS_TO_CLEAR: u32 = 3;
pub const GEM_COUNT: u32 = 5;
pub const TRAP_COUNT: u32 = 6;

pub const RUN_TTL_THRESHOLD: u32 = 100;
pub const RUN_TTL_EXTEND_TO: u32 = 250;
pub const SCORE_TTL_THRESHOLD: u32 = 17_280;
pub const SCORE_TTL_EXTEND_TO: u32 = 518_400;

/// Move codes: 0 N, 1 E, 2 S, 3 W.
pub const DIR_N: u32 = 0;
pub const DIR_E: u32 = 1;
pub const DIR_S: u32 = 2;
pub const DIR_W: u32 = 3;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RunStatus {
    Active,
    Cleared,
    Lost,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Run {
    pub player: Address,
    pub seed: u64,
    pub status: RunStatus,
    pub started_ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RunResult {
    pub won: bool,
    pub score: u32,
    pub gems: u32,
    pub steps: u32,
    pub hearts: u32,
    pub status: RunStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ScoreBoard {
    pub best_score: u32,
    pub clears: u32,
    pub best_gems: u32,
    pub last_clear_ledger: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Run(Address),
    Score(Address),
    GlobalBest,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyActive = 1,
    NoActiveRun = 2,
    RunFinished = 3,
    BadMove = 4,
    TooManyMoves = 5,
    EmptyMoves = 6,
}

#[contract]
pub struct LostWoodsPath;

#[contractimpl]
impl LostWoodsPath {
    pub fn __constructor(_env: Env) {}

    pub fn start_run(env: Env, player: Address) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        if temp.has(&key) {
            let existing: Run = temp.get(&key).unwrap();
            if existing.status == RunStatus::Active {
                return Err(Error::AlreadyActive);
            }
        }
        let run = Run {
            player: player.clone(),
            seed: make_seed(&env),
            status: RunStatus::Active,
            started_ledger: env.ledger().sequence(),
        };
        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        Ok(run)
    }

    /// Extend the fog TTL mid-adventure (checkpoint).
    pub fn checkpoint(env: Env, player: Address) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        let run: Run = temp.get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Active {
            return Err(Error::RunFinished);
        }
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        Ok(run)
    }

    /// Replay `moves` (0=N,1=E,2=S,3=W) against the run seed.
    pub fn submit_run(env: Env, player: Address, moves: Vec<u32>) -> Result<RunResult, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        let mut run: Run = temp.get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Active {
            return Err(Error::RunFinished);
        }
        if moves.is_empty() {
            return Err(Error::EmptyMoves);
        }
        if moves.len() > MAX_STEPS {
            return Err(Error::TooManyMoves);
        }

        let outcome = replay(run.seed, &moves)?;
        run.status = if outcome.won {
            RunStatus::Cleared
        } else {
            RunStatus::Lost
        };
        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        touch_score(
            &env,
            &player,
            outcome.score,
            outcome.gems,
            outcome.won,
        );
        Ok(RunResult {
            won: outcome.won,
            score: outcome.score,
            gems: outcome.gems,
            steps: outcome.steps,
            hearts: outcome.hearts,
            status: run.status,
        })
    }

    pub fn get_run(env: Env, player: Address) -> Result<Run, Error> {
        env.storage()
            .temporary()
            .get(&DataKey::Run(player))
            .ok_or(Error::NoActiveRun)
    }

    pub fn get_score(env: Env, player: Address) -> ScoreBoard {
        env.storage()
            .persistent()
            .get(&DataKey::Score(player))
            .unwrap_or(empty_score())
    }

    pub fn global_best(env: Env) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::GlobalBest)
            .unwrap_or(0u32)
    }

    pub fn max_steps(_env: Env) -> u32 {
        MAX_STEPS
    }

    pub fn gems_to_clear(_env: Env) -> u32 {
        GEMS_TO_CLEAR
    }
}

#[derive(Clone, Copy)]
struct Outcome {
    won: bool,
    score: u32,
    gems: u32,
    steps: u32,
    hearts: u32,
}

fn replay(seed: u64, moves: &Vec<u32>) -> Result<Outcome, Error> {
    let mut x: i32 = 1;
    let mut y: i32 = 1;
    let mut hearts = HEARTS_START;
    let mut gems: u32 = 0;
    let mut collected: u64 = 0; // bitmask of gem indices
    let mut steps: u32 = 0;
    let (ex, ey) = exit_pos(seed);

    for m in moves.iter() {
        if m > 3 {
            return Err(Error::BadMove);
        }
        let (dx, dy) = match m {
            0 => (0, -1),
            1 => (1, 0),
            2 => (0, 1),
            _ => (-1, 0),
        };
        let nx = x + dx;
        let ny = y + dy;
        if nx < 0 || ny < 0 || nx >= MAP_W as i32 || ny >= MAP_H as i32 {
            return Err(Error::BadMove);
        }
        if is_wall(seed, nx as u32, ny as u32) {
            // bump wall: waste a step, stay put
            steps += 1;
            if steps >= MAX_STEPS {
                break;
            }
            continue;
        }
        x = nx;
        y = ny;
        steps += 1;

        // traps
        if is_trap(seed, x as u32, y as u32) {
            if hearts > 0 {
                hearts -= 1;
            }
            if hearts == 0 {
                return Ok(Outcome {
                    won: false,
                    score: score_of(gems, steps, hearts),
                    gems,
                    steps,
                    hearts,
                });
            }
        }

        // gems
        if let Some(gi) = gem_index_at(seed, x as u32, y as u32) {
            let bit = 1u64 << gi;
            if collected & bit == 0 {
                collected |= bit;
                gems += 1;
            }
        }

        if x == ex && y == ey && gems >= GEMS_TO_CLEAR {
            return Ok(Outcome {
                won: true,
                score: score_of(gems, steps, hearts),
                gems,
                steps,
                hearts,
            });
        }

        if steps >= MAX_STEPS {
            break;
        }
    }

    let won = x == ex && y == ey && gems >= GEMS_TO_CLEAR && hearts > 0;
    Ok(Outcome {
        won,
        score: score_of(gems, steps, hearts),
        gems,
        steps,
        hearts,
    })
}

pub fn score_of(gems: u32, steps: u32, hearts: u32) -> u32 {
    let time_bonus = MAX_STEPS.saturating_sub(steps).saturating_mul(5);
    gems.saturating_mul(100)
        .saturating_add(time_bonus)
        .saturating_add(hearts.saturating_mul(40))
}

pub fn mix(seed: u64, n: u64) -> u64 {
    seed.wrapping_mul(0x9E37_79B9_7F4A_7C15)
        .wrapping_add(n.wrapping_mul(0xC2B2_AE3D_27D4_EB4F))
        .wrapping_add(0x85EB_CA77_C2B2_AE63)
}

pub fn is_wall(seed: u64, x: u32, y: u32) -> bool {
    if x == 0 || y == 0 || x + 1 >= MAP_W || y + 1 >= MAP_H {
        return true;
    }
    // Keep start and a lane toward exit walkable.
    if (x == 1 && y == 1) || (x == MAP_W - 2 && y == MAP_H - 2) {
        return false;
    }
    if x == 1 || y == 1 || x == MAP_W - 2 || y == MAP_H - 2 {
        // soft border corridor
        return mix(seed, (x as u64) * 17 + (y as u64) * 91) % 11 == 0;
    }
    mix(seed, (x as u64) * 31 + (y as u64) * 57 + 3) % 5 == 0
}

pub fn exit_pos(seed: u64) -> (i32, i32) {
    // Prefer bottom-right open cell; fall back to (W-2, H-2).
    let mut x = (MAP_W - 2) as i32;
    let mut y = (MAP_H - 2) as i32;
    for _ in 0..20 {
        if !is_wall(seed, x as u32, y as u32) {
            return (x, y);
        }
        let n = mix(seed, (x as u64) * 13 + (y as u64) * 7 + 99);
        x = 2 + ((n % (MAP_W as u64 - 4)) as i32);
        y = 2 + (((n >> 8) % (MAP_H as u64 - 4)) as i32);
    }
    ((MAP_W - 2) as i32, (MAP_H - 2) as i32)
}

fn gem_pos(seed: u64, i: u32) -> (u32, u32) {
    let n = mix(seed, 1000 + i as u64 * 17);
    let mut x = 2 + (n % (MAP_W as u64 - 4)) as u32;
    let mut y = 2 + ((n >> 9) % (MAP_H as u64 - 4)) as u32;
    // nudge off walls / start / exit
    let (ex, ey) = exit_pos(seed);
    for _ in 0..12 {
        if !is_wall(seed, x, y) && !(x == 1 && y == 1) && !(x as i32 == ex && y as i32 == ey) {
            return (x, y);
        }
        let n2 = mix(seed, (x as u64) * 5 + (y as u64) * 11 + i as u64 + 44);
        x = 2 + (n2 % (MAP_W as u64 - 4)) as u32;
        y = 2 + ((n2 >> 7) % (MAP_H as u64 - 4)) as u32;
    }
    (3 + (i % 4), 3)
}

pub fn gem_index_at(seed: u64, x: u32, y: u32) -> Option<u32> {
    for i in 0..GEM_COUNT {
        let (gx, gy) = gem_pos(seed, i);
        if gx == x && gy == y {
            return Some(i);
        }
    }
    None
}

pub fn is_trap(seed: u64, x: u32, y: u32) -> bool {
    let (ex, ey) = exit_pos(seed);
    if (x == 1 && y == 1) || (x as i32 == ex && y as i32 == ey) {
        return false;
    }
    if gem_index_at(seed, x, y).is_some() {
        return false;
    }
    for i in 0..TRAP_COUNT {
        let n = mix(seed, 5000 + i as u64 * 23);
        let tx = 2 + (n % (MAP_W as u64 - 4)) as u32;
        let ty = 2 + ((n >> 11) % (MAP_H as u64 - 4)) as u32;
        if tx == x && ty == y && !is_wall(seed, tx, ty) {
            return true;
        }
    }
    false
}

fn make_seed(env: &Env) -> u64 {
    let seq = env.ledger().sequence() as u64;
    let ts = env.ledger().timestamp();
    let noise: u64 = env.prng().gen();
    seq.wrapping_mul(0x1000_0000_01B3)
        .wrapping_add(ts)
        .wrapping_mul(31)
        ^ noise
}

fn empty_score() -> ScoreBoard {
    ScoreBoard {
        best_score: 0,
        clears: 0,
        best_gems: 0,
        last_clear_ledger: 0,
    }
}

fn touch_score(env: &Env, player: &Address, score: u32, gems: u32, cleared: bool) {
    let key = DataKey::Score(player.clone());
    let persist = env.storage().persistent();
    let mut board = persist.get(&key).unwrap_or(empty_score());
    let mut changed = false;
    if score > board.best_score {
        board.best_score = score;
        changed = true;
    }
    if gems > board.best_gems {
        board.best_gems = gems;
        changed = true;
    }
    if cleared {
        board.clears += 1;
        board.last_clear_ledger = env.ledger().sequence();
        changed = true;
        let best_key = DataKey::GlobalBest;
        let current: u32 = persist.get(&best_key).unwrap_or(0);
        if score > current {
            persist.set(&best_key, &score);
            persist.extend_ttl(&best_key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);
        }
    }
    if changed {
        persist.set(&key, &board);
        persist.extend_ttl(&key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);
    }
}

#[cfg(test)]
mod test;
