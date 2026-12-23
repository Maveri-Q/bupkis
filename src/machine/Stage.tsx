import { useEffect, useRef, type ButtonHTMLAttributes } from "react";
import { FINGERPRINT } from "../brand/fingerprint.ts";
import { createMachine, type Machine } from "./machine.ts";
import { fontsReady } from "./receipts.ts";

interface Props {
  /** Called with the machine once it can print, and with null when it goes away. Must not change between renders. */
  onMachine: (m: Machine | null) => void;
  /** The real button that sits over the machine's fingerprint pad. */
  pad: ButtonHTMLAttributes<HTMLButtonElement>;
}

/** The receipt printer. Everything on it is also in the page's text, so it is hidden from screen readers. */
export function Stage({ onMachine, pad }: Props) {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let machine: Machine | null = null, gone = false;
    void fontsReady().then(() => {
      if (gone) return;
      machine = createMachine({ stage: stage.current!, canvas: canvas.current!, pad: button.current! });
      onMachine(machine);
    });
    return () => { gone = true; machine?.stop(); onMachine(null); };
  }, [onMachine]);
  return (
    <div className="stage" ref={stage}>
      <canvas ref={canvas} aria-hidden="true" />
      <button type="button" className="pad" ref={button} {...pad}>
        <svg viewBox="-50 -50 100 100" aria-hidden="true"><path d={FINGERPRINT} /></svg>
      </button>
    </div>
  );
}
