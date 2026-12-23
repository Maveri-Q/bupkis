import { useCallback, useState } from "react";
import { explain, money } from "../billing/billing.ts";
import type { Machine } from "../machine/machine.ts";
import { sound } from "../machine/sound.ts";
import { Stage } from "../machine/Stage.tsx";
import { NETWORK } from "../network.ts";
import { PRICE } from "../shop/desk.ts";
import { APP } from "../shop/example.ts";
import { receipt } from "../shop/slip.ts";
import { TopBar } from "../shop/TopBar.tsx";
import { Steal } from "./Steal.tsx";
import { ORDER, STEPS, runStory, type Leftover, type Result, type StepId } from "./story.ts";

type Progress = Partial<Record<StepId, { detail: string; result?: Result }>>;
const NOTHING = money(0n);
const slip = (when: string, fingerprint: string, result: string, amount: string, line: string, hash?: string) =>
  receipt(when, fingerprint, result, amount, line, hash, "Ada’s");

/** What the machine prints for a finished step. */
function slipFor(step: StepId, { ok, hash }: Result) {
  if (step === "join") return slip("New", "None", "None yet", NOTHING, "Nothing to pay until she shows up.");
  if (step === "total") return null;
  if (!ok) return slip("Check", "?", "Unexpected", "?", "This is not what should happen.", hash);
  if (step === "visit") return slip("Month 1", "Found", "Paid", money(PRICE), "She showed up, so it’s fair.", hash);
  if (step === "twice") return slip("Month 1", "Used before", "Refused", NOTHING, "This month is already paid.", hash);
  if (step === "forgot") return slip("Month 2", "Last month’s", "Refused", NOTHING, "She never showed up.", hash);
  return slip("Month 1", "Faked", "Refused", NOTHING, "Not her sign-in for this month.", hash);
}

export const Link = ({ hash }: { hash: string | undefined }) =>
  hash ? <> <a href={`${NETWORK.explorer}/tx/${hash}`} target="_blank" rel="noreferrer">See it on Stellar</a></> : null;

const MARK = { waiting: "", running: "M12 3a9 9 0 0 1 9 9", passed: "m8 12.300 2.700 2.700L16 9.500", failed: "m9 9 6 6M15 9l-6 6" };

/** One button plays the whole promise on testnet, with nothing to install and no fingerprint. */
export function JudgePage() {
  const [machine, setMachine] = useState<Machine | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [left, setLeft] = useState<Leftover | null>(null);
  const onMachine = useCallback((m: Machine | null) => { m?.show("Ready", "Press run"); setMachine(m); }, []);

  const run = async () => {
    setProgress({});
    setProblem(null);
    setLeft(null);
    setRunning(true);
    machine?.pad("waiting");
    try {
      const leftover = await runStory({
        started(step, detail) {
          setProgress((p) => ({ ...p, [step]: { detail } }));
          machine?.show(`Check ${ORDER.indexOf(step) + 1} of ${ORDER.length}`, step === "visit" ? "Signing in" : step === "join" ? "Joining" : step === "total" ? "Adding up" : `Take ${money(PRICE)}?`);
        },
        finished(step, result) {
          setProgress((p) => ({ ...p, [step]: { detail: "", result } }));
          const paper = slipFor(step, result);
          if (paper) machine?.print(paper);
          if (step === "visit") sound.accepted(); else if (step !== "join" && step !== "total") sound.refused();
        },
      });
      setLeft(leftover);
      machine?.show("Ada paid", money(PRICE));
    } catch (e) {
      setProblem(explain(e));
      machine?.show("It stopped", "Try again");
    } finally {
      machine?.pad("idle");
      setRunning(false);
    }
  };

  const results = ORDER.map((s) => progress[s]?.result), passed = results.filter((r) => r?.ok).length;
  const done = results.every(Boolean);
  const [title, words] = problem ? ["It stopped early", problem]
    : done ? [`${passed} of ${ORDER.length} passed`, passed === ORDER.length ? `Ada paid only for the month she came. Every refusal is on Stellar, so you can check it without us.` : "Something did not go as it should. The list says what."]
      : running ? ["Running it now", `${results.filter(Boolean).length} of ${ORDER.length} checks done. It takes about two minutes, because a new month has to start.`]
        : ["Check it yourself", `One button plays a customer, Ada, and an app that cheats. It all happens on Stellar’s test network while you watch.`];

  return (
    <>
      <TopBar home="/"><a className="keep" href="/">Back to Bupkis</a></TopBar>
      <main className="scene demo" id="top">
        <Stage onMachine={onMachine} pad={{ "aria-label": "Run the whole story", disabled: running, onClick: run }} />
        <div className="story">
          <h1>{title}</h1>
          <p className="lead" aria-live="polite">{words}</p>
          <button type="button" className={done && !problem ? "soft" : "dark"} disabled={running} onClick={run}>{done || problem ? "Run it again" : "Run the whole story"}</button>
          <ol className="checks">
            {ORDER.map((step) => {
              const p = progress[step], stopped = p && !p.result && !running;
              const state = p?.result ? (p.result.ok ? "passed" : "failed") : p && !stopped ? "running" : "waiting";
              return (
                <li key={step} className={state}>
                  <svg viewBox="0 0 24 24" role="img" aria-label={state}>{state !== "running" && <circle cx="12" cy="12" r="9" />}<path d={MARK[state]} /></svg>
                  <h2>{STEPS[step]}</h2>
                  {p && !stopped && <p>{p.result?.words ?? `${p.detail}…`}<Link hash={p.result?.hash} /></p>}
                </li>
              );
            })}
          </ol>
          <p className="hint">Ada is not a real person, and her key is made in this page so that you don’t need a fingerprint. A real customer’s key stays on their own device. To use yours, <a href="/">try the real demo</a>. Test network, pretend money, not audited.</p>
          <Steal target={left} machine={machine} />
        </div>
      </main>
    </>
  );
}
