import type { Touch } from "../billing/billing.ts";
import { handMade, newKey } from "../shop/cheat.ts";

/** Everything a dishonest company can decide about a fake sign-in. */
export interface Choices { signature: "own" | "copied"; month: "now" | "paid"; page: "ada" | "app"; touched: "yes" | "no" }
export interface Material {
  /** What this month's sign-in has to answer. */
  now: Uint8Array;
  /** Ada's real sign-in from the month she paid. */
  old: { touch: Touch; challenge: Uint8Array };
  adaPage: string;
  appPage: string;
}

/** Builds the fake. With every choice copied from the month she paid, it is her real old sign-in, byte for byte. */
export async function forge(c: Choices, m: Material): Promise<Touch> {
  const claims = { challenge: c.month === "now" ? m.now : m.old.challenge, origin: c.page === "ada" ? m.adaPage : m.appPage, touched: c.touched === "yes" };
  return handMade(claims, c.signature === "own" ? (await newKey()).privateKey : m.old.touch.signature);
}
