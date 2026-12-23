import type { Touch } from "./billing/billing.ts";

/** What a company's page may ask of the sign-in page, and what comes back. */
export type Ask = { kind: "join"; plan: number } | { kind: "visit"; sub: number } | { kind: "cancel"; sub: number };
export type Answer =
  | { kind: "join"; sub: number; user: string }
  | { kind: "visit"; sub: number; touch: Touch }
  | { kind: "cancel"; sub: number };

export function askUrl(passOrigin: string, ask: Ask, from: string): string {
  const q = new URLSearchParams({ ask: ask.kind, id: String(ask.kind === "join" ? ask.plan : ask.sub), from });
  return `${passOrigin}/pass/?${q}`;
}

/** Reads a request from the sign-in page's address. Null when the page was opened on its own. */
export function readAsk(search: string): { ask: Ask; from: string } | null {
  const q = new URLSearchParams(search);
  const kind = q.get("ask"), id = q.get("id") ?? "", from = q.get("from") ?? "";
  if (!/^\d{1,9}$/.test(id) || !URL.canParse(from)) return null;
  const url = new URL(from);
  if (url.origin !== from || !/^https?:$/.test(url.protocol)) return null;
  const n = Number(id);
  if (kind === "join") return { ask: { kind, plan: n }, from };
  if (kind === "visit" || kind === "cancel") return { ask: { kind, sub: n }, from };
  return null;
}

/** The person closed the sign-in window. A choice, not a fault. */
export class WindowClosed extends Error {}

/** Opens the sign-in page in its own window and waits for the answer. Call it straight from a click. */
export function openPass<K extends Ask["kind"]>(passOrigin: string, ask: Ask & { kind: K }): Promise<Extract<Answer, { kind: K }>> {
  const popup = window.open(askUrl(passOrigin, ask, location.origin), "pass", "popup,width=440,height=720");
  if (!popup) return Promise.reject(new Error("Your browser blocked the sign-in window. Allow pop-ups for this page and try again."));
  return new Promise((resolve, reject) => {
    const stop = () => { removeEventListener("message", hear); clearInterval(watch); };
    const hear = (e: MessageEvent) => {
      if (e.origin !== passOrigin || e.source !== popup) return; // only the real sign-in page counts
      if ((e.data as Answer | null)?.kind !== ask.kind) return;
      stop();
      resolve(e.data as Extract<Answer, { kind: K }>);
    };
    const watch = setInterval(() => {
      if (!popup.closed) return;
      stop();
      reject(new WindowClosed("You closed the sign-in window before it finished, so nothing was charged."));
    }, 400);
    addEventListener("message", hear);
  });
}

/** Sends the answer to the page that asked, and only to that web address. */
export function answer(from: string, a: Answer): void {
  (window.opener as Window | null)?.postMessage(a, from);
}
