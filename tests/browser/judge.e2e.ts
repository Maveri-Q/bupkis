import { expect, test } from "@playwright/test";

// Sixteen fakes in all. Two halves, so they can run at the same time.
test.describe.configure({ mode: "parallel" });
for (const [half, who] of [["signed by the company", "Pilora’s own key"], ["with her signature copied", "Copy Ada’s old signature"]] as const)
test(`the judge page: one button proves every claim, then all eight fakes ${half} fail`, async ({ page }) => {
  const hosts = new Set<string>(), problems: string[] = [];
  page.on("request", (r) => { if (!/^(data|blob):/.test(r.url())) hosts.add(new URL(r.url()).host); });
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.goto("/judge/");
  const take = page.getByRole("button", { name: "Take $9 from Ada" });
  await expect(take).toBeDisabled();
  await page.getByRole("button", { name: "Run the whole story", exact: true }).last().click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/passed|stopped|Check/, { timeout: 420_000 });
  const checks = page.locator(".checks li");
  console.log((await checks.allInnerTexts()).join("\n"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("9 of 9 passed");
  await expect(checks.filter({ has: page.locator('svg[aria-label="passed"]') })).toHaveCount(9);
  // each for its own reason, and each on public record
  for (const [at, reason] of [
    [1, "Only Ada’s own key can sign for her."], [2, "It is not Ada’s sign-in for this month."], [3, "not made on Ada’s own sign-in page"],
    [4, "Nobody touched the device."], [6, "This month is already paid."], [7, "It is not Ada’s sign-in for this month."],
  ] as const) await expect(checks.nth(at)).toContainText(reason);
  const links = checks.getByRole("link", { name: "See it on Stellar" });
  await expect(links).toHaveCount(7);
  await expect(checks.nth(8)).toContainText("She has $91 of her $100.");
  await page.screenshot({ path: "test-results/judge-done.png", fullPage: true });

  // ask Stellar directly, not the page: one of the seven worked, six failed
  const states = [];
  for (const href of await links.evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).href))) {
    const r = await fetch("https://soroban-testnet.stellar.org", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash: href.split("/").pop() } }),
    });
    states.push(((await r.json()) as { result: { status: string } }).result.status);
  }
  expect(states).toEqual(["FAILED", "FAILED", "FAILED", "FAILED", "SUCCESS", "FAILED", "FAILED"]);

  const steal = page.locator(".steal"), answer = steal.locator(".notes p:not(.busy)");
  let tries = 0;
  for (const month of ["This month", "The month she paid"]) {
    for (const where of ["Ada’s sign-in page", "Pilora’s own website"]) {
      for (const touched of ["Yes", "No"]) {
        for (const label of [who, month, where, touched]) await steal.getByText(label, { exact: true }).click(); // where a person would click
        await take.click();
        await expect(steal.getByText(`Your tries so far: ${++tries}.`)).toBeVisible();
        await expect(answer).toContainText("Refused.");
        await expect(answer).toContainText("You got nothing.");
        await expect(answer.getByRole("link", { name: "See it on Stellar" })).toBeVisible();
        await expect(steal.getByText("Ada still has $91.")).toBeVisible();
      }
    }
  }
  expect(tries).toBe(8);
  await page.screenshot({ path: "test-results/judge-steal.png", fullPage: true });
  expect(problems).toEqual([]);
  expect([...hosts].sort()).toEqual(["friendbot.stellar.org", "localhost:5210", "soroban-testnet.stellar.org"]);
});
