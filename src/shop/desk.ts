import { XLM, bill, createPlan, currentVisit, type Touch } from "../billing/billing.ts";
import { practiceKey } from "../stellar/client.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { fakeSignIn } from "./cheat.ts";

export const PRICE = 9n * XLM;
/** A demo month is two minutes, so nobody has to wait for a real one. */
export const MONTH_SECS = 120;
const TRIAL_MONTHS = 1;

/** The example app's seller: a throwaway testnet account kept in this browser. */
export const seller = () => practiceKey("seller");

export const openShop = async () => createPlan(await seller(), PRICE, MONTH_SECS, TRIAL_MONTHS);

export async function charge(sub: number, touch: Touch) {
  const { hash, value } = await bill(await seller(), sub, touch);
  return { hash, amount: BigInt(value) };
}

/** Tries to take the money with no sign-in at all, by faking one. */
export async function chargeWithoutVisit(sub: number, plan: number) {
  return charge(sub, await fakeSignIn(await currentVisit(await seller(), sub, plan), PASS_ORIGIN));
}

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
