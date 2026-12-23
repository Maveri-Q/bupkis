import { useEffect, useState } from "react";
import { Logo } from "../brand/Logo.tsx";
import { FINGERPRINT } from "../brand/fingerprint.ts";
import { TOKEN, balanceOf, explain, loadPlan, loadSub, money, monthClock, type Plan, type Sub } from "../billing/billing.ts";
import { answer, readAsk, type Answer } from "../bridge.ts";
import { cancel, createPass, feePayer, findPass, join, savedPass, showUp, type Pass } from "./account.ts";
import { CEILING_MONTHS } from "./open.ts";

const request = readAsk(location.search);
const framed = window.top !== window.self;
const MINE = "subscriptions";
const mySubs = (): number[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(MINE) ?? "[]");
    return Array.isArray(ids) ? ids.filter((x): x is number => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
};
const remember = (id: number) => localStorage.setItem(MINE, JSON.stringify([...new Set([...mySubs(), id])]));

export function PassPage() {
  const [pass, setPass] = useState(savedPass);
  if (framed) {
    return <main><h1>Open this page on its own</h1><p>Your pass never works inside another website.</p></main>;
  }
  return (
    <main>
      <header>
        <Logo />
        <p>You are on <b>{location.host}</b></p>
      </header>
      {!pass ? <GetPass onDone={setPass} /> : request ? <Request pass={pass} /> : <Home pass={pass} />}
      <footer>Test network only, with pretend money. Not audited.</footer>
    </main>
  );
}

function useJob() {
  const [step, setStep] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (first: string, job: (say: (s: string) => void) => Promise<void>) => {
    setStep(first);
    setProblem(null);
    try { await job(setStep); } catch (e) { setProblem(explain(e)); } finally { setStep(null); }
  };
  return { step, problem, run };
}
/** The black pad at the top. It lights up while the device is waiting for a finger. */
const Reader = ({ on }: { on: boolean }) => (
  <div className="reader" data-on={on} aria-hidden="true"><span><svg viewBox="-50 -50 100 100"><path d={FINGERPRINT} /></svg></span></div>
);
const Status = ({ step, problem }: { step: string | null; problem: string | null }) => (
  <div className="status" aria-live="polite">
    {step && <p className="busy">{step}…</p>}
    {problem && <p className="problem">{problem}</p>}
  </div>
);

function GetPass({ onDone }: { onDone: (p: Pass) => void }) {
  const job = useJob();
  useEffect(() => { feePayer().catch(() => { /* tried again, with the error shown, on the click */ }); }, []);
  return (
    <section>
      <Reader on={!!job.step} />
      <h1>First, make your pass</h1>
      <p>Your pass is an account that opens with your fingerprint, face or device PIN. There is no password and no wallet to install.</p>
      <p>It comes with 100 pretend dollars.</p>
      <button className="dark" disabled={!!job.step} onClick={() => job.run("Getting ready", async (say) => onDone(await createPass(say)))}>Make my pass</button>
      <button className="soft" disabled={!!job.step} onClick={() => job.run("Looking for your pass", async () => onDone(await findPass()))}>I already have one</button>
      <Status {...job} />
    </section>
  );
}

function Request({ pass }: { pass: Pass }) {
  const { ask, from } = request!;
  const host = new URL(from).host;
  const [facts, setFacts] = useState<{ planId: number; plan: Plan; sub: Sub | null } | null>(null);
  const [month, setMonth] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const job = useJob();

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined, gone = false;
    (async () => {
      const sub = ask.kind === "join" ? null : await loadSub(ask.sub);
      const planId = ask.kind === "join" ? ask.plan : sub!.plan;
      const plan = await loadPlan(planId);
      // Prices here are shown in dollars, so a plan in anything else would be shown wrongly. Cancelling is always allowed.
      if (plan.token !== TOKEN && ask.kind !== "cancel") throw new Error("This plan charges in money your pass does not know, so nothing can be agreed here.");
      const clock = await monthClock(plan);
      if (gone) return;
      setMonth(clock().month);
      setFacts({ planId, plan, sub });
      timer = setInterval(() => setMonth(clock().month), 1000); // the cost shown must never be last month's
    })().catch((e: unknown) => setLoadError(explain(e)));
    return () => { gone = true; clearInterval(timer); };
  }, [ask]);

  if (loadError) return <section><h1>This request cannot be shown</h1><p className="problem">{loadError}</p></section>;
  if (!facts) return <section><p className="busy">Reading the request from the network…</p></section>;
  if (done) return <section><Reader on /><h1>{done}</h1><p>You can close this window.</p></section>;
  if (facts.sub && facts.sub.user !== pass.address) {
    return <section><h1>This is not your subscription</h1><p>It belongs to a different pass, so nothing can happen here.</p></section>;
  }

  const finish = (words: string, a: Answer) => {
    setDone(words);
    answer(from, a);
    if (window.opener) setTimeout(() => window.close(), 900);
  };
  const price = money(facts.sub?.price ?? facts.plan.price);

  if (ask.kind === "join") {
    const trial = facts.plan.trial;
    return (
      <section>
        <Reader on={!!job.step} />
        <h1>Subscribe at {host}?</h1>
        <ul className="terms">
          {trial > 0 && <li>{trial === 1 ? "The first month is free." : `The first ${trial} months are free.`} It never turns into a charge unless you sign in again.</li>}
          <li>{trial > 0 ? "After that, you" : "You"} pay <b>{price}</b> for each month you sign in. Months you stay away cost nothing.</li>
          <li>The price stays the same, and they can never take more than {money(facts.plan.price * CEILING_MONTHS)} in total.</li>
          <li>You can cancel here at any time.</li>
        </ul>
        <button className="dark" disabled={!!job.step} onClick={() => job.run("Waiting for your fingerprint", async () => {
          const sub = await join(pass, facts.planId, facts.plan);
          remember(sub);
          finish("You are subscribed", { kind: "join", sub, user: pass.address });
        })}>Subscribe</button>
        <Status {...job} />
      </section>
    );
  }
  if (ask.kind === "cancel") {
    return (
      <section>
        <Reader on={!!job.step} />
        <h1>Cancel your subscription at {host}?</h1>
        <p>It ends straight away. This does not count as signing in, so it costs nothing.</p>
        <button className="dark" disabled={!!job.step} onClick={() => job.run("Waiting for your fingerprint", async () => {
          await cancel(pass, ask.sub);
          finish("Cancelled", { kind: "cancel", sub: ask.sub });
        })}>Cancel subscription</button>
        <Status {...job} />
      </section>
    );
  }
  const sub = facts.sub!;
  const free = BigInt(month) < sub.free_until;
  const settled = sub.billed !== null && sub.billed !== undefined && Number(sub.billed) === month;
  return (
    <section>
      <Reader on={!!job.step} />
      <h1>Sign in to {host}?</h1>
      <p className="cost">{settled ? "This month is already settled, so signing in again costs nothing."
        : free ? "This month is free."
          : <>Signing in lets them charge you <b>{price}</b> for this month.</>}</p>
      <button className="dark" disabled={!!job.step} onClick={() => job.run("Waiting for your fingerprint", async () => {
        finish("You are signed in", { kind: "visit", sub: ask.sub, touch: await showUp(pass, ask.sub, sub.plan, month) });
      })}>Sign in</button>
      <Status {...job} />
    </section>
  );
}

function Home({ pass }: { pass: Pass }) {
  const [money_, setMoney] = useState<bigint | null>(null);
  const [subs, setSubs] = useState<{ id: number; sub: Sub }[] | null>(null);
  const job = useJob();
  const load = async () => {
    const [m, list] = await Promise.all([
      balanceOf(pass.address),
      Promise.all(mySubs().map(async (id) => ({ id, sub: await loadSub(id) }))),
    ]);
    setMoney(m);
    setSubs(list);
  };
  useEffect(() => { void job.run("Reading your account", load); }, []); // once, when the page opens
  return (
    <section>
      <h1>{money_ === null ? "Your pass" : `${money(money_)} in your pass`}</h1>
      {subs?.length === 0 && <p>No subscriptions yet. When you join one, it appears here and you can cancel it here.</p>}
      <ul className="subs">
        {subs?.map(({ id, sub }) => (
          <li key={id}>
            <p><b>Subscription {id}</b>, {money(sub.price)} for each month you sign in</p>
            <p>{money(sub.price * CEILING_MONTHS - sub.left)} paid since you joined. {sub.active ? `They can take at most ${money(sub.left)} more.` : "Cancelled."}</p>
            {sub.active && <button className="soft" disabled={!!job.step} onClick={() => job.run("Waiting for your fingerprint", async (say) => {
              await cancel(pass, id);
              say("Checking");
              await load();
            })}>Cancel subscription</button>}
          </li>
        ))}
      </ul>
      <Status {...job} />
    </section>
  );
}
