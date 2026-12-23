# Limits and open risks

Everything here is on Stellar testnet with pretend money. **It is not audited.**

## What the rule cannot do

- A visit proves someone signed in that month. It does not prove they enjoyed the service, or used it for long.
- It does not suit services people use without signing in, such as storage or insurance.
- Anyone can make a new account, so one person could take a free trial more than once.
- A company could build a fake copy of the sign-in page and talk someone into making an account there.
  The contracts cannot stop that, just as a bank cannot stop a fake bank website.
- If a month ends while a payment is on its way, nothing is taken and the customer has to sign in again.
  In the demo, where a month is two minutes, you may see this.

## What people need

- The customer needs digital dollars on Stellar. The demo hands out pretend ones; we have not built a way to add real money.
- A company paid in USDC to an ordinary Stellar account must first say, once, that the account accepts USDC (a trustline).
  The customer does not. `scripts/usdc.mjs` shows it.
- The customer needs their passkey. If they lose it, there is no recovery. A passkey synced to another device can find its account again
  with "I already have one", but we have not tested that on two real devices.
- The customer has to renew now and then. Spending approvals on Stellar always run out (`renew`).

## The network

- Records of customers who stay away go to sleep after about a week and wake on the next call. That is tested in the
  local simulator, not yet by waiting a week on testnet.
- Stellar wipes its test network from time to time. After a wipe, the demo and every transaction link here stop
  working until `scripts/deploy.mjs` is run again.
- The monthly stamp uses Stellar's built-in randomness. We have not studied whether a network validator could
  influence it.
- Fees on testnet move a lot. The day before the fees in the README were measured, joining cost about 16 XLM with a
  different test token. We have not priced every call on the main network.

## The demo and the tests

- The automatic tests use the browser's test passkey, not a real finger on a phone.
- The demo keeps throwaway testnet keys in the browser to pay network fees. They hold no real money.
- The judge page makes its customer's key in the page, so that it runs without a fingerprint. In the real demo the key
  is a passkey on the person's own device.
