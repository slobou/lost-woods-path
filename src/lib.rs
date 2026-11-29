//! Bosque Perdido — Lost Woods Path
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

pub const PATHS_TO_CLEAR: u32 = 5;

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
#[derive(Clone)]
pub enum DataKey {
    Run(Address),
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

    pub fn start_run(env: Env, player: Address) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        if env.storage().temporary().has(&key) {
            return Err(Error::AlreadyWalking);
        }
        let run = Run {
            player: player.clone(),
            seed: env.ledger().sequence() as u64,
            step: 0,
            streak: 0,
            status: RunStatus::Walking,
            started_ledger: env.ledger().sequence(),
        };
        env.storage().temporary().set(&key, &run);
        Ok(run)
    }

    pub fn choose_path(env: Env, player: Address, path: Path) -> Result<Run, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let mut run: Run = env.storage().temporary().get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Walking {
            return Err(Error::RunFinished);
        }
        let _ = path;
        run.step += 1;
        env.storage().temporary().set(&key, &run);
        Ok(run)
    }

    pub fn get_run(env: Env, player: Address) -> Result<Run, Error> {
        env.storage()
            .temporary()
            .get(&DataKey::Run(player))
            .ok_or(Error::NoActiveRun)
    }
}
