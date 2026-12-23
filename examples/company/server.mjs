// A whole company in one small server: it opens a plan, lets people join, and charges only the
// months they sign in. Run it from the project's main folder: npm run example
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { charge, company, explain, money, openPlan, testCompany } from "bupkis/server";

const PORT = Number(process.env.PORT ?? 5300);
const SIGN_IN_PAGE = process.env.SIGN_IN_PAGE ?? "http://pass.localhost:5200";

// Your own testnet account, or a new one each time this starts.
const signer = process.env.COMPANY_SECRET ? company(process.env.COMPANY_SECRET) : await testCompany();
// A real company opens its plan once and keeps the number.
const plan = await openPlan(signer, { dollars: 9, monthSecs: 120, freeMonths: 0 });

const page = (await readFile(new URL("index.html", import.meta.url), "utf8"))
  .replace("{{PLAN}}", String(plan)).replace("{{SIGN_IN_PAGE}}", SIGN_IN_PAGE);
// The browser part of the package has no dependencies, so it can be served as it is.
const library = new URL("../", import.meta.resolve("bupkis/page"));

async function body(request) {
  let text = "";
  for await (const piece of request) {
    text += piece;
    if (text.length > 10_000) throw new Error("Too long.");
  }
  return JSON.parse(text);
}

async function answer(request) {
  const path = new URL(request.url, "http://localhost").pathname; // also flattens any ../
  if (request.method === "GET" && path === "/") return ["text/html", page];
  if (request.method === "GET" && /^\/bupkis\/[\w/]+\.js$/.test(path)) {
    return ["text/javascript", await readFile(fileURLToPath(new URL(path.slice("/bupkis/".length), library)), "utf8")];
  }
  if (request.method === "POST" && path === "/sign-in") {
    const { sub, visit } = await body(request);
    // Stellar checks the fingerprint. If this does not throw, the customer really came and has paid.
    const { amount, hash } = await charge(signer, plan, Number(sub), String(visit));
    return ["application/json", JSON.stringify({ paid: money(amount), hash })];
  }
  return null;
}

createServer(async (request, response) => {
  try {
    const found = await answer(request);
    if (!found) return void response.writeHead(404).end("Not found");
    response.writeHead(200, { "content-type": found[0] }).end(found[1]);
  } catch (e) {
    response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ problem: explain(e) }));
  }
}).listen(PORT, () => console.log(`Example company on http://localhost:${PORT}, plan ${plan}. Sign-in page: ${SIGN_IN_PAGE}`));
