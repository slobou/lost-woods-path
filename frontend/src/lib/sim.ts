/** Mirrors on-chain Lost Woods Adventure rules (keep in sync with src/lib.rs). */

export const MAP_W = 18;
export const MAP_H = 12;
export const MAX_ACTIONS = 180;
export const HEARTS_START = 6;
export const ENEMY_COUNT = 4;
export const ENEMY_HP = 2;
export const BOSS_HP = 3;
export const GEM_COUNT = 8;
export const INVULN_TICKS = 4;
export const DOOR_X = 12;
export const ACT_N = 0;
export const ACT_E = 1;
export const ACT_S = 2;
export const ACT_W = 3;
export const ACT_ATK = 4;

const MASK64 = (BigInt(1) << BigInt(64)) - BigInt(1);
const A = BigInt("0x9E3779B97F4A7C15");
const B = BigInt("0xC2B2AE3D27D4EB4F");
const C = BigInt("0x85EBCA77C2B2AE63");

export function mix(seed: bigint | number, n: bigint | number): bigint {
  const s = BigInt(seed);
  const nn = BigInt(n);
  return (((s * A) & MASK64) + ((nn * B) & MASK64) + C) & MASK64;
}

export function isWaterBorder(x: number, y: number) {
  return x === 0 || y === 0 || x + 1 >= MAP_W || y + 1 >= MAP_H;
}

export function isTree(seed: bigint, x: number, y: number) {
  if (isWaterBorder(x, y)) return false;
  if ((x === 2 && y === 2) || (x === DOOR_X && y === 5)) return false;
  if (x <= 4 && y <= 4) return mix(seed, BigInt(x) * BigInt(11) + BigInt(y) * BigInt(19)) % BigInt(9) === BigInt(0);
  return mix(seed, BigInt(x) * BigInt(31) + BigInt(y) * BigInt(57) + BigInt(3)) % BigInt(6) === BigInt(0);
}

export function isDoorWall(x: number, y: number) {
  return x === DOOR_X && y !== 5;
}

export function canWalk(seed: bigint, x: number, y: number, hasKey: boolean) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  if (isWaterBorder(x, y) || isTree(seed, x, y) || isDoorWall(x, y)) return false;
  if (x === DOOR_X && y === 5 && !hasKey) return false;
  return true;
}

export function dirDelta(dir: number): [number, number] {
  if (dir === 0) return [0, -1];
  if (dir === 1) return [1, 0];
  if (dir === 2) return [0, 1];
  return [-1, 0];
}

export function zeldaPos(): [number, number] {
  return [MAP_W - 3, 5];
}

export function keyPos(seed: bigint): [number, number] {
  let n = mix(seed, 777);
  let x = 5 + Number(n % BigInt(6));
  let y = 2 + Number((n >> BigInt(8)) % BigInt(MAP_H - 4));
  for (let i = 0; i < 16; i++) {
    if (canWalk(seed, x, y, true) && x < DOOR_X) return [x, y];
    const n2 = mix(seed, BigInt(x) * BigInt(5) + BigInt(y) * BigInt(9) + BigInt(3));
    x = 4 + Number(n2 % BigInt(7));
    y = 2 + Number((n2 >> BigInt(6)) % BigInt(MAP_H - 4));
  }
  return [6, 6];
}

export function heartPos(seed: bigint): [number, number] {
  const n = mix(seed, 888);
  return [3 + Number(n % BigInt(4)), 7 + Number((n >> BigInt(5)) % BigInt(3))];
}

function gemPos(seed: bigint, i: number): [number, number] {
  let n = mix(seed, BigInt(1000) + BigInt(i) * BigInt(17));
  let x = 2 + Number(n % BigInt(DOOR_X - 2));
  let y = 2 + Number((n >> BigInt(9)) % BigInt(MAP_H - 4));
  for (let k = 0; k < 12; k++) {
    if (canWalk(seed, x, y, true)) return [x, y];
    const n2 = mix(seed, BigInt(x) * BigInt(5) + BigInt(y) * BigInt(11) + BigInt(i) + BigInt(44));
    x = 2 + Number(n2 % BigInt(DOOR_X - 2));
    y = 2 + Number((n2 >> BigInt(7)) % BigInt(MAP_H - 4));
  }
  return [3 + (i % 4), 3];
}

export function gemIndexAt(seed: bigint, x: number, y: number) {
  for (let i = 0; i < GEM_COUNT; i++) {
    const [gx, gy] = gemPos(seed, i);
    if (gx === x && gy === y) return i;
  }
  return null;
}

export function allGems(seed: bigint) {
  return Array.from({ length: GEM_COUNT }, (_, i) => gemPos(seed, i));
}

function enemySpawn(seed: bigint, i: number): [number, number] {
  let n = mix(seed, BigInt(2000) + BigInt(i) * BigInt(29));
  let x = 7 + Number(n % BigInt(5));
  let y = 2 + Number((n >> BigInt(10)) % BigInt(MAP_H - 4));
  for (let k = 0; k < 24; k++) {
    if (canWalk(seed, x, y, true) && x >= 6) return [x, y];
    const n2 = mix(seed, BigInt(x) * BigInt(7) + BigInt(y) * BigInt(13) + BigInt(i));
    x = 7 + Number(n2 % BigInt(5));
    y = 2 + Number((n2 >> BigInt(5)) % BigInt(MAP_H - 4));
  }
  return [9, 3 + (i % 5)];
}

function bossSpawn(seed: bigint): [number, number] {
  let n = mix(seed, 3333);
  let x = DOOR_X + 2 + Number(n % BigInt(3));
  let y = 3 + Number((n >> BigInt(7)) % BigInt(5));
  for (let k = 0; k < 12; k++) {
    if (canWalk(seed, x, y, true)) return [x, y];
    const n2 = mix(seed, BigInt(x) * BigInt(3) + BigInt(y) * BigInt(5));
    x = DOOR_X + 2 + Number(n2 % BigInt(3));
    y = 3 + Number((n2 >> BigInt(4)) % BigInt(5));
  }
  return [MAP_W - 4, 5];
}

function stepToward(
  seed: bigint,
  ex: number,
  ey: number,
  px: number,
  py: number,
  salt: number,
  hasKey: boolean,
): [number, number] {
  const dx = px - ex;
  const dy = py - ey;
  const options: [number, number, number][] = [];
  if (dx !== 0) {
    const dir = dx > 0 ? ACT_E : ACT_W;
    const [ox, oy] = dirDelta(dir);
    options.push([dir, ex + ox, ey + oy]);
  }
  if (dy !== 0) {
    const dir = dy > 0 ? ACT_S : ACT_N;
    const [ox, oy] = dirDelta(dir);
    options.push([dir, ex + ox, ey + oy]);
  }
  if (!options.length) return [ex, ey];
  const pick = Number(mix(seed, BigInt(salt) * BigInt(17) + BigInt(ex) * BigInt(3)) % BigInt(options.length));
  const [, nx, ny] = options[pick];
  if (canWalk(seed, nx, ny, hasKey)) return [nx, ny];
  if (options.length > 1) {
    const [, nx2, ny2] = options[1 - pick];
    if (canWalk(seed, nx2, ny2, hasKey)) return [nx2, ny2];
  }
  return [ex, ey];
}

export type WorldState = {
  px: number;
  py: number;
  facing: number;
  hearts: number;
  gems: number;
  hasKey: boolean;
  invuln: number;
  gemMask: number; // low bits gems; bit 63 heart pickup uses BigInt in rust — track separately
  heartTaken: boolean;
  enemyX: number[];
  enemyY: number[];
  enemyHp: number[];
  bossX: number;
  bossY: number;
  bossHp: number;
  tick: number;
  swing: number;
  won: boolean;
  lost: boolean;
};

export function initialWorld(seed: bigint): WorldState {
  const enemyX: number[] = [];
  const enemyY: number[] = [];
  const enemyHp: number[] = [];
  for (let i = 0; i < ENEMY_COUNT; i++) {
    const [x, y] = enemySpawn(seed, i);
    enemyX.push(x);
    enemyY.push(y);
    enemyHp.push(ENEMY_HP);
  }
  const [bx, by] = bossSpawn(seed);
  return {
    px: 2,
    py: 2,
    facing: ACT_E,
    hearts: HEARTS_START,
    gems: 0,
    hasKey: false,
    invuln: 10,
    gemMask: 0,
    heartTaken: false,
    enemyX,
    enemyY,
    enemyHp,
    bossX: bx,
    bossY: by,
    bossHp: BOSS_HP,
    tick: 0,
    swing: 0,
    won: false,
    lost: false,
  };
}

export function rescued(w: WorldState) {
  const [zx, zy] = zeldaPos();
  return w.bossHp === 0 && w.px === zx && w.py === zy;
}

export function scoreOf(gems: number, hearts: number, actions: number, bossDown: boolean, rescuedFlag: boolean) {
  let s = gems * 50 + hearts * 30 + Math.max(0, MAX_ACTIONS - actions) * 2;
  if (bossDown) s += 500;
  if (rescuedFlag) s += 1000;
  return s;
}

export function applyAction(seed: bigint, w: WorldState, action: number): WorldState {
  const next: WorldState = {
    ...w,
    enemyX: [...w.enemyX],
    enemyY: [...w.enemyY],
    enemyHp: [...w.enemyHp],
    swing: Math.max(0, w.swing - 1),
  };
  if (next.invuln > 0) next.invuln -= 1;

  if (action <= ACT_W) {
    next.facing = action;
    const [dx, dy] = dirDelta(action);
    const nx = next.px + dx;
    const ny = next.py + dy;
    if (canWalk(seed, nx, ny, next.hasKey)) {
      next.px = nx;
      next.py = ny;
    }
  } else if (action === ACT_ATK) {
    next.swing = 4;
    const [dx, dy] = dirDelta(next.facing);
    const hx = next.px + dx;
    const hy = next.py + dy;
    for (let i = 0; i < ENEMY_COUNT; i++) {
      if (next.enemyHp[i] > 0 && next.enemyX[i] === hx && next.enemyY[i] === hy) next.enemyHp[i] -= 1;
    }
    if (next.bossHp > 0 && next.bossX === hx && next.bossY === hy) next.bossHp -= 1;
  }

  const gi = gemIndexAt(seed, next.px, next.py);
  if (gi != null) {
    const bit = 1 << gi;
    if ((next.gemMask & bit) === 0) {
      next.gemMask |= bit;
      next.gems += 1;
    }
  }
  const [kx, ky] = keyPos(seed);
  if (!next.hasKey && next.px === kx && next.py === ky) next.hasKey = true;
  const [hx, hy] = heartPos(seed);
  if (!next.heartTaken && next.px === hx && next.py === hy && next.hearts < HEARTS_START + 2) {
    next.heartTaken = true;
    next.hearts += 1;
  }

  next.tick += 1;

  // enemies
  if (next.tick % 2 === 0) {
    for (let i = 0; i < ENEMY_COUNT; i++) {
      if (next.enemyHp[i] === 0) continue;
      const [nx, ny] = stepToward(seed, next.enemyX[i], next.enemyY[i], next.px, next.py, next.tick + i, next.hasKey);
      next.enemyX[i] = nx;
      next.enemyY[i] = ny;
    }
  }

  if (next.invuln === 0) {
    for (let i = 0; i < ENEMY_COUNT; i++) {
      if (next.enemyHp[i] > 0 && next.enemyX[i] === next.px && next.enemyY[i] === next.py) {
        next.hearts = Math.max(0, next.hearts - 1);
        next.invuln = INVULN_TICKS;
        break;
      }
    }
    if (next.invuln === 0 && next.bossHp > 0 && next.bossX === next.px && next.bossY === next.py) {
      next.hearts = Math.max(0, next.hearts - 1);
      next.invuln = INVULN_TICKS;
    }
  }

  if (next.hearts === 0) next.lost = true;
  if (rescued(next)) next.won = true;
  return next;
}
