//! Lost Woods Adventure — Zelda-flavored educational dash (Pura Vida Arcade)
//!
//! `start_run` locks a ledger seed (short temporary TTL). The browser plays a
//! top-down adventure. `submit_run` replays compact actions (move/attack)
//! against that seed: monsters, sword hits, key, boss, rescue Zelda.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, Vec};

pub const MAP_W: u32 = 18;
pub const MAP_H: u32 = 12;
pub const MAX_ACTIONS: u32 = 180;
pub const HEARTS_START: u32 = 6;
pub const ENEMY_COUNT: u32 = 4;
pub const ENEMY_HP: u32 = 2;
pub const BOSS_HP: u32 = 3;
pub const GEM_COUNT: u32 = 8;
pub const INVULN_TICKS: u32 = 4;
pub const DOOR_X: u32 = 12;

pub const ACT_N: u32 = 0;
pub const ACT_E: u32 = 1;
pub const ACT_S: u32 = 2;
pub const ACT_W: u32 = 3;
pub const ACT_ATK: u32 = 4;

pub const RUN_TTL_THRESHOLD: u32 = 120;
pub const RUN_TTL_EXTEND_TO: u32 = 300;
pub const SCORE_TTL_THRESHOLD: u32 = 17_280;
pub const SCORE_TTL_EXTEND_TO: u32 = 518_400;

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
    pub hearts: u32,
    pub actions: u32,
    pub boss_down: bool,
    pub rescued: bool,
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
    BadAction = 4,
    TooManyActions = 5,
    EmptyActions = 6,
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

    /// Replay actions: 0=N 1=E 2=S 3=W 4=attack.
    pub fn submit_run(env: Env, player: Address, actions: Vec<u32>) -> Result<RunResult, Error> {
        player.require_auth();
        let key = DataKey::Run(player.clone());
        let temp = env.storage().temporary();
        let mut run: Run = temp.get(&key).ok_or(Error::NoActiveRun)?;
        if run.status != RunStatus::Active {
            return Err(Error::RunFinished);
        }
        if actions.is_empty() {
            return Err(Error::EmptyActions);
        }
        if actions.len() > MAX_ACTIONS {
            return Err(Error::TooManyActions);
        }

        let outcome = replay(run.seed, &actions)?;
        run.status = if outcome.won {
            RunStatus::Cleared
        } else {
            RunStatus::Lost
        };
        temp.set(&key, &run);
        temp.extend_ttl(&key, RUN_TTL_THRESHOLD, RUN_TTL_EXTEND_TO);
        touch_score(&env, &player, outcome.score, outcome.gems, outcome.won);

        Ok(RunResult {
            won: outcome.won,
            score: outcome.score,
            gems: outcome.gems,
            hearts: outcome.hearts,
            actions: outcome.actions,
            boss_down: outcome.boss_down,
            rescued: outcome.rescued,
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

    pub fn max_actions(_env: Env) -> u32 {
        MAX_ACTIONS
    }
}

struct Outcome {
    won: bool,
    score: u32,
    gems: u32,
    hearts: u32,
    actions: u32,
    boss_down: bool,
    rescued: bool,
}

struct World {
    px: i32,
    py: i32,
    facing: u32,
    hearts: u32,
    gems: u32,
    has_key: bool,
    invuln: u32,
    gem_mask: u64,
    enemy_x: [i32; ENEMY_COUNT as usize],
    enemy_y: [i32; ENEMY_COUNT as usize],
    enemy_hp: [u32; ENEMY_COUNT as usize],
    boss_x: i32,
    boss_y: i32,
    boss_hp: u32,
    tick: u32,
}

fn replay(seed: u64, actions: &Vec<u32>) -> Result<Outcome, Error> {
    let mut w = World::new(seed);
    let mut n = 0u32;
    for a in actions.iter() {
        if a > ACT_ATK {
            return Err(Error::BadAction);
        }
        w.apply(seed, a);
        n += 1;
        if w.hearts == 0 {
            break;
        }
        if w.rescued() {
            break;
        }
        if n >= MAX_ACTIONS {
            break;
        }
    }
    let won = w.rescued() && w.hearts > 0;
    let boss_down = w.boss_hp == 0;
    let rescued = w.rescued();
    Ok(Outcome {
        won,
        score: score_of(w.gems, w.hearts, n, boss_down, rescued),
        gems: w.gems,
        hearts: w.hearts,
        actions: n,
        boss_down,
        rescued,
    })
}

impl World {
    fn new(seed: u64) -> Self {
        let mut enemy_x = [0i32; ENEMY_COUNT as usize];
        let mut enemy_y = [0i32; ENEMY_COUNT as usize];
        let enemy_hp = [ENEMY_HP; ENEMY_COUNT as usize];
        for i in 0..ENEMY_COUNT as usize {
            let (x, y) = enemy_spawn(seed, i as u32);
            enemy_x[i] = x;
            enemy_y[i] = y;
        }
        let (bx, by) = boss_spawn(seed);
        Self {
            px: 2,
            py: 2,
            facing: ACT_E,
            hearts: HEARTS_START,
            gems: 0,
            has_key: false,
            invuln: 10, // opening grace
            gem_mask: 0,
            enemy_x,
            enemy_y,
            enemy_hp,
            boss_x: bx,
            boss_y: by,
            boss_hp: BOSS_HP,
            tick: 0,
        }
    }

    fn rescued(&self) -> bool {
        self.boss_hp == 0 && self.px == zelda_pos().0 && self.py == zelda_pos().1
    }

    fn apply(&mut self, seed: u64, action: u32) {
        if self.invuln > 0 {
            self.invuln -= 1;
        }
        if action <= ACT_W {
            self.facing = action;
            let (dx, dy) = dir_delta(action);
            let nx = self.px + dx;
            let ny = self.py + dy;
            if can_walk(seed, nx, ny, self.has_key) {
                self.px = nx;
                self.py = ny;
            }
        } else {
            // sword swing
            let (dx, dy) = dir_delta(self.facing);
            let hx = self.px + dx;
            let hy = self.py + dy;
            for i in 0..ENEMY_COUNT as usize {
                if self.enemy_hp[i] > 0 && self.enemy_x[i] == hx && self.enemy_y[i] == hy {
                    self.enemy_hp[i] -= 1;
                }
            }
            if self.boss_hp > 0 && self.boss_x == hx && self.boss_y == hy {
                self.boss_hp -= 1;
            }
        }

        // pickup
        if let Some(gi) = gem_index_at(seed, self.px as u32, self.py as u32) {
            let bit = 1u64 << gi;
            if self.gem_mask & bit == 0 {
                self.gem_mask |= bit;
                self.gems += 1;
            }
        }
        let (kx, ky) = key_pos(seed);
        if !self.has_key && self.px == kx && self.py == ky {
            self.has_key = true;
        }
        // heart flower
        let (hx, hy) = heart_pos(seed);
        if self.px == hx && self.py == hy && self.hearts < HEARTS_START + 2 {
            // one-time heal via gem_mask high bit 63
            let bit = 1u64 << 63;
            if self.gem_mask & bit == 0 {
                self.gem_mask |= bit;
                self.hearts += 1;
            }
        }

        self.tick += 1;
        self.enemies_act(seed);
        self.contact_damage();
    }

    fn enemies_act(&mut self, seed: u64) {
        // Move every other tick so the hero can weave and slash.
        if self.tick % 2 == 1 {
            return;
        }
        for i in 0..ENEMY_COUNT as usize {
            if self.enemy_hp[i] == 0 {
                continue;
            }
            let ex = self.enemy_x[i];
            let ey = self.enemy_y[i];
            let (nx, ny) = step_toward(seed, ex, ey, self.px, self.py, self.tick + i as u32, self.has_key);
            self.enemy_x[i] = nx;
            self.enemy_y[i] = ny;
        }
        // Boss holds the shrine — stationary, hits on contact only.
        let _ = seed;
    }

    fn contact_damage(&mut self) {
        if self.invuln > 0 {
            return;
        }
        for i in 0..ENEMY_COUNT as usize {
            if self.enemy_hp[i] > 0 && self.enemy_x[i] == self.px && self.enemy_y[i] == self.py {
                if self.hearts > 0 {
                    self.hearts -= 1;
                }
                self.invuln = INVULN_TICKS;
                return;
            }
        }
        if self.boss_hp > 0 && self.boss_x == self.px && self.boss_y == self.py {
            if self.hearts > 0 {
                self.hearts -= 1;
            }
            self.invuln = INVULN_TICKS;
        }
    }
}

pub fn score_of(gems: u32, hearts: u32, actions: u32, boss_down: bool, rescued: bool) -> u32 {
    let mut s = gems
        .saturating_mul(50)
        .saturating_add(hearts.saturating_mul(30))
        .saturating_add(MAX_ACTIONS.saturating_sub(actions).saturating_mul(2));
    if boss_down {
        s = s.saturating_add(500);
    }
    if rescued {
        s = s.saturating_add(1000);
    }
    s
}

pub fn mix(seed: u64, n: u64) -> u64 {
    seed.wrapping_mul(0x9E37_79B9_7F4A_7C15)
        .wrapping_add(n.wrapping_mul(0xC2B2_AE3D_27D4_EB4F))
        .wrapping_add(0x85EB_CA77_C2B2_AE63)
}

pub fn dir_delta(dir: u32) -> (i32, i32) {
    match dir {
        0 => (0, -1),
        1 => (1, 0),
        2 => (0, 1),
        _ => (-1, 0),
    }
}

pub fn is_water_border(x: u32, y: u32) -> bool {
    x == 0 || y == 0 || x + 1 >= MAP_W || y + 1 >= MAP_H
}

pub fn is_tree(seed: u64, x: u32, y: u32) -> bool {
    if is_water_border(x, y) {
        return false;
    }
    if (x == 2 && y == 2) || (x == DOOR_X && y == 5) {
        return false;
    }
    // keep a clearing near start
    if x <= 4 && y <= 4 {
        return mix(seed, x as u64 * 11 + y as u64 * 19) % 9 == 0;
    }
    mix(seed, x as u64 * 31 + y as u64 * 57 + 3) % 6 == 0
}

pub fn is_door_wall(x: u32, y: u32) -> bool {
    x == DOOR_X && y != 5
}

pub fn can_walk(seed: u64, x: i32, y: i32, has_key: bool) -> bool {
    if x < 0 || y < 0 || x >= MAP_W as i32 || y >= MAP_H as i32 {
        return false;
    }
    let ux = x as u32;
    let uy = y as u32;
    if is_water_border(ux, uy) {
        return false;
    }
    if is_tree(seed, ux, uy) {
        return false;
    }
    if is_door_wall(ux, uy) {
        return false;
    }
    if ux == DOOR_X && uy == 5 && !has_key {
        return false;
    }
    true
}

pub fn zelda_pos() -> (i32, i32) {
    ((MAP_W - 3) as i32, 5)
}

pub fn key_pos(seed: u64) -> (i32, i32) {
    let n = mix(seed, 777);
    let mut x = 5 + (n % 6) as i32;
    let mut y = 2 + ((n >> 8) % (MAP_H as u64 - 4)) as i32;
    for _ in 0..16 {
        if can_walk(seed, x, y, true) && x < DOOR_X as i32 {
            return (x, y);
        }
        let n2 = mix(seed, (x as u64) * 5 + (y as u64) * 9 + 3);
        x = 4 + (n2 % 7) as i32;
        y = 2 + ((n2 >> 6) % (MAP_H as u64 - 4)) as i32;
    }
    (6, 6)
}

pub fn heart_pos(seed: u64) -> (i32, i32) {
    let n = mix(seed, 888);
    (3 + (n % 4) as i32, 7 + ((n >> 5) % 3) as i32)
}

fn gem_pos(seed: u64, i: u32) -> (u32, u32) {
    let n = mix(seed, 1000 + i as u64 * 17);
    let mut x = 2 + (n % (DOOR_X as u64 - 2)) as u32;
    let mut y = 2 + ((n >> 9) % (MAP_H as u64 - 4)) as u32;
    for _ in 0..12 {
        if can_walk(seed, x as i32, y as i32, true) {
            return (x, y);
        }
        let n2 = mix(seed, x as u64 * 5 + y as u64 * 11 + i as u64 + 44);
        x = 2 + (n2 % (DOOR_X as u64 - 2)) as u32;
        y = 2 + ((n2 >> 7) % (MAP_H as u64 - 4)) as u32;
    }
    (3 + i % 4, 3)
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

fn enemy_spawn(seed: u64, i: u32) -> (i32, i32) {
    let n = mix(seed, 2000 + i as u64 * 29);
    // Keep the opening grove peaceful — foes patrol mid-forest near the door.
    let mut x = 7 + (n % 5) as i32;
    let mut y = 2 + ((n >> 10) % (MAP_H as u64 - 4)) as i32;
    for _ in 0..24 {
        if can_walk(seed, x, y, true) && x >= 6 && !(x == 2 && y == 2) {
            return (x, y);
        }
        let n2 = mix(seed, x as u64 * 7 + y as u64 * 13 + i as u64);
        x = 7 + (n2 % 5) as i32;
        y = 2 + ((n2 >> 5) % (MAP_H as u64 - 4)) as i32;
    }
    (9, 3 + (i as i32 % 5))
}

fn boss_spawn(seed: u64) -> (i32, i32) {
    let n = mix(seed, 3333);
    let mut x = (DOOR_X + 2) as i32 + (n % 3) as i32;
    let mut y = 3 + ((n >> 7) % 5) as i32;
    for _ in 0..12 {
        if can_walk(seed, x, y, true) {
            return (x, y);
        }
        let n2 = mix(seed, x as u64 * 3 + y as u64 * 5);
        x = (DOOR_X + 2) as i32 + (n2 % 3) as i32;
        y = 3 + ((n2 >> 4) % 5) as i32;
    }
    ((MAP_W - 4) as i32, 5)
}

fn step_toward(
    seed: u64,
    ex: i32,
    ey: i32,
    px: i32,
    py: i32,
    salt: u32,
    has_key: bool,
) -> (i32, i32) {
    let dx = px - ex;
    let dy = py - ey;
    let mut options: [(u32, i32, i32); 4] = [(0, 0, 0); 4];
    let mut n = 0usize;
    if dx != 0 {
        let dir = if dx > 0 { ACT_E } else { ACT_W };
        let (ox, oy) = dir_delta(dir);
        options[n] = (dir, ex + ox, ey + oy);
        n += 1;
    }
    if dy != 0 {
        let dir = if dy > 0 { ACT_S } else { ACT_N };
        let (ox, oy) = dir_delta(dir);
        options[n] = (dir, ex + ox, ey + oy);
        n += 1;
    }
    // shuffle preference with salt
    if n == 0 {
        return (ex, ey);
    }
    let pick = (mix(seed, salt as u64 * 17 + ex as u64 * 3) as usize) % n;
    let (_, nx, ny) = options[pick];
    if can_walk(seed, nx, ny, has_key) {
        (nx, ny)
    } else if n > 1 {
        let (_, nx2, ny2) = options[1 - pick];
        if can_walk(seed, nx2, ny2, has_key) {
            (nx2, ny2)
        } else {
            (ex, ey)
        }
    } else {
        (ex, ey)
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
extern crate alloc;

#[cfg(test)]
fn bfs_next_step(seed: u64, sx: i32, sy: i32, tx: i32, ty: i32, has_key: bool) -> Option<u32> {
    if sx == tx && sy == ty {
        return None;
    }
    const N: usize = (MAP_W * MAP_H) as usize;
    let mut seen = [false; N];
    let mut prev = [-1i16; N];
    let mut pdir = [255u8; N];
    let mut q = [0usize; N];
    let mut qh = 0usize;
    let mut qt = 0usize;
    let s = (sy as u32 * MAP_W + sx as u32) as usize;
    let goal = (ty as u32 * MAP_W + tx as u32) as usize;
    if goal >= N || s >= N {
        return None;
    }
    seen[s] = true;
    q[qt] = s;
    qt += 1;
    while qh < qt {
        let cur = q[qh];
        qh += 1;
        if cur == goal {
            let mut path_dirs = alloc::vec::Vec::new();
            let mut c2 = goal;
            while c2 != s {
                path_dirs.push(pdir[c2] as u32);
                c2 = prev[c2] as usize;
            }
            path_dirs.reverse();
            return path_dirs.first().copied();
        }
        let cx = (cur as u32 % MAP_W) as i32;
        let cy = (cur as u32 / MAP_W) as i32;
        for (dir, dx, dy) in [(0u32, 0, -1), (1, 1, 0), (2, 0, 1), (3, -1, 0)] {
            let nx = cx + dx;
            let ny = cy + dy;
            if !can_walk(seed, nx, ny, has_key) {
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

#[cfg(test)]
pub fn autoplay_actions_vec(seed: u64) -> alloc::vec::Vec<u32> {
    let mut w = World::new(seed);
    let mut acts = alloc::vec::Vec::new();
    let (kx, ky) = key_pos(seed);
    let (zx, zy) = zelda_pos();

    while acts.len() < MAX_ACTIONS as usize && w.hearts > 0 && !w.rescued() {
        let mut attacked = false;
        for (dir, dx, dy) in [(ACT_N, 0, -1), (ACT_E, 1, 0), (ACT_S, 0, 1), (ACT_W, -1, 0)] {
            let hx = w.px + dx;
            let hy = w.py + dy;
            let hit_enemy = (0..ENEMY_COUNT as usize)
                .any(|i| w.enemy_hp[i] > 0 && w.enemy_x[i] == hx && w.enemy_y[i] == hy);
            let hit_boss = w.boss_hp > 0 && w.boss_x == hx && w.boss_y == hy;
            if hit_enemy || hit_boss {
                if w.facing != dir {
                    acts.push(dir);
                    w.apply(seed, dir);
                    if w.hearts == 0 || w.rescued() || acts.len() >= MAX_ACTIONS as usize {
                        return acts;
                    }
                }
                acts.push(ACT_ATK);
                w.apply(seed, ACT_ATK);
                attacked = true;
                break;
            }
        }
        if attacked {
            continue;
        }

        let (tx, ty) = if !w.has_key {
            (kx, ky)
        } else if w.px < DOOR_X as i32 {
            (DOOR_X as i32, 5)
        } else if w.boss_hp > 0 {
            let mut best = (w.boss_x - 1, w.boss_y);
            for (ax, ay) in [
                (w.boss_x - 1, w.boss_y),
                (w.boss_x + 1, w.boss_y),
                (w.boss_x, w.boss_y - 1),
                (w.boss_x, w.boss_y + 1),
            ] {
                if can_walk(seed, ax, ay, true) {
                    best = (ax, ay);
                    break;
                }
            }
            best
        } else {
            (zx, zy)
        };

        if w.px == tx && w.py == ty {
            // wait/slash
            acts.push(ACT_ATK);
            w.apply(seed, ACT_ATK);
            continue;
        }

        let Some(dir) = bfs_next_step(seed, w.px, w.py, tx, ty, w.has_key) else {
            acts.push(ACT_ATK);
            w.apply(seed, ACT_ATK);
            continue;
        };
        acts.push(dir);
        w.apply(seed, dir);
    }
    acts
}

#[cfg(test)]
mod test;
