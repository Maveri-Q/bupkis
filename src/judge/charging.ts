import { ERR, currentVisit, recordRefusedBill, type Touch } from "../billing/billing.ts";
import { charge } from "../company/charge.ts";
import { ContractRefusal, type Signer } from "../stellar/client.ts";
import { visitChallenge } from "../pass/passkey.ts";

/** Ada's subscription, and what the company needs to go after it. */
export interface Target { company: Signer; plan: number; sub: number; user: string }

/** Why Stellar refused: a contract error number, or "key" when the signature itself was wrong. */
export type Reason = number | "key";
export const reasonOf = (e: ContractRefusal): Reason | null => e.code ?? (/Error\(Crypto/.test(e.message) ? "key" : null);

const WHY: Record<Reason, string> = {
  key: "Only Ada’s own key can sign for her.",
  [ERR.NotThisRequest]: "It is not Ada’s sign-in for this month.",
  [ERR.WrongSite]: "It was not made on Ada’s own sign-in page.",
  [ERR.NoTouch]: "Nobody touched the device.",
  [ERR.AlreadyBilled]: "This month is already paid.",
};
export const why = (r: Reason | null) => (r === null ? undefined : WHY[r]) ?? "The contract said no.";

/** What a sign-in for this month has to answer. Any company can look this up. */
export const thisMonth = async (t: Target) => visitChallenge(await currentVisit(t.company, t.sub, t.plan));

export type Outcome = { taken: true; hash: string } | { taken: false; reason: Reason | null; hash: string | undefined };

/**
 * Asks for the money. If the dry run is refused, the charge is still sent, so the refusal is on Stellar for anyone
 * to see. That takes a few seconds more, so `onRefused` hears the answer first.
 */
export async function tryCharge(t: Target, touch: Touch, onRefused?: (reason: Reason | null) => void): Promise<Outcome> {
  try {
    return { taken: true, hash: (await charge(t.company, t.sub, t.plan, touch)).hash };
  } catch (e) {
    if (!(e instanceof ContractRefusal)) throw e;
    onRefused?.(reasonOf(e));
    const record = await recordRefusedBill(t.company, t.sub, t.plan, t.user, touch).catch(() => null);
    if (record && !record.refused) return { taken: true, hash: record.hash };
    return { taken: false, reason: reasonOf(e), hash: record?.hash };
  }
}
