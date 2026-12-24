# Bupkis

[![check](https://github.com/Maveri-Q/bupkis/actions/workflows/check.yml/badge.svg)](https://github.com/Maveri-Q/bupkis/actions/workflows/check.yml)

**Subscriptions that can only charge you for a month if you showed up.**

You join a Pilates app for $9 a month. In March you forget it exists. On a card, you pay for March anyway.
With Bupkis, the app asks for the $9 and is refused, because you never signed in that month. The app cannot get around
it, because the rule is not the app's. It is a contract on Stellar, and the proof it wants is your fingerprint.

**[Judge it in two minutes](https://bupkis.vercel.app/judge/)** (nothing to install) ·
**[Try it with your own fingerprint](https://bupkis.vercel.app)** · [Every claim, and where to check it](docs/claims.md)

- Demo video: https://youtu.be/8nJ5Ye1YZag

![The opening page: No show, no charge](docs/front.png)

> Stellar testnet only, with pretend money. **Not audited.** Built from scratch for Stellar Hacks: Full Orbit; the
> first commit is from 22 December 2026.

## Check it yourself

| How | Time | You need |
|---|---|---|
| [The judge page](https://bupkis.vercel.app/judge/): press one button, then try to steal the $9 yourself | 2 minutes | Nothing |
| `npm run judge`: the same checks in a terminal | 2 minutes | Node 22.12 or newer. No keys, no accounts |
| [The real demo](https://bupkis.vercel.app): join, watch a fake charge get refused, then sign in and pay | 3 minutes | A fingerprint, face or PIN passkey |

```sh
git clone https://github.com/Maveri-Q/bupkis && cd bupkis && npm ci && npm run judge
```

A real run, shortened. A customer, Ada, joins Pilora, a made-up app that cheats:

| | What happened | On Stellar |
|---|---|---|
| PASS | Ada joins and pays nothing yet | |
| PASS | Pilora signs in as Ada with its own key: **refused** | [`72b083c2…`](https://stellar.expert/explorer/testnet/tx/72b083c24f3956ecfa98d05967b17c682c3442d10d698206c2aac6d0ff02220f) |
| PASS | Pilora reuses the yes she gave when she joined: **refused** | [`fbaabed5…`](https://stellar.expert/explorer/testnet/tx/fbaabed596eaed9548682d00661bd1ce0a4d84f2e837702208dbd191c81e260f) |
| PASS | Pilora gets her to sign on its own website: **refused** | [`bc673b0f…`](https://stellar.expert/explorer/testnet/tx/bc673b0f9db468a917c85d13bcff2ad2a8d29350ce50fbccb9b4f6bdc0f16cd1) |
| PASS | Her device signs, but nobody touched it: **refused** | [`97ab31d8…`](https://stellar.expert/explorer/testnet/tx/97ab31d899bb9028c890ad0d74865b6aed55b9d174c59e140eec62b253c32ced) |
| PASS | Ada really signs in: **$9 paid** | [`77b69bf0…`](https://stellar.expert/explorer/testnet/tx/77b69bf012575133eac232e3e8552b81636d17d732c44bad92f9a41f9af143ba) |
| PASS | Pilora charges that month again: **refused** | [`edc0518d…`](https://stellar.expert/explorer/testnet/tx/edc0518dee490bedee86e86fd36736e9d176e24f73062a74925277505c158885) |
| PASS | Next month she forgets, and Pilora reuses her old sign-in: **refused** | [`0061cd6e…`](https://stellar.expert/explorer/testnet/tx/0061cd6e6f72797b77908292d59937414e84ab567cebd871b1d8007527e0159b) |
| PASS | Ada has $91 of her $100. The month she forgot cost $0 | |

Each refusal was really sent to Stellar and failed there, so you can check it without trusting this page.
Ada's key is made on the spot, so that you need no fingerprint. A real customer's key never leaves their device.

![The judge page after a run: 9 of 9 passed](docs/judge.png)

## Where to look for each judging point

| Judged on | The short answer | See it |
|---|---|---|
| **Working product** | Live, and it runs on testnet from joining to cancelling. Refusals are real transactions, not messages on a screen | [Judge page](https://bupkis.vercel.app/judge/), [claims](docs/claims.md) |
| **Innovation** | The customer's sign-in is the permission to charge. It is tied to one month, one customer and one app | [How it works](#how-it-works) |
| **Market fit** | People who forget subscriptions, and apps that want a promise customers can check | [The problem](#the-problem), [Who it is for](#who-it-is-for) |
| **Code quality** | 38 contract tests, 52 app tests, 7 browser tests on testnet, 28 attacks, and 25 bugs planted on purpose, all caught | [Check it](#run-it-and-test-it) |

## The problem

- **Six in ten people pay for something they are not using.** 59.9% have a paid subscription going unused each month,
  and 70% have forgotten to cancel a free trial
  ([Self Financial, 1,272 US adults, March 2026](https://www.self.inc/info/cost-of-unused-paid-subscriptions/)).
- **Forgetting is worth a lot to companies.** Economists studying card payments estimate that it roughly doubles what
  sellers earn from subscriptions ([American Economic Review, 2025](https://www.aeaweb.org/articles?id=10.1257/aer.20231612)).
- **So you are asked to trust the one who gains.** A reminder app only helps you cancel sooner. The company still decides
  whether to charge you.

## How it works

```mermaid
sequenceDiagram
  participant You as You (your passkey)
  participant App as The app
  participant S as Billing contract on Stellar
  You->>S: Join once: this price, and never more than this limit
  Note over S: Each month gets a new random stamp
  You->>App: Sign in. Your fingerprint signs this month's stamp
  App->>S: Charge, with that sign-in
  S->>S: Your key? This month? Your sign-in page? Not paid yet?
  S-->>App: Yes to all: $9 goes from you to the app
  S-->>App: No to any: refused, $0
```

1. **Your account is a contract that only your passkey opens** ([`contracts/pass`](contracts/pass/src/lib.rs)). The key
   that proves a visit is the same key that guards your money, so a company cannot register a different one.
2. **Each month has a stamp that did not exist before** ([`contracts/billing`](contracts/billing/src/lib.rs)). A sign-in
   must include it, so it cannot be made early, reused, or moved to another customer or app.
3. **The app sends your sign-in with the charge.** The billing contract asks your account whether it is real, then moves
   the money straight to the company. It never holds any.

"I was here" and "I agree to pay" are signed differently, so neither can be used as the other. You also get this:
a forgotten free trial never turns into a charge, the price you agreed never goes up, and you cancel in one step.

## Why Stellar

| What the rule needs | What Stellar gives |
|---|---|
| An account opened by a fingerprint, with no wallet to install | Contract accounts, and passkey signatures checked by the network itself |
| A company that can charge later, but only up to a limit | Token approvals with a maximum and an end date |
| A stamp nobody can know in advance | Randomness inside contracts |
| Charging $9 without losing it to fees | Under 0.005 XLM a charge, and under 0.02 XLM to join (testnet, 23 December 2026, printed by `npm run attack`) |

## Who has to be trusted with what

| | Can | Cannot |
|---|---|---|
| **The app** | Ask for this month's money, with your sign-in | Charge without it, charge twice, raise your price, stop you cancelling |
| **The sign-in page** | Ask your device for your fingerprint | See your key, which stays on your device. You do have to trust that this page is the real one |
| **Bupkis** | Nothing with your money: the billing contract has no owner and no way to change its code | Take a cut, or switch the rule off |

The sign-in page has its own web address, because browsers tie a passkey to the address it was made on. The app's page
cannot ask for it.

## What is real

| Part | Today |
|---|---|
| The contracts, every charge and every refusal | **Real**, on Stellar testnet |
| Passkey sign-in in the demo | **Real**: your own device and fingerprint |
| Ada on the judge page | **Pretend person**, real contracts. Her key is made in the page |
| The dollars | **Pretend**: [`contracts/test-dollar`](contracts/test-dollar/src/lib.rs), which anyone can mint. A plan can name any Stellar token instead |
| Circle's USDC | **Works with the same contract**, in Circle's own test USDC: [a fake sign-in refused](https://stellar.expert/explorer/testnet/tx/74415695b4b0d52be1d09253b7abcc476f42e579e0cd1c16a9bcc37a15b29b19), [$9 paid](https://stellar.expert/explorer/testnet/tx/f2fa273e55431f55d8e5e51d106fe9d33debf0dbc4183a571a565fadfe25cb89). Run it with `npm run usdc`. The demo keeps pretend dollars, because anyone can have those at once |
| Pilora, the Pilates app | **Made up** |
| A month | **Two minutes** in the demo, 75 seconds on the judge page. The contract allows anything from a minute to a year |
| Customers | **None yet** |

## Who it is for

**People** who join things and forget them. They need no wallet and no seed phrase, only the fingerprint they already use.

**Companies** whose members open the app: fitness, languages, courses, small tools. The honest trade: they lose the
months people forget. In return, they can make a promise nobody has to take on trust. In
[a study of over a million readers](https://marketing.wharton.upenn.edu/wp-content/uploads/2026/02/Strulov-Shlain-Avner-PAPER-Subscriptions.pdf),
35% fewer people started a trial when it renewed by itself, although those trials still earned slightly more per reader.

**Who does something like it:** Slack [credits members who stop using it](https://slack.com/help/articles/218915077-fair-billing-policy).
That is generous, but Slack counts the visits and Slack can change its mind. Here the customer's own fingerprint is the
count.

## How Bupkis would earn

This is a plan. Bupkis charges nobody today, and the price is a first guess that no company has been asked about.

**We follow our own rule: no show, no charge.** A company would pay Bupkis about 20 cents for each month a customer really
pays for, and nothing for the months they stay away. For that, we would run the sign-in page, send the charges and keep the
receipts.

| On a $9 month | The company pays |
|---|---|
| Customer stayed away | $0 |
| Customer showed up, with Bupkis | About $0.20, plus a Stellar fee of under 0.005 XLM |
| By card, whether they showed up or not | About $0.56 ([Stripe's standard US rate](https://stripe.com/pricing), 2.9% + $0.30) |

With 1,000 members, half of them showing up, that is $100 a month. It would be a separate bill, so the contract still takes
no cut. Turning digital dollars into money in a bank would cost the company extra, and that is not counted here.

## Why a company would agree to this

Not every company will. One that lives off forgotten months loses them here. For the others:

- **Joining feels safe.** In
  [a study of over a million readers](https://marketing.wharton.upenn.edu/wp-content/uploads/2026/02/Strulov-Shlain-Avner-PAPER-Subscriptions.pdf),
  35% fewer people started a trial when it renewed by itself. To be fair, those trials still earned slightly more per
  reader.
- **The promise can be checked.** Any company can say it is fair. This one cannot charge you without your sign-in.
- **Less to argue about.** "You charged me and I never even signed in" cannot happen. One card dispute costs a company
  [$15 on Stripe](https://stripe.com/pricing), more than a $9 month.
- **A quiet month is not a reason to leave.** It costs the customer $0. We think people will stay longer, but we have not
  tested that.

## Add it to an app

```js
// your server, once
const plan = await openPlan(company, { dollars: 9, freeMonths: 1 });
// your page, when a customer signs in
const visit = await signIn(SIGN_IN_PAGE, sub);
// your server: Stellar refuses it if they didn't come this month
await charge(company, plan, sub, visit);
```

[package/README.md](package/README.md) has the rest, and [`examples/company`](examples/company) is a complete small company that uses it.
It is not on npm yet.

## Run it and test it

```sh
npm ci
npm run dev                       # then open http://localhost:5200 in Chrome or Edge
npm run example                   # the example company, in another window: http://localhost:5300
```

```sh
npm test                          # 52 tests: page logic, and sending on a bad network
cargo test                        # 38 contract tests
npm run usdc                      # the same contract charging in Circle's test USDC, about 90 seconds
npm run test:browser              # 7 tests in a real browser on testnet, about 12 minutes
npm run attack                    # 28 checks of a dishonest company on testnet, about 10 minutes
python scripts/planted_bugs.py    # breaks the contracts in 25 ways; the tests must notice each one
```

`npm run attack` needs `stellar contract build` first. The browser commands use Edge (`BROWSER_CHANNEL=msedge` for
`test:browser`), or run `npx playwright install chromium` once.

**On testnet:** billing [`CDZOTXXZ…`](https://stellar.expert/explorer/testnet/contract/CDZOTXXZJECXMY7SCXL7T3LIRPXFPNOIJHP6BKD4CDC343FN7HTCYRXS),
pretend dollars [`CBECJAOD…`](https://stellar.expert/explorer/testnet/contract/CBECJAODW6Z35HF4OTTIIW7XO6MO62T36R66RABDSZHVAF3X6SRSXDZ7).
The code hashes are in [`src/deployed.json`](src/deployed.json).

## Known limits

- **The automatic tests use the browser's test passkey**, not a finger on a real phone.
- **A fake sign-in page is still a danger**, just as a fake bank website is. The contracts cannot stop that.
- **Lose your passkey and there is no recovery** yet.
- **You need digital dollars on Stellar first.** We have not built a way to add real money.
- **A visit proves you signed in**, not that you enjoyed it. It does not suit storage or insurance.

The full list, including what we have not tested: [docs/limits.md](docs/limits.md).

## Where things are

```
contracts/pass          the customer's account        contracts/billing    plans, months, charges
contracts/test-dollar   pretend money                 package/             what a company installs
src/pass                the sign-in page              src/shop             the opening page and the demo
src/judge               the judge page                src/machine          the receipt printer (WebGL2, no library)
src/billing, src/stellar   calls to the contracts     src/company          the package's code
scripts/                deploy, attacks, planted bugs, the two websites, keeping testnet awake
```

## Licence

[MIT](LICENSE). The font is Instrument Sans, under the SIL Open Font License in [`src/brand/font`](src/brand/font).
