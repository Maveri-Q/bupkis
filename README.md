# No show, no charge

Subscriptions that can only charge you for a month if you showed up that month.

> **Status: early.** The two contracts work on Stellar testnet. There are no web pages yet.
> Testnet only, with pretend money. **Not audited.** The name is a working name.

## The rule

A normal subscription charges you whether you use it or not. Here, a seller needs proof that
you came. The proof is a fingerprint (passkey) sign-in made in that month. No sign-in, no charge.

- Forget a free trial, and it never turns into a charge.
- Stay away for five months, then come back, and you pay for one month.
- The price you agreed never changes, and each plan has a ceiling you set.
- You cancel in one step. The seller has no say.

## How it works

1. **`contracts/pass`** is the customer's own account. Only their passkey opens it. The key that
   proves a visit is the same key that guards the money, so a seller cannot register a different one.
2. **`contracts/billing`** serves every seller and never holds money. Each month it makes a random
   stamp that did not exist before. A visit must include that stamp, so it cannot be made early,
   reused, or moved to another customer or shop.
3. To charge, the seller sends the visit to `bill`. The billing contract asks the customer's
   account whether the visit is real, then moves the money straight to the seller.

A visit and a payment approval are signed differently, so neither can be used as the other.

## Check it

```sh
cargo test                        # contract tests
python scripts/planted_bugs.py    # breaks the contracts on purpose; the tests must notice
```

`scripts/testnet-attacks.mjs` plays a dishonest seller on real testnet with a real browser.
It needs `@stellar/stellar-sdk` and `playwright`, which this repo does not install yet.

## Known limits

- The passkey in the attack script is the browser's test device, not a real finger on a phone.
- A seller could build a fake copy of the sign-in page and talk someone into making an account
  there. The contracts cannot stop that, just as a bank cannot stop a fake bank website.
- A visit proves someone signed in, not that they enjoyed or used the service for long.
- It does not suit services you use without signing in, such as storage or insurance.
- Anyone can make a new account, so one person could take a free trial more than once.
- Spending approvals on Stellar run out and must be renewed (`renew`).
- Testnet storage is expensive at the moment: subscribing cost about 16 XLM there and charging a
  month 0.3 XLM or less. A dry run on the main network priced a 30-day spending approval at
  0.008 XLM, against 24 on testnet. We have not priced the other calls there.
- Records of customers who stay away go to sleep after about a week and wake on the next call.
  That is tested in the local simulator, not yet by waiting a week on testnet.
- If someone loses their passkey, there is no recovery yet.
- The monthly stamp uses Stellar's built-in randomness. We have not studied whether a network
  validator could influence it.
