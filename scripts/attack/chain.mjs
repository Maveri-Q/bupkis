// Talking to Stellar testnet: accounts, dry runs, and transactions that are really sent.
import {
  Address, BASE_FEE, Keypair, Networks, Operation, SorobanDataBuilder, Transaction, TransactionBuilder,
  authorizeEntry, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const NET = Networks.TESTNET;
const MAX_FEE_FIELD = 4_294_967_295n;
export const server = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 15_000 });

export const i128 = (n) => nativeToScVal(BigInt(n), { type: "i128" });
export const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
export const u32 = (n) => nativeToScVal(n, { type: "u32" });
export const bytes = (b) => xdr.ScVal.scvBytes(b);
export const address = (who) => new Address(typeof who === "string" ? who : who.publicKey()).toScVal();
export const invoke = (contract, fn, args, auth) =>
  Operation.invokeContractFunction({ contract, function: fn, args, ...(auth ? { auth } : {}) });
export const xlm = (stroops) => `${Number(stroops) / 1e7} XLM`;

/** A sign-in in the shape the contracts read. */
export function touchVal({ authData, clientData, signature }) {
  const field = (key, value) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: bytes(value) });
  return xdr.ScVal.scvMap([
    field("auth_data", authData), field("client_data", clientData), field("signature", signature),
  ]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isBusy = (e) => e?.code === -32004
  || /queue full|retry later|503|429|ECONNRESET|other side closed|fetch failed|timeout of|undefined or null to object/i.test(String(e?.message ?? e));

/** Testnet sometimes answers "queue full; retry later". Waits and asks again. */
export async function patiently(fn, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !isBusy(e)) throw e;
      await sleep(2000 * (i + 1));
    }
  }
}

async function account(publicKey, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      return await server.getAccount(publicKey);
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(2000); // the RPC can lag a few ledgers behind
    }
  }
}

/** A throwaway account with free testnet money. */
export async function newAccount() {
  const key = Keypair.random();
  for (let i = 0; i < 4; i++) {
    const got = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`).catch(() => null);
    // It refuses an account it has already funded, so after a lost answer the account itself is the proof.
    if (await account(key.publicKey(), got?.ok ? 8 : 1).catch(() => null)) return key;
    await sleep(3000);
  }
  throw new Error(`Friendbot did not fund ${key.publicKey()}`);
}

async function build(source, op, { fee = BASE_FEE, data } = {}) {
  const tx = new TransactionBuilder(await account(source.publicKey()), { fee, networkPassphrase: NET })
    .addOperation(op).setTimeout(60);
  return (data ? tx.setSorobanData(data) : tx).build();
}

/** A dry run: what the network says would happen. */
export async function simulate(source, op) {
  const tx = await build(source, op);
  const sim = await patiently(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) return { ok: false, error: sim.error };
  return { ok: true, sim, value: sim.result?.retval ? scValToNative(sim.result.retval) : undefined };
}

/** Uploading code can cost more than a transaction's own fee field holds, so it is wrapped in a fee bump. */
async function feeBumped(source, op, sim) {
  const data = sim.transactionData.build();
  const envelope = (await build(source, op, { data: new SorobanDataBuilder(data).setResourceFee(0).build() })).toEnvelope();
  envelope.v1.tx.ext = xdr.TransactionExt.sorobanData(data);
  const inner = new Transaction(envelope, NET);
  inner.sign(source);
  return TransactionBuilder.buildFeeBumpTransaction(source, BASE_FEE, inner, NET);
}

const finish = (hash) => patiently(() => server.pollTransaction(hash, { attempts: 40, sleepStrategy: () => 1000 }));
/** What each kind of call really cost. */
export const fees = {};

/** Sends a call for real and waits for it to succeed. `data` names the records, for work that is not a call. */
export async function submit(source, op, data) {
  const draft = await build(source, op, { data });
  const sim = await patiently(() => server.simulateTransaction(draft));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  const tooBig = BigInt(sim.minResourceFee) + 1000n > MAX_FEE_FIELD;
  const tx = tooBig ? await feeBumped(source, op, sim) : rpc.assembleTransaction(draft, sim).build();
  tx.sign(source);
  const sent = await patiently(() => server.sendTransaction(tx));
  if (sent.status === "ERROR") throw new Error(`not accepted: ${JSON.stringify(sent.errorResult)}`);
  const done = await finish(sent.hash);
  if (done.status !== "SUCCESS") throw new Error(`transaction ${sent.hash} ${done.status}`);
  const called = op.body?.invokeHostFunctionOp?.hostFunction?.invokeContract?.functionName;
  if (called) (fees[String(called)] ??= []).push(BigInt(done.resultXdr.feeCharged));
  return { hash: sent.hash, fee: BigInt(done.resultXdr.feeCharged), raw: done.returnValue, value: done.returnValue ? scValToNative(done.returnValue) : undefined };
}

/**
 * Sends a call the dry run already refuses, so that the refusal happens on the real network.
 * It borrows the storage list of `good`, a valid call that touches the same records.
 */
export async function sendAnyway(source, good, bad) {
  const twin = await simulate(source, good);
  if (!twin.ok) throw new Error(`no valid twin: ${twin.error}`);
  const tx = await build(source, bad, { fee: "20000000", data: twin.sim.transactionData.build() });
  tx.sign(source);
  const sent = await patiently(() => server.sendTransaction(tx));
  if (sent.status === "ERROR") return { status: "REJECTED", hash: sent.hash };
  return { status: (await finish(sent.hash)).status, hash: sent.hash };
}

/**
 * Calls a contract as a passkey account. `sign` is given what must be signed and returns a sign-in.
 * With `send: false` it stops after a dry run that includes the signature.
 */
export async function callAs(payer, contract, fn, args, sign, { send = true } = {}) {
  const plain = await simulate(payer, invoke(contract, fn, args));
  if (!plain.ok) return plain;
  const until = plain.sim.latestLedger + 60;
  let payload;
  const auth = [];
  for (const entry of plain.sim.result.auth) {
    auth.push(await authorizeEntry(entry, async (_preimage, toSign) => {
      payload = Buffer.from(toSign);
      return { signatureScVal: touchVal(await sign(payload)) };
    }, until, NET));
  }
  const signed = invoke(contract, fn, args, auth);
  const checked = await simulate(payer, signed);
  if (!checked.ok) return { ...checked, payload };
  return { ok: true, payload, ...(send ? await submit(payer, signed) : {}) };
}

/** The words the network logged for a failed transaction. */
export async function failureLog(hash) {
  const tx = await patiently(() => server.getTransaction(hash));
  const words = (tx.diagnosticEventsXdr ?? []).map((d) => {
    try { return scValToNative(d.event.body.v0.data); } catch { return ""; }
  });
  return JSON.stringify(words, (_key, v) => (typeof v === "bigint" ? String(v) : v));
}
