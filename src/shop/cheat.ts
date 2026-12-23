import type { Touch } from "../billing/billing.ts";
import { joinSignature, sha256, visitChallenge } from "../pass/passkey.ts";

const text = (s: string) => new TextEncoder().encode(s);
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const newKey = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);

/** What a sign-in claims about itself. */
export interface Claims { challenge: Uint8Array; origin: string; touched: boolean }

async function unsigned({ challenge, origin, touched }: Claims) {
  const authData = new Uint8Array(37);
  authData.set(await sha256(text(new URL(origin).hostname)));
  authData[32] = touched ? 0x05 : 0; // "someone touched the device, and it checked who they are"
  authData[36] = 9;
  return { authData, clientData: text(`{"type":"webauthn.get","challenge":"${b64url(challenge)}","origin":"${origin}","crossOrigin":false}`) };
}

/** Writes a sign-in by hand, in the shape a browser gives. `by` is a key, or a signature copied from elsewhere. */
export async function handMade(claims: Claims, by: CryptoKey | Uint8Array): Promise<Touch> {
  const { authData, clientData } = await unsigned(claims);
  if (by instanceof Uint8Array) return { authData, clientData, signature: by };
  const signed = new Uint8Array(69);
  signed.set(authData);
  signed.set(await sha256(clientData), 37);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, by, signed));
  const n = (b: Uint8Array) => b.reduce((v, x) => (v << 8n) | BigInt(x), 0n);
  return { authData, clientData, signature: joinSignature(n(sig.subarray(0, 32)), n(sig.subarray(32))) };
}

/**
 * The best fake a dishonest company can make: the right customer, the right month, the right
 * website, all correct. Only the key is the company's own, because the customer's never leaves
 * their device. The contract must refuse it.
 */
export const fakeSignIn = async (visit: Uint8Array, passOrigin: string): Promise<Touch> =>
  handMade({ challenge: await visitChallenge(visit), origin: passOrigin, touched: true }, (await newKey()).privateKey);
