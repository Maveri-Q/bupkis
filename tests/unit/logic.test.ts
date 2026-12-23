import { generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DOLLAR, ERR, explain, money, monthAt } from "../../src/billing/billing.ts";
import { askUrl, readAsk } from "../../src/bridge.ts";
import { openPlan } from "../../src/company/server.ts";
import { packVisit, unpackVisit } from "../../src/company/visit.ts";
import { futureAddress } from "../../src/pass/open.ts";
import { rawSignature, visitChallenge } from "../../src/pass/passkey.ts";
import { fakeSignIn, handMade, newKey } from "../../src/shop/cheat.ts";
import { forge, type Choices } from "../../src/judge/forge.ts";
import { reasonOf, why } from "../../src/judge/charging.ts";
import { judge } from "../../src/judge/story.ts";
import { addMark, type Mark } from "../../src/shop/desk.ts";
import { EXAMPLE_YEAR, MONTHS, paidMonths, toggleMonth, yearCost } from "../../src/shop/year.ts";
import { Paper } from "../../src/machine/paper.ts";
import { ContractRefusal, keySigner } from "../../src/stellar/client.ts";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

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

describe("requests from a company's page", () => {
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

describe("the company package", () => {
  const visit = { authData: new Uint8Array([0, 255, 7]), clientData: new TextEncoder().encode('{"a":"é"}'), signature: new Uint8Array(64).fill(200) };
  it("carries a sign-in to the server unchanged", () => expect(unpackVisit(packVisit(visit))).toEqual(visit));
  it.each(["", "null", "{}", "[]", '["","",""]', '["a","b","%%"]', packVisit({ ...visit, signature: new Uint8Array(63) })])(
    "refuses anything else: %s", (text) => expect(() => unpackVisit(text)).toThrow("That is not a sign-in."));
  it.each([0, -9, Number.NaN, 0.001, 9.999])("refuses a price of %s", (dollars) =>
    expect(() => openPlan(keySigner(Keypair.random()), { dollars })).toThrow("whole cents"));
});

it("writes money the way people do", () => {
  expect([0n, 9n * DOLLAR, DOLLAR / 2n, 1234n * DOLLAR].map(money)).toEqual(["$0", "$9", "$0.50", "$1,234"]);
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

it("the company's fake is right in everything but the key", async () => {
  const t = await fakeSignIn(new Uint8Array(32), "https://pass.example");
  expect(t.authData.length).toBe(37);
  expect(JSON.parse(new TextDecoder().decode(t.clientData))).toMatchObject({ type: "webauthn.get", origin: "https://pass.example", crossOrigin: false });
  expect(t.signature.length).toBe(64);
});

describe("the fakes a judge can build", () => {
  const read = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as { challenge: string; origin: string };
  const now = new Uint8Array(32).fill(1), paid = new Uint8Array(32).fill(2);
  const adaPage = "https://pass.example", appPage = "https://app.example";
  const old = async () => ({ challenge: paid, touch: await handMade({ challenge: paid, origin: adaPage, touched: true }, (await newKey()).privateKey) });
  const all: Choices = { signature: "copied", month: "paid", page: "ada", touched: "yes" };

  it("copying everything gives her real old sign-in, byte for byte", async () => {
    const o = await old();
    expect(await forge(all, { now, old: o, adaPage, appPage })).toEqual(o.touch);
  });
  it("each choice changes what it says it changes", async () => {
    const m = { now, old: await old(), adaPage, appPage };
    const base = await forge(all, m);
    expect(read((await forge({ ...all, page: "app" }, m)).clientData).origin).toBe(appPage);
    expect(read((await forge({ ...all, month: "now" }, m)).clientData).challenge).not.toBe(read(base.clientData).challenge);
    expect((await forge({ ...all, touched: "no" }, m)).authData[32]).toBe(0);
    expect((await forge({ ...all, signature: "own" }, m)).signature).not.toEqual(base.signature);
  });
  it("tells a wrong signature from the contracts' own refusals", () => {
    expect(reasonOf(new ContractRefusal("HostError: Error(Crypto, InvalidInput)", null))).toBe("key");
    expect(reasonOf(new ContractRefusal("HostError: Error(Contract, #12)", 12))).toBe(12);
    expect(reasonOf(new ContractRefusal("HostError: Error(Budget, ExceededLimit)", null))).toBeNull();
    expect(why(null)).toBe("The contract said no.");
  });
  it("passes only a refusal for the right reason that Stellar has recorded", () => {
    expect(judge({ taken: false, reason: 12, hash: "a" }, 12).ok).toBe(true);
    expect(judge({ taken: false, reason: 11, hash: "a" }, 12).ok).toBe(false);
    expect(judge({ taken: false, reason: null, hash: "a" }, 12).ok).toBe(false);
    expect(judge({ taken: false, reason: 12, hash: undefined }, 12).ok).toBe(false);
    expect(judge({ taken: true, hash: "a" }, 12).ok).toBe(false);
  });
});

it("a pass address is known before the account exists", () => {
  const g = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const a = futureAddress(g, new Uint8Array(32)), b = futureAddress(g, new Uint8Array(32).fill(1));
  expect(StrKey.isValidContract(StrKey.encodeContract(a))).toBe(true);
  expect(a).not.toEqual(b);
});

describe("the example year", () => {
  it("charges only for months with a visit", () => {
    expect(yearCost(EXAMPLE_YEAR, 9)).toEqual({ ordinary: 108, here: 27 });
    expect(yearCost(toggleMonth(EXAMPLE_YEAR, 0), 9).here).toBe(18);
    expect(yearCost(toggleMonth(EXAMPLE_YEAR, 5), 9).here).toBe(36);
    expect(yearCost(MONTHS.map(() => true), 9)).toEqual({ ordinary: 108, here: 108 });
  });
  it("changes one month and leaves the rest", () => {
    expect(toggleMonth(toggleMonth(EXAMPLE_YEAR, 4), 4)).toEqual(EXAMPLE_YEAR);
    expect(toggleMonth(EXAMPLE_YEAR, 4).filter((c, i) => c !== EXAMPLE_YEAR[i])).toHaveLength(1);
  });
  it("counts the paid months in words", () => {
    expect(paidMonths(EXAMPLE_YEAR)).toBe("three");
    expect(paidMonths(MONTHS.map(() => false))).toBe("none");
    expect(paidMonths(MONTHS.map(() => true))).toBe("all twelve");
  });
});

describe("the paper", () => {
  const slot: [number, number, number] = [500, 200, 40];
  const printed = (out: number) => {
    const p = new Paper(300, 400);
    p.feed(out);
    for (let i = 0; i < 300; i++) p.step(1 / 60, i / 60, slot);
    return p;
  };
  const length = (p: Paper) => p.points.reduce((sum, a, i) => { const b = p.points[i + 1]; return b ? sum + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : sum; }, 0);
  it("never stretches, and hangs down from the slot", () => {
    const p = printed(400), top = p.points.at(-1)!;
    expect(length(p)).toBeCloseTo(400, 3);
    expect([top.x, top.y, top.z]).toEqual(slot);
    expect(p.points[0]!.y).toBeGreaterThan(200 + 300);
  });
  it("cannot be fed out further than it is long", () => expect(printed(9999).out).toBe(400));
  it("stays in one piece however hard it is brushed", () => {
    const p = printed(400);
    for (let i = 0; i < 200; i++) { p.nudge(200, -5, 0.3); p.step(1 / 60, i / 60, slot); }
    expect(length(p)).toBeCloseTo(400, 3);
    expect(p.points[0]!.y).toBeGreaterThan(200 + 200);
  });
  it("falls away once it is torn off", () => {
    const p = printed(400), before = p.points[0]!.y;
    p.tear();
    for (let i = 0; i < 40; i++) p.step(1 / 60, i / 60, slot);
    expect(p.torn).toBe(true);
    expect(p.points[0]!.y).toBeGreaterThan(before + 100);
  });
});
