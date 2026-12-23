# bupkis

Charge people for your app only in months they showed up. Stellar enforces it, not you.

**Testnet only, with pretend dollars. Not audited. Not published to npm.**

## Install

From the main project folder, make the package file, then install it in your own app:

```sh
npm install && npm run package && npm pack --workspace bupkis
npm install /path/to/bupkis-0.1.0.tgz      # in your app
```

## Use

```js
// on your server, once
import { charge, openPlan, testCompany } from "bupkis/server";
const company = await testCompany();       // or company(secret), for your own testnet account
const plan = await openPlan(company, { dollars: 9, freeMonths: 1 });
```

```js
// on your page, straight from a click
import { join, signIn } from "bupkis/page";
const { sub } = await join(SIGN_IN_PAGE, plan);     // once: keep `sub` with their account
const visit = await signIn(SIGN_IN_PAGE, sub);      // each month they come: send it to your server
```

```js
// on your server
const { amount, hash } = await charge(company, plan, sub, visit);
```

`charge` throws, and takes nothing, if the customer did not sign in this month, has cancelled, or has
already paid for this month. `explain(error)` turns any of those into one plain sentence.

`SIGN_IN_PAGE` is where the sign-in page runs: `http://pass.localhost:5200` while `npm run dev` is on.

## Good to know

- One sign-in settles the whole month. After that, use your own session: a second `charge` is refused.
- The money goes from the customer's account straight to yours. Nobody holds it in between.
- Keep your secret on the server. The page part needs no key.
- A complete example is in `examples/company`: one small server and one page.
