import { ERR, XLM, bill, createPlan, currentVisit, loadPlan, monthClock, recordRefusedBill, type Touch } from "../billing/billing.ts";
import { ContractRefusal, TransactionFailed, practiceKey } from "../stellar/client.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { fakeSignIn } from "./cheat.ts";

export const PRICE = 9n * XLM;
/** A demo month is two minutes, so nobody has to wait for a real one. */
export const MONTH_SECS = 120;
const TRIAL_MONTHS = 1;

/** The made-up company behind the example app: a throwaway testnet account kept in this browser. The contracts call it the seller. */
export const seller = () => practiceKey("seller");

export const openShop = async () => createPlan(await seller(), PRICE, MONTH_SECS, TRIAL_MONTHS);

export async function charge(sub: number, touch: Touch) {
  const { hash, value } = await bill(await seller(), sub, touch);
  return { hash, amount: BigInt(value) };
}

/** The customer signed in, but their month ended before the charge reached Stellar. Nothing was taken. */
export class MonthEnded extends Error {
  readonly month: number;
  readonly hash: string | undefined;
  constructor(month: number, hash?: string) {
    super("That month ended before your payment arrived, so nothing was taken. Sign in again for the new month.");
    this.month = month;
    this.hash = hash;
  }
}

/** Charges for a sign-in the customer has just made. `month` is the month it was when they made it. */
export async function settle(sub: number, plan: number, touch: Touch, month: number) {
  try {
    return await charge(sub, touch);
  } catch (e) {
    const refused = e instanceof ContractRefusal && (e.code === ERR.NotThisRequest || e.code === ERR.NotOpened);
    if (!refused && !(e instanceof TransactionFailed)) throw e;
    const now = (await monthClock(await loadPlan(plan)))().month;
    // A refusal here can only mean the sign-in was for an earlier month: the customer really made it.
    if (!refused && now === month) throw e;
    throw new MonthEnded(now - 1, e instanceof TransactionFailed ? e.hash : undefined);
  }
}

/** A sign-in for this month that the customer never made. */
export async function fakeVisit(sub: number, plan: number): Promise<Touch> {
  let visit: Uint8Array = new Uint8Array(32);
  try {
    visit = await currentVisit(await seller(), sub, plan);
  } catch (e) {
    // After cancelling there is no visit left to copy. The company can still send a charge.
    if (!(e instanceof ContractRefusal && e.code === ERR.Cancelled)) throw e;
  }
  return fakeSignIn(visit, PASS_ORIGIN);
}

/** Sends a charge Stellar has said it will refuse, so anyone can look the refusal up. */
export const recordRefused = async (shop: { sub: number; plan: number; user: string }, touch: Touch) =>
  recordRefusedBill(await seller(), shop.sub, shop.plan, shop.user, touch);

export type Mark = { month: number; kind: "paid" | "free"; hash: string } | { month: number; kind: "refused" };
export interface Saved { plan: number; joinedMonth: number; sub: number | null; user: string | null; cancelled: boolean; last: Touch | null; marks: Mark[] }

const STORE = "shop";
export function savedShop(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "null", (_k, v: unknown) =>
      Array.isArray((v as { bytes?: unknown } | null)?.bytes) ? Uint8Array.from((v as { bytes: number[] }).bytes) : v) as Saved | null;
  } catch {
    return null;
  }
}
export function saveShop(s: Saved | null): void {
  if (!s) return localStorage.removeItem(STORE);
  localStorage.setItem(STORE, JSON.stringify(s, (_k, v: unknown) => (v instanceof Uint8Array ? { bytes: [...v] } : v)));
}
/** Real charges beat a refused attempt in the same month. */
export function addMark(marks: Mark[], m: Mark): Mark[] {
  const had = marks.find((x) => x.month === m.month);
  if (had && (m.kind === "refused" || had.kind !== "refused")) return marks;
  return [...marks.filter((x) => x.month !== m.month), m];
}
