import { StrKey } from "@stellar/stellar-sdk";
import type { Touch } from "../billing/billing.ts";
import { futureAddress, openAccount } from "../pass/open.ts";
import { PASS_ORIGIN } from "../sites.ts";
import { handMade, newKey, type Claims } from "../shop/cheat.ts";
import type { Signer } from "../stellar/client.ts";

/** A pretend customer. The contracts treat her exactly like a person with a passkey. */
export interface Ada {
  address: string;
  /** Signs with her key. A real customer's device would only sign for her own sign-in page, after a touch. */
  sign(claims: Omit<Claims, "origin"> & { origin?: string }): Promise<Touch>;
  /** Throws her key away. After this nobody can sign in as her. */
  loseKey(): void;
}

/**
 * Real customers have a passkey on their own device. This one has a key made in this page, so that
 * the story runs without a fingerprint. The browser will use the key but never give it out.
 * Her address is known before her account opens, so `meanwhile` can already put money in it.
 */
export async function makeAda(payer: Signer, meanwhile: (address: string) => Promise<unknown>): Promise<Ada> {
  const pair = await newKey();
  let key: CryptoKey | null = pair.privateKey;
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const address = StrKey.encodeContract(futureAddress(payer.publicKey, salt));
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const [opened] = await Promise.all([openAccount(payer, salt, publicKey, PASS_ORIGIN), meanwhile(address)]);
  if (opened !== address) throw new Error("Ada’s account opened at an unexpected address. Run it again.");
  return {
    address,
    async sign(claims) {
      if (!key) throw new Error("Ada’s key is gone.");
      return handMade({ origin: PASS_ORIGIN, ...claims }, key);
    },
    loseKey() { key = null; },
  };
}
