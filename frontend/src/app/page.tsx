"use client";

import { GameCanvas } from "@/components/GameCanvas";
import {
  CONTRACT_ID,
  RunResult,
  ScoreBoard,
  checkpointOnChain,
  escucharFase,
  leerGlobalBest,
  leerRun,
  leerScore,
  startRunOnChain,
  submitRunOnChain,
  urlContrato,
  urlFriendbot,
  urlTx,
} from "@/lib/chain";
import { MAX_ACTIONS, WorldState, scoreOf } from "@/lib/sim";
import { sfx, unlockAudio } from "@/lib/sound";
import { connectWallet, disconnectWallet } from "@/lib/wallet";
import { useCallback, useEffect, useState } from "react";

type Phase = "lobby" | "playing" | "ended" | "submitting" | "result";

function corta(a: string) {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export default function Home() {
  const [address, setAddress] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("lobby");
  const [seed, setSeed] = useState<bigint | null>(null);
  const [world, setWorld] = useState<WorldState | null>(null);
  const [actions, setActions] = useState<number[]>([]);
  const [score, setScore] = useState<ScoreBoard>({ best_score: 0, clears: 0, best_gems: 0, last_clear_ledger: 0 });
  const [globalBest, setGlobalBest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fase, setFase] = useState("");
  const [error, setError] = useState("");
  const [lastHash, setLastHash] = useState("");
  const [result, setResult] = useState<RunResult | null>(null);

  const refresh = useCallback(async (quien: string) => {
    const [s, g] = await Promise.all([leerScore(quien), leerGlobalBest(quien)]);
    setScore(s);
    setGlobalBest(g);
  }, []);

  useEffect(() => {
    escucharFase(setFase);
    return () => escucharFase(null);
  }, []);

  async function onConnect() {
    setError("");
    try {
      unlockAudio();
      const a = await connectWallet();
      setAddress(a);
      setBusy(true);
      await refresh(a);
      const run = await leerRun(a);
      if (run?.status === "Active") {
        setSeed(BigInt(run.seed));
        setPhase("playing");
        setActions([]);
        setWorld(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo conectar.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  async function onStart() {
    if (!address) return;
    setError("");
    setBusy(true);
    setResult(null);
    try {
      unlockAudio();
      sfx.start();
      const { hash, run } = await startRunOnChain(address);
      setLastHash(hash);
      setSeed(BigInt(run.seed));
      setActions([]);
      setWorld(null);
      setPhase("playing");
      await refresh(address);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo iniciar.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  async function onCheckpoint() {
    if (!address) return;
    setBusy(true);
    setError("");
    try {
      const { hash } = await checkpointOnChain(address);
      setLastHash(hash);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkpoint falló.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  function onEnd(a: number[], w: WorldState) {
    setActions(a);
    setWorld(w);
    setPhase("ended");
  }

  async function onSubmit() {
    if (!address || actions.length === 0) return;
    setBusy(true);
    setPhase("submitting");
    setError("");
    try {
      const { hash, result: r } = await submitRunOnChain(address, actions);
      setLastHash(hash);
      setResult(r);
      setPhase("result");
      await refresh(address);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar.");
      setPhase("ended");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  const objective = !world
    ? "Encontrá la llave dorada"
    : !world.hasKey
      ? "Encontrá la llave dorada"
      : world.bossHp > 0
        ? "Abrí la puerta y derrotá al boss"
        : "¡Rescatá a la Princesa Zelda!";

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="pixel-title text-sm sm:text-base" onClick={() => setPhase("lobby")}>
          LOST WOODS ADVENTURE
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {address ? (
            <>
              <span className="hud-chip text-sm">{corta(address)}</span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() =>
                  disconnectWallet().then(() => {
                    setAddress(null);
                    setPhase("lobby");
                    setSeed(null);
                  })
                }
              >
                Salir
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-gold" onClick={onConnect} disabled={busy}>
              Conectar wallet
            </button>
          )}
        </div>
      </header>

      {phase === "lobby" && (
        <section className="card mb-5 text-center">
          <div className="bob mx-auto mb-2 text-5xl" aria-hidden>
            🗡️
          </div>
          <h1 className="pixel-title mb-3 text-xl sm:text-3xl">LOST WOODS ADVENTURE</h1>
          <p className="mx-auto mb-4 max-w-2xl text-lg text-[var(--dim)]">
            Explorá el bosque, juntá rupees, conseguí la llave, derrotá al boss del santuario y rescatá a la Princesa
            Zelda. Jugás en tiempo real; la wallet solo firma al empezar y al terminar (el contrato rejuega tu aventura).
          </p>
          <div className="mb-4 flex flex-wrap justify-center gap-3">
            <div className="hud-chip">
              <small>MEJOR</small>
              <strong>{score.best_score}</strong>
            </div>
            <div className="hud-chip">
              <small>CLEARS</small>
              <strong>{score.clears}</strong>
            </div>
            <div className="hud-chip">
              <small>GLOBAL</small>
              <strong>{globalBest}</strong>
            </div>
          </div>
          {address ? (
            <button type="button" className="btn" onClick={onStart} disabled={busy}>
              {busy ? (
                <span className="inline-flex items-center gap-2">
                  <span className="spinner" /> Entrando…
                </span>
              ) : (
                "Empezar aventura"
              )}
            </button>
          ) : (
            <button type="button" className="btn btn-gold" onClick={onConnect} disabled={busy}>
              Conectar para jugar
            </button>
          )}
          {address && (
            <p className="mt-3">
              <a href={urlFriendbot(address)} target="_blank" rel="noreferrer">
                Friendbot
              </a>
            </p>
          )}
          {error && <p className="mt-3 border-2 border-[var(--red)] bg-[#ffe0e0] px-3 py-2 text-[var(--red)]">{error}</p>}
          {fase && <p className="mt-2 text-[var(--gold)]">{fase}</p>}
        </section>
      )}

      {(phase === "playing" || phase === "ended" || phase === "submitting") && seed != null && (
        <section className="mb-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="hud-chip heart">
              <small>HEARTS</small>
              <strong>{"♥".repeat(world?.hearts ?? 6)}</strong>
            </div>
            <div className="hud-chip">
              <small>RUPEES</small>
              <strong className="text-[#0b8f7a]">{world?.gems ?? 0}</strong>
            </div>
            <div className="hud-chip">
              <small>KEY</small>
              <strong>{world?.hasKey ? "✔" : "—"}</strong>
            </div>
            <div className="hud-chip">
              <small>BOSS</small>
              <strong>{world?.bossHp ?? 3}</strong>
            </div>
            <div className="hud-chip">
              <small>ACTIONS</small>
              <strong>
                {actions.length}/{MAX_ACTIONS}
              </strong>
            </div>
            {phase === "playing" && (
              <button type="button" className="btn btn-ghost ml-auto" onClick={onCheckpoint} disabled={busy}>
                Checkpoint TTL
              </button>
            )}
          </div>
          <p className="mb-2 text-center font-[family-name:var(--font-pixel)] text-[0.55rem] text-[#0b6e4f]">
            OBJETIVO: {objective}
          </p>

          <GameCanvas
            seed={seed}
            playing={phase === "playing"}
            onUpdate={(a, w) => {
              setActions(a);
              setWorld(w);
            }}
            onEnd={onEnd}
          />

          <p className="mt-2 text-center text-base text-[var(--dim)]">
            Mover: WASD / flechas · Atacar: Espacio / J / Z · Móvil: D-pad
          </p>

          {phase === "ended" && world && (
            <div className="card mt-4 text-center">
              <h2 className="pixel-title mb-2 text-sm">{world.won ? "¡Zelda está a salvo!" : "Game Over"}</h2>
              <p className="mb-3 text-[var(--dim)]">
                Score local {scoreOf(world.gems, world.hearts, actions.length, world.bossHp === 0, world.won)} · Acciones{" "}
                {actions.length}
              </p>
              <button type="button" className="btn btn-gold" onClick={onSubmit} disabled={busy || !actions.length}>
                Terminar y cobrar (on-chain)
              </button>
            </div>
          )}
          {phase === "submitting" && (
            <p className="mt-3 flex items-center justify-center gap-2 text-[var(--gold)]">
              <span className="spinner" /> {fase || "El contrato rejuega tu aventura…"}
            </p>
          )}
          {error && <p className="mt-3 border-2 border-[var(--red)] bg-[#ffe0e0] px-3 py-2 text-[var(--red)]">{error}</p>}
        </section>
      )}

      {phase === "result" && result && (
        <section className="card mb-5 text-center">
          <h2 className="pixel-title mb-3 text-base">{result.rescued ? "RESCUE CLEAR" : "LOST"}</h2>
          <div className="mb-4 flex flex-wrap justify-center gap-3">
            <div className="hud-chip">
              <small>SCORE</small>
              <strong>{result.score}</strong>
            </div>
            <div className="hud-chip">
              <small>RUPEES</small>
              <strong>{result.gems}</strong>
            </div>
            <div className="hud-chip">
              <small>BOSS</small>
              <strong>{result.boss_down ? "DOWN" : "—"}</strong>
            </div>
            <div className="hud-chip">
              <small>ZELDA</small>
              <strong>{result.rescued ? "OK" : "—"}</strong>
            </div>
          </div>
          {lastHash && (
            <p className="mb-3">
              <a href={urlTx(lastHash)} target="_blank" rel="noreferrer">
                Ver transacción
              </a>
            </p>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setPhase("lobby");
              setSeed(null);
              setResult(null);
            }}
          >
            Volver al lobby
          </button>
        </section>
      )}

      <section className="card mb-5 space-y-2 text-base text-[var(--dim)]">
        <h2 className="pixel-title text-xs">ON-CHAIN</h2>
        <p>
          <strong>start_run</strong> fija el seed (enemigos, loot, boss) con TTL corto. Jugás sin firmar cada paso.{" "}
          <strong>submit_run</strong> envía el log de acciones; el contrato lo rejuega y decide win/score. Checkpoint
          extiende el TTL. Clears/high scores usan TTL largo.
        </p>
      </section>

      <footer className="mb-6 text-center text-sm text-[var(--dim)]">
        <p>
          Contrato{" "}
          <a className="break-all" href={urlContrato} target="_blank" rel="noreferrer">
            {CONTRACT_ID}
          </a>
        </p>
        <p>Stellar Testnet · Pura Vida Arcade · pixel art & chiptune propios</p>
      </footer>
    </main>
  );
}
