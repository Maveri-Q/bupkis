// Puts the contracts on Stellar testnet and writes their addresses to src/deployed.json.
// Uses throwaway accounts funded by Friendbot. Run after: stellar contract build
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
  Address, BASE_FEE, Contract, Keypair, Networks, Operation, SorobanDataBuilder, Transaction,
  TransactionBuilder, rpc, xdr,
} from "@stellar/stellar-sdk";

const NET = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const WASM_DIR = `${process.env.CARGO_TARGET_DIR ?? "target"}/wasm32v1-none/release`;
const MAX_FEE_FIELD = 4_294_967_295n;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, tries = 8) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (i >= tries) throw e; await sleep(2000); }
  }
}

async function newAccount() {
  const kp = Keypair.random();
  await retry(async () => {
    const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (!r.ok) throw new Error(`Friendbot answered ${r.status}`);
  });
  await retry(() => server.getAccount(kp.publicKey()));
  return kp;
}

/** Uploading code can need a fee too big for one transaction's own field, so it is fee-bumped. */
async function send(kp, op) {
  const draft = async (data) => {
    const b = new TransactionBuilder(await retry(() => server.getAccount(kp.publicKey())), { fee: BASE_FEE, networkPassphrase: NET })
      .addOperation(op).setTimeout(60);
    return (data ? b.setSorobanData(data) : b).build();
  };
  const first = await draft();
  const sim = await retry(() => server.simulateTransaction(first));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  let tx;
  if (BigInt(sim.minResourceFee) + 1000n > MAX_FEE_FIELD) {
    const data = sim.transactionData.build();
    const env = (await draft(new SorobanDataBuilder(data).setResourceFee(0).build())).toEnvelope();
    env.v1.tx.ext = xdr.TransactionExt.sorobanData(data);
    const inner = new Transaction(env, NET);
    inner.sign(kp);
    tx = TransactionBuilder.buildFeeBumpTransaction(kp, BASE_FEE, inner, NET);
  } else {
    tx = rpc.assembleTransaction(first, sim).build();
  }
  tx.sign(kp);
  const sent = await retry(() => server.sendTransaction(tx));
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
  if (done.status !== "SUCCESS") throw new Error(`${sent.hash} ${done.status}`);
  return done.returnValue;
}

async function upload(name) {
  const wasm = readFileSync(`${WASM_DIR}/${name}.wasm`);
  const hash = createHash("sha256").update(wasm).digest();
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
  const live = (await retry(() => server.getLedgerEntries(key))).entries.length > 0;
  if (!live) await send(await newAccount(), Operation.uploadContractWasm({ wasm }));
  console.log(`${name} code ${hash.toString("hex")} ${live ? "was already there" : "uploaded"}`);
  return hash;
}

async function create(wasmHash) {
  const deployer = await newAccount();
  const made = await send(deployer, Operation.createCustomContract({
    address: new Address(deployer.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs: [],
  }));
  const id = Address.fromScVal(made).toString();
  new Contract(id); // throws if the address is malformed
  return id;
}

const [passCode, billingCode, dollarCode] = await Promise.all(["pass", "billing", "test_dollar"].map(upload));
const [billing, dollar] = await Promise.all([create(billingCode), create(dollarCode)]);
const deployed = { billing, billingCode: billingCode.toString("hex"), passCode: passCode.toString("hex"), dollar };
writeFileSync("src/deployed.json", JSON.stringify(deployed, null, 2) + "\n");
console.log(deployed);
