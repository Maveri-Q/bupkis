import { createServer } from "node:http";
import { expect, test, type BrowserContext, type CDPSession, type Page } from "@playwright/test";

/** A pretend fingerprint reader that keeps its keys between pop-up windows, as a real device does. */
class Device {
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

async function popup(context: BrowserContext, page: Page, device: Device, button: string) {
  const [win] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: button }).click()]);
  const keep = await device.plugInto(win);
  return { win, keep, closed: win.waitForEvent("close", { timeout: 120_000 }) };
}

test("a customer who forgets is never charged, whatever the seller tries", async ({ page, context }) => {
  const device = new Device(), hosts = new Set<string>(), problems: string[] = [];
  context.on("request", (r) => hosts.add(new URL(r.url()).host));
  context.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.location().url)) problems.push(m.text()); });
  const news = page.locator(".notes p:not(.older):not(.busy)");

  await page.goto("/");
  await page.screenshot({ path: "test-results/1-start.png", fullPage: true });
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page.getByRole("button", { name: "Start my free month" })).toBeVisible();

  // join: make a pass, then subscribe
  let { win, keep, closed } = await popup(context, page, device, "Start my free month");
  await expect(win.getByText("pass.localhost:5200")).toBeVisible();
  await win.screenshot({ path: "test-results/2-make-pass.png" });
  await win.getByRole("button", { name: "Make my pass" }).click();
  await expect(win.getByRole("heading", { name: "Subscribe at localhost:5200?" })).toBeVisible();
  await keep();
  await win.screenshot({ path: "test-results/3-subscribe.png" });
  await win.getByRole("button", { name: "Subscribe" }).click();
  await expect(news).toContainText("You joined");
  await closed;

  // free month: sign in
  ({ win, closed } = await popup(context, page, device, "Sign in to Stretch"));
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toContainText("This month is free");
  await closed;

  // a sign-in window left open must not keep showing last month's price
  const sub = await page.evaluate(() => (JSON.parse(localStorage.getItem("shop")!) as { sub: number }).sub);
  const left = await context.newPage();
  await left.goto(`http://pass.localhost:5200/pass/?ask=visit&id=${sub}&from=http://localhost:5200`);
  await expect(left.getByText("already settled")).toBeVisible();
  await page.bringToFront();
  await expect(page.getByText("Your pass holds 100 XLM")).toBeVisible();

  // a new month, and nobody came
  await expect(left.getByText("Signing in lets them charge you 9 XLM for this month.")).toBeVisible({ timeout: 130_000 });
  await left.close();
  await expect(page.getByText("Your customer has not come this month")).toBeVisible({ timeout: 130_000 });
  await page.getByRole("button", { name: "Charge without a sign-in" }).click();
  await expect(news).toContainText("Refused. That signature was not made with the customer's fingerprint key.");
  await page.getByRole("button", { name: "Reuse their last sign-in" }).click();
  await expect(news).toContainText("Refused. That sign-in was not made for this customer, this month.");
  await expect(page.getByText("Your pass holds 100 XLM")).toBeVisible();
  await page.screenshot({ path: "test-results/4-refused.png", fullPage: true });

  // they come back
  ({ win, closed } = await popup(context, page, device, "Sign in to Stretch"));
  await expect(win.getByRole("heading")).toBeVisible();
  await win.screenshot({ path: "test-results/5-sign-in.png" });
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toContainText("9 XLM went to the seller");
  await closed;
  await expect(page.getByText("Your pass holds 91 XLM")).toBeVisible();
  await page.getByRole("button", { name: "Reuse their last sign-in" }).click();
  await expect(news).toContainText("Refused. This month has already been settled.");

  // cancel without the seller: straight on the sign-in page
  const mine = await context.newPage();
  await device.plugInto(mine);
  await mine.goto("http://pass.localhost:5200/pass/");
  await expect(mine.getByRole("heading", { name: "91 XLM in your pass" })).toBeVisible();
  await mine.screenshot({ path: "test-results/6-pass.png" });
  await mine.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(mine.getByText("Cancelled.")).toBeVisible();
  await page.bringToFront();
  await page.getByRole("button", { name: "Charge without a sign-in" }).click();
  await expect(news).toContainText("Refused. The customer has cancelled.");

  // small screen
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: "test-results/7-phone.png", fullPage: true });

  expect([...hosts].sort()).toEqual(["friendbot.stellar.org", "localhost:5200", "pass.localhost:5200", "soroban-testnet.stellar.org"]);
  expect(problems).toEqual([]);
});

test("the sign-in page does nothing inside another website's frame", async ({ page }) => {
  // our own pages forbid frames, so a separate pretend seller does the framing
  const seller = createServer((_q, r) => {
    r.setHeader("content-type", "text/html");
    r.end('<iframe src="http://pass.localhost:5200/pass/?ask=visit&id=0&from=http://localhost:5200" allow="publickey-credentials-get *"></iframe>');
  }).listen(5199);
  try {
    await page.goto("http://localhost:5199/");
    const frame = page.frameLocator("iframe");
    await expect(frame.getByRole("heading", { name: "Open this page on its own" })).toBeVisible();
    await expect(frame.getByRole("button")).toHaveCount(0);
  } finally {
    seller.close();
  }
});
