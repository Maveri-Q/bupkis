import type { Touch } from "../billing/billing.ts";

/** Copies into a plain ArrayBuffer, which is what the browser's crypto calls accept. */
const own = (b: Uint8Array): Uint8Array<ArrayBuffer> => Uint8Array.from(b);
export const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", own(b)));

const VISIT = new TextEncoder().encode("no-show-no-charge visit v1");
/** The label keeps "I am here" apart from "I agree to pay". The account contract adds the same one. */
export function visitChallenge(visit: Uint8Array): Promise<Uint8Array> {
  const b = new Uint8Array(VISIT.length + visit.length);
  b.set(VISIT);
  b.set(visit, VISIT.length);
  return sha256(b);
}

/** Makes a passkey on this device. `accountId` travels with it, so the account can be found again. */
export async function createPasskey(accountId: Uint8Array) {
  const made = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "No show, no charge", id: location.hostname },
      user: { id: own(accountId), name: "My pass (test money)", displayName: "My pass (test money)" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // P-256, the kind Stellar can check
      authenticatorSelection: { userVerification: "required", residentKey: "required" },
    },
  }) as PublicKeyCredential | null;
  const spki = (made?.response as AuthenticatorAttestationResponse | undefined)?.getPublicKey();
  if (!made || !spki) throw new Error("This device could not make a fingerprint key that Stellar can check.");
  return { credentialId: new Uint8Array(made.rawId), publicKey: new Uint8Array(spki).slice(-65) };
}

/** One touch. Without a credential id, the device offers every pass it knows. */
export async function touch(challenge: Uint8Array, credentialId?: Uint8Array) {
  const got = await navigator.credentials.get({
    publicKey: {
      challenge: own(challenge),
      rpId: location.hostname,
      userVerification: "required",
      ...(credentialId ? { allowCredentials: [{ type: "public-key" as const, id: own(credentialId) }] } : {}),
    },
  }) as PublicKeyCredential | null;
  if (!got) throw new Error("No fingerprint key was chosen.");
  const r = got.response as AuthenticatorAssertionResponse;
  const result: Touch = {
    authData: new Uint8Array(r.authenticatorData),
    clientData: new Uint8Array(r.clientDataJSON),
    signature: rawSignature(new Uint8Array(r.signature)),
  };
  return { touch: result, credentialId: new Uint8Array(got.rawId), accountId: r.userHandle ? new Uint8Array(r.userHandle) : null };
}

const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const toBig = (b: Uint8Array) => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
function to32(n: bigint): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n; }
  return out;
}
/** Joins r and s as 64 bytes, in the "low s" form Stellar insists on. */
export function joinSignature(r: bigint, s: bigint): Uint8Array {
  const out = new Uint8Array(64);
  out.set(to32(r));
  out.set(to32(s > ORDER / 2n ? ORDER - s : s), 32);
  return out;
}
/** Browsers return signatures in DER: 0x30 len, then two numbers as 0x02 len bytes. */
export function rawSignature(der: Uint8Array): Uint8Array {
  let at = 2;
  const next = () => {
    const len = der[at + 1];
    if (der[at] !== 2 || len === undefined || at + 2 + len > der.length) throw new Error("Unreadable signature.");
    const n = toBig(der.subarray(at + 2, at + 2 + len));
    at += 2 + len;
    return n;
  };
  return joinSignature(next(), next());
}
