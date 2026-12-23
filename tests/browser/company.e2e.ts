import { expect, test } from "@playwright/test";
import { Device, popup } from "./helpers.ts";

const COMPANY = "http://localhost:5310";

test("another company can use the package: join, sign in, pay, and not twice", async ({ page, context, request }) => {
  const device = new Device(), news = page.locator("#news");
  await page.goto(COMPANY);
  let { win, keep, closed } = await popup(context, page, device, "Join");
  await win.getByRole("button", { name: "Make my pass" }).click();
  await expect(win.getByRole("heading", { name: "Subscribe at localhost:5310?" })).toBeVisible();
  await expect(win.getByText("After that, $9 for each month you sign in.")).toBeVisible();
  await keep();
  await win.getByRole("button", { name: "Subscribe" }).click();
  await expect(news).toHaveText("You joined. Nothing has been charged.");
  await closed;

  // keep a copy of what the page sends, to try cheating with it afterwards
  let sent = "";
  page.on("request", (r) => { if (r.url().endsWith("/sign-in")) sent = r.postData() ?? ""; });
  ({ win, closed } = await popup(context, page, device, "Sign in"));
  await win.getByRole("button", { name: "Sign in" }).click();
  await expect(news).toHaveText("Welcome in. You paid $9 for this month.");
  await closed;

  const post = async (data: unknown) => (await request.post(`${COMPANY}/sign-in`, { data: JSON.stringify(data) })).json() as Promise<{ problem?: string }>;
  const { sub, visit } = JSON.parse(sent) as { sub: number; visit: string };
  expect((await post({ sub, visit })).problem).toMatch(/already been settled|not made by you, for this month/);
  expect((await post({ sub, visit: "nonsense" })).problem).toBe("That is not a sign-in.");
  if (sub > 0) expect((await post({ sub: sub - 1, visit })).problem).toBe("That subscription is not to this plan.");
});
