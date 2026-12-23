/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import { NETWORK } from "./src/network.ts";

/** The built pages may talk to Stellar testnet and Friendbot, and to nothing else. */
const contentPolicy: Plugin = {
  name: "content-policy",
  apply: "build", // the dev server needs its own connection for live updates
  transformIndexHtml: () => [{
    tag: "meta",
    injectTo: "head-prepend",
    attrs: {
      "http-equiv": "Content-Security-Policy",
      content: [
        "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
        `connect-src ${NETWORK.rpc} ${NETWORK.friendbot}`, "base-uri 'none'", "form-action 'none'",
      ].join("; "),
    },
  }],
};

const port = Number(process.env.PORT ?? 5200);
/** Both pages, or just one: the two websites are built apart. See scripts/build-sites.mjs. */
const PAGES: Record<string, string[]> = { app: ["index.html", "judge/index.html"], pass: ["pass/index.html"] };
export default defineConfig(({ mode }) => ({
  plugins: [contentPolicy],
  build: { sourcemap: false, rolldownOptions: { input: PAGES[mode] ?? Object.values(PAGES).flat() } },
  server: { port, strictPort: true },
  preview: { port, strictPort: true },
  test: { include: ["tests/unit/**/*.test.ts"] },
}));
