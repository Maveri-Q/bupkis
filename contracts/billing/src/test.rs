extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
};

/// Stands in for the customer's account: a touch counts only if it repeats the visit.
#[contract]
struct Person;
#[contractimpl]
impl Person {
    pub fn check_visit(_e: Env, visit: BytesN<32>, touch: Touch) {
        assert!(touch.client_data == visit.into());
    }
}

const MONTH: u64 = 30 * 24 * 60 * 60;
const UNTIL: u32 = 3_000_000;
struct T {
    e: Env,
    c: BillingClient<'static>,
    token: TokenClient<'static>,
    seller: Address,
    user: Address,
}

fn setup(trial: u32) -> T {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().with_mut(|l| {
        l.timestamp = 1_000_000;
        l.sequence_number = 100;
        l.max_entry_ttl = 6_312_000;
    });
    let token = e
        .register_stellar_asset_contract_v2(Address::generate(&e))
        .address();
    let c = BillingClient::new(&e, &e.register(Billing, ()));
    let (seller, user) = (Address::generate(&e), e.register(Person, ()));
    StellarAssetClient::new(&e, &token).mint(&user, &1_000);
    c.create_plan(&seller, &token, &9, &MONTH, &trial);
    let token = TokenClient::new(&e, &token);
    T {
        e,
        c,
        token,
        seller,
        user,
    }
}
impl T {
    fn join(&self) -> u32 {
        self.c.subscribe(&self.user, &0, &9, &100, &UNTIL)
    }
    fn months(&self, n: u64) {
        self.e.ledger().with_mut(|l| {
            l.timestamp += n * MONTH;
            l.sequence_number += (n * MONTH / 6) as u32;
        });
    }
    fn touch(&self, visit: &BytesN<32>) -> Touch {
        Touch {
            auth_data: Bytes::new(&self.e),
            client_data: visit.clone().into(),
            signature: BytesN::from_array(&self.e, &[0; 64]),
        }
    }
    fn come(&self, id: u32) -> Touch {
        self.c.open(&self.c.sub(&id).plan);
        self.touch(&self.c.visit(&id))
    }
    fn paid(&self) -> i128 {
        1_000 - self.token.balance(&self.user)
    }
}
macro_rules! refused {
    ($r:expr, $e:expr) => {
        assert_eq!($r.err().unwrap().unwrap(), $e.into())
    };
}

#[test]
fn showing_up_is_charged_once_and_goes_to_the_seller() {
    let t = setup(0);
    let id = t.join();
    let v = t.come(id);
    assert_eq!(t.c.bill(&id, &v), 9);
    assert_eq!(
        (
            t.paid(),
            t.token.balance(&t.seller),
            t.token.balance(&t.c.address)
        ),
        (9, 9, 0)
    );
    refused!(t.c.try_bill(&id, &v), Error::AlreadyBilled);
}
#[test]
fn months_away_are_never_charged() {
    let t = setup(0);
    let id = t.join();
    t.months(5);
    t.c.bill(&id, &t.come(id));
    assert_eq!(t.paid(), 9);
}
#[test]
fn a_visit_from_last_month_is_refused() {
    let t = setup(0);
    let id = t.join();
    let v = t.come(id);
    t.months(1);
    t.c.open(&0);
    assert!(t.c.try_bill(&id, &v).is_err());
    assert_eq!(t.paid(), 0);
}
#[test]
fn no_visit_exists_before_its_month_opens() {
    let t = setup(0);
    let id = t.join();
    let v = t.come(id);
    t.months(1);
    refused!(t.c.try_visit(&id), Error::NotOpened);
    refused!(t.c.try_bill(&id, &v), Error::NotOpened);
}
#[test]
fn opening_twice_keeps_the_same_stamp() {
    let t = setup(0);
    let id = t.join();
    t.c.open(&0);
    let a = t.c.visit(&id);
    t.months(0);
    t.e.ledger().with_mut(|l| l.sequence_number += 1);
    t.c.open(&0);
    assert_eq!(a, t.c.visit(&id));
}
#[test]
fn a_visit_can_be_charged_for_a_day_then_needs_a_new_stamp() {
    let t = setup(0);
    let id = t.join();
    let wait = |ledgers: u32| {
        t.e.ledger().with_mut(|l| {
            l.timestamp += ledgers as u64 * 5;
            l.sequence_number += ledgers;
        })
    };
    let first = t.come(id);
    wait(STAMP_LEDGERS);
    assert_eq!(
        t.c.visit(&id),
        BytesN::try_from(first.client_data.clone()).unwrap()
    );
    wait(1);
    refused!(t.c.try_visit(&id), Error::NotOpened);
    let second = t.come(id);
    assert!(t.c.try_bill(&id, &first).is_err());
    assert_eq!(t.c.bill(&id, &second), 9);
    wait(STAMP_LEDGERS + 1);
    refused!(t.c.try_bill(&id, &t.come(id)), Error::AlreadyBilled);
}
#[test]
fn visits_differ_for_every_customer() {
    let t = setup(0);
    let a = t.join();
    let b =
        t.c.subscribe(&t.e.register(Person, ()), &0, &9, &100, &UNTIL);
    let v = t.come(a);
    assert_ne!(t.c.visit(&a), t.c.visit(&b));
    assert!(t.c.try_bill(&b, &v).is_err());
}
#[test]
fn a_trial_is_free_then_needs_a_visit() {
    let t = setup(1);
    let id = t.join();
    assert_eq!(t.c.bill(&id, &t.come(id)), 0);
    t.months(1);
    assert_eq!(t.paid(), 0);
    assert_eq!(t.c.bill(&id, &t.come(id)), 9);
}
#[test]
fn a_price_rise_never_reaches_existing_customers() {
    let t = setup(0);
    let id = t.join();
    t.c.set_price(&0, &30);
    assert_eq!(t.c.bill(&id, &t.come(id)), 9);
}
#[test]
fn the_customer_pays_the_price_they_saw_or_nothing() {
    let t = setup(0);
    t.c.set_price(&0, &30);
    refused!(
        t.c.try_subscribe(&t.user, &0, &9, &100, &UNTIL),
        Error::PriceChanged
    );
}
#[test]
fn the_ceiling_is_the_most_a_plan_can_take() {
    let t = setup(0);
    let id = t.c.subscribe(&t.user, &0, &9, &20, &UNTIL);
    for _ in 0..2 {
        t.c.bill(&id, &t.come(id));
        t.months(1);
    }
    refused!(t.c.try_bill(&id, &t.come(id)), Error::OverCeiling);
    t.c.renew(&id, &50, &UNTIL);
    assert_eq!(t.c.bill(&id, &t.come(id)), 9);
    assert_eq!(t.c.sub(&id).left, 41);
}
#[test]
fn renewing_replaces_this_plans_approval_and_keeps_the_others() {
    let t = setup(0);
    let id = t.join();
    t.c.create_plan(&t.seller, &t.token.address, &5, &MONTH, &0);
    t.c.subscribe(&t.user, &1, &5, &60, &UNTIL);
    assert_eq!(t.token.allowance(&t.user, &t.c.address), 160);
    t.c.renew(&id, &30, &UNTIL);
    assert_eq!(t.token.allowance(&t.user, &t.c.address), 90);
}
#[test]
fn cancelling_stops_everything_even_a_fresh_visit() {
    let t = setup(0);
    let id = t.join();
    let v = t.come(id);
    t.c.cancel(&id);
    refused!(t.c.try_bill(&id, &v), Error::Cancelled);
    refused!(t.c.try_renew(&id, &50, &UNTIL), Error::Cancelled);
}
#[test]
fn coming_back_is_not_charged_twice_for_one_month() {
    let t = setup(0);
    let id = t.join();
    t.c.bill(&id, &t.come(id));
    t.c.cancel(&id);
    assert_eq!(t.join(), id);
    refused!(t.c.try_bill(&id, &t.come(id)), Error::AlreadyBilled);
    assert_eq!(t.paid(), 9);
}
#[test]
fn coming_back_does_not_give_a_second_trial() {
    let t = setup(1);
    let id = t.join();
    t.c.cancel(&id);
    t.months(1);
    t.join();
    assert_eq!(t.c.bill(&id, &t.come(id)), 9);
}
#[test]
fn joining_twice_is_refused() {
    let t = setup(0);
    t.join();
    refused!(
        t.c.try_subscribe(&t.user, &0, &9, &100, &UNTIL),
        Error::AlreadySubscribed
    );
}
#[test]
fn a_failed_payment_leaves_no_trace() {
    let t = setup(0);
    let id = t.join();
    let v = t.come(id);
    t.token.transfer(&t.user, &t.seller, &1_000);
    assert!(t.c.try_bill(&id, &v).is_err());
    assert_eq!((t.c.sub(&id).billed, t.c.sub(&id).left), (None, 100));
}
#[test]
fn only_the_right_person_can_act() {
    let t = setup(0);
    let id = t.join();
    t.e.set_auths(&[]);
    assert!(t.c.try_cancel(&id).is_err());
    assert!(t.c.try_renew(&id, &50, &UNTIL).is_err());
    assert!(t.c.try_set_price(&0, &1).is_err());
    assert!(t
        .c
        .try_subscribe(&t.e.register(Person, ()), &0, &9, &100, &UNTIL)
        .is_err());
    assert!(t
        .c
        .try_create_plan(&t.seller, &t.token.address, &9, &MONTH, &0)
        .is_err());
}
#[test]
fn bad_numbers_are_refused() {
    let t = setup(0);
    let (s, k) = (&t.seller, &t.token.address);
    for (price, period, trial) in [
        (0, MONTH, 0),
        (-1, MONTH, 0),
        (9, 59, 0),
        (9, MAX_PERIOD + 1, 0),
        (9, MONTH, 13),
    ] {
        refused!(
            t.c.try_create_plan(s, k, &price, &period, &trial),
            Error::BadInput
        );
    }
    refused!(t.c.try_set_price(&0, &0), Error::BadInput);
    refused!(
        t.c.try_subscribe(&t.user, &0, &9, &8, &UNTIL),
        Error::BadInput
    );
    refused!(t.c.try_sub(&7), Error::NoSuchSub);
    refused!(t.c.try_plan(&7), Error::NoSuchPlan);
}
