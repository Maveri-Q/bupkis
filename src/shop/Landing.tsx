import type { ReactNode } from "react";
import { Logo } from "../brand/Logo.tsx";
import { YearCard } from "./YearCard.tsx";

const STUDY = "https://marketing.wharton.upenn.edu/wp-content/uploads/2026/02/Strulov-Shlain-Avner-PAPER-Subscriptions.pdf";
const SLACK = "https://slack.com/help/articles/218915077-fair-billing-policy";

/** The opening page. `start` holds the button that opens the demo, and any news about it. */
export function Landing({ start, footer }: { start: ReactNode; footer: ReactNode }) {
  return (
    <>
      <main className="landing">
        <header className="bar"><Logo /></header>
        <div className="hero">
          <div className="pitch">
            <h1>A subscription that can't charge you for a month you didn't use</h1>
            <p>To take a month's money, the seller needs your fingerprint sign-in from that month. If you forget, there is no sign-in and no charge.</p>
            {start}
          </div>
          <YearCard />
        </div>

        <section className="how">
          <h2>What happens each month</h2>
          <ol>
            <li><h3>A new stamp is made</h3><p>Stellar makes a random stamp for the month. It did not exist before, so nobody can sign for a month early.</p></li>
            <li><h3>You sign in, or you don't</h3><p>Your fingerprint signs this month's stamp. You do it to open the app, not to pay a bill.</p></li>
            <li><h3>The seller asks for the money</h3><p>With your sign-in, the month is paid. Without it, or with an old one, Stellar refuses the charge.</p></li>
          </ol>
        </section>
      </main>

      <section className="sellers">
        <div className="inner">
          <h2>Why would a seller agree to this?</h2>
          <div className="case">
            <p className="finding"><b>35% fewer</b> readers took a newspaper's trial when it renewed by itself.</p>
            <div>
              <p>People know they forget to cancel, so many never start. In that test on over a million readers, 23% fewer ever subscribed over 20 months. <a href={STUDY} target="_blank" rel="noreferrer">Read the study</a></p>
              <p>The renewing trial still earned the newspaper slightly more per reader. So this is for sellers who want more customers and more trust, not the most from each one.</p>
            </div>
          </div>
          <ul className="reasons">
            <li><h3>A promise customers can check</h3><p>Slack already <a href={SLACK} target="_blank" rel="noreferrer">gives credit for members who stop using it</a>. You have to trust Slack to do that. Here the contract does it, and the seller can't switch it off.</p></li>
            <li><h3>Proof behind every charge</h3><p>Each payment carries the customer's own sign-in from that month. The money goes straight to the seller, and Bupkis takes no cut.</p></li>
            <li><h3>Made for apps people open</h3><p>It suits fitness, languages, courses and small tools. It does not suit storage, insurance, or anything used without signing in.</p></li>
          </ul>
          <div className="code">
            <h3>What a seller's app does</h3>
            <pre tabIndex={0} aria-label="Example code"><code>{`// once: a price, a month length, free months
const plan = await createPlan(seller, price, monthSecs, freeMonths);

// when the customer opens the app
const { touch } = await openPass(PASS_ORIGIN, { kind: "visit", sub });

// refused by Stellar if they didn't come this month
await bill(seller, sub, touch);`}</code></pre>
            <p>These are the calls this demo makes.</p>
          </div>
        </div>
      </section>
      <div className="landing end">{footer}</div>
    </>
  );
}
