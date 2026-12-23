import type { Transaction } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { explain } from "../../src/billing/billing.ts";
import { fundWithFriendbot, patiently, server, submit } from "../../src/stellar/client.ts";

const tx = {} as Transaction;
/** Plays these answers in order, then keeps giving the last one. An Error is thrown. */
function answers(method: "sendTransaction" | "getTransaction", ...list: (string | Error)[]) {
  let i = 0;
  return vi.spyOn(server, method).mockImplementation((async () => {
    const a = list[Math.min(i++, list.length - 1)]!;
    if (a instanceof Error) throw a;
    return { status: a, hash: "h" };
  }) as never);
}
/** Runs it without really waiting. */
async function run() {
  const result = submit(tx).catch((e: Error) => e);
  await vi.runAllTimersAsync();
  return result;
}

describe("sending on a bad network", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("sends again when testnet says to try later", async () => {
    const send = answers("sendTransaction", "TRY_AGAIN_LATER", "TRY_AGAIN_LATER", "PENDING");
    answers("getTransaction", "NOT_FOUND", "SUCCESS");
    expect(await run()).toMatchObject({ hash: "h", done: { status: "SUCCESS" } });
    expect(send).toHaveBeenCalledTimes(3);
  });
  it("tries again when an answer never comes, also while waiting for the result", async () => {
    answers("sendTransaction", new Error("timeout of 15000ms exceeded"), "DUPLICATE");
    answers("getTransaction", new Error("Failed to fetch"), "SUCCESS");
    expect(await run()).toMatchObject({ done: { status: "SUCCESS" } });
  });
  it("finds a payment that got in although its answer was lost", async () => {
    answers("sendTransaction", new Error("timeout of 15000ms exceeded"), "ERROR");
    answers("getTransaction", "SUCCESS");
    expect(await run()).toMatchObject({ done: { status: "SUCCESS" } });
  });
  it("sends the same transaction again when it was dropped on the way", async () => {
    const send = answers("sendTransaction", "PENDING");
    vi.spyOn(server, "getTransaction").mockImplementation((async () => ({ status: send.mock.calls.length > 1 ? "SUCCESS" : "NOT_FOUND" })) as never);
    expect(await run()).toMatchObject({ hash: "h", done: { status: "SUCCESS" } });
    expect(send.mock.calls).toEqual([[tx], [tx]]);
  });
  it("says so when nothing was sent, and never claims to know when it does not", async () => {
    answers("sendTransaction", "TRY_AGAIN_LATER");
    expect(await run()).toMatchObject({ message: expect.stringContaining("nothing was sent") as string });
    answers("sendTransaction", "ERROR");
    answers("getTransaction", "NOT_FOUND");
    expect(await run()).toMatchObject({ message: expect.stringContaining("nothing happened") as string });
    answers("sendTransaction", "PENDING");
    expect(await run()).toBeNull();
  });
});

describe("answers cut off half-way", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const whole = '{"jsonrpc":"2.0","id":1,"result":{"status":"healthy"}}';
  const lost = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("terminated")) }));
  const half = () => new Response(whole.slice(0, 30));

  it("asks again until a whole answer comes", async () => {
    const list = [lost, half, () => new Response(whole)], fetched = vi.fn(async () => list.shift()!());
    vi.stubGlobal("fetch", fetched);
    const health = patiently(() => server.getHealth());
    await vi.runAllTimersAsync();
    expect(await health).toMatchObject({ status: "healthy" });
    expect(fetched).toHaveBeenCalledTimes(3);
  });
  it.each([lost, half])("says what is wrong in plain words when none comes", async (broken) => {
    vi.stubGlobal("fetch", async () => broken());
    const problem = patiently(() => server.getHealth()).catch(explain);
    await vi.runAllTimersAsync();
    expect(await problem).toBe("Stellar is not answering. Check your internet connection, then try again.");
  });
});

describe("free test money on a bad network", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const fund = async (arrived: boolean) => {
    const list = [() => { throw new TypeError("Failed to fetch"); }, () => new Response("", { status: 400 })];
    vi.stubGlobal("fetch", vi.fn(async () => (list.shift() ?? (() => new Response("", { status: 400 })))()));
    let asked = 0;
    vi.spyOn(server, "getAccount").mockImplementation((async () => {
      if (arrived && ++asked > 3) return {}; // not visible at once
      throw new Error("Account not found: G");
    }) as never);
    const result = fundWithFriendbot("G").then(() => "funded", (e: Error) => e.message);
    await vi.runAllTimersAsync();
    return result;
  };
  it("notices money that arrived although the answer was lost", async () => expect(await fund(true)).toBe("funded"));
  it("still says so when it never arrived", async () => expect(await fund(false)).toContain("Friendbot could not send"));
});
