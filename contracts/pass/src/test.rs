extern crate std;
use super::*;
use crate::samples::*;
use soroban_sdk::{testutils::BytesN as _, vec, Address};
use std::vec::Vec as StdVec;

fn hex(s: &str) -> StdVec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn touch(e: &Env, s: Sample) -> Touch {
    Touch {
        auth_data: Bytes::from_slice(e, &hex(s.0)),
        client_data: Bytes::from_slice(e, &hex(s.1)),
        signature: BytesN::from_array(e, &hex(s.2).try_into().unwrap()),
    }
}
fn setup() -> (Env, Address) {
    let e = Env::default();
    let key: BytesN<65> = BytesN::from_array(&e, &hex(KEY).try_into().unwrap());
    let site: BytesN<32> = BytesN::from_array(&e, &hex(SITE).try_into().unwrap());
    let id = e.register(Pass, (key, site, Bytes::from_slice(&e, ORIGIN)));
    (e, id)
}
fn visit(s: Sample) -> Result<(), Option<Error>> {
    let (e, id) = setup();
    match PassClient::new(&e, &id).try_check_visit(&BytesN::from_array(&e, &[7; 32]), &touch(&e, s))
    {
        Ok(_) => Ok(()),
        Err(Ok(err)) => Err(Some(err)),
        Err(Err(_)) => Err(None), // the network's own signature check refused it
    }
}

#[test]
fn a_real_visit_is_accepted() {
    assert_eq!(visit(GOOD), Ok(()));
}
#[test]
fn another_key_is_refused() {
    assert_eq!(visit(WRONG_KEY), Err(None));
}
#[test]
fn a_hidden_frame_is_refused() {
    assert_eq!(visit(FRAMED), Err(Some(Error::WrongSite)));
}
#[test]
fn another_website_is_refused() {
    assert_eq!(visit(OTHER_ORIGIN), Err(Some(Error::WrongSite)));
}
#[test]
fn a_lookalike_address_is_refused() {
    assert_eq!(visit(LOOKALIKE), Err(Some(Error::WrongSite)));
}
#[test]
fn another_domains_key_is_refused() {
    assert_eq!(visit(OTHER_SITE), Err(Some(Error::WrongSite)));
}
#[test]
fn nobody_touching_is_refused() {
    assert_eq!(visit(NO_TOUCH), Err(Some(Error::NoTouch)));
}
#[test]
fn an_unchecked_person_is_refused() {
    assert_eq!(visit(NOT_VERIFIED), Err(Some(Error::NoTouch)));
}
#[test]
fn making_a_key_is_not_a_visit() {
    assert_eq!(visit(CREATION), Err(Some(Error::NotThisRequest)));
}
#[test]
fn a_payment_approval_is_not_a_visit() {
    assert_eq!(visit(DIRECT), Err(Some(Error::NotThisRequest)));
}
#[test]
fn a_visit_works_once_for_one_thing() {
    let (e, id) = setup();
    let other = BytesN::random(&e);
    assert_eq!(
        PassClient::new(&e, &id).try_check_visit(&other, &touch(&e, GOOD)),
        Err(Ok(Error::NotThisRequest))
    );
}
#[test]
fn a_visit_is_not_a_payment_approval_but_a_direct_signature_is() {
    let (e, id) = setup();
    let payload = BytesN::from_array(&e, &[7; 32]);
    let auth = |s| {
        e.try_invoke_contract_check_auth::<Error>(
            &id,
            &payload,
            touch(&e, s).into_val(&e),
            &vec![&e],
        )
    };
    assert_eq!(auth(GOOD), Err(Ok(Error::NotThisRequest)));
    assert_eq!(auth(DIRECT), Ok(()));
}
#[test]
fn short_or_empty_data_is_refused() {
    let (e, id) = setup();
    let c = PassClient::new(&e, &id);
    let v = BytesN::from_array(&e, &[7; 32]);
    let mut t = touch(&e, GOOD);
    t.auth_data = t.auth_data.slice(0..36);
    assert_eq!(c.try_check_visit(&v, &t), Err(Ok(Error::WrongSite)));
    t.client_data = Bytes::new(&e);
    assert_eq!(c.try_check_visit(&v, &t), Err(Ok(Error::NotThisRequest)));
}
use soroban_sdk::IntoVal;
