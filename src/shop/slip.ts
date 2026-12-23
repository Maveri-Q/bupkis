import { money } from "../billing/billing.ts";
import type { Receipt } from "../machine/receipts.ts";
import { PRICE } from "./desk.ts";
import { APP } from "./example.ts";

const short = (hash: string) => `${hash.slice(0, 6)}…${hash.slice(-6)}`;
/** One month's receipt, as the machine prints it. */
export const receipt = (when: string, fingerprint: string, result: string, amount: string, line: string, hash?: string, whose = "Your"): Receipt => ({
  kind: "month", app: APP, when, signed: fingerprint === "Found", amount, line,
  rows: [["Monthly plan", money(PRICE)], [`${whose} fingerprint`, fingerprint], ["Charge", result]],
  words: hash ? ["On Stellar as", short(hash)] : ["No fingerprint,", "no charge."],
});
