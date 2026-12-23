import type { Touch } from "../billing/billing.ts";

const FIELDS = ["authData", "clientData", "signature"] as const;

/** A sign-in as plain text, to send from a company's page to its server. */
export const packVisit = (t: Touch): string => JSON.stringify(FIELDS.map((f) => btoa(String.fromCharCode(...t[f]))));

/** Reads what `packVisit` wrote. It only checks the shape: Stellar decides whether the sign-in is real. */
export function unpackVisit(text: string): Touch {
  try {
    const parts = JSON.parse(text) as unknown;
    if (!Array.isArray(parts) || parts.length !== FIELDS.length) throw new Error();
    const [authData, clientData, signature] = parts.map((p) => Uint8Array.from(atob(String(p)), (c) => c.charCodeAt(0)));
    if (signature!.length !== 64) throw new Error();
    return { authData: authData!, clientData: clientData!, signature: signature! };
  } catch {
    throw new Error("That is not a sign-in.");
  }
}
