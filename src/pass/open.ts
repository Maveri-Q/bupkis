import { Address, Operation, TransactionBuilder, authorizeEntry, hash, rpc, xdr } from "@stellar/stellar-sdk";
import { BILLING, TOKEN, address, call, i128, touchVal, u32, type Plan, type Touch } from "../billing/billing.ts";
import deployed from "../deployed.json" with { type: "json" };
import { NETWORK } from "../network.ts";
import { ContractRefusal, contractErrorCode, loadAccount, patiently, send, server, type Signer } from "../stellar/client.ts";
import { sha256 } from "./passkey.ts";

/** Signs one request with the customer's own key. On the sign-in page, that takes a fingerprint. */
export type Approve = (challenge: Uint8Array) => Promise<Touch>;

/** Where a contract made by `deployer` with `salt` will live. Known before it exists. */
export function futureAddress(deployer: string, salt: Uint8Array): Uint8Array {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId: hash(NETWORK.passphrase),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt }),
    ),
  }));
  return Uint8Array.from(hash(preimage.toXdr()));
}

/** Opens an account that only `publicKey` controls, and only for sign-ins made at `origin`. */
export async function openAccount(payer: Signer, salt: Uint8Array, publicKey: Uint8Array, origin: string): Promise<string> {
  const text = (s: string) => new TextEncoder().encode(s);
  return (await send<string>(payer, Operation.createCustomContract({
    address: new Address(payer.publicKey),
    wasmHash: Uint8Array.from(deployed.passCode.match(/../g)!, (x) => parseInt(x, 16)),
    salt,
    constructorArgs: [
      xdr.ScVal.scvBytes(publicKey), xdr.ScVal.scvBytes(await sha256(text(new URL(origin).hostname))), xdr.ScVal.scvBytes(text(origin)),
    ],
  }))).value;
}

/** Puts 100 pretend dollars in an account. */
export const giveDollars = (payer: Signer, to: string) => send(payer, call(TOKEN, "mint", [address(to)]));

/** Runs a call as the customer: one approval covers exactly this call and nothing else. */
export async function asCustomer<T>(payer: Signer, approve: Approve, contract: string, fn: string, args: xdr.ScVal[]) {
  const draft = new TransactionBuilder(await loadAccount(payer.publicKey), { fee: "100", networkPassphrase: NETWORK.passphrase })
    .addOperation(call(contract, fn, args)).setTimeout(60).build();
  const sim = await patiently(() => server.simulateTransaction(draft));
  if (rpc.Api.isSimulationError(sim)) throw new ContractRefusal(sim.error, contractErrorCode(sim.error));
  const until = sim.latestLedger + 60; // about five minutes
  const auth: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of sim.result?.auth ?? []) {
    auth.push(await authorizeEntry(entry, async (_preimage, payload) => ({
      signatureScVal: touchVal(await approve(payload)),
    }), until, NETWORK.passphrase));
  }
  return send<T>(payer, call(contract, fn, args, auth));
}

/** About a week of ledgers. Stellar's spending approvals always end; `renew` extends them. */
const APPROVAL_LEDGERS = 120_000;
export const CEILING_MONTHS = 12n;

export async function subscribe(payer: Signer, customer: string, approve: Approve, planId: number, plan: Plan): Promise<number> {
  const { sequence } = await patiently(() => server.getLatestLedger());
  return (await asCustomer<number>(payer, approve, BILLING, "subscribe", [
    address(customer), u32(planId), i128(plan.price), i128(plan.price * CEILING_MONTHS), u32(sequence + APPROVAL_LEDGERS),
  ])).value;
}
