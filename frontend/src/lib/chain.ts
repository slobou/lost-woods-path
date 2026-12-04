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
  process.env.NEXT_PUBLIC_CONTRACT_ID || "CBSWGUKOYRU5V3VGLH5XPKQ67IBFXC643ZLOLKC7OD4T6ZKWVO3LUU5X";
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const urlFriendbot = (a: string) => `https://friendbot.stellar.org/?addr=${a}`;
export const urlTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const urlContrato = `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`;

export type RunStatus = "Active" | "Cleared" | "Lost";

export type Run = {
  player: string;
  seed: string;
  status: RunStatus;
  started_ledger: number;
};

export type RunResult = {
  won: boolean;
  score: number;
  gems: number;
  hearts: number;
  actions: number;
  boss_down: boolean;
  rescued: boolean;
  status: RunStatus;
};

export type ScoreBoard = {
  best_score: number;
  clears: number;
  best_gems: number;
  last_clear_ledger: number;
};

let alCambiarFase: ((fase: string) => void) | null = null;
export function escucharFase(fn: ((fase: string) => void) | null) {
  alCambiarFase = fn;
}
const fase = (t: string) => alCambiarFase?.(t);

const server = new rpc.Server(RPC_URL);
const contrato = () => new Contract(CONTRACT_ID);

const ERRORES: Record<number, string> = {
  1: "Ya tienes una aventura activa.",
  2: "No hay corrida — la niebla (TTL) se llevó el rastro o aún no empezaste.",
  3: "Esta aventura ya terminó.",
  4: "Acción inválida en el log.",
  5: "Demasiadas acciones (máx. 180).",
  6: "El log de acciones está vacío.",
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
  if (/InvalidAction|WasmVm/i.test(texto)) return new Error("La red rechazó la acción. Recarga e intenta de nuevo.");
  if (/main ?net|test ?net|network passphrase|wrong network/i.test(texto)) return new Error(MENSAJE_RED);
  const m = texto.match(/Error\(Contract, #(\d+)\)/);
  if (m && ERRORES[Number(m[1])]) return new Error(ERRORES[Number(m[1])]);
  if (/account not found|Account not found|status 404/i.test(texto)) {
    return new Error("Tu cuenta no existe en Testnet. Fóndala con Friendbot.");
  }
  if (/User declined|rejected|denied|closed|cancel/i.test(texto)) return new Error("Cancelaste la firma en la wallet.");
  if (!texto || texto === "{}") return new Error("La wallet no pudo firmar. Revisa que esté en Testnet.");
  return new Error(texto.length > 180 ? `${texto.slice(0, 180)}…` : texto);
}

const addr = (a: string) => nativeToScVal(a, { type: "address" });

function statusOf(raw: unknown): RunStatus {
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0] as RunStatus;
  if (typeof raw === "string") return raw as RunStatus;
  return "Active";
}

function mapRun(raw: Record<string, unknown>): Run {
  return {
    player: String(raw.player),
    seed: String(raw.seed),
    status: statusOf(raw.status),
    started_ledger: Number(raw.started_ledger),
  };
}

function mapResult(raw: Record<string, unknown>): RunResult {
  return {
    won: Boolean(raw.won),
    score: Number(raw.score),
    gems: Number(raw.gems),
    hearts: Number(raw.hearts),
    actions: Number(raw.actions),
    boss_down: Boolean(raw.boss_down),
    rescued: Boolean(raw.rescued),
    status: statusOf(raw.status),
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

export async function checkpointOnChain(quien: string) {
  const r = await enviar("checkpoint", [addr(quien)], quien);
  return { hash: r.hash, run: mapRun(r.valor as Record<string, unknown>) };
}

export async function submitRunOnChain(quien: string, actions: number[]) {
  const vec = xdr.ScVal.scvVec(actions.map((m) => nativeToScVal(m, { type: "u32" })));
  const r = await enviar("submit_run", [addr(quien), vec], quien);
  return { hash: r.hash, result: mapResult(r.valor as Record<string, unknown>) };
}

export async function leerRun(quien: string): Promise<Run | null> {
  try {
    return mapRun((await simular(contrato().call("get_run", addr(quien)), quien)) as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function leerScore(quien: string): Promise<ScoreBoard> {
  try {
    const raw = (await simular(contrato().call("get_score", addr(quien)), quien)) as Record<string, unknown>;
    return {
      best_score: Number(raw.best_score ?? 0),
      clears: Number(raw.clears),
      best_gems: Number(raw.best_gems ?? 0),
      last_clear_ledger: Number(raw.last_clear_ledger),
    };
  } catch {
    return { best_score: 0, clears: 0, best_gems: 0, last_clear_ledger: 0 };
  }
}

export async function leerGlobalBest(quien: string): Promise<number> {
  try {
    return Number(await simular(contrato().call("global_best"), quien));
  } catch {
    return 0;
  }
}
