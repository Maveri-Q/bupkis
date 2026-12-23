// The judge page's story in a terminal: the same code, on testnet, about two minutes. npm run judge
import { createServer } from "vite";

// What the page expects from a browser: somewhere to keep throwaway testnet keys, and an address of its own.
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
globalThis.location = new URL("https://bupkis.vercel.app/judge/");

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
let passed = 0;
try {
  const { ORDER, STEPS, runStory } = await vite.ssrLoadModule("/src/judge/story.ts");
  const { NETWORK } = await vite.ssrLoadModule("/src/network.ts");
  console.log("A customer, Ada, and an app that cheats. Stellar testnet, pretend money, about two minutes.\n");
  await runStory({
    started() { /* the page shows progress here */ },
    finished(step, { ok, words, hash }) {
      passed += ok ? 1 : 0;
      console.log(`${ok ? "PASS" : "FAIL"}  ${STEPS[step]}\n      ${words}${hash ? `\n      ${NETWORK.explorer}/tx/${hash}` : ""}`);
    },
  });
  console.log(`\n${passed} of ${ORDER.length} passed`);
  process.exitCode = passed === ORDER.length ? 0 : 1;
} catch (e) {
  console.error(`\nIt stopped early: ${e.message}`);
  process.exitCode = 1;
} finally {
  await vite.close();
}
