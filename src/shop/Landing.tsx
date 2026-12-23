import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PHONE, type Machine } from "../machine/machine.ts";
import type { Receipt } from "../machine/receipts.ts";
import { sound } from "../machine/sound.ts";
import { Stage } from "../machine/Stage.tsx";
import { APP, DOLLARS } from "./example.ts";
import { TopBar } from "./TopBar.tsx";
import { EXAMPLE_YEAR, MONTHS, paidMonths, toggleMonth, yearCost } from "./year.ts";

const STUDY = "https://marketing.wharton.upenn.edu/wp-content/uploads/2026/02/Strulov-Shlain-Avner-PAPER-Subscriptions.pdf";
const SLACK = "https://slack.com/help/articles/218915077-fair-billing-policy";
const HOLD_SECS = 0.8;
const HELLO = `${APP} is a made-up $${DOLLARS} app. Try it for a few months.`;

const monthReceipt = (month: number, used: boolean): Receipt => ({
  kind: "month", app: APP, when: MONTHS[month]!, signed: used,
  rows: [["Monthly plan", `$${DOLLARS}.00`], ["Your fingerprint", used ? "Found" : "None"], ["Charge", used ? "Paid" : "Refused"]],
  amount: used ? `$${DOLLARS}.00` : "$0.00",
  line: used ? "You showed up, so it’s fair." : "You never showed up. Nothing to pay.",
  words: used ? ["Your fingerprint", "said yes."] : ["No fingerprint,", "no charge."],
});
const yearReceipt = (came: boolean[]): Receipt => ({ kind: "year", app: APP, came, price: DOLLARS });
const spent = (came: boolean[]) => yearCost(came, DOLLARS);

/** The part of the story in view: the monthly question, the year, or the case for businesses. */
type Chapter = "month" | "year" | "business";

/** The opening page. `onStart` opens the real demo. */
export function Landing({ onStart, footer }: { onStart: () => void; footer: ReactNode }) {
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [year, setYear] = useState(EXAMPLE_YEAR);
  const [question, setQuestion] = useState(`Did you use ${APP} in January?`);
  const [hint, setHint] = useState(HELLO);
  const [busy, setBusy] = useState(true);
  const machine = useRef<Machine | null>(null);
  const chapter = useRef<Chapter>("month");
  const yearRef = useRef<HTMLElement>(null), businessRef = useRef<HTMLElement>(null);

  const ask = (so_far: boolean[]) => {
    const m = machine.current, month = MONTHS[so_far.length], { ordinary, here } = spent(so_far);
    m?.pad("idle");
    if (!month) {
      setQuestion(`Your year: $${here} instead of $${ordinary}.`);
      setHint("Scroll down to see it on one receipt.");
      m?.show("Your year", `$${here}`);
      return;
    }
    setQuestion(`Did you use ${APP} in ${month}?`);
    m?.show(month, `Take $${DOLLARS}?`);
    setBusy(false);
  };
  const answer = (used: boolean) => {
    const m = machine.current, next = [...answers, used], { ordinary, here } = spent(next);
    setBusy(true);
    setAnswers(next);
    if (next.length >= 3) setYear(MONTHS.map((_, i) => next[i] ?? false));
    setQuestion(used ? `You used it, so $${DOLLARS} is fair.` : `${APP} asked for $${DOLLARS} and got nothing.`);
    setHint(`You’ve paid $${here}. An ordinary app would have taken $${ordinary}.`);
    if (used) sound.accepted(); else sound.refused();
    m?.pad(used ? "accepted" : "idle");
    m?.show(used ? "Fingerprint found" : "No fingerprint", used ? `Paid $${DOLLARS}` : "Refused");
    m?.print(monthReceipt(answers.length, used), () => setTimeout(() => { if (chapter.current === "month") ask(next); }, 500));
  };
  const read = () => {
    machine.current?.show("Hold still", "Reading");
    machine.current?.hold(HOLD_SECS, () => latest.current.answer(true));
  };
  const letGo = () => {
    if (!machine.current?.release()) return;
    ask(answers);
    setHint("Hold it a little longer.");
  };
  const open = (now: Chapter) => {
    const m = machine.current;
    chapter.current = now;
    if (!m) return;
    m.release();
    m.pad("idle");
    if (now === "month") {
      m.print(answers.length ? monthReceipt(answers.length - 1, answers.at(-1)!) : monthReceipt(11, false));
      ask(answers);
    } else if (now === "year") {
      m.show("One year", `$${spent(year).here}`);
      m.load(yearReceipt(year));
    } else {
      m.show("For businesses", "Fewer no’s");
      m.print({ kind: "study" });
    }
  };
  const latest = useRef({ answer, open }); // for callbacks that outlive one render
  latest.current = { answer, open };

  const follow = useCallback(() => {
    const seen = (el: HTMLElement) => (innerHeight - el.getBoundingClientRect().top) / innerHeight;
    const intoYear = seen(yearRef.current!), now = seen(businessRef.current!) > 0.7 ? "business" : intoYear > 0.35 ? "year" : "month";
    if (now !== chapter.current) latest.current.open(now);
    if (now === "year") machine.current?.feed((intoYear - 0.35) / 0.75);
    fadeUnderTop();
  }, []);
  useEffect(() => {
    addEventListener("scroll", follow, { passive: true });
    return () => removeEventListener("scroll", follow);
  }, [follow]);

  const onMachine = useCallback((m: Machine | null) => {
    machine.current = m;
    if (!m) return;
    m.show(MONTHS[0]!, `Take $${DOLLARS}?`);
    m.print(monthReceipt(11, false));
    setBusy(false);
    chapter.current = "month";
    follow(); // the page may open part-way down
  }, [follow]);

  const change = (month: number) => {
    const next = toggleMonth(year, month);
    setYear(next);
    if (chapter.current !== "year") return;
    machine.current?.redraw(yearReceipt(next));
    machine.current?.show("One year", `$${spent(next).here}`);
  };

  return (
    <>
      <TopBar>
        <a href="#year">Your year</a>
        <a href="#business">For businesses</a>
        <a href="/judge/">For judges</a>
        <button type="button" className="dark go" onClick={onStart}>Try it for real</button>
      </TopBar>
      <main className="scene" id="top">
        <Stage onMachine={onMachine} pad={{
          "aria-label": "Fingerprint pad: press and hold if you used the app",
          disabled: busy,
          onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); read(); },
          onPointerUp: letGo, onPointerCancel: letGo,
          onContextMenu: (e) => e.preventDefault(),
          onKeyDown: (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); read(); } },
        }} />
        <div className="story">
          <section className="chapter opening">
            <h1 aria-label="No show, no charge.">
              {["No", "show,", "no", "charge."].map((word, i) => <span key={i}>{word}{i === 1 ? <br /> : " "}</span>)}
            </h1>
            <p className="lead">Subscriptions that can only charge you for a month you used. Your fingerprint is the proof.</p>
            <div className="ask">
              <p className="question" aria-live="polite">{question}</p>
              <div className="pair">
                <button type="button" className="soft" disabled={busy} onClick={() => answer(false)}>I forgot</button>
                <button type="button" className="dark" disabled={busy} onClick={() => { setBusy(true); read(); }}>I used it</button>
              </div>
              <p className="hint">{hint}</p>
            </div>
          </section>

          <section className="chapter" id="year" ref={yearRef}>
            <div className="held">
              <h2>Twelve months.<br />You pay for {paidMonths(year)}.</h2>
              <p className="lead">An ordinary app takes ${spent(year).ordinary} and hopes you forget. Here it is ${spent(year).here}, because an empty month costs nothing.</p>
              <ol className="months" aria-label="Tap a month to change it">
                {MONTHS.map((name, i) => (
                  <li key={name}>
                    <button type="button" aria-pressed={year[i]} aria-label={`${name}: ${year[i] ? `came, $${DOLLARS}` : "stayed away, $0"}`} onClick={() => change(i)}>{name.slice(0, 3)}</button>
                  </li>
                ))}
              </ol>
              <p className="hint">Tap a month to add or remove a visit.</p>
            </div>
          </section>

          <section className="chapter" id="business" ref={businessRef}>
            <div className="held">
              <h2>More people say yes<br />when forgetting is free.</h2>
              <p className="lead">In <a href={STUDY} target="_blank" rel="noreferrer">a study of over a million readers</a>, 35% fewer people started a trial when it renewed by itself. To be fair, those trials still earned slightly more per reader.</p>
            </div>
          </section>
        </div>
      </main>

      <section className="plain steps">
        <h2>What happens each month</h2>
        <ol>
          <li><h3>Stellar makes a new stamp</h3><p>It is random and did not exist before, so nobody can sign for a month early.</p></li>
          <li><h3>You sign in, or you don’t</h3><p>Your fingerprint signs this month’s stamp. You do it to open the app, not to pay a bill.</p></li>
          <li><h3>The app asks for the money</h3><p>With your sign-in, the month is paid. Without it, or with an old one, Stellar refuses the charge.</p></li>
          <li><h3>Free trials work the same way</h3><p>Forget one, and it never turns into a charge. The first paid month needs your sign-in too.</p></li>
        </ol>
      </section>

      <section className="plain why">
        <h2>Why a company would choose this</h2>
        <ul>
          <li><h3>A promise customers can check</h3><p>Slack already <a href={SLACK} target="_blank" rel="noreferrer">gives credit for members who stop using it</a>, but you have to trust Slack to do it. Here the contract does it, and the company can’t switch it off.</p></li>
          <li><h3>Proof behind every charge</h3><p>Each payment carries the customer’s own sign-in from that month. The money goes straight to the company, and Bupkis takes no cut.</p></li>
          <li><h3>Made for apps people open</h3><p>It suits fitness, languages, courses and small tools. It does not suit storage, insurance, or anything used without signing in.</p></li>
        </ul>
      </section>

      <section className="plain add">
        <h2>How an app adds it</h2>
        <ol>
          <li><h3>Set a price</h3><p>For example, ${DOLLARS} a month with the first month free.</p></li>
          <li><h3>People sign in with a fingerprint</h3><p>They do it when they come to use the app. There is nothing extra to remember.</p></li>
          <li><h3>Ask for the money</h3><p>No sign-in that month, no payment.</p></li>
        </ol>
        <details>
          <summary className="soft">See the code</summary>
          <pre tabIndex={0} aria-label="Example code"><code>{`// on the server, once
const plan = await openPlan(company, { dollars: 9, freeMonths: 1 });

// on the page, when the customer signs in
const visit = await signIn(SIGN_IN_PAGE, sub);

// on the server: Stellar refuses it if they didn't come this month
await charge(company, plan, sub, visit);`}</code></pre>
        </details>
      </section>

      <section className="plain last">
        <h2>Forget on purpose.</h2>
        <p className="lead">Join {APP}, then let it try to charge you. Every charge is sent to Stellar for real, with pretend money. It takes about three minutes.</p>
        <button type="button" className="dark" onClick={onStart}>Try it for real</button>
        {footer}
      </section>
    </>
  );
}

/** Words fade before they slide under the bar at the top, or under the machine on a phone. */
function fadeUnderTop(): void {
  const phone = innerWidth < PHONE, edge = phone ? document.querySelector(".stage")!.clientHeight - 60 : 50;
  for (const el of document.querySelectorAll<HTMLElement>(".chapter :is(h1, h2, .lead, .ask, .months, .hint)")) {
    const shown = Math.max(0, Math.min(1, (el.getBoundingClientRect().top - edge) / (phone ? 45 : 70)));
    el.style.opacity = String(shown);
    el.style.visibility = shown === 0 ? "hidden" : "";
  }
}
