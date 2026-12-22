#![no_std]
//! Subscriptions that can be charged for a period only if the customer showed up in it.
//! One contract serves every seller. It never holds money: each charge goes straight
//! from the customer's account to the seller. Testnet only. Not audited.
use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token::TokenClient, xdr::ToXdr, Address, Bytes, BytesN, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadInput = 1,
    NoSuchPlan = 2,
    NoSuchSub = 3,
    PriceChanged = 4,
    NotOpened = 5,
    AlreadyBilled = 6,
    OverCeiling = 7,
    AlreadySubscribed = 8,
    Cancelled = 9,
}

#[contracttype]
#[derive(Clone)]
pub struct Plan {
    pub seller: Address,
    pub token: Address,
    pub price: i128,
    pub period: u64,
    pub trial: u32,
    pub start: u64,
}
#[contracttype]
#[derive(Clone)]
pub struct Sub {
    pub user: Address,
    pub plan: u32,
    pub price: i128,
    pub free_until: u64,
    pub left: i128,
    pub billed: Option<u64>,
    pub active: bool,
}
#[contracttype]
#[derive(Clone)]
pub struct Touch {
    pub auth_data: Bytes,
    pub client_data: Bytes,
    pub signature: BytesN<64>,
}
#[contracttype]
enum Key {
    Plans,
    Subs,
    Plan(u32),
    Sub(u32),
    Joined(Address, u32),
    Stamp(u32, u64),
}

/// Every period the seller charged for, with the visit that allowed it.
#[contractevent]
pub struct Billed {
    #[topic]
    pub sub: u32,
    #[topic]
    pub user: Address,
    pub period: u64,
    pub amount: i128,
    pub visit: BytesN<32>,
}
#[contractevent]
pub struct Subscribed {
    #[topic]
    pub sub: u32,
    #[topic]
    pub user: Address,
    pub plan: u32,
    pub price: i128,
}
#[contractevent]
pub struct Cancelled {
    #[topic]
    pub sub: u32,
    #[topic]
    pub user: Address,
}

const MIN_PERIOD: u64 = 60;
const MAX_PERIOD: u64 = 366 * 24 * 60 * 60;
const MAX_TRIAL: u32 = 12;
/// How long a visit stays chargeable: one day of 5-second ledgers, or the period if shorter.
const STAMP_LEDGERS: u32 = 17_280;

/// Any account that can say whether its owner made a given visit.
#[contractclient(name = "VisitorClient")]
pub trait Visitor {
    fn check_visit(e: Env, visit: BytesN<32>, touch: Touch);
}

#[contract]
pub struct Billing;

#[contractimpl]
impl Billing {
    /// `trial` is how many periods are free, counting the one the customer joins in.
    pub fn create_plan(
        e: Env,
        seller: Address,
        token: Address,
        price: i128,
        period: u64,
        trial: u32,
    ) -> u32 {
        seller.require_auth();
        if price <= 0 || !(MIN_PERIOD..=MAX_PERIOD).contains(&period) || trial > MAX_TRIAL {
            panic_with_error!(&e, Error::BadInput)
        }
        let id = next(&e, Key::Plans);
        save(
            &e,
            &Key::Plan(id),
            &Plan {
                seller,
                token,
                price,
                period,
                trial,
                start: e.ledger().timestamp(),
            },
        );
        id
    }
    /// Applies to new customers only: an agreed price never changes.
    pub fn set_price(e: Env, plan: u32, price: i128) {
        let mut p = Self::plan(e.clone(), plan);
        p.seller.require_auth();
        if price <= 0 {
            panic_with_error!(&e, Error::BadInput)
        }
        p.price = price;
        save(&e, &Key::Plan(plan), &p);
    }
    /// The customer agrees the price they saw and the most this plan may ever take.
    /// Someone coming back after cancelling keeps their record, so a paid period is
    /// never charged twice and a free trial is never given twice.
    pub fn subscribe(
        e: Env,
        user: Address,
        plan: u32,
        price: i128,
        ceiling: i128,
        until_ledger: u32,
    ) -> u32 {
        user.require_auth();
        let p = Self::plan(e.clone(), plan);
        if p.price != price {
            panic_with_error!(&e, Error::PriceChanged)
        }
        if ceiling < price {
            panic_with_error!(&e, Error::BadInput)
        }
        let joined = Key::Joined(user.clone(), plan);
        let known: Option<u32> = e.storage().persistent().get(&joined);
        let (id, free_until, billed) = match known {
            Some(id) => {
                let old = Self::sub(e.clone(), id);
                if old.active {
                    panic_with_error!(&e, Error::AlreadySubscribed)
                }
                (id, old.free_until, old.billed)
            }
            None => (
                next(&e, Key::Subs),
                period_of(&e, &p) + p.trial as u64,
                None,
            ),
        };
        allow(&e, &p.token, &user, 0, ceiling, until_ledger);
        save(&e, &joined, &id);
        save(
            &e,
            &Key::Sub(id),
            &Sub {
                user: user.clone(),
                plan,
                price,
                free_until,
                left: ceiling,
                billed,
                active: true,
            },
        );
        Subscribed {
            sub: id,
            user,
            plan,
            price,
        }
        .publish(&e);
        id
    }
    /// Sets a new ceiling and end date. Spending approvals on Stellar always run out.
    pub fn renew(e: Env, sub: u32, ceiling: i128, until_ledger: u32) {
        let mut s = Self::active(&e, sub);
        s.user.require_auth();
        if ceiling < s.price {
            panic_with_error!(&e, Error::BadInput)
        }
        let p = Self::plan(e.clone(), s.plan);
        allow(&e, &p.token, &s.user, s.left, ceiling, until_ledger);
        s.left = ceiling;
        save(&e, &Key::Sub(sub), &s);
    }
    /// Anyone may open a plan's current period. Its stamp is random and does not exist before this.
    pub fn open(e: Env, plan: u32) -> u64 {
        let p = Self::plan(e.clone(), plan);
        let n = period_of(&e, &p);
        let k = Key::Stamp(plan, n);
        let store = e.storage().temporary();
        if !store.has(&k) {
            let stamp: BytesN<32> = e.prng().gen();
            store.set(&k, &stamp);
        }
        // Sellers charge as the customer signs in, so a day is plenty. After that, opening
        // again makes a new stamp, and `billed` still stops a second charge.
        let ledgers = (p.period / 4 + 100).min(STAMP_LEDGERS as u64) as u32;
        store.extend_ttl(&k, ledgers, ledgers);
        n
    }
    /// The visit a customer must sign to show up in the current period.
    pub fn visit(e: Env, sub: u32) -> BytesN<32> {
        let s = Self::active(&e, sub);
        let n = period_of(&e, &Self::plan(e.clone(), s.plan));
        let stamp: BytesN<32> = e
            .storage()
            .temporary()
            .get(&Key::Stamp(s.plan, n))
            .unwrap_or_else(|| panic_with_error!(&e, Error::NotOpened));
        let mut b = e.current_contract_address().to_xdr(&e);
        b.extend_from_array(&sub.to_be_bytes());
        b.extend_from_array(&n.to_be_bytes());
        b.append(&stamp.into());
        e.crypto().sha256(&b).into()
    }
    /// Charges the current period, only with the customer's own visit. Returns the amount taken.
    pub fn bill(e: Env, sub: u32, touch: Touch) -> i128 {
        let mut s = Self::active(&e, sub);
        let p = Self::plan(e.clone(), s.plan);
        let n = period_of(&e, &p);
        if s.billed == Some(n) {
            panic_with_error!(&e, Error::AlreadyBilled)
        }
        let visit = Self::visit(e.clone(), sub);
        VisitorClient::new(&e, &s.user).check_visit(&visit, &touch);
        let due = if n < s.free_until { 0 } else { s.price };
        if due > s.left {
            panic_with_error!(&e, Error::OverCeiling)
        }
        s.billed = Some(n);
        s.left -= due;
        save(&e, &Key::Sub(sub), &s);
        if due > 0 {
            TokenClient::new(&e, &p.token).transfer_from(
                &e.current_contract_address(),
                &s.user,
                &p.seller,
                &due,
            );
        }
        Billed {
            sub,
            user: s.user,
            period: n,
            amount: due,
            visit,
        }
        .publish(&e);
        due
    }
    /// One step, by the customer. The seller has no say.
    pub fn cancel(e: Env, sub: u32) {
        let mut s = Self::active(&e, sub);
        s.user.require_auth();
        s.active = false;
        save(&e, &Key::Sub(sub), &s);
        Cancelled { sub, user: s.user }.publish(&e);
    }
    pub fn plan(e: Env, id: u32) -> Plan {
        e.storage()
            .persistent()
            .get(&Key::Plan(id))
            .unwrap_or_else(|| panic_with_error!(&e, Error::NoSuchPlan))
    }
    pub fn sub(e: Env, id: u32) -> Sub {
        e.storage()
            .persistent()
            .get(&Key::Sub(id))
            .unwrap_or_else(|| panic_with_error!(&e, Error::NoSuchSub))
    }
    pub fn period_now(e: Env, plan: u32) -> u64 {
        period_of(&e, &Self::plan(e.clone(), plan))
    }
}

impl Billing {
    fn active(e: &Env, id: u32) -> Sub {
        let s = Self::sub(e.clone(), id);
        if !s.active {
            panic_with_error!(e, Error::Cancelled)
        }
        s
    }
}

/// Swaps this plan's share of the customer's approval. Other plans keep theirs, and
/// `left` caps each plan separately.
fn allow(e: &Env, token: &Address, user: &Address, old: i128, new: i128, until_ledger: u32) {
    let (t, me) = (TokenClient::new(e, token), e.current_contract_address());
    let others = (t.allowance(user, &me) - old).max(0);
    t.approve(user, &me, &(others + new), &until_ledger);
}
/// Buys no extra storage time. Stellar puts unused records to sleep and wakes them, intact,
/// for the next caller, so nobody pays to store a customer who stays away.
fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(e: &Env, k: &Key, v: &V) {
    e.storage().persistent().set(k, v);
}

fn period_of(e: &Env, p: &Plan) -> u64 {
    (e.ledger().timestamp() - p.start) / p.period
}
fn next(e: &Env, k: Key) -> u32 {
    let id: u32 = e.storage().instance().get(&k).unwrap_or(0);
    e.storage().instance().set(&k, &(id + 1));
    id
}

#[cfg(test)]
mod test;
