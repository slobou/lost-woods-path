//! Bosque del Velo — Lost Woods Path (Pura Vida Arcade)
//!
//! Walk chambers of a fog-bound grove. Each step pick Left / Center / Right
//! (as u32 0/1/2). Wrong picks cost hearts; spirit-lantern fuel burns every
//! attempt and recovers on correct steps. A short temporary TTL is the fog
//! itself — linger and the trail vanishes. Bank progress or clear the
//! guardian gate for a lasting score on persistent storage.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

/// Correct picks needed to pass the guardian gate.
pub const STEPS_TO_CLEAR: u32 = 5;
pub const HEARTS_START: u32 = 3;
pub const LANTERN_MAX: u32 = 8;
pub const LANTERN_START: u32 = 6;
/// Lantern restored on a correct step (after the burn of 1).
pub const LANTERN_RESTORE: u32 = 2;

/// Active run (temporary): fog threshold / extend.
pub const RUN_TTL_THRESHOLD: u32 = 100;
pub const RUN_TTL_EXTEND_TO: u32 = 250;

/// Scores / clears (persistent): long life.
pub const SCORE_TTL_THRESHOLD: u32 = 17_280;
pub const SCORE_TTL_EXTEND_TO: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RunStatus {
    Walking,
    Cleared,
    Lost,
    Banked,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Run {
    pub player: Address,
    pub seed: u64,
    pub step: u32,
    pub streak: u32,
    pub hearts: u32,
    pub lantern: u32,
    /// 0 OuterGrove, 1 MistHollow, 2 AmberShrine, 3 GuardGate
    pub chamber: u32,
    /// Hint for the *next* pick: 0 silence, 1 Left, 2 Center, 3 Right (~2/3 accurate).
    pub omen: u32,
    pub gems: u32,
    pub status: RunStatus,
    pub started_ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ScoreBoard {
    pub best_streak: u32,
    pub clears: u32,
    pub best_gems: u32,
    pub banks: u32,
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
    AlreadyWalking = 1,
    NoActiveRun = 2,
    RunFinished = 3,
    InvalidPath = 4,
    NoLantern = 5,
    NothingToBank = 6,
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
            if existing.status == RunStatus::Walking {
                return Err(Error::AlreadyWalking);
            }
        }

        let seed = make_seed(&env);
        let omen = make_omen(seed, 0, derive_correct_path(seed, 0));
        let run = Run {
            player: player.clone(),
            seed,
            step: 0,
            streak: 0,
            hearts: HEARTS_START,
            lantern: LANTERN_START,
            chamber: 0,
            omen,
            gems: 0,
            status: RunStatus::Walking,
            started_ledger: env.ledger().sequence(),
        };
        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        Ok(run)
    }

    /// `path` is 0 Left, 1 Center, 2 Right (plain u32 — not a symbol enum).
    pub fn choose_path(env: Env, player: Address, path: u32) -> Result<Run, Error> {
        player.require_auth();
        if path > 2 {
            return Err(Error::InvalidPath);
        }
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        let mut run: Run = temp.get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Walking {
            return Err(Error::RunFinished);
        }
        if run.lantern == 0 {
            run.status = RunStatus::Lost;
            temp.set(&key, &run);
            temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
            return Err(Error::NoLantern);
        }

        // Every attempt burns spirit light.
        run.lantern -= 1;

        let correct = derive_correct_path(run.seed, run.step);
        if path != correct {
            if run.hearts > 0 {
                run.hearts -= 1;
            }
            if run.hearts == 0 || run.lantern == 0 {
                run.status = RunStatus::Lost;
                temp.set(&key, &run);
                temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
                touch_score(&env, &player, run.streak, run.gems, false, false);
                return Ok(run);
            }
            // Still alive: new omen for the same step (trail reshuffles).
            run.omen = make_omen(run.seed ^ (run.step as u64 + 17), run.step, correct);
            temp.set(&key, &run);
            temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
            return Ok(run);
        }

        run.streak += 1;
        run.step += 1;
        run.gems += 1;
        run.lantern = (run.lantern + LANTERN_RESTORE).min(LANTERN_MAX);
        run.chamber = chamber_for(run.streak);
        run.omen = make_omen(run.seed, run.step, derive_correct_path(run.seed, run.step));

        if run.streak >= STEPS_TO_CLEAR {
            run.status = RunStatus::Cleared;
            run.chamber = 3;
            temp.set(&key, &run);
            temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
            touch_score(&env, &player, run.streak, run.gems, true, false);
            return Ok(run);
        }

        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        touch_score(&env, &player, run.streak, run.gems, false, false);
        Ok(run)
    }

    /// Leave the grove early: keep streak/gems on the board without a clear.
    pub fn bank_run(env: Env, player: Address) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        let mut run: Run = temp.get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Walking {
            return Err(Error::RunFinished);
        }
        if run.streak == 0 && run.gems == 0 {
            return Err(Error::NothingToBank);
        }
        run.status = RunStatus::Banked;
        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        touch_score(&env, &player, run.streak, run.gems, false, true);
        Ok(run)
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

    pub fn steps_to_clear(_env: Env) -> u32 {
        STEPS_TO_CLEAR
    }
}

pub fn derive_correct_path(seed: u64, step: u32) -> u32 {
    let mixed = seed
        .wrapping_mul(0x9E37_79B9_7F4A_7C15)
        .wrapping_add((step as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F))
        .wrapping_add(0x85EB_CA77_C2B2_AE63);
    (mixed % 3) as u32
}

/// ~2/3 of omens point at the true path; the rest mislead.
pub fn make_omen(seed: u64, step: u32, correct: u32) -> u32 {
    let roll = seed
        .wrapping_mul(0xD1B5_4A32_D192_ED03)
        .wrapping_add((step as u64).wrapping_mul(0xA076_1D64_78BD_642F));
    if roll % 3 == 0 {
        // Misleading omen.
        let wrong = (correct + 1 + ((roll >> 3) % 2) as u32) % 3;
        wrong + 1
    } else {
        correct + 1
    }
}

pub fn chamber_for(streak: u32) -> u32 {
    match streak {
        0 | 1 => 0,
        2 | 3 => 1,
        4 => 2,
        _ => 3,
    }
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
        best_streak: 0,
        clears: 0,
        best_gems: 0,
        banks: 0,
        last_clear_ledger: 0,
    }
}

fn touch_score(
    env: &Env,
    player: &Address,
    streak: u32,
    gems: u32,
    cleared: bool,
    banked: bool,
) {
    let key = DataKey::Score(player.clone());
    let persist = env.storage().persistent();
    let mut board: ScoreBoard = persist.get(&key).unwrap_or(empty_score());
    let mut changed = false;
    if streak > board.best_streak {
        board.best_streak = streak;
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
        if streak > current {
            persist.set(&best_key, &streak);
            persist.extend_ttl(&best_key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);
        }
    }
    if banked {
        board.banks += 1;
        changed = true;
    }
    if changed {
        persist.set(&key, &board);
        persist.extend_ttl(&key, SCORE_TTL_THRESHOLD, SCORE_TTL_EXTEND_TO);
    }
}

#[cfg(test)]
mod test;
