import { defineConfig } from "@playwright/test";

/**
 * Real browser, finished build, real testnet. Needs a browser once: npx playwright install chromium.
 * Or use one you have: BROWSER_CHANNEL=msedge or BROWSER_CHANNEL=chrome.
 */
const channel = process.env.BROWSER_CHANNEL;
const PORT = 5210; // apart from the dev server, so both can run
const COMPANY_PORT = 5310;
const PASS = `http://pass.localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/browser",
  testMatch: "*.e2e.ts",
  workers: 2, // testnet and Friendbot are shared, so no more than this
  timeout: 720_000,
  expect: { timeout: 90_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, screenshot: "only-on-failure", actionTimeout: 90_000, ...(channel ? { channel } : {}) },
  webServer: [{
    command: "npx vite build --outDir test-results/site && npx vite preview --outDir test-results/site",
    url: `http://localhost:${PORT}`,
    env: { PORT: String(PORT), VITE_PASS_ORIGIN: PASS },
    reuseExistingServer: false,
  }, { // the example company, which uses the package the way anyone else would
    command: "npm run example",
    url: `http://localhost:${COMPANY_PORT}`,
    env: { PORT: String(COMPANY_PORT), SIGN_IN_PAGE: PASS },
    reuseExistingServer: false,
    timeout: 120_000,
  }],
});
