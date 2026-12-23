import { StrKey } from "@stellar/stellar-sdk";
import { BILLING, call, currentVisit, monthOnChain, subscriptionOf, u32, type Plan, type Touch } from "../billing/billing.ts";
import { practiceKey, read } from "../stellar/client.ts";
import { asCustomer, futureAddress, giveDollars, openAccount, subscribe, type Approve } from "./open.ts";
import { createPasskey, touch, visitChallenge } from "./passkey.ts";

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
  const opened = await openAccount(payer, salt, key.publicKey, location.origin);
  if (opened !== pass.address) throw new Error("The account opened at an unexpected address. Try again.");
  onStep("Adding 100 pretend dollars");
  await giveDollars(payer, pass.address);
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

/** One fingerprint for each approval. */
const approveWith = (pass: Pass): Approve => async (challenge) => (await touch(challenge, pass.credentialId)).touch;

export async function join(pass: Pass, planId: number, plan: Plan): Promise<number> {
  // Someone may have closed the window after touching but before the company's page heard back.
  const already = await subscriptionOf(pass.address, planId);
  if (already !== null) return already;
  return subscribe(await feePayer(), pass.address, approveWith(pass), planId, plan);
}

export async function cancel(pass: Pass, subId: number): Promise<void> {
  await asCustomer(await feePayer(), approveWith(pass), BILLING, "cancel", [u32(subId)]);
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
