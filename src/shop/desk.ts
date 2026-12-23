import { DOLLAR, ERR, createPlan, currentVisit, recordRefusedBill, type Touch } from "../billing/billing.ts";
import { MonthEnded, charge as companyCharge, monthNow } from "../company/charge.ts";
import { ContractRefusal, practiceKey } from "../stellar/client.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { fakeSignIn } from "./cheat.ts";
import { DOLLARS } from "./example.ts";

export const PRICE = BigInt(DOLLARS) * DOLLAR;
/** A demo month is two minutes, so nobody has to wait for a real one. */
export const MONTH_SECS = 120;

/** The first month counts, so a visitor sees a real payment without waiting for the next one. */
const NO_TRIAL = 0;

/** The made-up company behind the example app: a throwaway testnet account kept in this browser. The contracts call it the seller. */
export const seller = () => practiceKey("seller");

export const openShop = async () => createPlan(await seller(), PRICE, MONTH_SECS, NO_TRIAL);

export const charge = async (sub: number, plan: number, touch: Touch) => companyCharge(await seller(), sub, plan, touch);

/** Charges for a sign-in the customer has just made. They really made it, so a refusal means their month is over. */
export async function settle(sub: number, plan: number, touch: Touch) {
  try {
    return await charge(sub, plan, touch);
  } catch (e) {
    const tooLate = e instanceof ContractRefusal && (e.code === ERR.NotThisRequest || e.code === ERR.NotOpened);
    throw tooLate ? new MonthEnded((await monthNow(plan)) - 1) : e;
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

export type Mark = { month: number; kind: "paid"; hash: string } | { month: number; kind: "refused" };
/** What the demo remembers between visits. */
export interface Saved {
  plan: number;
  joinedMonth: number;
  sub: number | null;
  user: string | null;
  cancelled: boolean;
  /** The last real sign-in, for trying to use it twice. */
  last: Touch | null;
  marks: Mark[];
}

const STORE = "demo";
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
