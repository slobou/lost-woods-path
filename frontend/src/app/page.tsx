"use client";

import { ForestScene } from "@/components/ForestScene";
import {
  CHAMBERS,
  CONTRACT_ID,
  OMEN_TEXT,
  PathName,
  Run,
  ScoreBoard,
  bankRunOnChain,
  choosePathOnChain,
  escucharFase,
  leerGlobalBest,
  leerRun,
  leerScore,
  leerStepsToClear,
  startRunOnChain,
  urlContrato,
  urlFriendbot,
  urlTx,
} from "@/lib/chain";
import { connectWallet, disconnectWallet } from "@/lib/wallet";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";

const PATHS: { id: PathName; label: string; es: string; glyph: string }[] = [
  { id: "Left", label: "WEST", es: "Izquierda", glyph: "◀" },
  { id: "Center", label: "AHEAD", es: "Centro", glyph: "▲" },
  { id: "Right", label: "EAST", es: "Derecha", glyph: "▶" },
];

function corta(a: string) {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export default function Home() {
  const [address, setAddress] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [score, setScore] = useState<ScoreBoard>({
    best_streak: 0,
    clears: 0,
    best_gems: 0,
    banks: 0,
    last_clear_ledger: 0,
  });
  const [globalBest, setGlobalBest] = useState(0);
  const [need, setNeed] = useState(5);
  const [busy, setBusy] = useState(false);
  const [fase, setFase] = useState("");
  const [error, setError] = useState("");
  const [lastHash, setLastHash] = useState("");
  const [flash, setFlash] = useState("");

  const refresh = useCallback(async (quien: string) => {
    const [r, s, g, n] = await Promise.all([
      leerRun(quien),
      leerScore(quien),
      leerGlobalBest(quien),
      leerStepsToClear(quien),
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
      else if (r.hearts < (run?.hearts ?? 3) && r.streak === (run?.streak ?? 0)) setFlash("hurt");
      else setFlash("ok");
      await refresh(address);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo elegir el camino.");
      if (address) await refresh(address);
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  async function onBank() {
    if (!address) return;
    setError("");
    setBusy(true);
    try {
      const { hash, run: r } = await bankRunOnChain(address);
      setLastHash(hash);
      setRun(r);
      setFlash("bank");
      await refresh(address);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el progreso.");
    } finally {
      setBusy(false);
      setFase("");
    }
  }

  const walking = run?.status === "Walking";
  const finished = run != null && run.status !== "Walking";
  const chamberName = CHAMBERS[run?.chamber ?? 0] ?? CHAMBERS[0];

  return (
    <main className="woods-bg relative min-h-screen overflow-hidden">
      <div className="fog-layer" />
      <div className="fog-layer fog-layer-2" />
      <div className="scanlines" />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-7 sm:px-6">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="mb-2 text-[0.65rem] tracking-widest text-[var(--muted)]">
              PURA VIDA ARCADE · BOSQUE DEL VELO · TESTNET
            </p>
            <h1 className="pixel-title text-base text-[var(--lantern-glow)] sm:text-lg">LOST WOODS PATH</h1>
            <p className="mt-2 max-w-md text-sm text-[var(--fog)]">
              Cámaras sagradas, farol espiritual y augurios del bosque. Cinco aciertos abren la Puerta del Guardián;
              la niebla (TTL) borra tu rastro si te demoras.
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

        <ForestScene
          chamber={run?.chamber ?? 0}
          walking={!!walking}
          lantern={run?.lantern ?? 0}
          status={run?.status ?? ""}
        />

        <section className="hud-panel mb-5 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[0.65rem] uppercase tracking-wider text-[var(--muted)]">Cámara</div>
              <div className="pixel-title text-[0.7rem] text-[var(--rune)]">{chamberName}</div>
            </div>
            <div className="flex gap-3 text-sm">
              <span className="heart" title="Corazones">
                {"♥".repeat(run?.hearts ?? 0)}
                <span className="opacity-30">{"♥".repeat(Math.max(0, 3 - (run?.hearts ?? 0)))}</span>
              </span>
              <span className="gem" title="Fragmentos de lumen">
                ◆ {run?.gems ?? 0}
              </span>
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-1 flex justify-between text-[0.65rem] text-[var(--muted)]">
              <span>Farol espiritual</span>
              <span>
                {run?.lantern ?? 0}/8
              </span>
            </div>
            <div className="meter">
              <span style={{ width: `${((run?.lantern ?? 0) / 8) * 100}%` }} />
            </div>
          </div>

          <div className="mb-4 flex flex-wrap gap-4 text-sm">
            <Stat label="Racha" value={run ? String(run.streak) : "—"} />
            <Stat label="Meta" value={`${need}`} />
            <Stat label="Mejor" value={String(score.best_streak)} />
            <Stat label="Clears" value={String(score.clears)} />
            <Stat label="Banks" value={String(score.banks)} />
            <Stat label="Global" value={String(globalBest)} />
          </div>

          {walking && (
            <p className="omen-box mb-4 text-sm">{OMEN_TEXT[run?.omen ?? 0]}</p>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={flash || run?.status || "idle"}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mb-4 min-h-[3.2rem]"
            >
              {!address && <p className="text-[var(--fog)]">Conecta una wallet en Testnet para cruzar el velo.</p>}
              {address && !run && (
                <p className="text-[var(--fog)]">
                  Enciende el farol. Los augurios ayudan… a veces. Puedes <em>guardar</em> la racha o empujar hasta el
                  guardián.
                </p>
              )}
              {walking && (
                <p className="pixel-title text-[0.7rem] text-[var(--leaf-bright)]">Elige un sendero bajo la niebla…</p>
              )}
              {run?.status === "Lost" && (
                <p className="pixel-title text-[0.7rem] text-[var(--danger)]">Te perdiste. El farol se enfría.</p>
              )}
              {run?.status === "Cleared" && (
                <p className="pixel-title text-[0.7rem] text-[var(--lantern-glow)]">¡Pasaste la Puerta del Guardián!</p>
              )}
              {run?.status === "Banked" && (
                <p className="pixel-title text-[0.7rem] text-[var(--gem)]">Progreso guardado en el santuario.</p>
              )}
              {fase && <p className="mt-2 text-xs text-[var(--lantern)]">{fase}</p>}
              {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
            </motion.div>
          </AnimatePresence>

          <div className="mb-4 grid grid-cols-3 gap-3">
            {PATHS.map((p, i) => (
              <motion.button
                key={p.id}
                type="button"
                className="path-btn"
                disabled={!walking || busy}
                onClick={() => onPath(p.id)}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * i }}
              >
                <span className="mb-1 block text-base opacity-70">{p.glyph}</span>
                <span className="mb-1 block text-[0.5rem] text-[var(--muted)]">{p.label}</span>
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
            {walking && (
              <button type="button" className="lantern-btn ghost" onClick={onBank} disabled={busy}>
                Guardar racha
              </button>
            )}
            {address && (
              <a className="text-xs text-[var(--muted)] underline" href={urlFriendbot(address)} target="_blank" rel="noreferrer">
                Friendbot
              </a>
            )}
            {lastHash && (
              <a className="text-xs text-[var(--leaf)] underline" href={urlTx(lastHash)} target="_blank" rel="noreferrer">
                Ver tx
              </a>
            )}
          </div>
        </section>

        <section className="hud-panel mb-5 space-y-3 p-4 text-sm text-[var(--fog)] sm:p-5">
          <h2 className="pixel-title text-[0.65rem] text-[var(--lantern)]">REGLAS DEL VELO</h2>
          <p>
            Tres corazones. Cada intento quema farol; un acierto lo restaura. Los augurios (~2 de 3 correctos) susurran
            un rumbo — no confíes ciego. Cámaras: Arboleda → Hondonada → Santuario → Guardián. Puedes guardar la racha o
            arriesgarte a limpiar.
          </p>
          <p>
            <strong className="text-[var(--fog-bright)]">TTL:</strong> la caminata vive en storage temporal corto; cada
            acierto renueva la niebla. Scores y clears usan storage persistente con TTL largo y <code>extend_ttl</code>.
          </p>
        </section>

        <footer className="mt-auto space-y-2 pb-4 text-xs text-[var(--muted)]">
          <p>
            Contrato:{" "}
            <a className="break-all text-[var(--leaf)] underline" href={urlContrato} target="_blank" rel="noreferrer">
              {CONTRACT_ID}
            </a>
          </p>
          <p>Stellar Testnet · Pura Vida Arcade · lore y arte originales</p>
        </footer>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[4rem]">
      <div className="text-[0.65rem] uppercase tracking-wider text-[var(--muted)]">{label}</div>
      <div className="font-[family-name:var(--font-pixel)] text-xs text-[var(--fog-bright)]">{value}</div>
    </div>
  );
}
