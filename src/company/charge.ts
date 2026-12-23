import { bill, loadPlan, monthClock, type Touch } from "../billing/billing.ts";
import { TransactionFailed, type Signer } from "../stellar/client.ts";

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

/** The month a plan is in right now, by Stellar's clock. */
export const monthNow = async (plan: number) => (await monthClock(await loadPlan(plan)))().month;

/** Charges a subscription for this month, with a sign-in the customer has just made. Free months take $0. */
export async function charge(signer: Signer, sub: number, plan: number, touch: Touch) {
  const month = await monthNow(plan);
  try {
    const { hash, value } = await bill(signer, sub, touch);
    return { hash, month, amount: BigInt(value) };
  } catch (e) {
    if (e instanceof TransactionFailed && (await monthNow(plan)) !== month) throw new MonthEnded(month, e.hash);
    throw e;
  }
}
