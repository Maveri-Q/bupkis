/** For a company's server. Testnet only, with pretend dollars. Not audited. */
import { Keypair } from "@stellar/stellar-sdk";
import { DOLLAR, ERR, createPlan, explain, loadPlan, loadSub, money } from "../billing/billing.ts";
import { ContractRefusal, fundWithFriendbot, keySigner, type Signer } from "../stellar/client.ts";
import { MonthEnded, charge as chargeMonth } from "./charge.ts";
import { unpackVisit } from "./visit.ts";

export { ContractRefusal, ERR, MonthEnded, explain, money, type Signer };

/** Signs as your company's Stellar testnet account. Keep the secret on the server, never in a page. */
export const company = (secret: string): Signer => keySigner(Keypair.fromSecret(secret));

/** Makes a new testnet account for trying things out. It is forgotten when your program stops. */
export async function testCompany(): Promise<Signer> {
  const key = Keypair.random();
  await fundWithFriendbot(key.publicKey());
  return keySigner(key);
}

export interface Offer {
  dollars: number;
  /** How long a month lasts, in seconds. 30 days if left out; at least 60 seconds. */
  monthSecs?: number;
  /** How many months are free, counting the one the customer joins in. None if left out. */
  freeMonths?: number;
}

/** Puts a plan on Stellar and returns its number. Do it once and keep the number. */
export function openPlan(signer: Signer, { dollars, monthSecs = 30 * 24 * 60 * 60, freeMonths = 0 }: Offer): Promise<number> {
  const cents = Math.round(dollars * 100);
  if (!(cents > 0) || Math.abs(cents - dollars * 100) > 1e-6) throw new Error("The price must be in whole cents, and more than nothing.");
  return createPlan(signer, BigInt(cents) * (DOLLAR / 100n), monthSecs, freeMonths);
}

/**
 * Charges this month, with the text that `signIn` gave your page. The money goes straight to the
 * company that opened the plan. Stellar refuses it, and this throws, if the customer did not sign
 * in this month, has cancelled, or has already paid for the month.
 *
 * `plan` is yours to check: a customer could send you a subscription to somebody else's plan.
 */
export async function charge(signer: Signer, plan: number, sub: number, visit: string) {
  const touch = unpackVisit(visit);
  if ((await loadSub(sub)).plan !== plan) throw new Error("That subscription is not to this plan.");
  return chargeMonth(signer, sub, plan, touch);
}

/** What Stellar has on record for one customer. */
export async function subscription(sub: number) {
  const s = await loadSub(sub);
  return { customer: s.user, plan: s.plan, price: s.price, active: s.active, mostItCanStillTake: s.left };
}

/** What Stellar has on record for one plan. */
export async function planDetails(plan: number) {
  const p = await loadPlan(plan);
  return { company: p.seller, price: p.price, monthSecs: Number(p.period), freeMonths: p.trial };
}
