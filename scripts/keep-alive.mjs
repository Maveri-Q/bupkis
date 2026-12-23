// Testnet puts records to sleep when nobody pays to keep them. This pays for the demo's contracts and their code,
// with a throwaway Friendbot account. Anyone may run it. node scripts/keep-alive.mjs [days], or 0 to only look.
import { Address, Operation, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { newAccount, patiently, server, submit, xlm } from "./attack/chain.mjs";

const days = Number(process.argv[2] ?? 60), LEDGERS_A_DAY = 17_280; // one about every five seconds
if (!(days >= 0 && days <= 170)) throw new Error("Give a number of days from 0 to 170.");
const on = JSON.parse(readFileSync(new URL("../src/deployed.json", import.meta.url), "utf8"));

const code = (hash) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));
const contract = (id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent,
}));
const find = async (key) => {
  const { entries, latestLedger } = await patiently(() => server.getLedgerEntries(key));
  if (!entries[0]) throw new Error("A record is missing. Testnet may have been wiped: run scripts/deploy.mjs.");
  return { entry: entries[0], left: entries[0].liveUntilLedgerSeq - latestLedger };
};
const dollar = await find(contract(on.dollar));
const dollarCode = dollar.entry.val.contractData.val.instance.executable.wasmHash.toString();
if (!/^[0-9a-f]{64}$/.test(dollarCode)) throw new Error(`Unexpected code hash: ${dollarCode}`);
const records = {
  "billing contract": contract(on.billing), "billing code": code(on.billingCode), "pass code": code(on.passCode),
  "test dollar contract": contract(on.dollar), "test dollar code": code(dollarCode),
};

const until = (left) => `${(left / LEDGERS_A_DAY).toFixed(1)} days, about ${new Date(Date.now() + left * 5000).toDateString()}`;
const payer = days > 0 ? await newAccount() : null;
let short = false;
for (const [name, key] of Object.entries(records)) {
  const before = (await find(key)).left;
  if (!payer || before >= days * LEDGERS_A_DAY) {
    console.log(`${name}: ${before > 0 ? until(before) : "ASLEEP"}`);
    continue;
  }
  if (before <= 0) await submit(payer, Operation.restoreFootprint({}), new SorobanDataBuilder().setReadWrite([key]).build());
  const { fee } = await submit(payer, Operation.extendFootprintTtl({ extendTo: days * LEDGERS_A_DAY }), new SorobanDataBuilder().setReadOnly([key]).build());
  const { left } = await find(key);
  short ||= left < (days - 1) * LEDGERS_A_DAY;
  console.log(`${name}: ${until(before)} before, ${until(left)} now, for ${xlm(fee)}`);
}
if (short) throw new Error("Some records did not get the time they should have.");
