import { Address, Operation, StrKey, TransactionBuilder, authorizeEntry, hash, rpc, xdr } from "@stellar/stellar-sdk";
import { BILLING, TOKEN, XLM, address, call, currentVisit, i128, monthOnChain, subscriptionOf, touchVal, u32, type Plan, type Touch } from "../billing/billing.ts";
import deployed from "../deployed.json" with { type: "json" };
import { NETWORK } from "../network.ts";
import { ContractRefusal, contractErrorCode, loadAccount, patiently, practiceKey, read, send, server, type Signer } from "../stellar/client.ts";
import { createPasskey, sha256, touch, visitChallenge } from "./passkey.ts";

/** A customer's account. Neither value is secret: the key itself never leaves the device. */
export interface Pass { address: string; credentialId: Uint8Array }

const STORE = "pass";
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

export function savedPass(): Pass | null {
  try {
    const p = JSON.parse(localStorage.getItem(STORE) ?? "null") as { address: string; credentialId: string } | null;
    return p && StrKey.isValidContract(p.address) ? { address: p.address, credentialId: unhex(p.credentialId) } : null;
  } catch {
    return null;
  }
}
function save(p: Pass): Pass {
  localStorage.setItem(STORE, JSON.stringify({ address: p.address, credentialId: hex(p.credentialId) }));
  return p;
}

/** Pays the network fees for this page's customer, so they need no wallet. Testnet key only. */
export const feePayer = () => practiceKey("fee-payer");

/** Where a contract made by `deployer` with `salt` will live. Known before it exists. */
export function futureAddress(deployer: string, salt: Uint8Array): Uint8Array {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId: hash(NETWORK.passphrase),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt }),
    ),
  }));
  return Uint8Array.from(hash(preimage.toXdr()));
}

/** Makes a fingerprint key and an account that only it can open, with some test money inside. */
export async function createPass(onStep: (s: string) => void): Promise<Pass> {
  onStep("Getting ready");
  const payer = await feePayer();
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const id = futureAddress(payer.publicKey, salt);
  onStep("Waiting for your fingerprint");
  const key = await createPasskey(id);
  onStep("Opening your account");
  const pass: Pass = { address: StrKey.encodeContract(id), credentialId: key.credentialId };
  const made = await send<string>(payer, Operation.createCustomContract({
    address: new Address(payer.publicKey),
    wasmHash: unhex(deployed.passCode),
    salt,
    constructorArgs: [
      xdr.ScVal.scvBytes(key.publicKey),
      xdr.ScVal.scvBytes(await sha256(new TextEncoder().encode(location.hostname))),
      xdr.ScVal.scvBytes(new TextEncoder().encode(location.origin)),
    ],
  }));
  if (made.value !== pass.address) throw new Error("The account opened at an unexpected address. Try again.");
  onStep("Adding 100 XLM of test money");
  await send(payer, call(TOKEN, "transfer", [address(payer.publicKey), address(pass.address), i128(100n * XLM)]));
  return save(pass);
}

/** Finds a pass this device already has, for example one synced from another phone. */
export async function findPass(): Promise<Pass> {
  const got = await touch(crypto.getRandomValues(new Uint8Array(32)));
  if (got.accountId?.length !== 32) throw new Error("That key does not belong to a pass.");
  const pass: Pass = { address: StrKey.encodeContract(got.accountId), credentialId: got.credentialId };
  try {
    await read(call(pass.address, "owner", []));
  } catch {
    throw new Error("That pass is not on the test network any more. Create a new one.");
  }
  return save(pass);
}

/** Runs a call as the customer: one touch approves exactly this call and nothing else. */
async function asPass<T>(payer: Signer, pass: Pass, contract: string, fn: string, args: xdr.ScVal[]) {
  const draft = new TransactionBuilder(await loadAccount(payer.publicKey), { fee: "100", networkPassphrase: NETWORK.passphrase })
    .addOperation(call(contract, fn, args)).setTimeout(60).build();
  const sim = await patiently(() => server.simulateTransaction(draft));
  if (rpc.Api.isSimulationError(sim)) throw new ContractRefusal(sim.error, contractErrorCode(sim.error));
  const until = sim.latestLedger + 60; // about five minutes
  const auth: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of sim.result?.auth ?? []) {
    auth.push(await authorizeEntry(entry, async (_preimage, payload) => ({
      signatureScVal: touchVal((await touch(payload, pass.credentialId)).touch),
    }), until, NETWORK.passphrase));
  }
  return send<T>(payer, call(contract, fn, args, auth));
}

/** About a week of ledgers. Stellar's spending approvals always end; `renew` extends them. */
const APPROVAL_LEDGERS = 120_000;
export const CEILING_MONTHS = 12n;

export async function join(pass: Pass, planId: number, plan: Plan): Promise<number> {
  // Someone may have closed the window after touching but before the company's page heard back.
  const already = await subscriptionOf(pass.address, planId);
  if (already !== null) return already;
  const payer = await feePayer();
  const { sequence } = await patiently(() => server.getLatestLedger());
  const sent = await asPass<number>(payer, pass, BILLING, "subscribe", [
    address(pass.address), u32(planId), i128(plan.price), i128(plan.price * CEILING_MONTHS), u32(sequence + APPROVAL_LEDGERS),
  ]);
  return sent.value;
}

export async function cancel(pass: Pass, subId: number): Promise<void> {
  await asPass(await feePayer(), pass, BILLING, "cancel", [u32(subId)]);
}

/**
 * Shows up: signs this month's visit. The page works out what to sign itself, never the company.
 * `shownMonth` is the month whose cost was on screen: if it has passed, nothing is signed.
 */
export async function showUp(pass: Pass, subId: number, planId: number, shownMonth: number): Promise<Touch> {
  const visit = await currentVisit(await feePayer(), subId, planId);
  if ((await monthOnChain(planId)) !== shownMonth) {
    throw new Error("A new month has just started, so the cost may be different. Check it and sign in again.");
  }
  return (await touch(await visitChallenge(visit), pass.credentialId)).touch;
}
