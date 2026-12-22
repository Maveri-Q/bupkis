#![no_std]
//! A customer's own account, opened only by their passkey (fingerprint, face or device PIN).
//! The key that proves a visit is the key that guards the money, so a seller cannot
//! register a different one: an account with the seller's key holds only the seller's money.
//! Testnet only. Not audited.
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

/// Numbered apart from the billing contract, whose callers see these too.
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotThisRequest = 11,
    WrongSite = 12,
    NoTouch = 13,
}

#[contracttype]
#[derive(Clone)]
pub struct Owner {
    pub key: BytesN<65>,
    pub site: BytesN<32>,
    pub origin: Bytes,
}

/// What a browser returns from a passkey sign-in.
#[contracttype]
#[derive(Clone)]
pub struct Touch {
    pub auth_data: Bytes,
    pub client_data: Bytes,
    pub signature: BytesN<64>,
}

#[contracttype]
enum Key {
    Owner,
}

/// Keeps "I am here" apart from "I agree to pay": neither can stand in for the other.
const VISIT: &[u8] = b"no-show-no-charge visit v1";

#[contract]
pub struct Pass;

#[contractimpl]
impl Pass {
    /// `site` is the SHA-256 of the sign-in page's domain; `origin` is its full address.
    pub fn __constructor(e: Env, key: BytesN<65>, site: BytesN<32>, origin: Bytes) {
        e.storage()
            .instance()
            .set(&Key::Owner, &Owner { key, site, origin });
    }
    pub fn owner(e: Env) -> Owner {
        e.storage().instance().get(&Key::Owner).unwrap()
    }
    /// Fails unless this account's owner touched their device for exactly this visit.
    pub fn check_visit(e: Env, visit: BytesN<32>, touch: Touch) -> Result<(), Error> {
        let mut b = Bytes::from_slice(&e, VISIT);
        b.append(&visit.into());
        verify(&e, &e.crypto().sha256(&b).to_array(), &touch)
    }
}

#[contractimpl]
impl CustomAccountInterface for Pass {
    type Signature = Touch;
    type Error = Error;
    fn __check_auth(
        e: Env,
        payload: Hash<32>,
        touch: Touch,
        _calls: Vec<Context>,
    ) -> Result<(), Error> {
        verify(&e, &payload.to_array(), &touch)
    }
}

fn verify(e: &Env, challenge: &[u8; 32], t: &Touch) -> Result<(), Error> {
    let o: Owner = e.storage().instance().get(&Key::Owner).unwrap();
    // WebAuthn fixes the order of these fields, so a plain prefix check is exact.
    let mut head = Bytes::from_slice(e, b"{\"type\":\"webauthn.get\",\"challenge\":\"");
    head.extend_from_array(&b64url(challenge));
    head.extend_from_array(b"\"");
    if !starts_with(&t.client_data, &head) {
        return Err(Error::NotThisRequest);
    }
    head.extend_from_array(b",\"origin\":\"");
    head.append(&o.origin);
    head.extend_from_array(b"\",\"crossOrigin\":false");
    if !starts_with(&t.client_data, &head) {
        return Err(Error::WrongSite);
    }
    if t.auth_data.len() < 37 || t.auth_data.slice(0..32) != o.site.clone().into() {
        return Err(Error::WrongSite);
    }
    // 0x01 someone touched the device, 0x04 the device checked who they are
    if t.auth_data.get_unchecked(32) & 0x05 != 0x05 {
        return Err(Error::NoTouch);
    }
    let mut msg = t.auth_data.clone();
    msg.append(&Bytes::from(BytesN::from(
        e.crypto().sha256(&t.client_data),
    )));
    e.crypto()
        .secp256r1_verify(&o.key, &e.crypto().sha256(&msg), &t.signature);
    Ok(())
}

fn starts_with(b: &Bytes, head: &Bytes) -> bool {
    b.len() >= head.len() && b.slice(0..head.len()) == *head
}

fn b64url(x: &[u8; 32]) -> [u8; 43] {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut o = [0u8; 43];
    let (mut acc, mut bits, mut j) = (0u32, 0u32, 0usize);
    for v in x.iter() {
        acc = (acc << 8) | *v as u32;
        bits += 8;
        while bits >= 6 {
            bits -= 6;
            o[j] = A[((acc >> bits) & 63) as usize];
            j += 1;
        }
    }
    o[j] = A[((acc << (6 - bits)) & 63) as usize];
    o
}

#[cfg(test)]
mod samples;
#[cfg(test)]
mod test;
