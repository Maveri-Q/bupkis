import { useEffect, useRef, useState } from "react";
import { Logo } from "../brand/Logo.tsx";
import { ERR, balanceOf, explain, loadPlan, money, monthClock, type Touch } from "../billing/billing.ts";
import { WindowClosed, openPass } from "../bridge.ts";
import { NETWORK } from "../network.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { ContractRefusal } from "../stellar/client.ts";
import { MONTH_SECS, PRICE, addMark, charge, fakeVisit, openShop, recordRefused, savedShop, saveShop, type Mark, type Saved } from "./desk.ts";
import { Landing } from "./Landing.tsx";

type Clock = () => { month: number; secondsLeft: number };
type Note = { id: number; tone: "good" | "refused" | "problem"; words: string; hash?: string };

export function ShopPage() {
  const [shop, setShopState] = useState<Saved | null>(savedShop);
  const [clock, setClock] = useState<Clock | null>(null);
  const [now, setNow] = useState({ month: 0, secondsLeft: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [side, setSide] = useState<"app" | "desk">("app"); // on a phone, one side shows at a time
  const noteId = useRef(0);

  const setShop = (s: Saved | null) => { saveShop(s); setShopState(s); };
  const say = (n: Omit<Note, "id">) => setNotes((old) => [{ id: ++noteId.current, ...n }, ...old].slice(0, 5));

  const plan = shop?.plan;
  useEffect(() => {
    if (plan === undefined) return;
    let live = true;
    loadPlan(plan).then(monthClock).then((c) => { if (live) { setClock(() => c); setNow(c()); } })
      .catch((e: unknown) => { if (live) say({ tone: "problem", words: explain(e) }); });
    return () => { live = false; };
  }, [plan]);
  useEffect(() => {
    if (!clock) return;
    const t = setInterval(() => setNow(clock()), 1000);
    return () => clearInterval(t);
  }, [clock]);
  const user = shop?.user;
  useEffect(() => { if (user) balanceOf(user).then(setBalance).catch(() => setBalance(null)); }, [user, notes]);

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try { await job(); } catch (e) { say({ tone: e instanceof WindowClosed ? "good" : "problem", words: explain(e) }); } finally { setBusy(null); }
  };
  /** A cheat should end in a refusal. Anything Stellar did not refuse is reported as it is. */
  const cheat = (label: string, makeTouch: () => Promise<Touch>) => run(label, async () => {
    const month = clock!().month, { sub, plan: planId, user: customer } = shop!;
    const failed = (hash: string) => say({ tone: "problem", words: "That charge went through. It should not have.", hash });
    const touch = await makeTouch();
    try {
      return failed((await charge(sub!, touch)).hash);
    } catch (e) {
      if (!(e instanceof ContractRefusal)) throw e;
      // They may have cancelled on the sign-in page, where this page cannot see it. Stellar's answer settles it.
      setShop({ ...shop!, cancelled: shop!.cancelled || e.code === ERR.Cancelled, marks: addMark(shop!.marks, { month, kind: "refused" }) });
      setBusy("Stellar says no. Sending it anyway, so the refusal is on record");
      const record = await recordRefused({ sub: sub!, plan: planId, user: customer! }, touch).catch(() => null);
      if (record && !record.refused) return failed(record.hash);
      say({ tone: "refused", words: `Refused. ${explain(e)} The seller got nothing.`, ...(record ? { hash: record.hash } : {}) });
    }
  });

  if (!shop) {
    return (
      <Landing footer={<Footer />} start={
        <div className="start">
          <button className="big" disabled={!!busy} onClick={() => run("Opening the shop on the test network, about 20 seconds", async () => {
            const id = await openShop();
            setShop({ plan: id, joinedMonth: 0, sub: null, user: null, cancelled: false, last: null, marks: [] });
            window.scrollTo(0, 0);
          })}>Try it</button>
          <p>You play both sides: a customer who forgets, and a seller who wants the money anyway. It takes about five minutes, with pretend money.</p>
          <Notes notes={notes} busy={busy} />
        </div>
      } />
    );
  }

  const joined = shop.sub !== null;
  const mark = shop.marks.find((m) => m.month === now.month);
  const signedIn = mark?.kind === "paid" || mark?.kind === "free";
  const earned = shop.marks.filter((m) => m.kind === "paid").length;
  const active = joined && !shop.cancelled;

  const joinNow = () => run("Waiting for the sign-in window", async () => {
    const a = await openPass(PASS_ORIGIN, { kind: "join", plan: shop.plan });
    setShop({ ...shop, sub: a.sub, user: a.user, cancelled: false, joinedMonth: joined ? shop.joinedMonth : clock!().month });
    say({ tone: "good", words: "You joined. Nothing has been charged." });
  });
  const signIn = () => run("Waiting for the sign-in window", async () => {
    const { touch } = await openPass(PASS_ORIGIN, { kind: "visit", sub: shop.sub! });
    setBusy("Settling this month");
    const month = clock!().month;
    const { hash, amount } = await charge(shop.sub!, touch);
    setShop({ ...shop, last: touch, marks: addMark(shop.marks, { month, kind: amount > 0n ? "paid" : "free", hash }) });
    say({ tone: "good", words: amount > 0n ? `You showed up, so ${money(amount)} went to the seller.` : "You showed up. This month is free.", hash });
  });
  const cancelNow = () => run("Waiting for the sign-in window", async () => {
    await openPass(PASS_ORIGIN, { kind: "cancel", sub: shop.sub! });
    setShop({ ...shop, cancelled: true });
    say({ tone: "good", words: "You cancelled. The seller had no say." });
  });

  const refusedNow = mark?.kind === "refused";
  const task = !joined ? "Start your free month as the customer"
    : shop.cancelled ? "You cancelled. The seller can try, but can't charge you"
      : signedIn ? "Now forget about it, and wait for next month"
        : refusedNow ? "Refused. Come back and sign in to see a fair charge"
          : "You forgot to come. As the seller, try to take the money";

  return (
    <main className="demo">
      <header className="bar">
        <Logo />
        <button className="reset" disabled={!!busy} onClick={() => { setShop(null); setClock(null); setNotes([]); setBalance(null); }}>Start over</button>
      </header>
      {!clock ? <p className="loading">Reading the shop from the test network…</p> : (
        <>
          <h1>{task}</h1>
          <Card month={now.month} secondsLeft={now.secondsLeft} joinedMonth={joined ? shop.joinedMonth : null} marks={shop.marks} />
          <Notes notes={notes} busy={busy} />
          <div className="switch" role="group" aria-label="Which side to show">
            <button aria-pressed={side === "app"} onClick={() => setSide("app")}>Customer</button>
            <button aria-pressed={side === "desk"} onClick={() => setSide("desk")}>Seller</button>
          </div>
          <div className={`sides show-${side}`}>
            <section className="app">
              <h2>Stretch, a ten-minute daily stretch</h2>
              <p className="who">What the customer sees</p>
              {!joined && <>
                <p>{money(PRICE)} for each month you use it. The first month is free.</p>
                <button disabled={!!busy} onClick={joinNow}>Start my free month</button>
              </>}
              {active && (signedIn
                ? <p>You are in. Reach up, hold for five breaths, then fold forward slowly.</p>
                : <>
                  <p>Sign in to open this month's stretches.</p>
                  <button disabled={!!busy} onClick={signIn}>Sign in to Stretch</button>
                </>)}
              {active && <button className="quiet" disabled={!!busy} onClick={cancelNow}>Cancel subscription</button>}
              {joined && shop.cancelled && <>
                <p>You are not subscribed any more.</p>
                <button disabled={!!busy} onClick={joinNow}>Join again</button>
              </>}
              {balance !== null && <p className="sum">Your pass holds <b>{money(balance)}</b></p>}
            </section>

            <section className="desk">
              <h2>Take their money, if you can</h2>
              <p className="who">What the seller sees</p>
              {!joined ? <p>No customers yet. Start the free month first.</p> : <>
                <p>{shop.cancelled ? "Your customer cancelled. You would like one more month out of them." : signedIn ? "Your customer came this month, and it is settled. Try to charge again." : "Your customer has not come this month. You would like the money anyway."}</p>
                <button disabled={!!busy} onClick={() => cheat("Faking a sign-in and sending the charge", () => fakeVisit(shop.sub!, shop.plan))}>Charge without a sign-in</button>
                <button disabled={!!busy || !shop.last} onClick={() => cheat("Sending the old sign-in", async () => shop.last!)}>Reuse their last sign-in</button>
                {!shop.last && <p className="hint">They have not signed in yet, so there is nothing to reuse.</p>}
              </>}
              <p className="sum">You have earned <b>{money(PRICE * BigInt(earned))}</b></p>
            </section>
          </div>
        </>
      )}
      <Footer />
    </main>
  );
}

const Footer = () => (
  <footer>
    <p>Stellar test network only, with pretend money. Not audited. <a href={`${PASS_ORIGIN}/pass/`} target="_blank" rel="noreferrer">Open your pass</a></p>
  </footer>
);

/** The attendance card: a stamp for each month they came, and an empty box for each they did not. */
function Card({ month, secondsLeft, joinedMonth, marks }: { month: number; secondsLeft: number; joinedMonth: number | null; marks: Mark[] }) {
  const base = joinedMonth ?? month; // the month they joined is their month 1
  const first = Math.max(joinedMonth ?? month, month - 6);
  const boxes = Array.from({ length: 8 }, (_, i) => first + i);
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;
  return (
    <section className="card" aria-label="Attendance card">
      <p className="clock">Month {month - base + 1} ends in <b>{clock}</b>. A month lasts {MONTH_SECS / 60} minutes here.</p>
      <div className="left" aria-hidden="true"><i style={{ width: `${(100 * secondsLeft) / MONTH_SECS}%` }} /></div>
      <ol>
        {boxes.map((m) => {
          const mark = marks.find((x) => x.month === m);
          const past = joinedMonth !== null && m < month;
          const state = mark?.kind === "paid" || mark?.kind === "free" ? "came" : past || mark ? "away" : "ahead";
          return (
            <li key={m} className={`${state}${m === month ? " now" : ""}`} aria-current={m === month ? "true" : undefined}>
              <span className="name"><span className="word">Month </span>{m - base + 1}</span>
              {state === "came" && <span className="stamp">Came</span>}
              {mark?.kind === "refused" && <span className="stamp no">Refused</span>}
              <span className="cost">{mark?.kind === "paid" ? money(PRICE) : mark?.kind === "free" ? "Free" : state === "away" ? "No charge" : ""}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Notes({ notes, busy }: { notes: Note[]; busy: string | null }) {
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
