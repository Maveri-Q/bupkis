#![no_std]
//! Pretend dollars for the demo, worth nothing. Anyone may mint them, so this must never be
//! used for real money. A real plan would name a real dollar token instead: the billing
//! contract accepts any token that follows Stellar's token interface. Testnet only.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenInterface, Address, Env, MuxedAddress, String,
};

const DECIMALS: u32 = 7;
/// What one mint hands out: 100 dollars.
const HANDOUT: i128 = 100 * 10_i128.pow(DECIMALS);

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    NegativeAmount = 1,
    NotEnoughMoney = 2,
    NotEnoughAllowance = 3,
    AlreadyExpired = 4,
}

#[contracttype]
enum Key {
    Balance(Address),
    Allowance(Address, Address),
}
/// Counts only up to and including ledger `until`.
#[contracttype]
#[derive(Clone)]
struct Allowance {
    amount: i128,
    until: u32,
}

// The events Stellar's token standard (SEP-41) asks for, so explorers can follow the money.
#[contractevent(data_format = "single-value")]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}
#[contractevent(data_format = "single-value")]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub amount: i128,
}
#[contractevent(data_format = "single-value")]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}
#[contractevent(data_format = "vec")]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contract]
pub struct TestDollar;

#[contractimpl]
impl TestDollar {
    /// Hands out 100 pretend dollars to anyone.
    pub fn mint(e: Env, to: Address) {
        give(&e, &to, HANDOUT);
        Mint {
            to,
            amount: HANDOUT,
        }
        .publish(&e);
    }
}

#[contractimpl]
impl TokenInterface for TestDollar {
    fn allowance(e: Env, from: Address, spender: Address) -> i128 {
        allowed(&e, &from, &spender).amount
    }
    fn approve(e: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        not_negative(&e, amount);
        if amount > 0 && live_until_ledger < e.ledger().sequence() {
            panic_with_error!(&e, Error::AlreadyExpired)
        }
        let a = Allowance {
            amount,
            until: live_until_ledger,
        };
        let key = Key::Allowance(from.clone(), spender.clone());
        e.storage().persistent().set(&key, &a);
        Approve {
            from,
            spender,
            amount,
            live_until_ledger,
        }
        .publish(&e);
    }
    fn balance(e: Env, id: Address) -> i128 {
        let key = Key::Balance(id);
        e.storage().persistent().get(&key).unwrap_or(0)
    }
    fn transfer(e: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        pay(&e, from, to.address(), amount);
    }
    fn transfer_from(e: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        use_allowance(&e, &from, &spender, amount);
        pay(&e, from, to, amount);
    }
    fn burn(e: Env, from: Address, amount: i128) {
        from.require_auth();
        destroy(&e, from, amount);
    }
    fn burn_from(e: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        use_allowance(&e, &from, &spender, amount);
        destroy(&e, from, amount);
    }
    fn decimals(_e: Env) -> u32 {
        DECIMALS
    }
    fn name(e: Env) -> String {
        String::from_str(&e, "Pretend dollar, worth nothing")
    }
    fn symbol(e: Env) -> String {
        String::from_str(&e, "TESTUSD")
    }
}

fn not_negative(e: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(e, Error::NegativeAmount)
    }
}
fn give(e: &Env, to: &Address, amount: i128) {
    let has = TestDollar::balance(e.clone(), to.clone());
    let key = Key::Balance(to.clone());
    e.storage().persistent().set(&key, &(has + amount));
}
fn take(e: &Env, from: &Address, amount: i128) {
    not_negative(e, amount);
    let has = TestDollar::balance(e.clone(), from.clone());
    if has < amount {
        panic_with_error!(e, Error::NotEnoughMoney)
    }
    let key = Key::Balance(from.clone());
    e.storage().persistent().set(&key, &(has - amount));
}
fn pay(e: &Env, from: Address, to: Address, amount: i128) {
    take(e, &from, amount);
    give(e, &to, amount);
    Transfer { from, to, amount }.publish(e);
}
fn destroy(e: &Env, from: Address, amount: i128) {
    take(e, &from, amount);
    Burn { from, amount }.publish(e);
}
/// An allowance that has run out counts as nothing.
fn allowed(e: &Env, from: &Address, spender: &Address) -> Allowance {
    let key = Key::Allowance(from.clone(), spender.clone());
    e.storage()
        .persistent()
        .get(&key)
        .filter(|a: &Allowance| a.until >= e.ledger().sequence())
        .unwrap_or(Allowance {
            amount: 0,
            until: 0,
        })
}
fn use_allowance(e: &Env, from: &Address, spender: &Address, amount: i128) {
    not_negative(e, amount);
    let a = allowed(e, from, spender);
    if a.amount < amount {
        panic_with_error!(e, Error::NotEnoughAllowance)
    }
    let left = Allowance {
        amount: a.amount - amount,
        until: a.until,
    };
    let key = Key::Allowance(from.clone(), spender.clone());
    e.storage().persistent().set(&key, &left);
}

#[cfg(test)]
mod test;
