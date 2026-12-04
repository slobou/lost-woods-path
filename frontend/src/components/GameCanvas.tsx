"use client";

import {
  ACT_ATK,
  ACT_E,
  ACT_N,
  ACT_S,
  ACT_W,
  DOOR_X,
  MAP_H,
  MAP_W,
  WorldState,
  allGems,
  applyAction,
  canWalk,
  heartPos,
  initialWorld,
  isDoorWall,
  isTree,
  isWaterBorder,
  keyPos,
  zeldaPos,
} from "@/lib/sim";
import { sfx, unlockAudio } from "@/lib/sound";
import { useEffect, useRef } from "react";

type Props = {
  seed: bigint;
  playing: boolean;
  onUpdate: (actions: number[], world: WorldState) => void;
  onEnd: (actions: number[], world: WorldState) => void;
};

type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };

const TILE = 26;

export function GameCanvas({ seed, playing, onUpdate, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<WorldState>(initialWorld(seed));
  const actionsRef = useRef<number[]>([]);
  const keysRef = useRef<Set<string>>(new Set());
  const coolRef = useRef(0);
  const shakeRef = useRef(0);
  const particlesRef = useRef<Particle[]>([]);
  const endedRef = useRef(false);
  const bobRef = useRef(0);
  const animRef = useRef(0);
  const onUpdateRef = useRef(onUpdate);
  const onEndRef = useRef(onEnd);
  onUpdateRef.current = onUpdate;
  onEndRef.current = onEnd;

  useEffect(() => {
    worldRef.current = initialWorld(seed);
    actionsRef.current = [];
    endedRef.current = false;
    particlesRef.current = [];
    shakeRef.current = 0;
  }, [seed, playing]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "w", "a", "s", "d", "W", "A", "S", "D", "j", "J", "z", "Z"].includes(e.key)) {
        e.preventDefault();
      }
      keysRef.current.add(e.key);
      unlockAudio();
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const gems = allGems(seed);
    const [kx, ky] = keyPos(seed);
    const [hx, hy] = heartPos(seed);
    const [zx, zy] = zeldaPos();
    let last = performance.now();

    const burst = (tx: number, ty: number, color: string, n = 12) => {
      const cx = tx * TILE + TILE / 2;
      const cy = ty * TILE + TILE / 2;
      for (let i = 0; i < n; i++) {
        particlesRef.current.push({
          x: cx,
          y: cy,
          vx: (Math.random() - 0.5) * 120,
          vy: (Math.random() - 0.5) * 120,
          life: 0.35 + Math.random() * 0.25,
          color,
        });
      }
    };

    const doAction = (action: number) => {
      if (!playing || endedRef.current || coolRef.current > 0) return;
      const before = worldRef.current;
      const next = applyAction(seed, before, action);
      actionsRef.current = [...actionsRef.current, action];
      worldRef.current = next;
      coolRef.current = action === ACT_ATK ? 0.14 : 0.1;

      if (action === ACT_ATK) sfx.swing();
      else sfx.step();
      if (next.gems > before.gems) {
        sfx.gem();
        burst(next.px, next.py, "#f4c83a");
      }
      if (next.hasKey && !before.hasKey) {
        sfx.key();
        burst(next.px, next.py, "#ffe07a");
      }
      if (next.hearts < before.hearts) {
        sfx.hit();
        shakeRef.current = 9;
        burst(next.px, next.py, "#ff6b6b");
      }
      for (let i = 0; i < before.enemyHp.length; i++) {
        if (before.enemyHp[i] > 0 && next.enemyHp[i] === 0) {
          sfx.enemyHit();
          burst(before.enemyX[i], before.enemyY[i], "#9ef08a", 16);
        } else if (next.enemyHp[i] < before.enemyHp[i]) {
          sfx.enemyHit();
        }
      }
      if (before.bossHp > 0 && next.bossHp < before.bossHp) {
        sfx.enemyHit();
        burst(next.bossX, next.bossY, "#ff8a3a", 18);
      }

      onUpdateRef.current(actionsRef.current, next);
      if (next.won || next.lost) {
        endedRef.current = true;
        if (next.won) sfx.win();
        else sfx.lose();
        onEndRef.current(actionsRef.current, next);
      }
    };

    const fromKeys = () => {
      const k = keysRef.current;
      if (k.has(" ") || k.has("j") || k.has("J") || k.has("z") || k.has("Z")) return ACT_ATK;
      if (k.has("ArrowUp") || k.has("w") || k.has("W")) return ACT_N;
      if (k.has("ArrowRight") || k.has("d") || k.has("D")) return ACT_E;
      if (k.has("ArrowDown") || k.has("s") || k.has("S")) return ACT_S;
      if (k.has("ArrowLeft") || k.has("a") || k.has("A")) return ACT_W;
      return null;
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      bobRef.current += dt;
      if (coolRef.current > 0) coolRef.current -= dt;
      if (shakeRef.current > 0) shakeRef.current = Math.max(0, shakeRef.current - dt * 22);
      const a = fromKeys();
      if (a != null) doAction(a);
      particlesRef.current = particlesRef.current
        .map((p) => ({ ...p, x: p.x + p.vx * dt, y: p.y + p.vy * dt, life: p.life - dt, vy: p.vy + 50 * dt }))
        .filter((p) => p.life > 0);
      draw(ctx, seed, worldRef.current, gems, kx, ky, hx, hy, zx, zy, shakeRef.current, particlesRef.current, bobRef.current);
      animRef.current = requestAnimationFrame(frame);
    };
    animRef.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(animRef.current);
  }, [seed, playing]);

  const pad = (action: number) => {
    unlockAudio();
    keysRef.current.add(String(action));
    // fire once via temporary key simulation
    const map: Record<number, string> = { 0: "ArrowUp", 1: "ArrowRight", 2: "ArrowDown", 3: "ArrowLeft", 4: " " };
    const k = map[action];
    keysRef.current.add(k);
    setTimeout(() => {
      keysRef.current.delete(k);
      keysRef.current.delete(String(action));
    }, 70);
  };

  return (
    <div className="relative mx-auto w-full max-w-[520px]">
      <canvas
        ref={canvasRef}
        width={MAP_W * TILE}
        height={MAP_H * TILE}
        className="pixel block w-full border-4 border-[#3a8f4a] bg-[#7ec8f5] shadow-[6px_6px_0_#0006]"
      />
      <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:hidden">
        <div />
        <div className="grid grid-cols-3 gap-1">
          <div />
          <button type="button" className="pad-btn" onPointerDown={() => pad(ACT_N)}>
            ▲
          </button>
          <div />
          <button type="button" className="pad-btn" onPointerDown={() => pad(ACT_W)}>
            ◀
          </button>
          <button type="button" className="pad-btn pad-atk" onPointerDown={() => pad(ACT_ATK)}>
            ⚔
          </button>
          <button type="button" className="pad-btn" onPointerDown={() => pad(ACT_E)}>
            ▶
          </button>
          <div />
          <button type="button" className="pad-btn" onPointerDown={() => pad(ACT_S)}>
            ▼
          </button>
          <div />
        </div>
        <div />
      </div>
    </div>
  );
}

function draw(
  ctx: CanvasRenderingContext2D,
  seed: bigint,
  w: WorldState,
  gems: [number, number][],
  kx: number,
  ky: number,
  hx: number,
  hy: number,
  zx: number,
  zy: number,
  shake: number,
  particles: Particle[],
  bob: number,
) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#7ec8f5";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const px = x * TILE;
      const py = y * TILE;
      if (isWaterBorder(x, y)) {
        ctx.fillStyle = y % 2 === 0 ? "#3db8e8" : "#4cc8f2";
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = "#9aedff";
        ctx.fillRect(px + 4, py + 8 + Math.sin(bob * 3 + x) * 1.5, 6, 3);
        continue;
      }
      if (isDoorWall(x, y)) {
        ctx.fillStyle = "#8b6a45";
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = "#5a4030";
        ctx.fillRect(px + 8, py, 10, TILE);
        continue;
      }
      if (isTree(seed, x, y)) {
        ctx.fillStyle = "#5fd96a";
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = "#2f8a36";
        ctx.beginPath();
        ctx.moveTo(px + TILE / 2, py + 2);
        ctx.lineTo(px + TILE - 2, py + TILE - 4);
        ctx.lineTo(px + 2, py + TILE - 4);
        ctx.fill();
        ctx.fillStyle = "#8b5a2b";
        ctx.fillRect(px + TILE / 2 - 2, py + TILE - 8, 4, 6);
        continue;
      }
      // grass
      const bright = (x + y) % 2 === 0;
      ctx.fillStyle = x >= DOOR_X ? (bright ? "#c4b48a" : "#b8a878") : bright ? "#7adf4a" : "#6ed240";
      ctx.fillRect(px, py, TILE, TILE);
      if (x < DOOR_X && (x * 13 + y * 7) % 11 === 0) {
        ctx.fillStyle = "#ff7eb9";
        ctx.fillRect(px + 10, py + 12, 3, 3);
      }
      if (x === DOOR_X && y === 5) {
        ctx.fillStyle = w.hasKey ? "#f4c83a" : "#6a4a30";
        ctx.fillRect(px + 4, py + 2, TILE - 8, TILE - 4);
        ctx.fillStyle = "#fff3a0";
        ctx.fillRect(px + 10, py + 10, 4, 4);
      }
    }
  }

  // gems
  for (let i = 0; i < gems.length; i++) {
    if (w.gemMask & (1 << i)) continue;
    const [gx, gy] = gems[i];
    const px = gx * TILE + TILE / 2;
    const py = gy * TILE + TILE / 2 + Math.sin(bob * 5 + i) * 2;
    ctx.fillStyle = "#2fe0c8";
    diamond(ctx, px, py, 7);
    ctx.fillStyle = "#e8fff8";
    ctx.fillRect(px - 2, py - 3, 2, 2);
  }

  // key
  if (!w.hasKey) {
    ctx.fillStyle = "#f4c83a";
    ctx.fillRect(kx * TILE + 8, ky * TILE + 8, 10, 6);
    ctx.fillRect(kx * TILE + 16, ky * TILE + 10, 4, 8);
  }
  // heart flower
  if (!w.heartTaken) {
    ctx.fillStyle = "#ff5a7a";
    ctx.fillRect(hx * TILE + 9, hy * TILE + 10, 8, 7);
  }

  // zelda
  {
    const px = zx * TILE;
    const py = zy * TILE + Math.sin(bob * 2) * 1.5;
    ctx.fillStyle = "#ff9ec8";
    ctx.fillRect(px + 8, py + 10, 12, 14);
    ctx.fillStyle = "#f2d2a0";
    ctx.fillRect(px + 9, py + 4, 10, 8);
    ctx.fillStyle = "#f4c83a";
    ctx.fillRect(px + 8, py + 2, 12, 4);
    if (w.bossHp === 0) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(px + 6, py - 2, 14, 4);
    }
  }

  // enemies (octorok-ish)
  for (let i = 0; i < w.enemyHp.length; i++) {
    if (w.enemyHp[i] <= 0) continue;
    const px = w.enemyX[i] * TILE;
    const py = w.enemyY[i] * TILE;
    ctx.fillStyle = "#d45b8c";
    ctx.fillRect(px + 6, py + 8, 14, 12);
    ctx.fillStyle = "#fff";
    ctx.fillRect(px + 8, py + 10, 3, 3);
    ctx.fillRect(px + 14, py + 10, 3, 3);
  }

  // boss
  if (w.bossHp > 0) {
    const px = w.bossX * TILE;
    const py = w.bossY * TILE;
    ctx.fillStyle = "#6b3dff";
    ctx.fillRect(px + 2, py + 4, 22, 20);
    ctx.fillStyle = "#ffd27a";
    ctx.fillRect(px + 6, py + 8, 4, 4);
    ctx.fillRect(px + 16, py + 8, 4, 4);
    ctx.fillStyle = "#ff6b6b";
    ctx.fillRect(px + 8, py + 16, 10, 3);
  }

  // hero
  {
    const flash = w.invuln > 0 && Math.floor(bob * 20) % 2 === 0;
    if (!flash) {
      const px = w.px * TILE;
      const py = w.py * TILE;
      ctx.fillStyle = "#2f8a36";
      ctx.fillRect(px + 8, py + 10, 12, 12);
      ctx.fillStyle = "#f2d2a0";
      ctx.fillRect(px + 9, py + 4, 10, 8);
      ctx.fillStyle = "#c98f1a";
      ctx.fillRect(px + 8, py + 2, 12, 4);
      // sword
      const [dx, dy] = w.facing === ACT_N ? [0, -1] : w.facing === ACT_E ? [1, 0] : w.facing === ACT_S ? [0, 1] : [-1, 0];
      const swing = w.swing > 0 ? 6 : 0;
      ctx.fillStyle = "#e8f0ff";
      ctx.fillRect(px + TILE / 2 + dx * (8 + swing) - 2, py + TILE / 2 + dy * (8 + swing) - 2, 5, 5);
      ctx.fillStyle = "#8b5a2b";
      ctx.fillRect(px + TILE / 2 + dx * 4 - 1, py + TILE / 2 + dy * 4 - 1, 3, 3);
    }
  }

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 3, 3);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

// silence unused import warning helper
void canWalk;
