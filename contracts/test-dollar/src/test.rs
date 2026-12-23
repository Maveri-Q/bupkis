extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::TokenClient,
    IntoVal,
};

const DOLLAR: i128 = 10_000_000;
struct T {
    e: Env,
    id: Address,
    token: TokenClient<'static>,
    ada: Address,
    shop: Address,
}
/// Ada starts with 100 dollars. No signature is accepted until a test allows it.
fn setup() -> T {
    let e = Env::default();
    e.ledger().with_mut(|l| l.sequence_number = 100);
    let id = e.register(TestDollar, ());
    let (ada, shop) = (Address::generate(&e), Address::generate(&e));
    TestDollarClient::new(&e, &id).mint(&ada);
    let token = TokenClient::new(&e, &id);
    T {
        e,
        id,
        token,
        ada,
        shop,
    }
}
fn refused<A, B>(r: Result<A, Result<soroban_sdk::Error, B>>, why: Error) -> bool {
    matches!(r, Err(Ok(e)) if e == soroban_sdk::Error::from_contract_error(why as u32))
}

#[test]
fn anyone_gets_a_hundred_dollars() {
    let t = setup();
    assert_eq!(t.token.balance(&t.ada), 100 * DOLLAR);
    assert_eq!(t.token.balance(&t.shop), 0);
    assert_eq!(t.token.decimals(), 7);
}

#[test]
fn money_moves_and_none_appears_or_disappears() {
    let t = setup();
    t.e.mock_all_auths();
    t.token.transfer(&t.ada, &t.shop, &(9 * DOLLAR));
    assert_eq!(t.token.balance(&t.ada), 91 * DOLLAR);
    assert_eq!(t.token.balance(&t.shop), 9 * DOLLAR);
    t.token.transfer(&t.ada, &t.ada, &(91 * DOLLAR));
    assert_eq!(t.token.balance(&t.ada), 91 * DOLLAR);
    t.token.burn(&t.ada, &DOLLAR);
    assert_eq!(t.token.balance(&t.ada), 90 * DOLLAR);
}

#[test]
fn nobody_can_spend_money_they_do_not_have() {
    let t = setup();
    t.e.mock_all_auths();
    let too_much = 100 * DOLLAR + 1;
    let r = t.token.try_transfer(&t.ada, &t.shop, &too_much);
    assert!(refused(r, Error::NotEnoughMoney));
    let r = t.token.try_transfer(&t.shop, &t.ada, &-1);
    assert!(refused(r, Error::NegativeAmount));
    let r = t.token.try_approve(&t.ada, &t.shop, &-1, &200);
    assert!(refused(r, Error::NegativeAmount));
}

#[test]
fn nothing_moves_without_the_owners_signature() {
    let t = setup();
    assert!(t.token.try_transfer(&t.ada, &t.shop, &1).is_err());
    assert!(t.token.try_burn(&t.ada, &1).is_err());
    assert!(t.token.try_approve(&t.ada, &t.shop, &1, &200).is_err());
    t.e.mock_auths(&[MockAuth {
        address: &t.shop,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "transfer",
            args: (&t.ada, &t.shop, 1_i128).into_val(&t.e),
            sub_invokes: &[],
        },
    }]);
    assert!(t.token.try_transfer(&t.ada, &t.shop, &1).is_err());
    assert_eq!(t.token.balance(&t.ada), 100 * DOLLAR);
}

#[test]
fn an_allowance_is_used_up() {
    let t = setup();
    t.e.mock_all_auths();
    t.token.approve(&t.ada, &t.shop, &10, &200);
    t.token.transfer_from(&t.shop, &t.ada, &t.shop, &6);
    assert_eq!(t.token.allowance(&t.ada, &t.shop), 4);
    let r = t.token.try_transfer_from(&t.shop, &t.ada, &t.shop, &5);
    assert!(refused(r, Error::NotEnoughAllowance));
    let r = t.token.try_burn_from(&t.shop, &t.ada, &5);
    assert!(refused(r, Error::NotEnoughAllowance));
    t.token.burn_from(&t.shop, &t.ada, &4);
    assert_eq!(t.token.allowance(&t.ada, &t.shop), 0);
    assert_eq!(t.token.balance(&t.ada), 100 * DOLLAR - 10);
}

#[test]
fn an_allowance_ends_on_time() {
    let t = setup();
    t.e.mock_all_auths();
    t.token.approve(&t.ada, &t.shop, &10, &200);
    t.e.ledger().with_mut(|l| l.sequence_number = 200);
    assert_eq!(t.token.allowance(&t.ada, &t.shop), 10);
    t.e.ledger().with_mut(|l| l.sequence_number = 201);
    assert_eq!(t.token.allowance(&t.ada, &t.shop), 0);
    let r = t.token.try_transfer_from(&t.shop, &t.ada, &t.shop, &1);
    assert!(refused(r, Error::NotEnoughAllowance));
    let r = t.token.try_approve(&t.ada, &t.shop, &1, &200);
    assert!(refused(r, Error::AlreadyExpired));
}
