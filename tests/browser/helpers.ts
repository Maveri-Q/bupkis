import { expect, type BrowserContext, type CDPSession, type Page } from "@playwright/test";

/** A pretend fingerprint reader that keeps its keys between pop-up windows, as a real device does. */
export class Device {
  private keys: unknown[] = [];
  async plugInto(page: Page): Promise<() => Promise<void>> {
    const cdp: CDPSession = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    for (const credential of this.keys) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: credential as never });
    return async () => { this.keys = (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials; };
  }
}

export async function popup(context: BrowserContext, page: Page, device: Device, button: string) {
  const [win] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: button }).click()]);
  const keep = await device.plugInto(win);
  return { win, keep, closed: win.waitForEvent("close", { timeout: 120_000 }) };
}

/** Waits for a month with enough time left, so that a slow test network cannot end it half-way through a step. */
export async function enoughTime(page: Page, seconds: number) {
  await expect.poll(async () => {
    const [, m, s] = /(\d+):(\d\d)/.exec(await page.locator(".calendar > p").innerText()) ?? [];
    return Number(m) * 60 + Number(s);
  }, { timeout: 130_000, intervals: [1000] }).toBeGreaterThanOrEqual(seconds);
}
