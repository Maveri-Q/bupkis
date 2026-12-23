import { Address, Operation, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import deployed from "../deployed.json" with { type: "json" };
import { ContractRefusal, isBusy, networkTime, patiently, read, recordRefusal, send, server, type Signer } from "../stellar/client.ts";

export const BILLING = deployed.billing;
/** Stellar counts money in ten-millionths. */
export const DOLLAR = 10_000_000n;
/** Pretend dollars, worth nothing. The billing contract takes any token: see contracts/test-dollar. */
export const TOKEN = deployed.dollar;

/** What a passkey sign-in produces, in the shape the contracts read. */
export interface Touch { authData: Uint8Array; clientData: Uint8Array; signature: Uint8Array }

export interface Plan { seller: string; token: string; price: bigint; period: bigint; trial: number; start: bigint }
export interface Sub {
  user: string; plan: number; price: bigint; free_until: bigint; left: bigint;
  billed?: bigint | null; active: boolean;
}

export const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const u64 = (n: number) => nativeToScVal(BigInt(n), { type: "u64" });
export const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
export const address = (a: string) => new Address(a).toScVal();

export function touchVal(t: Touch): xdr.ScVal {
  const field = (name: string, bytes: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: xdr.ScVal.scvBytes(bytes) });
  return xdr.ScVal.scvMap([
    field("auth_data", t.authData), field("client_data", t.clientData), field("signature", t.signature),
  ]);
}

export const call = (contract: string, fn: string, args: xdr.ScVal[], auth?: xdr.SorobanAuthorizationEntry[]) =>
  Operation.invokeContractFunction({ contract, function: fn, args, ...(auth ? { auth } : {}) });
const billing = (fn: string, ...args: xdr.ScVal[]) => call(BILLING, fn, args);

export const loadPlan = (id: number) => read<Plan>(billing("plan", u32(id)));
export const loadSub = (id: number) => read<Sub>(billing("sub", u32(id)));
/** The month a plan is in, asked of the contract itself. */
export const monthOnChain = async (plan: number) => Number(await read<bigint>(billing("period_now", u32(plan))));
export const balanceOf = async (who: string) => BigInt(await read<bigint>(call(TOKEN, "balance", [address(who)])));

export async function createPlan(seller: Signer, price: bigint, periodSecs: number, trial: number): Promise<number> {
  const op = billing("create_plan", address(seller.publicKey), address(TOKEN), i128(price), u64(periodSecs), u32(trial));
  return (await send<number>(seller, op)).value;
}

/** The visit to sign for the current month, opening the month first if nobody has yet. */
export async function currentVisit(payer: Signer, subId: number, planId: number): Promise<Uint8Array> {
  const visit = () => read<Uint8Array>(billing("visit", u32(subId)));
  try {
    return Uint8Array.from(await visit());
  } catch (e) {
    if (!(e instanceof ContractRefusal && e.code === ERR.NotOpened)) throw e;
    await send(payer, billing("open", u32(planId)));
    return Uint8Array.from(await visit());
  }
}

/** Asks for this month's money, once. Anyone may send it: the contract checks the visit, not the sender. */
export const bill = (payer: Signer, subId: number, touch: Touch) =>
  send<bigint>(payer, billing("bill", u32(subId), touchVal(touch)), 1);

/** Puts a refused charge on public record. The reads cover every record `bill` looks at. */
export const recordRefusedBill = (payer: Signer, subId: number, plan: number, user: string, touch: Touch) =>
  recordRefusal(payer, billing("bill", u32(subId), touchVal(touch)), [
    billing("sub", u32(subId)), billing("plan", u32(plan)), billing("visit", u32(subId)), call(user, "owner", []),
  ]);

/** The subscription a customer already has on a plan, or null. */
export async function subscriptionOf(user: string, plan: number): Promise<number | null> {
  const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Joined"), address(user), u32(plan)]);
  try {
    const entry = await patiently(() => server.getContractData(BILLING, key));
    const id = scValToNative((entry.val as unknown as { contractData: { val: xdr.ScVal } }).contractData.val) as number;
    return (await loadSub(id)).active ? id : null;
  } catch (e) {
    if ((e as { code?: number } | null)?.code === 404) return null;
    throw e;
  }
}

/** Which month a plan is in, by the network's clock, and how long is left of it. */
export async function monthClock(plan: Plan) {
  const offset = (await networkTime()) - Date.now() / 1000;
  return () => monthAt(plan, Date.now() / 1000 + offset);
}
export function monthAt(plan: Pick<Plan, "start" | "period">, now: number) {
  const gone = Math.max(0, now - Number(plan.start)), period = Number(plan.period);
  return { month: Math.floor(gone / period), secondsLeft: Math.ceil(period - (gone % period)) };
}

export const ERR = {
  NoSuchPlan: 2, NoSuchSub: 3, PriceChanged: 4, NotOpened: 5, AlreadyBilled: 6, OverCeiling: 7,
  AlreadySubscribed: 8, Cancelled: 9, NotThisRequest: 11, WrongSite: 12, NoTouch: 13,
} as const;

const WORDS: Record<number, string> = {
  [ERR.NoSuchPlan]: "That plan does not exist on the test network. It may have been reset.",
  [ERR.NoSuchSub]: "That subscription does not exist on the test network. It may have been reset.",
  [ERR.PriceChanged]: "The price changed while you were looking. Check the new price and try again.",
  [ERR.NotOpened]: "Nobody has signed in this month, so there is nothing to charge for.",
  [ERR.AlreadyBilled]: "This month has already been settled. It cannot be charged twice.",
  [ERR.OverCeiling]: "That would go over the most you agreed to pay.",
  [ERR.AlreadySubscribed]: "This pass already has this subscription.",
  [ERR.Cancelled]: "You have cancelled.",
  [ERR.NotThisRequest]: "That sign-in was not made by you, for this month.",
  [ERR.WrongSite]: "That sign-in was not made on your own sign-in page.",
  [ERR.NoTouch]: "Nobody touched the device for that sign-in.",
};

/** Turns any failure into one plain sentence. */
export function explain(e: unknown): string {
  if (e instanceof ContractRefusal) {
    const words = e.code === null ? undefined : WORDS[e.code];
    if (words) return words;
    if (/Error\(Crypto/.test(e.message)) return "That signature was not made with your fingerprint key.";
    if (/Error\(Auth/.test(e.message)) return "The account did not approve this.";
    return "The contract refused this.";
  }
  const err = e as { name?: string; message?: string } | null;
  if (err?.name === "NotAllowedError") return "The fingerprint check was closed or timed out. Nothing was charged.";
  if (isBusy(e)) return "Stellar is not answering. Check your internet connection, then try again.";
  return err?.message ?? "Something went wrong. Try again.";
}

/** "$9", or "$4.50" when there are cents. */
export function money(amount: bigint): string {
  const cents = amount % DOLLAR === 0n ? 0 : 2;
  return (Number(amount) / Number(DOLLAR)).toLocaleString("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: cents, maximumFractionDigits: cents,
  });
}
