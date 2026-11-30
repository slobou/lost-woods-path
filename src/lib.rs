//! Bosque Perdido — Lost Woods Path
//!
//! A short pathfinding run on Soroban. Each step the walker picks Left,
//! Center, or Right. One path is correct; the others end the run. A streak
//! of correct picks clears the grove.
//!
//! Active runs live in temporary storage with a short TTL: linger too long
//! and the fog erases the trail (the entry expires). Successful steps and
//! clears renew TTL; cleared runs and high scores use persistent storage
//! with a longer life.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

/// Correct picks needed to clear the grove.
pub const PATHS_TO_CLEAR: u32 = 5;

/// Active run (temporary): renew when live_until is within this many ledgers.
pub const RUN_TTL_THRESHOLD: u32 = 100;
/// Active run: extend live_until this many ledgers ahead (~20 min on Testnet).
pub const RUN_TTL_EXTEND_TO: u32 = 250;

/// Cleared runs / scores (persistent): threshold before renewing.
pub const SCORE_TTL_THRESHOLD: u32 = 17_280;
/// Cleared runs / scores: long extend (~30 days).
pub const SCORE_TTL_EXTEND_TO: u32 = 518_400;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Path {
    Left = 0,
    Center = 1,
    Right = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RunStatus {
    Walking,
    Cleared,
    Lost,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Run {
    pub player: Address,
    pub seed: u64,
    pub step: u32,
    pub streak: u32,
    pub status: RunStatus,
    pub started_ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ScoreBoard {
    pub best_streak: u32,
    pub clears: u32,
    pub last_clear_ledger: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Active run — temporary storage (short fog TTL).
    Run(Address),
    /// Per-player high score — persistent.
    Score(Address),
    /// Best clear streak seen on this contract — persistent.
    GlobalBest,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyWalking = 1,
    NoActiveRun = 2,
    RunFinished = 3,
    InvalidPath = 4,
}

#[contract]
pub struct LostWoodsPath;

#[contractimpl]
impl LostWoodsPath {
    pub fn __constructor(_env: Env) {}

    /// Start a new walk. Fails if a living temporary run already exists.
    pub fn start_run(env: Env, player: Address) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        if temp.has(&key) {
            let existing: Run = temp.get(&key).unwrap();
            if existing.status == RunStatus::Walking {
                return Err(Error::AlreadyWalking);
            }
        }

        let seed = make_seed(&env);
        let run = Run {
            player: player.clone(),
            seed,
            step: 0,
            streak: 0,
            status: RunStatus::Walking,
            started_ledger: env.ledger().sequence(),
        };
        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        Ok(run)
    }

    /// Choose Left / Center / Right for the current step.
    pub fn choose_path(env: Env, player: Address, path: Path) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        let mut run: Run = temp.get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Walking {
            return Err(Error::RunFinished);
        }

        let correct = derive_correct_path(run.seed, run.step);
        let picked = path_to_u32(path);
        if picked > 2 {
            return Err(Error::InvalidPath);
        }

        if picked != correct {
            run.status = RunStatus::Lost;
            temp.set(&key, &run);
            // Brief TTL so the player can still read the loss; then fog takes it.
            temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
            touch_best_streak(&env, &player, run.streak);
            return Ok(run);
        }

        run.streak += 1;
        run.step += 1;

        if run.streak >= PATHS_TO_CLEAR {
            run.status = RunStatus::Cleared;
            temp.set(&key, &run);
            temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
            record_clear(&env, &player, run.streak);
            return Ok(run);
        }

        temp.set(&key, &run);
        // Successful step: push the fog back (renew short TTL).
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        touch_best_streak(&env, &player, run.streak);
        Ok(run)
    }

    /// Read the active run, or error if the fog already erased it.
    pub fn get_run(env: Env, player: Address) -> Result<Run, Error> {
        env.storage()
            .temporary()
            .get(&DataKey::Run(player))
            .ok_or(Error::NoActiveRun)
    }

    /// Per-player score board (best streak + clear count).
    pub fn get_score(env: Env, player: Address) -> ScoreBoard {
        env.storage()
            .persistent()
            .get(&DataKey::Score(player))
            .unwrap_or(ScoreBoard {
                best_streak: 0,
                clears: 0,
                last_clear_ledger: 0,
            })
    }

    /// Highest clear streak recorded on this deployment.
    pub fn global_best(env: Env) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::GlobalBest)
            .unwrap_or(0u32)
    }

    /// How many correct picks clear the grove.
    pub fn paths_to_clear(_env: Env) -> u32 {
        PATHS_TO_CLEAR
    }
}

fn path_to_u32(path: Path) -> u32 {
    match path {
        Path::Left => 0,
        Path::Center => 1,
        Path::Right => 2,
    }
}

/// Fair path for `step`: mix the run seed with the step index.
/// Seed is fixed at `start_run` from ledger sequence, timestamp, and PRNG
/// (PRNG itself is ledger-seeded on Soroban), so the walker cannot pick the
/// seed, and every step is deterministic given that seed.
pub fn derive_correct_path(seed: u64, step: u32) -> u32 {
    let mixed = seed
        .wrapping_mul(0x9E37_79B9_7F4A_7C15)
        .wrapping_add((step as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F))
        .wrapping_add(0x85EB_CA77_C2B2_AE63);
    (mixed % 3) as u32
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

fn touch_best_streak(env: &Env, player: &Address, streak: u32) {
    let key = DataKey::Score(player.clone());
    let persist = env.storage().persistent();
    let mut board: ScoreBoard = persist.get(&key).unwrap_or(ScoreBoard {
        best_streak: 0,
        clears: 0,
        last_clear_ledger: 0,
    });
    if streak > board.best_streak {
        board.best_streak = streak;
        persist.set(&key, &board);
        persist.extend_ttl(&key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);
    }
}

fn record_clear(env: &Env, player: &Address, streak: u32) {
    let key = DataKey::Score(player.clone());
    let persist = env.storage().persistent();
    let mut board: ScoreBoard = persist.get(&key).unwrap_or(ScoreBoard {
        best_streak: 0,
        clears: 0,
        last_clear_ledger: 0,
    });
    board.clears += 1;
    if streak > board.best_streak {
        board.best_streak = streak;
    }
    board.last_clear_ledger = env.ledger().sequence();
    persist.set(&key, &board);
    persist.extend_ttl(&key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);

    let best_key = DataKey::GlobalBest;
    let current: u32 = persist.get(&best_key).unwrap_or(0);
    if streak > current {
        persist.set(&best_key, &streak);
        persist.extend_ttl(&best_key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);
    }
}

#[cfg(test)]
mod test;

// score board uses persistent storage with long TTL
