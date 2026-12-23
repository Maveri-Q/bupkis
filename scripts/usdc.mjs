// The same billing contract, charging in Circle's test USDC instead of our pretend dollars. Testnet, throwaway accounts.
// One customer joins, fakes are refused, and one real sign-in pays. About a minute and a half. npm run usdc
import { Asset, BASE_FEE, Networks, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { createServer } from "vite";

/** Circle's test USDC: https://developers.circle.com/stablecoins/usdc-contract-addresses */
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const TOKEN = USDC.contractId(Networks.TESTNET), PRICE = 90_000_000n, MONTH_SECS = 3600;

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
globalThis.location = new URL("https://bupkis.vercel.app/judge/");
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const load = (path) => vite.ssrLoadModule(path);

let failed = 0;
function check(ok, words, hash) {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${words}${hash ? `\n      https://stellar.expert/explorer/testnet/tx/${hash}` : ""}`);
}
try {
  const { BILLING, ERR, address, call, i128, loadPlan, money, u32 } = await load("/src/billing/billing.ts");
  const { practiceKey, loadAccount, read, send, submit } = await load("/src/stellar/client.ts");
  const { makeAda } = await load("/src/judge/ada.ts");
  const { subscribe } = await load("/src/pass/open.ts");
  const { thisMonth, tryCharge } = await load("/src/judge/charging.ts");
  const { handMade, newKey } = await load("/src/shop/cheat.ts");
  const { PASS_ORIGIN } = await load("/src/sites.ts");
  const holds = async (who) => BigInt(await read(call(TOKEN, "balance", [address(who)])));
  /** Ordinary Stellar work, not a contract call. */
  const classic = async (signer, ...ops) => {
    const tx = new TransactionBuilder(await loadAccount(signer.publicKey), { fee: String(BASE_FEE * 10), networkPassphrase: Networks.TESTNET });
    for (const op of ops) tx.addOperation(op);
    const result = await submit(await signer.sign(tx.setTimeout(120).build()));
    if (result?.done.status !== "SUCCESS") throw new Error("Could not prepare the accounts.");
  };

  const [company, payer] = await Promise.all([practiceKey("company"), practiceKey("payer")]);
  // A company with an ordinary Stellar account must say once that it accepts USDC. The customer's account need not.
  await Promise.all([
    classic(company, Operation.changeTrust({ asset: USDC })),
    classic(payer, Operation.changeTrust({ asset: USDC }), Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(), sendMax: "1000", destination: payer.publicKey, destAsset: USDC, destAmount: "20", path: [],
    })),
  ]);
  const ada = await makeAda(payer, async () => {});
  await send(payer, call(TOKEN, "transfer", [address(payer.publicKey), address(ada.address), i128(200_000_000n)]));
  check((await holds(ada.address)) === 200_000_000n, "Ada's fingerprint account holds 20 test USDC from Circle");

  const plan = (await send(company, call(BILLING, "create_plan", [
    address(company.publicKey), address(TOKEN), i128(PRICE), nativeToScVal(BigInt(MONTH_SECS), { type: "u64" }), u32(0),
  ]))).value;
  let approval;
  const sub = await subscribe(payer, ada.address, async (challenge) => (approval = await ada.sign({ challenge, touched: true })), plan, await loadPlan(plan));
  check((await holds(ada.address)) === 200_000_000n, `She joins a plan priced at ${money(PRICE)} a month in USDC, and pays nothing yet`);

  const target = { company, plan, sub, user: ada.address };
  const refused = async (words, touch, reason) => {
    const got = await tryCharge(target, touch);
    check(!got.taken && got.reason === reason && got.hash !== undefined, `${words}: refused`, got.hash);
  };
  const challenge = await thisMonth(target);
  await refused("The company signs in as her, with its own key", await handMade({ challenge, origin: PASS_ORIGIN, touched: true }, (await newKey()).privateKey), "key");
  await refused("The company reuses the yes she gave when she joined", approval, ERR.NotThisRequest);

  const visit = await ada.sign({ challenge, touched: true }), paid = await tryCharge(target, visit);
  check(paid.taken, "She really signs in, and the month is paid", paid.hash);
  await refused("The company charges that month again", visit, ERR.AlreadyBilled);
  const [hers, theirs, ours] = await Promise.all([ada.address, company.publicKey, BILLING].map(holds));
  check(hers === 110_000_000n && theirs === PRICE && ours === 0n, `She has ${money(hers)} USDC, the company has ${money(theirs)}, and the billing contract has ${money(ours)}`);
  console.log(failed ? `\n${failed} failed` : "\nAll passed");
  process.exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`\nIt stopped early: ${e.message}`);
  process.exitCode = 1;
} finally {
  await vite.close();
}
