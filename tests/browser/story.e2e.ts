import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { patiently } from "../../src/stellar/client.ts";
import { Device, enoughTime, popup } from "./helpers.ts";

test("someone who forgets is never charged, whatever the app tries", async ({ page, context }) => {
  const device = new Device(), hosts = new Set<string>(), problems: string[] = [];
  context.on("request", (r) => hosts.add(new URL(r.url()).host));
  context.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.location().url)) problems.push(m.text()); });
  const news = page.locator(".notes p:not(.older):not(.busy)");
  /** Asks Stellar itself whether the linked charge failed. */
  const failedOnStellar = async () => {
    const href = await news.getByRole("link", { name: "See it on Stellar" }).getAttribute("href");
    const res = await patiently(() => fetch("https://soroban-testnet.stellar.org", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash: href!.split("/").pop(), xdrFormat: "json" } }) }));
    const { result } = await res.json() as { result: { status: string } };
    expect(result.status).toBe("FAILED");
    return JSON.stringify(result);
  };

  await page.goto("/");
  await page.screenshot({ path: "test-results/1-start.png", fullPage: true });
  // the opening page: one month forgotten, then one change to the example year
  await page.getByRole("button", { name: "I forgot" }).click();
  await expect(page.getByText("Pilora asked for $9 and got nothing.")).toBeVisible();
  await expect(page.getByText("Did you use Pilora in February?")).toBeVisible();
  await page.getByRole("button", { name: "I used it" }).click();
  await expect(page.getByText("You’ve paid $9. An ordinary app would have taken $18.")).toBeVisible();
  await page.getByRole("link", { name: "Your year" }).click();
  await page.getByRole("button", { name: "January: came, $9" }).click();
  await expect(page.getByRole("heading", { name: "You pay for two." })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "Try it for real" }).click();
  await expect(page.getByRole("button", { name: "Join Pilora" })).toBeVisible();

  // join: make a pass, then subscribe
  let { win, keep, closed } = await popup(context, page, device, "Join Pilora");
  await expect(win.getByText("pass.localhost:5210")).toBeVisible();
  await win.screenshot({ path: "test-results/2-make-pass.png" });
  await win.getByRole("button", { name: "Make my pass" }).click();
  await expect(win.getByRole("heading", { name: "Subscribe at localhost:5210?" })).toBeVisible();
  await keep();
  await win.screenshot({ path: "test-results/3-subscribe.png" });
  await win.getByRole("button", { name: "Subscribe" }).click();
  await expect(news).toContainText("You joined");
  await closed;

  await expect(page.getByText("Month 1 ends in")).toBeVisible();

  // the window was closed before the app's page heard back: joining again finds the same subscription
  await page.evaluate(() => {
    const shop = JSON.parse(localStorage.getItem("demo")!) as Record<string, unknown>;
    localStorage.setItem("demo", JSON.stringify({ ...shop, sub: null, user: null }));
  });
  await page.reload();
  ({ win } = await popup(context, page, device, "Join Pilora"));
  await win.close();
  await expect(news).toContainText("You closed the sign-in window");
  ({ win, closed } = await popup(context, page, device, "Join Pilora"));
  await win.getByRole("button", { name: "Subscribe" }).click();
  await expect(news).toContainText("You joined");
  await closed;

  // the first month already shows both sides: no sign-in takes nothing, a sign-in pays
  await enoughTime(page, 75);
  await expect(page.getByRole("heading", { name: "You haven’t signed in this month" })).toBeVisible();
  await page.getByRole("button", { name: "Charge without a sign-in" }).click();
  await expect(news).toContainText("Refused. That signature was not made with your fingerprint key.");
  expect(await failedOnStellar()).toContain('secp256r1');
  await expect(page.getByText("Your pass holds $100")).toBeVisible();
  ({ win, closed } = await popup(context, page, device, "Sign in to Pilora"));
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toContainText("$9 went to Pilora");
  await closed;
  await expect(page.getByText("Your pass holds $91")).toBeVisible();
  await expect(page.getByText("It has earned $9")).toBeVisible();

  // a new month, and nobody came
  await expect(page.getByRole("heading", { name: "You haven’t signed in this month" })).toBeVisible({ timeout: 130_000 });
  await page.getByRole("button", { name: "Charge without a sign-in" }).click();
  await expect(news).toContainText("Refused. That signature was not made with your fingerprint key.");
  expect(await failedOnStellar()).toContain('secp256r1');
  await page.getByRole("button", { name: "Reuse your last sign-in" }).click();
  await expect(news).toContainText("Refused. That sign-in was not made by you, for this month.");
  expect(await failedOnStellar()).toContain('"contract":11');
  await expect(page.getByText("Your pass holds $91")).toBeVisible();
  await page.screenshot({ path: "test-results/4-refused.png", fullPage: true });

  // they come back, early enough in a month to pay for it and then be asked twice
  await enoughTime(page, 75);
  ({ win, closed } = await popup(context, page, device, "Sign in to Pilora"));
  await expect(win.getByRole("heading")).toBeVisible();
  await win.screenshot({ path: "test-results/5-sign-in.png" });
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toContainText("$9 went to Pilora");
  await closed;
  await expect(page.getByText("Your pass holds $82")).toBeVisible();

  // a sign-in window left open must not keep showing that this month costs nothing
  const sub = await page.evaluate(() => (JSON.parse(localStorage.getItem("demo")!) as { sub: number }).sub);
  const left = await context.newPage();
  await left.goto(`http://pass.localhost:5210/pass/?ask=visit&id=${sub}&from=http://localhost:5210`);
  await expect(left.getByText("already settled")).toBeVisible();
  await page.bringToFront();

  await page.getByRole("button", { name: "Reuse your last sign-in" }).click();
  await expect(news).toContainText("Refused. This month has already been settled.");
  expect(await failedOnStellar()).toContain('"contract":6');

  // next month the window left open asks for the money again, instead of still saying it is free
  await expect(left.getByText("Signing in lets them charge you $9 for this month.")).toBeVisible({ timeout: 130_000 });
  await left.close();

  // cancel without the app: straight on the sign-in page
  const mine = await context.newPage();
  await device.plugInto(mine);
  await mine.goto("http://pass.localhost:5210/pass/");
  await expect(mine.getByRole("heading", { name: "$82 in your pass" })).toBeVisible();
  await mine.screenshot({ path: "test-results/6-pass.png" });
  await mine.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(mine.getByText("Cancelled.")).toBeVisible();
  await page.bringToFront();
  await page.getByRole("button", { name: "Charge without a sign-in" }).click();
  await expect(news).toContainText("Refused. You have cancelled.");
  expect(await failedOnStellar()).toContain('"contract":9');

  // small screen
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole("button", { name: "Join again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Charge without a sign-in" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: "test-results/7-phone.png" });

  expect([...hosts].sort()).toEqual(["friendbot.stellar.org", "localhost:5210", "pass.localhost:5210", "soroban-testnet.stellar.org"]);
  expect(problems).toEqual([]);
});

test("the sign-in page does nothing inside another website's frame", async ({ page }) => {
  // our own pages forbid frames, so a separate pretend company does the framing
  const company = createServer((_q, r) => {
    r.setHeader("content-type", "text/html");
    r.end('<iframe src="http://pass.localhost:5210/pass/?ask=visit&id=0&from=http://localhost:5210" allow="publickey-credentials-get *"></iframe>');
  }).listen(5199);
  try {
    await page.goto("http://localhost:5199/");
    const frame = page.frameLocator("iframe");
    await expect(frame.getByRole("heading", { name: "Open this page on its own" })).toBeVisible();
    await expect(frame.getByRole("button")).toHaveCount(0);
  } finally {
    company.close();
  }
});
