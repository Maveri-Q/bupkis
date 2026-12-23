import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FINGERPRINT } from "../brand/fingerprint.ts";
import { ERR, balanceOf, explain, loadPlan, money, monthClock, type Touch } from "../billing/billing.ts";
import { WindowClosed, openPass } from "../bridge.ts";
import type { Machine } from "../machine/machine.ts";
import type { Receipt } from "../machine/receipts.ts";
import { sound } from "../machine/sound.ts";
import { Stage } from "../machine/Stage.tsx";
import { NETWORK } from "../network.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { ContractRefusal, TransactionFailed } from "../stellar/client.ts";
import { MonthEnded } from "../company/charge.ts";
import { MONTH_SECS, PRICE, addMark, charge, fakeVisit, recordRefused, settle, type Mark, type Saved } from "./desk.ts";
import { APP } from "./example.ts";
import { TopBar } from "./TopBar.tsx";

type Clock = () => { month: number; secondsLeft: number };
interface Note { id: number; tone: "good" | "refused" | "problem"; words: string; hash?: string }

const NOTHING = money(0n), SETTLING = "Settling this month";
const short = (hash: string) => `${hash.slice(0, 6)}…${hash.slice(-6)}`;
const receipt = (when: string, fingerprint: string, result: string, amount: string, line: string, hash?: string): Receipt => ({
  kind: "month", app: APP, when, signed: fingerprint === "Found", amount, line,
  rows: [["Monthly plan", money(PRICE)], ["Your fingerprint", fingerprint], ["Charge", result]],
  words: hash ? ["On Stellar as", short(hash)] : ["No fingerprint,", "no charge."],
});
const WELCOME = receipt("New", "None", "None yet", NOTHING, "Nothing to pay until you show up.");

function receiptFor(mark: Mark, when: string): Receipt {
  if (mark.kind === "paid") return receipt(when, "Found", "Paid", money(PRICE), "You showed up, so it’s fair.", mark.hash);
  if (mark.kind === "free") return receipt(when, "Found", "Free", NOTHING, "Your free month. Nothing to pay.", mark.hash);
  return receipt(when, "None", "Refused", NOTHING, "You never showed up. Nothing to pay.");
}

/** The real thing on testnet: you are the customer, and you also get to push the app's buttons. */
export function Demo({ shop, setShop, footer }: { shop: Saved; setShop: (s: Saved | null) => void; footer: ReactNode }) {
  const [clock, setClock] = useState<Clock | null>(null);
  const [now, setNow] = useState({ month: 0, secondsLeft: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [machine, setMachine] = useState<Machine | null>(null);
  const [flash, setFlash] = useState<[string, string] | null>(null); // a result, shown on the machine for a moment
  const noteId = useRef(0), lastMonth = useRef<number | null>(null);

  const say = (n: Omit<Note, "id">) => setNotes((old) => [{ id: ++noteId.current, ...n }, ...old].slice(0, 5));

  useEffect(() => {
    let live = true;
    loadPlan(shop.plan).then(monthClock).then((c) => { if (live) { setClock(() => c); setNow(c()); } })
      .catch((e: unknown) => { if (live) say({ tone: "problem", words: explain(e) }); });
    return () => { live = false; };
  }, [shop.plan]);
  useEffect(() => {
    if (!clock) return;
    const t = setInterval(() => setNow(clock()), 1000);
    return () => clearInterval(t);
  }, [clock]);
  const user = shop.user;
  useEffect(() => { if (user) balanceOf(user).then(setBalance).catch(() => setBalance(null)); }, [user, notes]);

  const joined = shop.sub !== null, active = joined && !shop.cancelled;
  const mark = shop.marks.find((m) => m.month === now.month);
  const signedIn = mark?.kind === "paid" || mark?.kind === "free";
  const earned = shop.marks.filter((m) => m.kind === "paid").length;
  const monthName = (month: number) => `Month ${month - (joined ? shop.joinedMonth : month) + 1}`;
  const timeLeft = `${Math.floor(now.secondsLeft / 60)}:${String(now.secondsLeft % 60).padStart(2, "0")}`;

  // What the machine shows and prints. The page says all of this in words too.
  const onMachine = useCallback((m: Machine | null) => setMachine(m), []);
  useEffect(() => {
    const last = shop.marks.at(-1);
    machine?.print(last ? receiptFor(last, monthName(last.month)) : WELCOME);
  }, [machine]); // only what was already on the roll when the page opened
  useEffect(() => {
    if (flash) machine?.show(...flash);
    else if (!clock) machine?.show(APP, "Opening");
    else machine?.show(`${monthName(now.month)} ends in`, timeLeft);
  }, [machine, flash, clock, timeLeft, joined]);
  useEffect(() => {
    if (!flash || busy) return;
    const t = setTimeout(() => { setFlash(null); machine?.pad("idle"); }, 5000);
    return () => clearTimeout(t);
  }, [flash, busy, machine]);
  useEffect(() => {
    if (!clock) return;
    const ended = lastMonth.current;
    lastMonth.current = now.month;
    if (ended === null || ended === now.month || busy === SETTLING) return;
    if (!active || ended < shop.joinedMonth || shop.marks.some((m) => m.month === ended)) return;
    machine?.print(receipt(monthName(ended), "None", "None", NOTHING, "You stayed away. Nothing to pay."));
  }, [clock, now.month]);

  const show = (small: string, big: string, paper: Receipt | null, accepted = false) => {
    setFlash([small, big]);
    machine?.pad(accepted ? "accepted" : "idle");
    if (accepted) sound.accepted();
    if (paper) machine?.print(paper);
  };
  const run = async (label: string, screen: [string, string], job: () => Promise<void>) => {
    setBusy(label);
    setFlash(screen);
    try {
      await job();
    } catch (e) {
      const hash = e instanceof MonthEnded || e instanceof TransactionFailed ? e.hash : undefined;
      say({ tone: e instanceof WindowClosed ? "good" : "problem", words: explain(e), ...(hash ? { hash } : {}) });
      if (e instanceof MonthEnded) {
        const slip = receipt(monthName(e.month), "Found", "Too late", NOTHING, "The month ended first. Nothing to pay.", hash);
        return show("The month ended", "Not charged", slip);
      }
      setFlash(null);
      machine?.pad("idle");
    } finally {
      setBusy(null);
    }
  };
  /** Opens the sign-in window. Must be called straight from a click. */
  const withPass = (job: () => Promise<void>) => {
    machine?.pad("waiting");
    return run("Waiting for the sign-in window", ["Sign-in window", "Waiting"], job);
  };

  const joinNow = () => withPass(async () => {
    const a = await openPass(PASS_ORIGIN, { kind: "join", plan: shop.plan });
    setShop({ ...shop, sub: a.sub, user: a.user, cancelled: false, joinedMonth: joined ? shop.joinedMonth : clock!().month });
    say({ tone: "good", words: "You joined. Nothing has been charged." });
    show("You joined", NOTHING, null, true);
  });
  const signIn = () => withPass(async () => {
    const { touch } = await openPass(PASS_ORIGIN, { kind: "visit", sub: shop.sub! });
    setBusy(SETTLING);
    setFlash(["Fingerprint found", "Settling"]);
    const { hash, amount, month } = await settle(shop.sub!, shop.plan, touch);
    const settled: Mark = { month, kind: amount > 0n ? "paid" : "free", hash };
    setShop({ ...shop, last: touch, marks: addMark(shop.marks, settled) });
    say({ tone: "good", words: amount > 0n ? `You showed up, so ${money(amount)} went to ${APP}.` : "You showed up. This month is free.", hash });
    show("Fingerprint found", amount > 0n ? `Paid ${money(amount)}` : "Free", receiptFor(settled, monthName(month)), true);
  });
  const cancelNow = () => withPass(async () => {
    await openPass(PASS_ORIGIN, { kind: "cancel", sub: shop.sub! });
    setShop({ ...shop, cancelled: true });
    say({ tone: "good", words: `You cancelled. ${APP} had no say.` });
    show("You cancelled", "Goodbye", null);
  });
  /** A cheat should end in a refusal. Anything Stellar did not refuse is reported as it is. */
  const cheat = (label: string, fingerprint: string, makeTouch: () => Promise<Touch>) =>
    run(label, [`${APP} asks for`, `${money(PRICE)}?`], () => tryCheat(fingerprint, makeTouch));
  const tryCheat = async (fingerprint: string, makeTouch: () => Promise<Touch>) => {
    const month = clock!().month, { sub, plan: planId, user: customer } = shop;
    const failed = (hash: string) => {
      say({ tone: "problem", words: "That charge went through. It should not have.", hash });
      show("Charged", money(PRICE), null);
    };
    const touch = await makeTouch();
    try {
      return failed((await charge(sub!, planId, touch)).hash);
    } catch (e) {
      if (!(e instanceof ContractRefusal)) throw e;
      // You may have cancelled on the sign-in page, where this page cannot see it. Stellar's answer settles it.
      const cancelled = shop.cancelled || e.code === ERR.Cancelled;
      setShop({ ...shop, cancelled, marks: addMark(shop.marks, { month, kind: "refused" }) });
      setBusy("Stellar says no. Sending it anyway, so the refusal is on record");
      setFlash(["Stellar says", "No"]);
      const record = await recordRefused({ sub: sub!, plan: planId, user: customer! }, touch).catch(() => null);
      if (record && !record.refused) return failed(record.hash);
      const hash = record?.hash;
      say({ tone: "refused", words: `Refused. ${explain(e)} ${APP} got nothing.`, ...(hash ? { hash } : {}) });
      const why = cancelled ? `You cancelled, so ${APP} gets nothing.`
        : e.code === ERR.AlreadyBilled ? "This month is already settled."
          : "Not your sign-in for this month.";
      sound.refused();
      show("No fingerprint", "Refused", receipt(monthName(month), fingerprint, "Refused", NOTHING, why, hash));
    }
  };

  const [task, detail] = !clock ? [`Opening ${APP}`, "Reading it from the Stellar test network."]
    : !joined ? ["Start your free month", `${APP} is a made-up app with ten-minute Pilates classes. ${money(PRICE)} for each month you use it.`]
      : shop.cancelled ? ["You cancelled", `${APP} can still try to charge you. See what happens.`]
        : signedIn ? ["Now forget about it", `You showed up this month. Wait for the next one, and don’t sign in.`]
          : mark?.kind === "refused" ? ["Refused", "Sign in when you want to see a fair charge."]
            : now.month === shop.joinedMonth ? ["This month is free", `Sign in to use ${APP}. Or stay away, and see if it can charge you.`]
              : ["You haven’t come yet", `It is a new month and you have not signed in. Let ${APP} try to take the money.`];
  const forgot = active && !signedIn && mark?.kind !== "refused" && now.month !== shop.joinedMonth;
  const mainAction = !joined || shop.cancelled ? joinNow : signIn;
  const stuck = !!busy || !clock;

  return (
    <>
      <TopBar>
        <button type="button" disabled={!!busy} onClick={() => setShop(null)}>Start over</button>
      </TopBar>
      <main className="scene demo" id="top">
        <Stage onMachine={onMachine} pad={{ "aria-label": "Fingerprint pad", disabled: stuck || (active && signedIn), onClick: mainAction }} />
        <div className="story">
          <h1>{task}</h1>
          <p className="lead">{detail}</p>
          <Notes notes={notes} busy={busy} />
          <div className="sides">
            <section>
              <h2>You</h2>
              {(!joined || shop.cancelled) && <button type="button" className="dark" disabled={stuck} onClick={joinNow}>{joined ? "Join again" : "Start my free month"}</button>}
              {active && !signedIn && <button type="button" className={forgot ? "soft" : "dark"} disabled={stuck} onClick={signIn}>Sign in to {APP}</button>}
              {active && signedIn && <p>You are in. Lie back, knees up, and breathe out slowly.</p>}
              {active && <button type="button" className="text" disabled={stuck} onClick={cancelNow}>Cancel subscription</button>}
              {balance !== null && <p className="sum">Your pass holds <b>{money(balance)}</b></p>}
            </section>
            <section>
              <h2>{APP}</h2>
              {!joined ? <p>It has no way to charge you yet.</p> : <>
                <button type="button" className={forgot || shop.cancelled ? "dark" : "soft"} disabled={stuck} onClick={() => cheat("Faking your sign-in and sending the charge", "Faked", () => fakeVisit(shop.sub!, shop.plan))}>Charge without a sign-in</button>
                <button type="button" className="soft" disabled={stuck || !shop.last} onClick={() => cheat("Sending your old sign-in", "Used before", async () => shop.last!)}>Reuse your last sign-in</button>
                {!shop.last && <p className="hint">You have not signed in yet, so there is nothing to reuse.</p>}
              </>}
              <p className="sum">It has earned <b>{money(PRICE * BigInt(earned))}</b></p>
            </section>
          </div>
          {clock && <Months month={now.month} timeLeft={timeLeft} share={now.secondsLeft / MONTH_SECS} joinedMonth={joined ? shop.joinedMonth : null} marks={shop.marks} />}
          {footer}
        </div>
      </main>
    </>
  );
}

/** One mark for each month: a fingerprint if you came, an empty space if you did not. */
function Months({ month, timeLeft, share, joinedMonth, marks }: { month: number; timeLeft: string; share: number; joinedMonth: number | null; marks: Mark[] }) {
  const base = joinedMonth ?? month; // the month you joined is your month 1
  const first = Math.max(base, month - 5);
  return (
    <section className="calendar" aria-label="Your months">
      <p>Month {month - base + 1} ends in <b>{timeLeft}</b>. A month lasts {MONTH_SECS / 60} minutes here.</p>
      <progress value={share} aria-hidden="true" />
      <ol>
        {Array.from({ length: 7 }, (_, i) => first + i).map((m) => {
          const mark = marks.find((x) => x.month === m), came = mark?.kind === "paid" || mark?.kind === "free";
          const state = came ? "came" : mark ? "refused" : m < month ? "away" : "ahead";
          const words = { came: mark?.kind === "paid" ? money(PRICE) : "Free", refused: "Refused", away: NOTHING, ahead: "" }[state];
          return (
            <li key={m} className={state} aria-current={m === month ? "true" : undefined} aria-label={`Month ${m - base + 1}: ${words || "not over yet"}`}>
              <span className="dot">{came ? <svg viewBox="-50 -50 100 100" aria-hidden="true"><path d={FINGERPRINT} /></svg> : m - base + 1}</span>
              <span>{words}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Notes({ notes, busy }: { notes: Note[]; busy: string | null }) {
  const line = (n: Note, older: boolean) => (
    <p key={n.id} className={`${n.tone}${older ? " older" : ""}`}>
      {n.words} {n.hash && <a href={`${NETWORK.explorer}/tx/${n.hash}`} target="_blank" rel="noreferrer">See it on Stellar</a>}
    </p>
  );
  const [latest, ...older] = notes;
  return (
    <div className="notes">
      <div aria-live="polite">
        {busy && <p className="busy">{busy}…</p>}
        {latest && line(latest, false)}
      </div>
      {older.length > 0 && <details><summary>Earlier results</summary>{older.map((n) => line(n, true))}</details>}
    </div>
  );
}
