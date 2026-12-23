// Customers with a pretend fingerprint reader in a real browser, and hand-made fake sign-ins.
import { createHash, createPrivateKey, sign as signWith } from "node:crypto";

export const PASS_SITE = "http://pass.localhost:5201", PASS_HOST = "pass.localhost";
export const sha256 = (b) => createHash("sha256").update(b).digest();

const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
/** Turns a DER signature into the 64 bytes Stellar reads, with s in its low form. */
function rawSignature(der) {
  let at = 2;
  const next = () => {
    const length = der[at + 1];
    const n = BigInt(`0x${der.subarray(at + 2, at + 2 + length).toString("hex")}`);
    at += 2 + length;
    return n;
  };
  const r = next(), s = next();
  const to32 = (n) => Buffer.from(n.toString(16).padStart(64, "0"), "hex");
  return Buffer.concat([to32(r), to32(s > ORDER / 2n ? ORDER - s : s)]);
}

/** Gives a page a device that says yes to every fingerprint check. */
export async function plugInReader(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2", transport: "internal", hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
    },
  });
  return async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials;
}

/** Makes a passkey on the page's own website. */
export const makeKey = (page, host) => page.evaluate(async (host) => {
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  const made = await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: "x", id: host },
      user: { id: random(8), name: "x", displayName: "x" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { userVerification: "required", residentKey: "required" },
    },
  });
  return {
    id: [...new Uint8Array(made.rawId)],
    publicKey: [...new Uint8Array(made.response.getPublicKey())].slice(-65),
  };
}, host);

/** Asks the browser for a real sign-in with one key. */
export async function touch(page, challenge, keyId, host) {
  const got = await page.evaluate(async ([challenge, keyId, host]) => {
    const signed = await navigator.credentials.get({
      publicKey: {
        challenge: new Uint8Array(challenge),
        rpId: host,
        allowCredentials: [{ type: "public-key", id: new Uint8Array(keyId) }],
        userVerification: "required",
      },
    });
    const list = (b) => [...new Uint8Array(b)];
    const { authenticatorData, clientDataJSON, signature } = signed.response;
    return { authData: list(authenticatorData), clientData: list(clientDataJSON), der: list(signature) };
  }, [[...challenge], keyId, host]);
  return {
    authData: Buffer.from(got.authData),
    clientData: Buffer.from(got.clientData),
    signature: rawSignature(Buffer.from(got.der)),
  };
}

/** A customer. The test also copies their private key, to build the hardest fakes it can. */
export async function person(browser) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(PASS_SITE);
  const credentials = await plugInReader(page);
  const { id, publicKey } = await makeKey(page, PASS_HOST);
  const [saved] = await credentials();
  const key = createPrivateKey({ key: Buffer.from(saved.privateKey, "base64"), format: "der", type: "pkcs8" });
  return { page, id, publicKey: Buffer.from(publicKey), key, touch: (challenge) => touch(page, challenge, id, PASS_HOST) };
}

/** A hand-made sign-in with chosen contents, for things a real browser would never produce. */
export function forge(key, challenge, { origin = PASS_SITE, crossOrigin = false, flags = 0x05 } = {}) {
  const authData = Buffer.concat([sha256(PASS_HOST), Buffer.from([flags, 0, 0, 0, 9])]);
  const signedText = Buffer.from(challenge).toString("base64url");
  const clientData = Buffer.from(
    `{"type":"webauthn.get","challenge":"${signedText}","origin":"${origin}","crossOrigin":${crossOrigin}}`,
  );
  const signature = rawSignature(signWith("sha256", Buffer.concat([authData, sha256(clientData)]), key));
  return { authData, clientData, signature };
}
