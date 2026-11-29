//! Bosque Perdido — sketch of types for the path run.
#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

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

#[contract]
pub struct LostWoodsPath;

#[contractimpl]
impl LostWoodsPath {
    pub fn __constructor(_env: Env) {}
}
