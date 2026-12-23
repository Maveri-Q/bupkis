import { expect, test } from "@playwright/test";
import { Device, enoughTime, popup } from "./helpers.ts";

test("a payment that arrives after its month has ended takes nothing, and says so", async ({ page, context }) => {
  const device = new Device(), news = page.locator(".notes p:not(.older):not(.busy)");
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Try it for real" }).click();
  let { win, keep, closed } = await popup(context, page, device, "Start my free month");
  await win.getByRole("button", { name: "Make my pass" }).click();
  const subscribe = win.getByRole("button", { name: "Subscribe" });
  await expect(subscribe).toBeVisible();
  await keep();
  await subscribe.click();
  await expect(news).toContainText("You joined");
  await closed;

  // hold the signed charge back until the month it was made for is over
  await enoughTime(page, 45);
  const month = await page.locator(".calendar > p").innerText().then((t) => Number(/Month (\d+)/.exec(t)![1]));
  let held = 0;
  await page.route("https://soroban-testnet.stellar.org/**", async (route) => {
    if (route.request().postDataJSON()?.method === "sendTransaction") {
      held++;
      await expect(page.getByText(`Month ${month + 1} ends in`)).toBeVisible({ timeout: 130_000 });
      await page.waitForTimeout(8000); // the page's clock can run a ledger ahead of the next close
    }
    await route.continue();
  });
  ({ win, closed } = await popup(context, page, device, "Sign in to Pilora"));
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toContainText("That month ended before your payment arrived, so nothing was taken.", { timeout: 180_000 });
  await closed;
  expect(held).toBeGreaterThan(0);
  await expect(news.getByRole("link", { name: "See it on Stellar" })).toBeVisible();
  await expect(page.getByText("Your pass holds 100 XLM")).toBeVisible();
  await page.screenshot({ path: "test-results/8-too-late.png" });

  // the new month works as usual
  await page.unrouteAll({ behavior: "wait" });
  await enoughTime(page, 45);
  ({ win, closed } = await popup(context, page, device, "Sign in to Pilora"));
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toContainText("9 XLM went to Pilora");
  await closed;
});
