# Every claim, and where to check it

Each claim points to a test you can run, the code that does it, and a public record where there is one.
"Refused" links open transactions that were really sent to Stellar testnet and failed there.

| Claim | Test | Code | On Stellar |
|---|---|---|---|
| No sign-in, no charge | `months_away_are_never_charged` | `bill` in [billing](../contracts/billing/src/lib.rs) | [company's own key, refused](https://stellar.expert/explorer/testnet/tx/72b083c24f3956ecfa98d05967b17c682c3442d10d698206c2aac6d0ff02220f) |
| A real sign-in is charged once, straight to the company | `showing_up_is_charged_once_and_goes_to_the_seller` | `bill` | [paid](https://stellar.expert/explorer/testnet/tx/77b69bf012575133eac232e3e8552b81636d17d732c44bad92f9a41f9af143ba), [second try, refused](https://stellar.expert/explorer/testnet/tx/edc0518dee490bedee86e86fd36736e9d176e24f73062a74925277505c158885) |
| Last month's sign-in does not work this month | `a_visit_from_last_month_is_refused` | `visit` | [refused](https://stellar.expert/explorer/testnet/tx/0061cd6e6f72797b77908292d59937414e84ab567cebd871b1d8007527e0159b) |
| Nobody can sign for a month before it starts | `no_visit_exists_before_its_month_opens` | `open` | |
| One customer's sign-in cannot be used for another | `visits_differ_for_every_customer` | `visit` | [refused](https://stellar.expert/explorer/testnet/tx/1cfbb97bb6dca867b10f991e13c76df2cc9d98f09f55dc3ccc2340bb4dee888b) |
| A sign-in made on another website does not count | `another_website_is_refused`, `a_lookalike_address_is_refused` | `verify` in [pass](../contracts/pass/src/lib.rs) | [refused](https://stellar.expert/explorer/testnet/tx/bc673b0f9db468a917c85d13bcff2ad2a8d29350ce50fbccb9b4f6bdc0f16cd1) |
| A sign-in inside a hidden frame does not count | `a_hidden_frame_is_refused` | `verify` | [refused](https://stellar.expert/explorer/testnet/tx/f1a0b7858c2082131e8c8bda0f1dbea035735445a0aabe66c761ffc5332a9cc2) |
| Somebody has to touch the device | `nobody_touching_is_refused` | `verify` | [refused](https://stellar.expert/explorer/testnet/tx/97ab31d899bb9028c890ad0d74865b6aed55b9d174c59e140eec62b253c32ced) |
| "I agree to pay" cannot be reused as "I was here" | `a_payment_approval_is_not_a_visit` | `check_visit` | [refused](https://stellar.expert/explorer/testnet/tx/fbaabed596eaed9548682d00661bd1ce0a4d84f2e837702208dbd191c81e260f) |
| "I was here" cannot be reused to move money | `a_visit_is_not_a_payment_approval_but_a_direct_signature_is` | `__check_auth` | |
| A forgotten free trial never turns into a charge | `a_trial_is_free_then_needs_a_visit` | `bill` | |
| An agreed price never goes up | `a_price_rise_never_reaches_existing_customers` | `set_price` | |
| A plan can never take more than the customer's limit | `the_ceiling_is_the_most_a_plan_can_take` | `bill` | |
| Cancelling takes one step, and the company cannot stop or do it | `cancelling_stops_everything_even_a_fresh_visit`, `only_the_right_person_can_act` | `cancel` | [cancelled](https://stellar.expert/explorer/testnet/tx/e19a73d9842188785aa3032f142c3a6394c1310d0e4366d5cd8bbf8226a4780a) |
| It works with Circle's USDC, not only our pretend dollars | [`usdc.mjs`](../scripts/usdc.mjs) | `create_plan` takes any token | [paid](https://stellar.expert/explorer/testnet/tx/f2fa273e55431f55d8e5e51d106fe9d33debf0dbc4183a571a565fadfe25cb89), [fake, refused](https://stellar.expert/explorer/testnet/tx/74415695b4b0d52be1d09253b7abcc476f42e579e0cd1c16a9bcc37a15b29b19), [second try, refused](https://stellar.expert/explorer/testnet/tx/58f5b0f4cdaa3560d773de22f5bb3aa1cbe1845524a05241fda7316d2e57689f) |
| Coming back is not charged twice for one month | `coming_back_is_not_charged_twice_for_one_month` | `subscribe` | |
| The app's page cannot ask for the passkey | [`testnet-attacks.mjs`](../scripts/testnet-attacks.mjs) | [`build-sites.mjs`](../scripts/build-sites.mjs) | the browser refuses, so nothing is sent |

Run the contract tests with `cargo test`, and the attacks with `npm run attack`.
`python scripts/planted_bugs.py` breaks the contracts in 25 ways, one at a time, and checks that the tests notice each one.
