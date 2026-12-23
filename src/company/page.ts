/**
 * For a company's web page. It needs no key and no Stellar library.
 *
 * Each call opens the sign-in page in its own window, so call it straight from a click:
 * browsers block windows that open by themselves.
 */
import { WindowClosed, openPass } from "../bridge.ts";
import { packVisit } from "./visit.ts";

export { WindowClosed };

/** Asks the customer to subscribe. Returns their subscription number: keep it with their account. */
export async function join(signInPage: string, plan: number): Promise<{ sub: number; customer: string }> {
  const { sub, user } = await openPass(signInPage, { kind: "join", plan });
  return { sub, customer: user };
}

/** Asks the customer to sign in for this month. Send the result to your server, which can `charge` with it. */
export async function signIn(signInPage: string, sub: number): Promise<string> {
  return packVisit((await openPass(signInPage, { kind: "visit", sub })).touch);
}

/** Lets the customer cancel from your page. They can also do it on the sign-in page, without you. */
export async function cancel(signInPage: string, sub: number): Promise<void> {
  await openPass(signInPage, { kind: "cancel", sub });
}
