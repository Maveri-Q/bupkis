import { generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ERR, explain, monthAt } from "../../src/billing/billing.ts";
import { askUrl, readAsk } from "../../src/bridge.ts";
import { futureAddress } from "../../src/pass/account.ts";
import { rawSignature, visitChallenge } from "../../src/pass/passkey.ts";
import { fakeSignIn } from "../../src/shop/cheat.ts";
import { addMark, type Mark } from "../../src/shop/desk.ts";
import { MONTHS, toggleMonth, yearCost, type Year } from "../../src/shop/year.ts";
import { ContractRefusal } from "../../src/stellar/client.ts";
import { StrKey } from "@stellar/stellar-sdk";

const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

describe("signatures", () => {
  it("keeps browser signatures valid and in the low form Stellar needs", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    for (let i = 0; i < 200; i++) { // enough to meet short numbers and both halves
      const msg = Buffer.from(`message ${i}`);
      const raw = rawSignature(new Uint8Array(sign("sha256", msg, privateKey)));
      expect(raw.length).toBe(64);
      expect(BigInt("0x" + Buffer.from(raw.subarray(32)).toString("hex")) <= ORDER / 2n).toBe(true);
      expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "ieee-p1363" }, raw)).toBe(true);
    }
  });
  it("refuses unreadable signatures", () => {
    expect(() => rawSignature(new Uint8Array([0x30, 2, 5, 5]))).toThrow();
    expect(() => rawSignature(new Uint8Array([0x30, 4, 2, 40, 1, 1]))).toThrow();
  });
  it("signs a labelled visit, never the raw one", async () => {
    const visit = new Uint8Array(32).fill(7);
    expect(await visitChallenge(visit)).not.toEqual(visit);
  });
});

describe("requests from a seller's page", () => {
  const from = "https://shop.example";
  it("survive the trip", () => {
    const url = new URL(askUrl("https://pass.example", { kind: "visit", sub: 4 }, from));
    expect(url.origin).toBe("https://pass.example");
    expect(readAsk(url.search)).toEqual({ ask: { kind: "visit", sub: 4 }, from });
  });
  it.each([
    "", "?ask=visit&id=1", "?ask=pay&id=1&from=https://shop.example", "?ask=visit&id=-1&from=https://shop.example",
    "?ask=visit&id=1&from=javascript:alert(1)", "?ask=visit&id=1&from=https://shop.example/path", "?ask=visit&id=1&from=*",
  ])("are ignored when malformed: %s", (q) => expect(readAsk(q)).toBeNull());
});

describe("months", () => {
  const plan = { start: 1000n, period: 120n };
  it("turn over exactly on time", () => {
    expect(monthAt(plan, 1000)).toEqual({ month: 0, secondsLeft: 120 });
    expect(monthAt(plan, 1119)).toEqual({ month: 0, secondsLeft: 1 });
    expect(monthAt(plan, 1120)).toEqual({ month: 1, secondsLeft: 120 });
  });
  it("never go below the first", () => expect(monthAt(plan, 990).month).toBe(0));
});

describe("the attendance card", () => {
  const paid: Mark = { month: 2, kind: "paid", hash: "x" }, refused: Mark = { month: 2, kind: "refused" };
  it("keeps a real charge over a refused try, in either order", () => {
    expect(addMark([paid], refused)).toEqual([paid]);
    expect(addMark([refused], paid)).toEqual([paid]);
  });
});

it("every contract error has its own plain sentence", () => {
  const words = Object.values(ERR).map((n) => explain(new ContractRefusal(`Error(Contract, #${n})`, n)));
  expect(new Set(words).size).toBe(words.length);
  expect(words).not.toContain("The contract refused this.");
});

it("the seller's fake is right in everything but the key", async () => {
  const t = await fakeSignIn(new Uint8Array(32), "https://pass.example");
  expect(t.authData.length).toBe(37);
  expect(JSON.parse(new TextDecoder().decode(t.clientData))).toMatchObject({ type: "webauthn.get", origin: "https://pass.example", crossOrigin: false });
  expect(t.signature.length).toBe(64);
});

it("a pass address is known before the account exists", () => {
  const g = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const a = futureAddress(g, new Uint8Array(32)), b = futureAddress(g, new Uint8Array(32).fill(1));
  expect(StrKey.isValidContract(StrKey.encodeContract(a))).toBe(true);
  expect(a).not.toEqual(b);
});

describe("the example year", () => {
  const year: Year = { came: MONTHS.map((_, i) => i < 2), tried: 2 };
  it("charges only for months with a sign-in", () => {
    expect(yearCost(year, 9)).toEqual({ ordinary: 108, here: 18 });
    expect(yearCost(toggleMonth(year, 5), 9).here).toBe(27);
  });
  it("shows the refusal on a month nobody came, and on none when every month has a sign-in", () => {
    expect(toggleMonth(year, 0).tried).toBe(0);
    expect(toggleMonth(year, 2).tried).toBe(3);
    const full = MONTHS.reduce<Year>((y, _, i) => (y.came[i] ? y : toggleMonth(y, i)), year);
    expect(full.tried).toBeNull();
    expect(yearCost(full, 9)).toEqual({ ordinary: 108, here: 108 });
  });
});
