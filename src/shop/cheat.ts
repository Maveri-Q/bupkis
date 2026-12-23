import type { Touch } from "../billing/billing.ts";
import { joinSignature, sha256, visitChallenge } from "../pass/passkey.ts";

const text = (s: string) => new TextEncoder().encode(s);
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * The best fake a dishonest company can make: the right customer, the right month, the right
 * website, all correct. Only the key is the company's own, because the customer's never leaves
 * their device. The contract must refuse it.
 */
export async function fakeSignIn(visit: Uint8Array, passOrigin: string): Promise<Touch> {
  const authData = new Uint8Array(37);
  authData.set(await sha256(text(new URL(passOrigin).hostname)));
  authData[32] = 0x05; // "someone touched the device, and it checked who they are"
  authData[36] = 9;
  const clientData = text(`{"type":"webauthn.get","challenge":"${b64url(await visitChallenge(visit))}","origin":"${passOrigin}","crossOrigin":false}`);
  const signed = new Uint8Array(69);
  signed.set(authData);
  signed.set(await sha256(clientData), 37);
  const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, signed));
  const n = (b: Uint8Array) => b.reduce((v, x) => (v << 8n) | BigInt(x), 0n);
  return { authData, clientData, signature: joinSignature(n(sig.subarray(0, 32)), n(sig.subarray(32))) };
}
