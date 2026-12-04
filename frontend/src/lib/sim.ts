/** Mirrors on-chain Lost Woods Dash map rules (must stay in sync with src/lib.rs). */

export const MAP_W = 12;
export const MAP_H = 9;
export const MAX_STEPS = 90;
export const HEARTS_START = 3;
export const GEMS_TO_CLEAR = 3;
export const GEM_COUNT = 5;
export const TRAP_COUNT = 6;

const MASK64 = (BigInt(1) << BigInt(64)) - BigInt(1);
const A = BigInt("0x9E3779B97F4A7C15");
const B = BigInt("0xC2B2AE3D27D4EB4F");
const C = BigInt("0x85EBCA77C2B2AE63");

export function mix(seed: bigint | number, n: bigint | number): bigint {
  const s = BigInt(seed);
  const nn = BigInt(n);
  return (((s * A) & MASK64) + ((nn * B) & MASK64) + C) & MASK64;
}

export function isWall(seed: bigint, x: number, y: number): boolean {
  if (x === 0 || y === 0 || x + 1 >= MAP_W || y + 1 >= MAP_H) return true;
  if ((x === 1 && y === 1) || (x === MAP_W - 2 && y === MAP_H - 2)) return false;
  if (x === 1 || y === 1 || x === MAP_W - 2 || y === MAP_H - 2) {
    return mix(seed, BigInt(x) * BigInt(17) + BigInt(y) * BigInt(91)) % BigInt(11) === BigInt(0);
  }
  return (
    mix(seed, BigInt(x) * BigInt(31) + BigInt(y) * BigInt(57) + BigInt(3)) % BigInt(5) === BigInt(0)
  );
}

export function exitPos(seed: bigint): [number, number] {
  let x = MAP_W - 2;
  let y = MAP_H - 2;
  for (let i = 0; i < 20; i++) {
    if (!isWall(seed, x, y)) return [x, y];
    const n = mix(seed, BigInt(x) * BigInt(13) + BigInt(y) * BigInt(7) + BigInt(99));
    x = 2 + Number(n % BigInt(MAP_W - 4));
    y = 2 + Number((n >> BigInt(8)) % BigInt(MAP_H - 4));
  }
  return [MAP_W - 2, MAP_H - 2];
}

function gemPos(seed: bigint, i: number): [number, number] {
  let n = mix(seed, BigInt(1000) + BigInt(i) * BigInt(17));
  let x = 2 + Number(n % BigInt(MAP_W - 4));
  let y = 2 + Number((n >> BigInt(9)) % BigInt(MAP_H - 4));
  const [ex, ey] = exitPos(seed);
  for (let k = 0; k < 12; k++) {
    if (!isWall(seed, x, y) && !(x === 1 && y === 1) && !(x === ex && y === ey)) return [x, y];
    const n2 = mix(seed, BigInt(x) * BigInt(5) + BigInt(y) * BigInt(11) + BigInt(i) + BigInt(44));
    x = 2 + Number(n2 % BigInt(MAP_W - 4));
    y = 2 + Number((n2 >> BigInt(7)) % BigInt(MAP_H - 4));
  }
  return [3 + (i % 4), 3];
}

export function gemIndexAt(seed: bigint, x: number, y: number): number | null {
  for (let i = 0; i < GEM_COUNT; i++) {
    const [gx, gy] = gemPos(seed, i);
    if (gx === x && gy === y) return i;
  }
  return null;
}

export function allGems(seed: bigint): [number, number][] {
  return Array.from({ length: GEM_COUNT }, (_, i) => gemPos(seed, i));
}

export function isTrap(seed: bigint, x: number, y: number): boolean {
  const [ex, ey] = exitPos(seed);
  if ((x === 1 && y === 1) || (x === ex && y === ey)) return false;
  if (gemIndexAt(seed, x, y) != null) return false;
  for (let i = 0; i < TRAP_COUNT; i++) {
    const n = mix(seed, BigInt(5000) + BigInt(i) * BigInt(23));
    const tx = 2 + Number(n % BigInt(MAP_W - 4));
    const ty = 2 + Number((n >> BigInt(11)) % BigInt(MAP_H - 4));
    if (tx === x && ty === y && !isWall(seed, tx, ty)) return true;
  }
  return false;
}

export function allTraps(seed: bigint): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 1; x++) {
      if (isTrap(seed, x, y)) out.push([x, y]);
    }
  }
  return out;
}

export function scoreOf(gems: number, steps: number, hearts: number): number {
  return gems * 100 + Math.max(0, MAX_STEPS - steps) * 5 + hearts * 40;
}

export type SimState = {
  x: number;
  y: number;
  hearts: number;
  gems: number;
  steps: number;
  collected: number;
  won: boolean;
  lost: boolean;
};

export function initialState(): SimState {
  return { x: 1, y: 1, hearts: HEARTS_START, gems: 0, steps: 0, collected: 0, won: false, lost: false };
}

const DELTA: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export function step(seed: bigint, state: SimState, dir: number): SimState {
  if (state.won || state.lost || state.steps >= MAX_STEPS) return state;
  if (dir < 0 || dir > 3) return state;
  const [dx, dy] = DELTA[dir];
  const nx = state.x + dx;
  const ny = state.y + dy;
  const next = { ...state };
  if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || isWall(seed, nx, ny)) {
    next.steps += 1;
    if (next.steps >= MAX_STEPS) next.lost = true;
    return next;
  }
  next.x = nx;
  next.y = ny;
  next.steps += 1;

  if (isTrap(seed, next.x, next.y)) {
    next.hearts = Math.max(0, next.hearts - 1);
    if (next.hearts === 0) {
      next.lost = true;
      return next;
    }
  }

  const gi = gemIndexAt(seed, next.x, next.y);
  if (gi != null) {
    const bit = 1 << gi;
    if ((next.collected & bit) === 0) {
      next.collected |= bit;
      next.gems += 1;
    }
  }

  const [ex, ey] = exitPos(seed);
  if (next.x === ex && next.y === ey && next.gems >= GEMS_TO_CLEAR) {
    next.won = true;
  } else if (next.steps >= MAX_STEPS) {
    next.lost = true;
  }
  return next;
}
