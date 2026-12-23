import { useState, type ReactNode } from "react";
import { Logo } from "../brand/Logo.tsx";
import { sound } from "../machine/sound.ts";

export function TopBar({ children, home = "#top" }: { children: ReactNode; home?: string }) {
  const [on, setOn] = useState(sound.on);
  return (
    <header className="top">
      <a className="home" href={home} aria-label={home === "#top" ? "Bupkis, back to the top" : "Bupkis, opening page"}><Logo /></a>
      <nav>
        {children}
        <button type="button" className="sound" aria-label="Sound" aria-pressed={on} onClick={() => { sound.on = !on; setOn(!on); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500Z" />
            <path d={on ? "M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11" : "M16 9.500l5 5M21 9.500l-5 5"} />
          </svg>
        </button>
      </nav>
    </header>
  );
}
