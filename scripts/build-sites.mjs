// Builds the two websites, one folder each, ready to upload: dist/app and dist/pass.
// They must live at different addresses. The app's address must never serve the sign-in page:
// a passkey belongs to the address it was made on, and only the sign-in page may ask for it.
import { existsSync, writeFileSync } from "node:fs";
import { build } from "vite";

const PASS_ORIGIN = process.env.VITE_PASS_ORIGIN ?? "https://bupkis-pass.vercel.app";
if (new URL(PASS_ORIGIN).origin !== PASS_ORIGIN) throw new Error("VITE_PASS_ORIGIN must be just an address, like https://pass.example.com");
process.env.VITE_PASS_ORIGIN = PASS_ORIGIN;

const headers = [{
  source: "/(.*)",
  headers: [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }, // on top of the policy inside each page
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "X-Robots-Tag", value: "noindex" },
  ],
}];
const SITES = [
  { mode: "app", page: "index.html", never: "pass/index.html", settings: {} },
  { mode: "pass", page: "pass/index.html", never: "index.html", settings: { redirects: [{ source: "/", destination: "/pass/", permanent: false }] } },
];
for (const { mode, page, never, settings } of SITES) {
  const folder = `dist/${mode}`;
  await build({ mode, logLevel: "warn", build: { outDir: folder, emptyOutDir: true, chunkSizeWarningLimit: 900 } });
  if (!existsSync(`${folder}/${page}`) || existsSync(`${folder}/${never}`)) throw new Error(`${folder} has the wrong pages.`);
  writeFileSync(`${folder}/vercel.json`, JSON.stringify({ trailingSlash: true, headers, ...settings }, null, 2));
  console.log(`${folder} is ready. Its sign-in page is ${PASS_ORIGIN}`);
}
