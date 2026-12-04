import {
  Account,
  BASE_FEE,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { MENSAJE_RED, signTx } from "./wallet";

export const CONTRACT_ID =
  process.env.NEXT_PUBLIC_CONTRACT_ID || "CBXKTPFPIAJKR6IVGTERNDU6BAAB7TJZQIQKZ647AP4RPMYJSKGKBIZG";
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const urlFriendbot = (a: string) => `https://friendbot.stellar.org/?addr=${a}`;
export const urlTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const urlContrato = `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`;

export type PathName = "Left" | "Center" | "Right";
export type RunStatus = "Walking" | "Cleared" | "Lost" | "Banked";

export type Run = {
  player: string;
  seed: string;
  step: number;
  streak: number;
  hearts: number;
  lantern: number;
  chamber: number;
  omen: number;
  gems: number;
  status: RunStatus;
  started_ledger: number;
};

export type ScoreBoard = {
  best_streak: number;
  clears: number;
  best_gems: number;
  banks: number;
  last_clear_ledger: number;
};

export const PATH_VALUE: Record<PathName, number> = { Left: 0, Center: 1, Right: 2 };

export const CHAMBERS = ["Arboleda Exterior", "Hondonada de Niebla", "Santuario Ámbar", "Puerta del Guardián"];

export const OMEN_TEXT: Record<number, string> = {
  0: "El bosque guarda silencio.",
  1: "Un pájaro de musgo canta hacia el oeste.",
  2: "El musgo brilla en el sendero del frente.",
  3: "El viento trae resinácea desde el este.",
};

let alCambiarFase: ((fase: string) => void) | null = null;
export function escucharFase(fn: ((fase: string) => void) | null) {
  alCambiarFase = fn;
}
const fase = (t: string) => alCambiarFase?.(t);

const server = new rpc.Server(RPC_URL);
const contrato = () => new Contract(CONTRACT_ID);

const ERRORES: Record<number, string> = {
  1: "Ya tienes una caminata activa en el bosque.",
  2: "No hay corrida activa — la niebla se llevó el rastro (TTL expirado) o aún no empezaste.",
  3: "Esta corrida ya terminó. Empieza otra.",
  4: "Camino inválido (usa 0, 1 o 2).",
  5: "El farol espiritual se apagó. Te perdiste en la niebla.",
  6: "No hay nada que guardar aún — da al menos un paso correcto.",
};

function textoDe(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const o = err as { message?: unknown; error?: unknown };
    if (typeof o.message === "string") return o.message;
    if (o.error) return textoDe(o.error);
    try {
      return JSON.stringify(err);
    } catch {
      return "";
    }
  }
  return String(err);
}

function traducir(err: unknown): Error {
  const texto = textoDe(err);
  if (/InvalidAction|WasmVm/i.test(texto)) {
    return new Error("La red rechazó la acción (encoding). Recarga e intenta de nuevo.");
  }
  if (/main ?net|test ?net|network passphrase|wrong network/i.test(texto)) return new Error(MENSAJE_RED);
  const m = texto.match(/Error\(Contract, #(\d+)\)/);
  if (m && ERRORES[Number(m[1])]) return new Error(ERRORES[Number(m[1])]);
  if (/account not found|Account not found|status 404/i.test(texto)) {
    return new Error("Tu cuenta no existe en Testnet. Fóndala con Friendbot y vuelve a intentar.");
  }
  if (/User declined|rejected|denied|closed|cancel/i.test(texto)) return new Error("Cancelaste la firma en la wallet.");
  if (!texto || texto === "{}") return new Error("La wallet no pudo firmar. Revisa que esté en Testnet.");
  return new Error(texto.length > 180 ? `${texto.slice(0, 180)}…` : texto);
}

const addr = (a: string) => nativeToScVal(a, { type: "address" });

/** Path must be ScU32 — integer enum / plain u32. Never send a symbol vec. */
function pathVal(path: PathName) {
  return nativeToScVal(PATH_VALUE[path], { type: "u32" });
}

function statusOf(raw: unknown): RunStatus {
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0] as RunStatus;
  if (typeof raw === "string") return raw as RunStatus;
  return "Walking";
}

function mapRun(raw: Record<string, unknown>): Run {
  return {
    player: String(raw.player),
    seed: String(raw.seed),
    step: Number(raw.step),
    streak: Number(raw.streak),
    hearts: Number(raw.hearts),
    lantern: Number(raw.lantern),
    chamber: Number(raw.chamber),
    omen: Number(raw.omen),
    gems: Number(raw.gems),
    status: statusOf(raw.status),
    started_ledger: Number(raw.started_ledger),
  };
}

async function simular(op: xdr.Operation, fuente: string) {
  const tx = new TransactionBuilder(new Account(fuente, "0"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  if (!("result" in sim) || !sim.result) throw new Error("Sin resultado de la simulación.");
  return scValToNative(sim.result.retval);
}

async function enviar(metodo: string, args: xdr.ScVal[], quien: string) {
  try {
    fase("Preparando la transacción…");
    const cuenta = await server.getAccount(quien);
    const tx = new TransactionBuilder(cuenta, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(contrato().call(metodo, ...args))
      .setTimeout(60)
      .build();
    const lista = await server.prepareTransaction(tx);
    fase("Confirma la firma en tu wallet…");
    const firmada = TransactionBuilder.fromXDR(await signTx(lista.toXDR(), quien), Networks.TESTNET);
    fase("Enviando a Testnet…");
    const envio = await server.sendTransaction(firmada);
    if (envio.status === "ERROR") throw new Error("La red rechazó la transacción.");

    fase("Esperando confirmación…");
    for (let i = 0; i < 30; i++) {
      const r = await server.getTransaction(envio.hash);
      if (r.status === "SUCCESS") {
        return { hash: envio.hash, valor: r.returnValue ? scValToNative(r.returnValue) : undefined };
      }
      if (r.status === "FAILED") throw new Error("La transacción falló en la red.");
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    throw new Error("La red tardó demasiado en confirmar.");
  } catch (err) {
    throw traducir(err);
  }
}

export async function startRunOnChain(quien: string) {
  const r = await enviar("start_run", [addr(quien)], quien);
  return { hash: r.hash, run: mapRun(r.valor as Record<string, unknown>) };
}

export async function choosePathOnChain(quien: string, path: PathName) {
  const r = await enviar("choose_path", [addr(quien), pathVal(path)], quien);
  return { hash: r.hash, run: mapRun(r.valor as Record<string, unknown>) };
}

export async function bankRunOnChain(quien: string) {
  const r = await enviar("bank_run", [addr(quien)], quien);
  return { hash: r.hash, run: mapRun(r.valor as Record<string, unknown>) };
}

export async function leerRun(quien: string): Promise<Run | null> {
  try {
    const raw = (await simular(contrato().call("get_run", addr(quien)), quien)) as Record<string, unknown>;
    return mapRun(raw);
  } catch {
    return null;
  }
}

export async function leerScore(quien: string): Promise<ScoreBoard> {
  try {
    const raw = (await simular(contrato().call("get_score", addr(quien)), quien)) as Record<string, unknown>;
    return {
      best_streak: Number(raw.best_streak),
      clears: Number(raw.clears),
      best_gems: Number(raw.best_gems ?? 0),
      banks: Number(raw.banks ?? 0),
      last_clear_ledger: Number(raw.last_clear_ledger),
    };
  } catch {
    return { best_streak: 0, clears: 0, best_gems: 0, banks: 0, last_clear_ledger: 0 };
  }
}

export async function leerGlobalBest(quien: string): Promise<number> {
  try {
    return Number(await simular(contrato().call("global_best"), quien));
  } catch {
    return 0;
  }
}

export async function leerStepsToClear(quien: string): Promise<number> {
  try {
    return Number(await simular(contrato().call("steps_to_clear"), quien));
  } catch {
    return 5;
  }
}
