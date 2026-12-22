import { defineConfig } from "@playwright/test";

/**
 * Real browser, finished build, real testnet. Needs a browser once: npx playwright install chromium.
 * Or use one you have: BROWSER_CHANNEL=msedge or BROWSER_CHANNEL=chrome.
 */
const channel = process.env.BROWSER_CHANNEL;

export default defineConfig({
  testDir: "tests/browser",
  testMatch: "*.e2e.ts",
  workers: 1, // testnet and Friendbot are shared
  timeout: 540_000,
  expect: { timeout: 90_000 },
  reporter: "list",
  use: { baseURL: "http://localhost:5200", screenshot: "only-on-failure", ...(channel ? { channel } : {}) },
  webServer: { command: "npm run build && npx vite preview", url: "http://localhost:5200", reuseExistingServer: false },
});
