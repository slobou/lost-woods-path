"use client";

import {
  GEMS_TO_CLEAR,
  MAP_H,
  MAP_W,
  MAX_STEPS,
  SimState,
  allGems,
  allTraps,
  exitPos,
  initialState,
  isWall,
  step,
} from "@/lib/sim";
import { sfx, unlockAudio } from "@/lib/sound";
import { useEffect, useRef } from "react";

type Props = {
  seed: bigint;
  playing: boolean;
  onMoves: (moves: number[], state: SimState) => void;
  onEnd: (moves: number[], state: SimState) => void;
};

type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };

const TILE = 28;
const PAD = 8;

export function GameCanvas({ seed, playing, onMoves, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<SimState>(initialState());
  const movesRef = useRef<number[]>([]);
  const keysRef = useRef<Set<string>>(new Set());
  const cooldownRef = useRef(0);
  const shakeRef = useRef(0);
  const particlesRef = useRef<Particle[]>([]);
  const animRef = useRef(0);
  const endedRef = useRef(false);
  const bobRef = useRef(0);
  const onMovesRef = useRef(onMoves);
  const onEndRef = useRef(onEnd);
  onMovesRef.current = onMoves;
  onEndRef.current = onEnd;

  useEffect(() => {
    stateRef.current = initialState();
    movesRef.current = [];
    endedRef.current = false;
    particlesRef.current = [];
    shakeRef.current = 0;
  }, [seed, playing]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "w", "a", "s", "d", "W", "A", "S", "D"].includes(e.key)) {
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
    const traps = allTraps(seed);
    const [ex, ey] = exitPos(seed);
    let last = performance.now();

    const tryMove = (dir: number) => {
      if (!playing || endedRef.current) return;
      if (cooldownRef.current > 0) return;
      const before = stateRef.current;
      const next = step(seed, before, dir);
      if (next.steps === before.steps && next.x === before.x && next.y === before.y) return;
      movesRef.current = [...movesRef.current, dir];
      stateRef.current = next;
      cooldownRef.current = 0.12;
      sfx.step();

      if (next.gems > before.gems) {
        sfx.gem();
        burst(next.x, next.y, "#f4c83a");
      }
      if (next.hearts < before.hearts) {
        sfx.hit();
        shakeRef.current = 8;
        burst(next.x, next.y, "#d8382c");
      }

      onMovesRef.current(movesRef.current, next);

      if (next.won || next.lost) {
        endedRef.current = true;
        if (next.won) {
          sfx.win();
          burst(next.x, next.y, "#9ef08a");
        } else sfx.lose();
        onEndRef.current(movesRef.current, next);
      }
    };

    const burst = (tx: number, ty: number, color: string) => {
      const cx = PAD + tx * TILE + TILE / 2;
      const cy = PAD + ty * TILE + TILE / 2;
      for (let i = 0; i < 10; i++) {
        particlesRef.current.push({
          x: cx,
          y: cy,
          vx: (Math.random() - 0.5) * 80,
          vy: (Math.random() - 0.5) * 80,
          life: 0.4 + Math.random() * 0.3,
          color,
        });
      }
    };

    const dirFromKeys = (): number | null => {
      const k = keysRef.current;
      if (k.has("ArrowUp") || k.has("w") || k.has("W")) return 0;
      if (k.has("ArrowRight") || k.has("d") || k.has("D")) return 1;
      if (k.has("ArrowDown") || k.has("s") || k.has("S")) return 2;
      if (k.has("ArrowLeft") || k.has("a") || k.has("A")) return 3;
      return null;
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      bobRef.current += dt;
      if (cooldownRef.current > 0) cooldownRef.current -= dt;
      if (shakeRef.current > 0) shakeRef.current = Math.max(0, shakeRef.current - dt * 20);

      const d = dirFromKeys();
      if (d != null) tryMove(d);

      // particles
      particlesRef.current = particlesRef.current
        .map((p) => ({ ...p, x: p.x + p.vx * dt, y: p.y + p.vy * dt, life: p.life - dt, vy: p.vy + 40 * dt }))
        .filter((p) => p.life > 0);

      draw(ctx, seed, stateRef.current, gems, traps, ex, ey, shakeRef.current, particlesRef.current, bobRef.current, playing);
      animRef.current = requestAnimationFrame(frame);
    };
    animRef.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(animRef.current);
  }, [seed, playing]);

  const onTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!playing || endedRef.current) return;
    unlockAudio();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const st = stateRef.current;
    const cx = PAD + st.x * TILE + TILE / 2;
    const cy = PAD + st.y * TILE + TILE / 2;
    const dx = px - cx;
    const dy = py - cy;
    if (Math.abs(dx) > Math.abs(dy)) {
      // move E/W via key simulation
      keysRef.current.add(dx > 0 ? "ArrowRight" : "ArrowLeft");
      setTimeout(() => {
        keysRef.current.delete("ArrowRight");
        keysRef.current.delete("ArrowLeft");
      }, 80);
    } else {
      keysRef.current.add(dy > 0 ? "ArrowDown" : "ArrowUp");
      setTimeout(() => {
        keysRef.current.delete("ArrowDown");
        keysRef.current.delete("ArrowUp");
      }, 80);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      width={PAD * 2 + MAP_W * TILE}
      height={PAD * 2 + MAP_H * TILE}
      className="pixel mx-auto block w-full max-w-full touch-none rounded-sm border-4 border-[#2f5a36] bg-[#0b1a0e] shadow-[6px_6px_0_#000a]"
      onPointerDown={onTap}
    />
  );
}

function draw(
  ctx: CanvasRenderingContext2D,
  seed: bigint,
  st: SimState,
  gems: [number, number][],
  traps: [number, number][],
  ex: number,
  ey: number,
  shake: number,
  particles: Particle[],
  bob: number,
  playing: boolean,
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#07140c";
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }

  // fog ambient
  ctx.fillStyle = "#0e2418";
  ctx.fillRect(PAD, PAD, MAP_W * TILE, MAP_H * TILE);

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const px = PAD + x * TILE;
      const py = PAD + y * TILE;
      if (isWall(seed, x, y)) {
        ctx.fillStyle = "#1a3a24";
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = "#0a1c12";
        ctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 10);
        ctx.fillStyle = "#2a4a34";
        ctx.fillRect(px + 6, py + 8, 6, 6);
      } else {
        const checker = (x + y) % 2 === 0;
        ctx.fillStyle = checker ? "#143222" : "#122c1e";
        ctx.fillRect(px, py, TILE, TILE);
      }
    }
  }

  // traps (keese nests / thorns)
  for (const [tx, ty] of traps) {
    const px = PAD + tx * TILE;
    const py = PAD + ty * TILE;
    ctx.fillStyle = "#4a1a22";
    ctx.fillRect(px + 6, py + 10, TILE - 12, TILE - 14);
    ctx.fillStyle = "#d8382c";
    ctx.fillRect(px + 10, py + 6, 4, 4);
    ctx.fillRect(px + 16, py + 8, 4, 4);
  }

  // gems / spirit shards
  for (let i = 0; i < gems.length; i++) {
    if (st.collected & (1 << i)) continue;
    const [gx, gy] = gems[i];
    const px = PAD + gx * TILE + TILE / 2;
    const py = PAD + gy * TILE + TILE / 2 + Math.sin(bob * 4 + i) * 2;
    ctx.fillStyle = "#f4c83a";
    ctx.beginPath();
    ctx.moveTo(px, py - 7);
    ctx.lineTo(px + 6, py);
    ctx.lineTo(px, py + 7);
    ctx.lineTo(px - 6, py);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff3a0";
    ctx.fillRect(px - 2, py - 3, 3, 3);
  }

  // exit / fairy fountain
  {
    const px = PAD + ex * TILE;
    const py = PAD + ey * TILE;
    ctx.fillStyle = st.gems >= GEMS_TO_CLEAR ? "#3d8f9a" : "#2a4050";
    ctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 8);
    ctx.fillStyle = "#9ef0e8";
    ctx.fillRect(px + 10, py + 8, 8, 8);
    ctx.fillStyle = "#f4c83a";
    ctx.fillRect(px + 12, py + 4, 4, 4);
  }

  // player (Link-ish green tunic — original pixel drawing)
  {
    const px = PAD + st.x * TILE;
    const py = PAD + st.y * TILE + (playing ? Math.sin(bob * 8) * 1.5 : 0);
    ctx.fillStyle = "#2f8a36";
    ctx.fillRect(px + 8, py + 10, 12, 12);
    ctx.fillStyle = "#f2d2a0";
    ctx.fillRect(px + 9, py + 4, 10, 8);
    ctx.fillStyle = "#c98f1a";
    ctx.fillRect(px + 8, py + 2, 12, 4); // hat
    ctx.fillStyle = "#f4c83a";
    ctx.fillRect(px + 20, py + 12, 4, 10); // lantern
    ctx.fillStyle = "#fff3a0";
    ctx.fillRect(px + 21, py + 13, 2, 3);
  }

  // fog overlay near edges
  const fog = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w * 0.7);
  fog.addColorStop(0, "rgba(155,181,168,0)");
  fog.addColorStop(1, "rgba(10,30,20,0.45)");
  ctx.fillStyle = fog;
  ctx.fillRect(0, 0, w, h);

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 3, 3);
  }
  ctx.globalAlpha = 1;

  // step meter strip
  const remain = Math.max(0, MAX_STEPS - st.steps);
  ctx.fillStyle = "#0008";
  ctx.fillRect(PAD, h - 6, MAP_W * TILE, 4);
  ctx.fillStyle = remain < 20 ? "#d8382c" : "#f4c83a";
  ctx.fillRect(PAD, h - 6, (MAP_W * TILE * remain) / MAX_STEPS, 4);

  ctx.restore();
}
