import { DOLLAR, ERR, balanceOf, createPlan, loadPlan, money, monthClock, type Touch } from "../billing/billing.ts";
import { giveDollars, subscribe } from "../pass/open.ts";
import { PRICE } from "../shop/desk.ts";
import { handMade, newKey } from "../shop/cheat.ts";
import { APP } from "../shop/example.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { practiceKey, type Signer } from "../stellar/client.ts";
import { makeAda } from "./ada.ts";
import { thisMonth, tryCharge, why, type Outcome, type Reason, type Target } from "./charging.ts";

/** Long enough for a real sign-in and the tricks around it, short enough to wait for the next one. */
export const MONTH_SECS = 75;
/** Seconds one charge needs, on a slow network too. */
const ROOM = 20;

export const STEPS = {
  join: "Ada joins. She pays nothing yet",
  ownKey: `${APP} signs in as Ada, with its own key`,
  approval: `${APP} reuses the yes Ada gave when she joined`,
  wrongPage: `${APP} gets Ada to sign on its own website`,
  noTouch: "Ada’s device signs, but nobody touched it",
  visit: "Ada really signs in",
  twice: `${APP} charges that month again`,
  forgot: `Next month Ada forgets. ${APP} reuses her old sign-in`,
  total: "Ada has paid for one month, not two",
} as const;
export type StepId = keyof typeof STEPS;
export const ORDER = Object.keys(STEPS) as StepId[];

export interface Result { ok: boolean; words: string; hash?: string | undefined }
/** What is left when the story ends: a customer who paid once, and whose key no longer exists. */
export interface Leftover extends Target {
  /** Her real sign-in, from the month she paid. */
  old: { touch: Touch; challenge: Uint8Array };
}
export interface Listener {
  started(step: StepId, detail: string): void;
  finished(step: StepId, result: Result): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Plays the whole story on testnet. Every step is checked against what Stellar did, not against what we hoped. */
export async function runStory(say: Listener): Promise<Leftover> {
  say.started("join", "Opening accounts for Ada and the company");
  // An account can send one thing at a time. With four, the four fakes can go at once.
  const senders = await Promise.all(["judge-company", "judge-2", "judge-3", "judge-4"].map(practiceKey)) as [Signer, Signer, Signer, Signer];
  const [company, payer, bank] = senders;
  const [ada, plan] = await Promise.all([
    makeAda(payer, (address) => giveDollars(bank, address)),
    createPlan(company, PRICE, MONTH_SECS, 0),
  ]);
  const details = await loadPlan(plan);
  let approval: Touch | undefined;
  const sub = await subscribe(payer, ada.address, async (challenge) => (approval = await ada.sign({ challenge, touched: true })), plan, details);
  const target: Target = { company, plan, sub, user: ada.address };
  const start = await balanceOf(ada.address);
  say.finished("join", { ok: start === 100n * DOLLAR, words: `She agreed to ${money(PRICE)} for each month she signs in. She still has ${money(start)}.` });

  const clock = await monthClock(details);
  const waitFor = async (step: StepId, ready: () => boolean, words: string) => {
    for (; !ready(); await sleep(500)) say.started(step, `${words} ${clock().secondsLeft} seconds`);
  };
  /** One trick. If the month changes half-way, the answer proves nothing, so it is tried again in the new month. */
  const trick = async (step: StepId, expected: Reason, make: () => Promise<Touch>, sender = company): Promise<Result> => {
    for (let tries = 0; ; tries++) {
      await waitFor(step, () => clock().secondsLeft > ROOM, "Waiting for a new month:");
      say.started(step, "Sending the charge to Stellar");
      const { month } = clock(), got = await tryCharge({ ...target, company: sender }, await make());
      if (!got.taken && got.reason !== expected && clock().month !== month && tries < 3) continue;
      return judge(got, expected);
    }
  };

  // Every website can look up what this month's sign-in has to answer.
  const fakes: [StepId, Reason, () => Promise<Touch>][] = [
    ["ownKey", "key", async () => handMade({ challenge: await thisMonth(target), origin: PASS_ORIGIN, touched: true }, (await newKey()).privateKey)],
    ["approval", ERR.NotThisRequest, async () => approval!],
    ["wrongPage", ERR.WrongSite, async () => ada.sign({ challenge: await thisMonth(target), origin: location.origin, touched: true })],
    ["noTouch", ERR.NoTouch, async () => ada.sign({ challenge: await thisMonth(target), touched: false })],
  ];
  for (const [step] of fakes) say.started(step, "Building the fake");
  await thisMonth(target); // opens the month once, before all four need it
  const answers = await Promise.all(fakes.map(([step, expected, make], i) => trick(step, expected, make, senders[i])));
  for (const [i, answer] of answers.entries()) {
    say.finished(fakes[i]![0], answer);
    await sleep(700); // so each receipt can be seen
  }

  await waitFor("visit", () => clock().secondsLeft > 1.75 * ROOM, "Waiting for a new month:");
  say.started("visit", "Ada signs in, then the charge goes to Stellar");
  const challenge = await thisMonth(target), touch = await ada.sign({ challenge, touched: true });
  const paidMonth = clock().month;
  // A real sign-in only means something while its month lasts, so a slow network is not counted as a pass or a fail.
  const inTime = () => { if (clock().month !== paidMonth) throw new Error("The test network was too slow to finish inside one month. Run it again."); };
  const paid = await tryCharge(target, touch), after = await balanceOf(ada.address);
  if (!paid.taken) inTime();
  say.finished("visit", {
    ok: paid.taken && after === start - PRICE, hash: paid.hash,
    words: paid.taken ? `Paid. ${money(start - after)} went from Ada straight to ${APP}.` : `Refused. ${why(paid.reason)}`,
  });

  say.started("twice", "Sending the same charge again");
  const again = await tryCharge(target, touch);
  if (!again.taken && again.reason !== ERR.AlreadyBilled) inTime();
  say.finished("twice", judge(again, ERR.AlreadyBilled));

  await waitFor("forgot", () => clock().month > paidMonth && clock().secondsLeft < MONTH_SECS - 6, "The next month starts in");
  say.finished("forgot", await trick("forgot", ERR.NotThisRequest, async () => { await thisMonth(target); return touch; }));

  say.started("total", "Asking Stellar what Ada has left");
  const end = await balanceOf(ada.address);
  say.finished("total", { ok: end === start - PRICE, words: `She has ${money(end)} of her ${money(start)}. The month she forgot cost ${money(0n)}.` });
  ada.loseKey();
  return { ...target, old: { touch, challenge } };
}

/** A trick passes only if it was refused for the reason we claim, and Stellar has the record. */
export function judge(got: Outcome, expected: Reason): Result {
  if (got.taken) return { ok: false, words: "The charge went through. It should not have.", hash: got.hash };
  return { ok: got.reason === expected && got.hash !== undefined, words: `Refused. ${why(got.reason)}${got.hash ? "" : " But Stellar did not record it."}`, hash: got.hash };
}
