"use client";

import { motion, AnimatePresence } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import {
  CONTRACT_ID,
  PathName,
  Run,
  ScoreBoard,
  choosePathOnChain,
  escucharFase,
  leerGlobalBest,
  leerPathsToClear,
  leerRun,
  leerScore,
  startRunOnChain,
  urlContrato,
  urlFriendbot,
  urlTx,
} from "@/lib/chain";
import { connectWallet, disconnectWallet } from "@/lib/wallet";

const PATHS: { id: PathName; label: string; es: string }[] = [
  { id: "Left", label: "WEST", es: "Izquierda" },
  { id: "Center", label: "AHEAD", es: "Centro" },
  { id: "Right", label: "EAST", es: "Derecha" },
];

function corta(a: string) {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export default function Home() {
  const [address, setAddress] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [score, setScore] = useState<ScoreBoard>({ best_streak: 0, clears: 0, last_clear_ledger: 0 });
  const [globalBest, setGlobalBest] = useState(0);
  const [need, setNeed] = useState(5);
  const [busy, setBusy] = useState(false);
  const [fase, setFase] = useState("");
  const [error, setError] = useState("");
  const [lastHash, setLastHash] = useState("");
  const [flash, setFlash] = useState<"ok" | "lost" | "clear" | "">("");

  const refresh = useCallback(async (quien: string) => {
    const [r, s, g, n] = await Promise.all([
      leerRun(quien),
      leerScore(quien),
      leerGlobalBest(quien),
      leerPathsToClear(quien),
    ]);
    setRun(r);
    setScore(s);
    setGlobalBest(g);
    setNeed(n);
  }, []);

  useEffect(() => {
    escucharFase(setFase);
    return () => escucharFase(null);
  }, []);

  async function onConnect() {
    setError("");
    try {
      const a = await connectWallet();
      setAddress(a);
      setBusy(true);
      await refresh(a);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo conectar la wallet.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  async function onDisconnect() {
    await disconnectWallet();
    setAddress(null);
    setRun(null);
  }

  async function onStart() {
    if (!address) return;
    setError("");
    setBusy(true);
    setFlash("");
    try {
      const { hash, run: r } = await startRunOnChain(address);
      setLastHash(hash);
      setRun(r);
      await refresh(address);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo iniciar.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  async function onPath(path: PathName) {
    if (!address) return;
    setError("");
    setBusy(true);
    setFlash("");
    try {
      const { hash, run: r } = await choosePathOnChain(address, path);
      setLastHash(hash);
      setRun(r);
      if (r.status === "Cleared") setFlash("clear");
      else if (r.status === "Lost") setFlash("lost");
      else setFlash("ok");
      await refresh(address);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo elegir el camino.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  const walking = run?.status === "Walking";
  const finished = run?.status === "Cleared" || run?.status === "Lost";

  return (
    <main className="woods-bg relative min-h-screen overflow-hidden">
      <div className="fog-layer" />
      <div className="fog-layer fog-layer-2" />
      <div className="scanlines" />

      {/* tree silhouettes */}
      <div className="tree-sil" style={{ left: "4%", bottom: 0, transform: "scale(1.4)" }} />
      <div className="tree-sil" style={{ left: "14%", bottom: 0, transform: "scale(0.9)", opacity: 0.6 }} />
      <div className="tree-sil" style={{ right: "8%", left: "auto", bottom: 0, transform: "scale(1.6)" }} />
      <div className="tree-sil" style={{ right: "22%", left: "auto", bottom: 0, transform: "scale(1.1)", opacity: 0.7 }} />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-8 sm:px-6">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="mb-2 text-xs tracking-widest text-[var(--muted)]">PURA VIDA ARCADE · TESTNET</p>
            <h1 className="pixel-title blink-lantern text-lg text-[var(--lantern-glow)] sm:text-xl">
              BOSQUE PERDIDO
            </h1>
            <p className="mt-2 max-w-md text-sm text-[var(--fog)]">
              Lost Woods Path — elige un sendero. Uno solo es correcto. La niebla borra tu rastro si te demoras
              (TTL).
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            {address ? (
              <>
                <span className="rounded border border-[#2a4535] bg-black/40 px-2 py-1 text-xs text-[var(--leaf-bright)]">
                  {corta(address)}
                </span>
                <button type="button" className="text-xs text-[var(--muted)] underline" onClick={onDisconnect}>
                  Desconectar
                </button>
              </>
            ) : (
              <button type="button" className="lantern-btn" onClick={onConnect} disabled={busy}>
                Conectar wallet
              </button>
            )}
          </div>
        </header>

        <section className="hud-panel mb-6 p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap gap-4 text-sm">
            <Stat label="Racha" value={run ? String(run.streak) : "—"} />
            <Stat label="Paso" value={run ? String(run.step + 1) : "—"} />
            <Stat label="Meta" value={`${need} aciertos`} />
            <Stat label="Mejor" value={String(score.best_streak)} />
            <Stat label="Clears" value={String(score.clears)} />
            <Stat label="Global" value={String(globalBest)} />
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={flash || run?.status || "idle"}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
              className="mb-6 min-h-[4.5rem]"
            >
              {!address && (
                <p className="text-[var(--fog)]">Conecta una wallet en Testnet para entrar al bosque.</p>
              )}
              {address && !run && (
                <p className="text-[var(--fog)]">
                  El bosque está quieto. Enciende el farol e inicia una caminata — cinco caminos correctos te
                  sacan.
                </p>
              )}
              {walking && (
                <p className="pixel-title text-sm text-[var(--leaf-bright)]">
                  ¿Por dónde? La niebla se cierra detrás de ti…
                </p>
              )}
              {run?.status === "Lost" && (
                <p className="pixel-title text-sm text-[var(--danger)]">Te perdiste. El rastro se enfría.</p>
              )}
              {run?.status === "Cleared" && (
                <p className="pixel-title text-sm text-[var(--lantern-glow)]">¡Saliste del bosque!</p>
              )}
              {fase && <p className="mt-2 text-xs text-[var(--lantern)]">{fase}</p>}
              {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
            </motion.div>
          </AnimatePresence>

          <div className="mb-6 grid grid-cols-3 gap-3">
            {PATHS.map((p, i) => (
              <motion.button
                key={p.id}
                type="button"
                className="path-btn"
                disabled={!walking || busy}
                onClick={() => onPath(p.id)}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 * i, duration: 0.4 }}
              >
                <span className="mb-1 block text-[0.55rem] text-[var(--muted)]">{p.label}</span>
                {p.es}
              </motion.button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {address && (!run || finished) && (
              <button type="button" className="lantern-btn" onClick={onStart} disabled={busy}>
                {finished ? "Nueva caminata" : "Entrar al bosque"}
              </button>
            )}
            {address && (
              <a
                className="text-xs text-[var(--muted)] underline"
                href={urlFriendbot(address)}
                target="_blank"
                rel="noreferrer"
              >
                Friendbot (fondos Testnet)
              </a>
            )}
            {lastHash && (
              <a className="text-xs text-[var(--leaf)] underline" href={urlTx(lastHash)} target="_blank" rel="noreferrer">
                Ver tx
              </a>
            )}
          </div>
        </section>

        <section className="hud-panel mb-6 space-y-3 p-5 text-sm text-[var(--fog)] sm:p-6">
          <h2 className="pixel-title text-xs text-[var(--lantern)]">CÓMO JUGAR</h2>
          <p>
            En cada paso eliges Izquierda, Centro o Derecha. El camino correcto se deriva on-chain del seed de tu
            corrida (secuencia del ledger + timestamp + PRNG de Soroban al iniciar). Un fallo termina la corrida;{" "}
            {need} aciertos seguidos limpian el bosque.
          </p>
          <p>
            <strong className="text-[var(--fog-bright)]">TTL:</strong> la corrida activa vive en storage temporal
            con vida corta. Cada acierto renueva ese TTL. Si dejas pasar demasiado tiempo, la entrada expira — te
            perdiste en la niebla. Los clears y high scores usan storage persistente con TTL largo.
          </p>
        </section>

        <footer className="mt-auto space-y-2 pb-4 text-xs text-[var(--muted)]">
          <p>
            Contrato:{" "}
            <a className="text-[var(--leaf)] underline break-all" href={urlContrato} target="_blank" rel="noreferrer">
              {CONTRACT_ID}
            </a>
          </p>
          <p>Stellar Testnet · sin fondos reales · Pura Vida Arcade</p>
        </footer>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[4.5rem]">
      <div className="text-[0.65rem] uppercase tracking-wider text-[var(--muted)]">{label}</div>
      <div className="font-[family-name:var(--font-pixel)] text-xs text-[var(--fog-bright)]">{value}</div>
    </div>
  );
}
