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

The demo's money is **`contracts/test-dollar`**: pretend dollars that anyone can mint, worth nothing.
Each plan names its own token, so a real one could use a real digital dollar without changing the contract.

## Why a contract, and not just a promise

A company could promise "we don't charge idle members". Some do. But the customer has to trust it to
keep its word and count honestly, and it can change its mind. Here the company cannot take the money
at all without the customer's own sign-in from that month, and anyone can check every charge on Stellar.

## Try it

**Judging this? Open https://bupkis.vercel.app/judge/ and press one button.** No fingerprint, wallet or install.
In about two minutes it plays a customer, Ada, and an app that cheats: nine checks, all on testnet, each refusal
with a link to its record on Stellar. Then you play the cheating app and try to steal the $9.
Ada's key is made in that page, so that you need no fingerprint. A real customer's never leaves their device.

**The demo with your own fingerprint: https://bupkis.vercel.app** (testnet, pretend money). To run it yourself:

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

## Add it to an app

`package/` is what a company installs: three calls, for its page and its server. See
[package/README.md](package/README.md). `examples/company` is a complete small company that uses it.
With `npm run dev` running, start it in another window and open http://localhost:5300:

```sh
npm run example
```

## Check it

```sh
npm test                          # page logic, and sending on a bad network
npm run test:browser              # a real browser on testnet: the whole story, a late payment, three people at once,
                                  # the example company, and the judge page with every fake it offers; about 12 minutes
npm run attack                    # a dishonest company against the contracts on testnet, about 10 minutes
cargo test                        # contract tests
python scripts/planted_bugs.py    # breaks the contracts on purpose; the tests must notice
```

`npm run attack` needs the contracts built first: `stellar contract build`.
The browser commands use Edge (`BROWSER_CHANNEL=msedge` for `test:browser`), or run
`npx playwright install chromium` once.

## Where things are

- `src/pass`: the sign-in page. `src/shop`: the opening page and the demo. `src/bridge.ts`: how the two talk.
- `src/judge`: the judge page. It uses the same billing and account code as the demo.
- `src/billing`, `src/stellar`: calls to the contracts. `src/company`: the package, built from this same code.
- `scripts/build-sites.mjs`: builds the two websites. They need two addresses, so that the app can never ask for
  your passkey itself.
- `scripts/testnet-attacks.mjs`: the dishonest company. `scripts/deploy.mjs`: puts the contracts on testnet.
  `scripts/keep-alive.mjs`: stops testnet from putting them to sleep.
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
- A customer needs digital dollars on Stellar first. The demo hands out pretend ones; we have not built a way
  to add real money.
- One sign-in counts as using the app that month, however short it was.
- Network fees on testnet were small when last measured (23 December 2026): about 0.01 XLM to join and under
  0.004 XLM to charge a month. Testnet prices move a lot: the day before, joining cost about 16 XLM with a
  different test token. We have not priced every call on the main network.
- Records of customers who stay away go to sleep after about a week and wake on the next call.
  That is tested in the local simulator, not yet by waiting a week on testnet.
- If someone loses their passkey, there is no recovery. A passkey synced to another device can find
  its account again with "I already have one", but we have not tested that on two real devices.
- The demo keeps throwaway testnet keys in the browser to pay network fees. They hold no real money.
- The monthly stamp uses Stellar's built-in randomness. We have not studied whether a network
  validator could influence it.

## Licence

MIT. See [LICENSE](LICENSE). The font has its own licence, next to it.
