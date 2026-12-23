import { useCallback, useState } from "react";
import { explain } from "../billing/billing.ts";
import type { Machine } from "../machine/machine.ts";
import { Stage } from "../machine/Stage.tsx";
import { PASS_ORIGIN } from "../sites.ts";
import { Demo } from "./Demo.tsx";
import { openShop, saveShop, savedShop, type Saved } from "./desk.ts";
import { APP } from "./example.ts";
import { Landing } from "./Landing.tsx";
import { TopBar } from "./TopBar.tsx";

/** The opening page, until someone starts the demo. Then the demo, which is kept across visits. */
export function ShopPage() {
  const [shop, setShopState] = useState<Saved | null>(savedShop);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const setShop = (s: Saved | null) => { saveShop(s); setShopState(s); };

  const start = async () => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setOpening(true);
    setProblem(null);
    try {
      setShop({ plan: await openShop(), joinedMonth: 0, sub: null, user: null, cancelled: false, last: null, marks: [] });
      setOpening(false);
    } catch (e) {
      setProblem(explain(e));
    }
  };

  if (shop) return <Demo key={shop.plan} shop={shop} setShop={setShop} footer={<Footer />} />;
  if (opening) return <Opening problem={problem} onRetry={start} onBack={() => setOpening(false)} />;
  return <Landing onStart={start} footer={<Footer />} />;
}

function Opening({ problem, onRetry, onBack }: { problem: string | null; onRetry: () => void; onBack: () => void }) {
  const onMachine = useCallback((m: Machine | null) => { m?.show("One moment", "Opening"); m?.pad("waiting"); }, []);
  return (
    <>
      <TopBar><button type="button" onClick={onBack} disabled={!problem}>Back</button></TopBar>
      <main className="scene demo" id="top">
        <Stage onMachine={onMachine} pad={{ "aria-label": "Fingerprint pad", disabled: true }} />
        <div className="story">
          <h1>{problem ? `${APP} did not open` : `Opening ${APP}`}</h1>
          <p className="lead" aria-live="polite">{problem ?? "Setting it up on the Stellar test network. This takes about 20 seconds."}</p>
          {problem && <button type="button" className="dark" onClick={onRetry}>Try again</button>}
        </div>
      </main>
    </>
  );
}

const Footer = () => (
  <footer>
    Stellar test network only, with pretend money. Not audited. <a href={`${PASS_ORIGIN}/pass/`} target="_blank" rel="noreferrer">Open your pass</a> <a href="/judge/">For judges</a>
  </footer>
);
