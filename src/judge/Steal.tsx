import { useEffect, useState } from "react";
import { BILLING, balanceOf, explain, money, type Touch } from "../billing/billing.ts";
import type { Machine } from "../machine/machine.ts";
import { sound } from "../machine/sound.ts";
import { NETWORK } from "../network.ts";
import { PRICE } from "../shop/desk.ts";
import { APP } from "../shop/example.ts";
import { receipt } from "../shop/slip.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { thisMonth, tryCharge, why } from "./charging.ts";
import { forge, type Choices } from "./forge.ts";
import { Link } from "./JudgePage.tsx";
import type { Leftover } from "./story.ts";

const QUESTIONS: { [K in keyof Choices]: { ask: string; picks: [Choices[K], string][] } } = {
  signature: { ask: "Who signs it?", picks: [["own", `${APP}’s own key`], ["copied", "Copy Ada’s old signature"]] },
  month: { ask: "Which month is it for?", picks: [["now", "This month"], ["paid", "The month she paid"]] },
  page: { ask: "Where does it say it was made?", picks: [["ada", "Ada’s sign-in page"], ["app", `${APP}’s own website`]] },
  touched: { ask: "Does it say someone touched the device?", picks: [["yes", "Yes"], ["no", "No"]] },
};
const BEST_FAKE: Choices = { signature: "own", month: "now", page: "ada", touched: "yes" };

/** The judge plays the dishonest company, against a customer whose key no longer exists. */
export function Steal({ target, machine }: { target: Leftover | null; machine: Machine | null }) {
  const [choices, setChoices] = useState(BEST_FAKE);
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);
  const [answer, setAnswer] = useState<{ words: string; record?: "coming" | "missing"; hash?: string | undefined } | null>(null);
  const [left, setLeft] = useState<bigint | null>(null);
  useEffect(() => {
    setTries(0);
    setAnswer(null);
    setLeft(null);
    if (target) balanceOf(target.user).then(setLeft).catch(() => setLeft(null));
  }, [target]);

  const attack = async () => {
    if (!target) return;
    setBusy(true);
    setAnswer(null);
    machine?.show("You ask for", `${money(PRICE)}?`);
    try {
      const touch: Touch = await forge(choices, { now: await thisMonth(target), old: target.old, adaPage: PASS_ORIGIN, appPage: location.origin });
      const got = await tryCharge(target, touch, (reason) => {
        setTries((n) => n + 1);
        setAnswer({ words: `Refused. ${why(reason)} You got nothing.`, record: "coming" });
        sound.refused();
        machine?.show("You took", money(0n));
      });
      setLeft(await balanceOf(target.user));
      if (got.taken) {
        setAnswer({ words: `It worked. You took ${money(PRICE)}, and you have found a hole in Bupkis.`, hash: got.hash });
        return machine?.show("You took", money(PRICE));
      }
      setAnswer({ words: `Refused. ${why(got.reason)} You got nothing.`, hash: got.hash, ...(got.hash ? {} : { record: "missing" as const }) });
      machine?.print(receipt("Your try", "Faked", "Refused", money(0n), "No fingerprint, no charge.", got.hash, "Ada’s"));
    } catch (e) {
      setAnswer({ words: explain(e) });
      machine?.show("It stopped", "Try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="steal" aria-labelledby="steal">
      <h2 id="steal">Try to steal the {money(PRICE)}</h2>
      <p className="lead">{target
        ? `You are ${APP} now. Ada’s key has been thrown away, so nobody can sign in as her, not even this page. Build a fake and charge her.`
        : `Run the story first. It leaves you a customer to steal from: Ada, who has already paid once and has now forgotten ${APP}.`}</p>
      {(Object.keys(QUESTIONS) as (keyof Choices)[]).map((q) => (
        <fieldset key={q} disabled={!target || busy}>
          <legend>{QUESTIONS[q].ask}</legend>
          <div className="picks">
            {QUESTIONS[q].picks.map(([value, label]) => (
              <label key={value}>
                <input type="radio" name={q} checked={choices[q] === value} onChange={() => setChoices({ ...choices, [q]: value })} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <button type="button" className="dark" disabled={!target || busy} onClick={attack}>Take {money(PRICE)} from Ada</button>
      <div className="notes" aria-live="polite">
        {busy && !answer && <p className="busy">Asking Stellar for the money…</p>}
        {answer && <p>{answer.words}<Link hash={answer.hash} /></p>}
        {answer?.record === "coming" && <p className="busy">Putting the refusal on public record…</p>}
        {answer?.record === "missing" && <p className="busy">Stellar was too slow to record this one. Try again for a link.</p>}
      </div>
      {target && left !== null && <p className="hint">Ada still has {money(left)}. Your tries so far: {tries}.</p>}
      {target && (
        <details>
          <summary className="hint">Use your own tools instead</summary>
          <p className="hint">Anyone may call <code>bill</code> on the billing contract. Make it pay for this subscription, and you have broken Bupkis.</p>
          <dl>
            <dt>Billing contract</dt><dd><a href={`${NETWORK.explorer}/contract/${BILLING}`} target="_blank" rel="noreferrer">{BILLING}</a></dd>
            <dt>Subscription</dt><dd>{target.sub}</dd>
            <dt>Ada’s account</dt><dd><a href={`${NETWORK.explorer}/contract/${target.user}`} target="_blank" rel="noreferrer">{target.user}</a></dd>
          </dl>
        </details>
      )}
    </section>
  );
}
