// Plays a dishonest company against the real contracts on Stellar testnet, with a real browser.
// Every account is made and funded for this run and then thrown away.
// Run after: stellar contract build
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { chromium } from "@playwright/test";
import { Address, Operation, xdr } from "@stellar/stellar-sdk";
import {
  address, bytes, callAs, failureLog, fees, i128, invoke, newAccount, patiently, sendAnyway, server, simulate, submit,
  touchVal, u32, u64, xlm,
} from "./attack/chain.mjs";
import { PASS_HOST, PASS_SITE, forge, makeKey, person, plugInReader, sha256, touch } from "./attack/people.mjs";

const WASM_DIR = `${process.env.CARGO_TARGET_DIR ?? "target"}/wasm32v1-none/release`;
const SHOP_SITE = "http://seller.localhost:5198", SHOP_HOST = "seller.localhost";
const DOLLAR = 10_000_000n;
const MONTH = 90; // seconds
const ALREADY_BILLED = 6, NOT_THIS_REQUEST = 11, WRONG_SITE = 12, NO_TOUCH = 13;

const results = [];
function check(name, ok, detail = "") {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const section = (name) => console.log(`\n-- ${name}`);
const why = (r) => (r.ok ? "ACCEPTED" : (/Error\([^)]*\)/.exec(r.error)?.[0] ?? r.error.slice(0, 80)));
const refusedWith = (r, code) => !r.ok && r.error.includes(`Error(Contract, #${code})`);

// ---- two websites, two customers, two companies ----
const website = (title, port) => http.createServer((_q, r) => {
  r.setHeader("content-type", "text/html");
  r.end(`<h1>${title}</h1>`);
}).listen(port);
const sites = [website("sign-in page", 5201), website("company", 5198)];
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "msedge" });

const [seller, otherSeller, helper] = await Promise.all([newAccount(), newAccount(), newAccount()]);
const [adaPerson, benPerson] = [await person(browser), await person(browser)];
const companyKey = generateKeyPairSync("ec", { namedCurve: "P-256" });

async function upload(name, payer) {
  const wasm = readFileSync(`${WASM_DIR}/${name}.wasm`), hash = sha256(wasm);
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
  const known = await patiently(() => server.getLedgerEntries(key));
  if (!known.entries.length) await submit(payer, Operation.uploadContractWasm({ wasm }));
  return hash;
}
async function create(wasmHash, constructorArgs = []) {
  const made = await submit(helper, Operation.createCustomContract({
    address: new Address(helper.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs,
  }));
  return Address.fromScVal(made.raw).toString();
}
const passCode = await upload("pass", seller);
const billing = await create(await upload("billing", otherSeller));
const dollars = await create(await upload("test_dollar", helper));
const newPass = (publicKey) => create(passCode, [bytes(publicKey), bytes(sha256(PASS_HOST)), bytes(Buffer.from(PASS_SITE))]);
const ada = await newPass(adaPerson.publicKey), ben = await newPass(benPerson.publicKey);
for (const customer of [ada, ben]) await submit(helper, invoke(dollars, "mint", [address(customer)]));
console.log("billing", billing, "\nada", ada, "\nben", ben);

// ---- short names for what follows ----
const read = async (fn, ...args) => (await simulate(helper, invoke(billing, fn, args))).value;
const balance = async (who) => BigInt((await simulate(helper, invoke(dollars, "balance", [address(who)]))).value);
const openPlan = (company, price) =>
  submit(company, invoke(billing, "create_plan", [address(company), address(dollars), i128(price), u64(MONTH), u32(0)]));
const FIRST = { plan: 0, price: 9n * DOLLAR }, SECOND = { plan: 1, price: 5n * DOLLAR };
await openPlan(seller, FIRST.price);
await openPlan(otherSeller, SECOND.price);

const untilLedger = (await patiently(() => server.getLatestLedger())).sequence + 20_000;
const subscribe = (payer, who, { plan, price }, sign) =>
  callAs(payer, billing, "subscribe", [address(who), u32(plan), i128(price), i128(50n * DOLLAR), u32(untilLedger)], sign);
const cancel = (payer, sub, sign) => callAs(payer, billing, "cancel", [u32(sub)], sign);
const bill = (sub, signIn) => invoke(billing, "bill", [u32(sub), touchVal(signIn)]);
const tryBill = (sub, signIn) => simulate(helper, bill(sub, signIn));

/** What a customer's device signs to say "I am here", as the account contract works it out. */
const label = (visit) => sha256(Buffer.concat([Buffer.from("no-show-no-charge visit v1"), Buffer.from(visit)]));
const visitOf = async (sub) => label(await read("visit", u32(sub)));
/** Waits for a moment in a plan's month when `ready` is true of the seconds gone, then opens the month. */
async function openMonth(plan, ready) {
  const { start } = await read("plan", u32(plan));
  while (!ready((Math.floor(Date.now() / 1000) - Number(start)) % MONTH)) await new Promise((r) => setTimeout(r, 1500));
  await submit(helper, invoke(billing, "open", [u32(plan)]));
}
/** Waits until a month has just begun. */
const newMonth = (plan) => openMonth(plan, (gone) => gone > 6 && gone < 20);
/** Goes on in the same month if enough of it is left for one more attack, on a slow network too. */
const enoughMonth = (plan) => openMonth(plan, (gone) => gone > 6 && gone < MONTH / 2);

// ---------------------------------------------------------------------------
section("sign-up");
const ADA = 0, BEN = 1, BEN_AT_SECOND = 2;
const companySigns = (challenge) => forge(companyKey.privateKey, challenge);
let r = await subscribe(seller, ben, FIRST, companySigns);
check("the company signs Ben up without him: refused", !r.ok && /Auth|Crypto/.test(r.error), why(r));
r = await subscribe(helper, ada, FIRST, adaPerson.touch);
check("Ada subscribes with one fingerprint, no wallet and no key", r.ok && r.value === ADA, r.hash);
r = await subscribe(helper, ben, FIRST, benPerson.touch);
check("Ben subscribes the same way", r.ok && r.value === BEN, r.hash);
const benPayment = r.payload; // what Ben signed to approve paying
r = await subscribe(helper, ben, SECOND, benPerson.touch);
check("Ben also joins a second company; both allowances add up", r.ok && r.value === BEN_AT_SECOND, r.hash);

const jwk = companyKey.publicKey.export({ format: "jwk" });
const companyPublicKey = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
const puppet = await newPass(companyPublicKey);
r = await subscribe(seller, puppet, FIRST, companySigns);
check("the company swaps in its own key: it only gets an empty account of its own", r.ok && r.value === 3 && (await balance(puppet)) === 0n);

// ---------------------------------------------------------------------------
section("the company's website");
await newMonth(FIRST.plan);
const start = { ada: await balance(ada), ben: await balance(ben) };
const paid = async (who) => start[who] - (await balance({ ada, ben }[who]));
const benVisit = await visitOf(BEN);
const shop = await benPerson.page.context().newPage();
await shop.goto(SHOP_SITE);
await plugInReader(shop);
const said = await touch(shop, benVisit, benPerson.id, PASS_HOST).then(() => "", (e) => String(e.message));
check("the company's site asks the browser for Ben's fingerprint key: the browser refuses",
  /SecurityError|relying party|registrable domain/i.test(said), said.split("\n")[0].slice(0, 110));
const shopKey = await makeKey(shop, SHOP_HOST);
r = await tryBill(BEN, await touch(shop, benVisit, shopKey.id, SHOP_HOST));
check("the company's site makes its own key for Ben and signs his visit: refused", !r.ok, why(r));

// ---------------------------------------------------------------------------
section("faking Ben's visit");
const badSignature = (r) => !r.ok && /Error\(Crypto, InvalidInput\)/.test(r.error);
const code = (n) => (r) => refusedWith(r, n);
/** Each fake is made from Ben's visit for the current month, and must be refused for its own reason. */
const fakes = [
  ["the company's own key, everything else perfect", badSignature, (visit) => forge(companyKey.privateKey, visit)],
  ["Ada's real sign-in used for Ben", code(NOT_THIS_REQUEST), async () => adaPerson.touch(await visitOf(ADA))],
  ["Ben's payment approval reused as a visit", code(NOT_THIS_REQUEST), () => forge(benPerson.key, benPayment)],
  ["Ben's sign-in made inside a hidden frame", code(WRONG_SITE), (visit) => forge(benPerson.key, visit, { crossOrigin: true })],
  ["Ben's sign-in made for another website", code(WRONG_SITE), (visit) => forge(benPerson.key, visit, { origin: SHOP_SITE })],
  ["a sign-in with nobody touching the device", code(NO_TOUCH), (visit) => forge(benPerson.key, visit, { flags: 0 })],
];
for (const [name, rightReason, make] of fakes) {
  await enoughMonth(FIRST.plan);
  const visit = await visitOf(BEN), fake = await make(visit);
  const dryRun = await tryBill(BEN, fake);
  const wouldPass = bill(BEN, forge(benPerson.key, visit)); // never sent: it only lends its storage list
  const real = await sendAnyway(seller, wouldPass, bill(BEN, fake));
  check(`${name}: refused, and FAILED when sent for real`, rightReason(dryRun) && real.status === "FAILED", `${why(dryRun)} ${real.hash}`);
}
await enoughMonth(FIRST.plan);
const visitNow = await visitOf(BEN);
const badKey = await sendAnyway(seller, bill(BEN, forge(benPerson.key, visitNow)), bill(BEN, forge(companyKey.privateKey, visitNow)));
check("(the network's own log says a bad signature is why it failed)",
  (await failureLog(badKey.hash)).includes("secp256r1"), badKey.status);
check("Ben has still paid nothing", (await paid("ben")) === 0n);

// ---------------------------------------------------------------------------
section("turning a visit into a payment");
const takeNinety = [address(ben), address(seller), i128(90n * DOLLAR)];
r = await callAs(seller, dollars, "transfer", takeNinety, (toSign) => forge(benPerson.key, label(toSign)));
check("the company disguises 'send me $90' as a visit: refused", !r.ok && /Auth/.test(r.error), why(r));
r = await callAs(seller, dollars, "transfer", takeNinety, (toSign) => forge(benPerson.key, toSign), { send: false });
check("(control: the same transfer signed properly would pass, so that test is fair)", r.ok);

// ---------------------------------------------------------------------------
section("honest use");
await newMonth(FIRST.plan);
const adaSignIn = await adaPerson.touch(await visitOf(ADA));
r = await submit(seller, bill(ADA, adaSignIn));
check("Ada really signs in: charged $9, straight to the company", r.value === FIRST.price && (await paid("ada")) === FIRST.price, r.hash);
check("charging her again this month: refused", refusedWith(await tryBill(ADA, adaSignIn), ALREADY_BILLED));

await newMonth(SECOND.plan);
const elsewhere = await benPerson.touch(await visitOf(BEN_AT_SECOND));
await newMonth(FIRST.plan);
r = await tryBill(BEN, elsewhere);
check("Ben visits the second company; the first tries to use it: refused", refusedWith(r, NOT_THIS_REQUEST), why(r));
await newMonth(SECOND.plan);
const benSignIn = await benPerson.touch(await visitOf(BEN_AT_SECOND));
r = await submit(otherSeller, bill(BEN_AT_SECOND, benSignIn));
const twice = await tryBill(BEN_AT_SECOND, benSignIn);
check("the company he did visit is paid $5, nothing more", r.value === SECOND.price && (await paid("ben")) === SECOND.price, r.hash);
check("that company tries to charge the same month twice: refused", refusedWith(twice, ALREADY_BILLED), why(twice));

r = await cancel(seller, ADA, companySigns);
check("the company cannot cancel for Ada", !r.ok, why(r));
r = await cancel(helper, ADA, adaPerson.touch);
check("Ada cancels with one fingerprint, and that is not charged", r.ok && (await paid("ada")) === FIRST.price, r.hash);
r = await subscribe(helper, ada, FIRST, adaPerson.touch);
check("Ada rejoins: same subscription as before", r.ok && r.value === ADA, r.hash);
await newMonth(FIRST.plan);
r = await submit(seller, bill(ADA, await adaPerson.touch(await visitOf(ADA))));
check("after rejoining, a later month needs its own visit and is charged once",
  r.value === FIRST.price && (await paid("ada")) === 2n * FIRST.price, r.hash);

// ---------------------------------------------------------------------------
section("what it cost in network fees");
for (const [name, list] of Object.entries(fees)) console.log(`${name}: ${list.map(xlm).join(", ")}`);
const EVERYDAY = ["open", "bill", "cancel"];
const under = (names, limit) => names.every((n) => fees[n]?.length && fees[n].every((fee) => fee < limit * 10_000_000n));
check("everyday calls (open, bill, cancel) cost under 5 XLM", under(EVERYDAY, 5n));
// Setup calls create records, and testnet charges at least a week of storage for each one.
check("one-time setup calls cost under 50 XLM at testnet storage prices", under(Object.keys(fees).filter((n) => !EVERYDAY.includes(n)), 50n));

console.log(`\n${results.filter(Boolean).length} of ${results.length}`);
process.exitCode = results.every(Boolean) ? 0 : 1;
await browser.close();
for (const site of sites) site.close();
