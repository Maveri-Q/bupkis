import { expect, test, type BrowserContext } from "@playwright/test";
import { Device, popup } from "./helpers.ts";

const PEOPLE = 3;

test("people who open and join at the same moment all get in", async ({ browser, baseURL }) => {
  // Each person's next transaction waits here until everyone's is ready, so all of them want the same number.
  let waiting: (() => void)[] | null = null, sent = 0;
  const everyoneAtOnce = (context: BrowserContext) => {
    let held: typeof waiting = null;
    return context.route("https://soroban-testnet.stellar.org/**", async (route) => {
      if (route.request().postDataJSON()?.method === "sendTransaction") {
        const line = waiting;
        if (line && held !== line) {
          held = line;
          await new Promise<void>((go) => { line.push(go); if (line.length === PEOPLE) line.forEach((f) => f()); });
        }
        if (line) sent++;
      }
      await route.continue();
    });
  };
  const people = await Promise.all(Array.from({ length: PEOPLE }, async () => {
    const context = await browser.newContext({ baseURL: baseURL! });
    await everyoneAtOnce(context);
    return { context, page: await context.newPage(), device: new Device() };
  }));
  const saved = (key: "plan" | "sub") => Promise.all(people.map(({ page }) =>
    page.evaluate((k) => (JSON.parse(localStorage.getItem("shop")!) as Record<string, number>)[k], key)));

  waiting = [];
  await Promise.all(people.map(async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation").getByRole("button", { name: "Try it for real" }).click();
    await expect(page.getByRole("button", { name: "Start my free month" })).toBeEnabled({ timeout: 150_000 });
  }));
  expect(new Set(await saved("plan")).size).toBe(PEOPLE);
  expect(sent).toBeGreaterThan(PEOPLE); // they really did collide

  waiting = null;
  const windows = await Promise.all(people.map(async ({ context, page, device }) => {
    const { win, closed } = await popup(context, page, device, "Start my free month");
    await win.getByRole("button", { name: "Make my pass" }).click();
    await expect(win.getByRole("button", { name: "Subscribe" })).toBeVisible();
    return { win, closed };
  }));
  waiting = [];
  sent = 0;
  await Promise.all(windows.map(({ win }) => win.getByRole("button", { name: "Subscribe" }).click()));
  await Promise.all(people.map(({ page }) => expect(page.locator(".notes")).toContainText("You joined", { timeout: 150_000 })));
  await Promise.all(windows.map(({ closed }) => closed));
  expect(new Set(await saved("sub")).size).toBe(PEOPLE);
  expect(sent).toBeGreaterThan(PEOPLE);
  await Promise.all(people.map(({ context }) => context.close()));
});
