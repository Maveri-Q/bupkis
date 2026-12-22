import {
  Account, BASE_FEE, Keypair, SorobanDataBuilder, StrKey, TransactionBuilder, rpc, scValToNative,
  type Transaction, type xdr,
} from "@stellar/stellar-sdk";
import { NETWORK } from "../network.ts";

export const server = new rpc.Server(NETWORK.rpc);

/** Signs a transaction for one address. The demo uses throwaway testnet keys. */
export interface Signer {
  publicKey: string;
  sign(tx: Transaction): Promise<Transaction>;
}

export function keySigner(kp: Keypair): Signer {
  return {
    publicKey: kp.publicKey(),
    async sign(tx) {
      tx.sign(kp);
      return tx;
    },
  };
}

/** A contract refusal, with the contract's error number when there is one. */
export class ContractRefusal extends Error {
  readonly code: number | null;
  constructor(message: string, code: number | null) {
    super(message);
    this.code = code;
  }
}

export class FeeTooHigh extends Error {}

export class NoTestMoney extends Error {
  constructor() {
    super("This account has no test money yet.");
  }
}

const UINT32_MAX = 4294967295n;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Testnet RPC sometimes answers "preflight queue full; retry later" when it is busy. */
export function isBusy(e: unknown): boolean {
  const err = e as { code?: number; message?: string } | null;
  return err?.code === -32004 ||
    /queue full|retry later|\b503\b|\b429\b|fetch failed|network ?error|failed to fetch/i.test(String(err?.message ?? e));
}

/** Runs a network call, waiting and trying again while testnet says it is busy. */
export async function patiently<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !isBusy(e)) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

export function contractErrorCode(error: string): number | null {
  const m = /Error\(Contract, #(\d+)\)/.exec(error);
  return m ? Number(m[1]) : null;
}

/** Loads an account, retrying briefly because the RPC can lag a few ledgers behind. */
export async function loadAccount(publicKey: string, tries = 6): Promise<Account> {
  for (let i = 0; ; i++) {
    try {
      return await patiently(() => server.getAccount(publicKey));
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1500);
    }
  }
}

/** The time contracts see: when testnet last closed a ledger. A device's own clock can be wrong. */
export async function networkTime(): Promise<number> {
  const latest = await patiently(() => server.getLatestLedger()) as { closeTime?: string | number };
  const at = Number(latest.closeTime);
  if (!Number.isFinite(at) || at <= 0) throw new Error("Testnet did not say what time it is. Try again.");
  return at;
}

/** False only when testnet clearly says the account is not there. */
export async function accountExists(publicKey: string): Promise<boolean> {
  try {
    await loadAccount(publicKey, 2);
    return true;
  } catch (e) {
    if (/not found/i.test(String((e as Error)?.message ?? e))) return false;
    throw e;
  }
}

export async function fundWithFriendbot(publicKey: string): Promise<void> {
  let last = "";
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${NETWORK.friendbot}/?addr=${encodeURIComponent(publicKey)}`);
      if (r.ok) {
        await loadAccount(publicKey);
        return;
      }
      last = `Friendbot answered ${r.status}`;
    } catch (e) {
      last = String(e);
    }
    await sleep(2000);
  }
  throw new Error(`Friendbot could not send test XLM (${last}).`);
}

/** How long a transaction stays valid after it is prepared. */
const SIGN_SECS = 300;

async function draft(source: string, op: xdr.Operation): Promise<Transaction> {
  const [acc, now] = await Promise.all([loadAccount(source), networkTime()]);
  return new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(op)
    .setTimebounds(0, now + SIGN_SECS)
    .build();
}

/** Reads need no account: this all-zero address belongs to nobody and signs nothing. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

/** Runs a call without submitting it, so it needs no account and costs nothing. */
export async function read<T = unknown>(op: xdr.Operation): Promise<T> {
  const tx = new TransactionBuilder(new Account(NOBODY, "0"), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const sim = await patiently(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractRefusal(sim.error, contractErrorCode(sim.error));
  }
  return (sim.result?.retval ? scValToNative(sim.result.retval) : undefined) as T;
}

export interface Sent<T = unknown> {
  hash: string;
  fee: bigint;
  value: T;
  raw: xdr.ScVal | undefined;
}

/** Simulates, signs, submits and waits for one operation. */
export async function send<T = unknown>(signer: Signer, op: xdr.Operation): Promise<Sent<T>> {
  if (!(await accountExists(signer.publicKey))) throw new NoTestMoney();
  const tx = await draft(signer.publicKey, op);
  const sim = await patiently(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractRefusal(sim.error, contractErrorCode(sim.error));
  }
  if (BigInt(sim.minResourceFee) + 10_000n > UINT32_MAX) {
    throw new FeeTooHigh("Testnet asked for a fee larger than one transaction can carry.");
  }
  const signed = await signer.sign(rpc.assembleTransaction(tx, sim).build());
  const sent = await patiently(() => server.sendTransaction(signed));
  if (sent.status === "ERROR") throw new Error("The network refused the transaction.");
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
  if (done.status === "NOT_FOUND") {
    throw new Error("Testnet has not confirmed this yet. It may still go through, so reload before trying again.");
  }
  if (done.status !== "SUCCESS") throw new Error(`The transaction ${sent.hash} did not succeed.`);
  return {
    hash: sent.hash,
    fee: BigInt(done.resultXdr.feeCharged),
    value: (done.returnValue ? scValToNative(done.returnValue) : undefined) as T,
    raw: done.returnValue,
  };
}

/**
 * Sends a call the network is expected to refuse, so the refusal is on public record.
 *
 * A dry run gives no storage list for a call that fails, so the list is gathered from `reads`:
 * calls that touch the same records. Returns null if it could not be recorded, which says
 * nothing about the refusal itself.
 */
export async function recordRefusal(signer: Signer, op: xdr.Operation, reads: xdr.Operation[]) {
  const keys = new Map<string, xdr.LedgerKey>();
  for (const r of reads) {
    const tx = new TransactionBuilder(new Account(NOBODY, "0"), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(r).setTimeout(60).build();
    const sim = await patiently(() => server.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim)) continue; // for example, a cancelled plan has no visit to read
    const { readOnly, readWrite } = sim.transactionData.build().resources.footprint;
    for (const k of [...readOnly, ...readWrite]) keys.set(k.toXdr("base64"), k);
  }
  const now = await networkTime();
  const data = new SorobanDataBuilder()
    .setReadOnly([...keys.values()])
    .setResources(REFUSAL.instructions, REFUSAL.readBytes, 0)
    .setResourceFee(REFUSAL.fee)
    .build();
  const tx = new TransactionBuilder(await loadAccount(signer.publicKey), { fee: String(REFUSAL.fee + 1000), networkPassphrase: NETWORK.passphrase })
    .addOperation(op).setTimebounds(0, now + SIGN_SECS).setSorobanData(data).build();
  const signed = await signer.sign(tx);
  const sent = await patiently(() => server.sendTransaction(signed));
  if (sent.status === "ERROR") return null;
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
  return done.status === "NOT_FOUND" ? null : { hash: sent.hash, refused: done.status === "FAILED" };
}
/** Comfortably more than one `bill` uses, so a refusal is never just a shortage of resources. */
const REFUSAL = { instructions: 20_000_000, readBytes: 100_000, fee: 10_000_000 };

/** A throwaway testnet key, kept in this browser. Never a real account. */
export async function practiceKey(name: string): Promise<Signer> {
  const saved = localStorage.getItem(name);
  const kp = saved ? Keypair.fromSecret(saved) : Keypair.random();
  // Testnet is wiped from time to time, so a saved key may need funding again.
  if (!saved || !(await accountExists(kp.publicKey()))) {
    await fundWithFriendbot(kp.publicKey());
    localStorage.setItem(name, kp.secret());
  }
  return keySigner(kp);
}
