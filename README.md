# Bupkis

Subscriptions that can only charge you for a month if you showed up that month.

> **Status: early.** The contracts and a working demo run on Stellar testnet.
> Testnet only, with pretend money. **Not audited.**

## The rule

A normal subscription charges you whether you use it or not. Here, the app needs proof that
you came. The proof is a fingerprint (passkey) sign-in made in that month. No sign-in, no charge.

- Forget a free trial, and it never turns into a charge.
- Stay away for five months, then come back, and you pay for one month.
- The price you agreed never changes, and each plan has a ceiling you set.
- You cancel in one step. The app has no say.

## How it works

1. **`contracts/pass`** is the customer's own account. Only their passkey opens it. The key that
   proves a visit is the same key that guards the money, so a company cannot register a different one.
2. **`contracts/billing`** serves every company and never holds money. Each month it makes a random
   stamp that did not exist before. A visit must include that stamp, so it cannot be made early,
   reused, or moved to another customer or shop.
3. To charge, the company sends the visit to `bill`. The billing contract asks the customer's
   account whether the visit is real, then moves the money straight to the company.
   (The contracts call the company the `seller`.)

A visit and a payment approval are signed differently, so neither can be used as the other.

## Try it

```sh
npm install
npm run dev      # then open http://localhost:5200
```

You are the customer of Pilora, a made-up Pilates app, and you also get to push its buttons and try to
charge yourself. A demo month is two minutes. You need a device with a fingerprint, face or PIN passkey, and Chrome or Edge:
the demo uses `pass.localhost`, which some other browsers do not open.

Every refused charge is also sent to Stellar for real, so each refusal has a public record you can open.

The sign-in page runs at its own address (`pass.localhost`), apart from the app (`localhost`).
Browsers tie a passkey to the address it was made on, so the app's page cannot ask for it.

## Check it

```sh
npm test                          # page logic, and sending on a bad network
npm run test:browser              # a real browser on testnet: the whole story, a late payment, three people at once; about 5 minutes
npm run attack                    # a dishonest company against the contracts on testnet
cargo test                        # contract tests
python scripts/planted_bugs.py    # breaks the contracts on purpose; the tests must notice
```

`npm run attack` needs the contracts built first: `stellar contract build`.
The browser commands use Edge (`BROWSER_CHANNEL=msedge` for `test:browser`), or run
`npx playwright install chromium` once.

## Where things are

- `src/pass`: the sign-in page. `src/shop`: the opening page and the demo. `src/bridge.ts`: how the two talk.
- `src/billing`, `src/stellar`: calls to the contracts.
- `src/machine`: the receipt printer, drawn with WebGL2 and no library. Without a graphics chip it becomes a flat picture.
- `src/brand/font`: Instrument Sans, under the SIL Open Font License.

## Known limits

- The automatic tests use the browser's test passkey, not a real finger on a phone.
- A company could build a fake copy of the sign-in page and talk someone into making an account
  there. The contracts cannot stop that, just as a bank cannot stop a fake bank website.
- A visit proves someone signed in, not that they enjoyed or used the service for long.
- If a month ends while a payment is on its way, nothing is taken and the customer has to sign in again.
  In the demo, where a month is two minutes, you may see this.
- It does not suit services you use without signing in, such as storage or insurance.
- Anyone can make a new account, so one person could take a free trial more than once.
- Spending approvals on Stellar run out and must be renewed (`renew`).
- Testnet storage is expensive at the moment: subscribing cost about 16 XLM there and charging a
  month 0.3 XLM or less. A dry run on the main network priced a 30-day spending approval at
  0.008 XLM, against 24 on testnet. We have not priced the other calls there.
- Records of customers who stay away go to sleep after about a week and wake on the next call.
  That is tested in the local simulator, not yet by waiting a week on testnet.
- If someone loses their passkey, there is no recovery. A passkey synced to another device can find
  its account again with "I already have one", but we have not tested that on two real devices.
- The demo keeps throwaway testnet keys in the browser to pay network fees. They hold no real money.
- The monthly stamp uses Stellar's built-in randomness. We have not studied whether a network
  validator could influence it.
