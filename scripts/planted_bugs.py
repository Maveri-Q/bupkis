"""Breaks the contracts one line at a time and checks that the tests notice.

It works on a copy inside target/, so the real contracts are never touched."""
import os, shutil, subprocess, sys

COPY = "target/planted"
shutil.rmtree(COPY, ignore_errors=True)
shutil.copytree("contracts", f"{COPY}/contracts", ignore=shutil.ignore_patterns("test_snapshots"))
for name in ("Cargo.toml", "Cargo.lock"):
    shutil.copy(name, COPY)
TARGET = os.path.abspath("target")

BUGS = [
    ("pass", "if !starts_with(&t.client_data, &head) {\n        return Err(Error::NotThisRequest);", "if false {\n        return Err(Error::NotThisRequest);", "accept any request"),
    ("pass", "if !starts_with(&t.client_data, &head) {\n        return Err(Error::WrongSite);", "if false {\n        return Err(Error::WrongSite);", "accept any website or frame"),
    ("pass", "|| t.auth_data.slice(0..32) != o.site.clone().into()", "", "accept a key from any domain"),
    ("pass", "& 0x05 != 0x05", "& 0x01 != 0x01", "skip the fingerprint check"),
    ("pass", "& 0x05 != 0x05", "& 0x04 != 0x04", "skip the touch check"),
    ("pass", "let mut b = Bytes::from_slice(&e, VISIT);", "let mut b = Bytes::new(&e);", "drop the visit label"),
    ("pass", "e.crypto()\n        .secp256r1_verify(&o.key, &e.crypto().sha256(&msg), &t.signature);", "", "skip the signature"),
    ("billing", "if s.billed == Some(n) {", "if false {", "charge twice in a month"),
    ("billing", "VisitorClient::new(&e, &s.user).check_visit(&visit, &touch);", "", "charge without a visit"),
    ("billing", "b.extend_from_array(&sub.to_be_bytes());", "", "share visits between customers"),
    ("billing", "let due = if n < s.free_until { 0 } else { s.price };", "let due = s.price;", "charge during the trial"),
    ("billing", "let due = if n < s.free_until { 0 } else { s.price };", "let due = if n < s.free_until { 0 } else { p.price };", "charge a raised price"),
    ("billing", "if due > s.left {", "if false {", "ignore the ceiling"),
    ("billing", "s.left -= due;", "", "never count what was taken"),
    ("billing", "if p.price != price {", "if false {", "join at a price they did not see"),
    ("billing", "s.active = false;", "", "cancel does nothing"),
    ("billing", "(id, old.free_until, old.billed)", "(id, old.free_until, None)", "charge again after rejoining"),
    ("billing", "(id, old.free_until, old.billed)", "(id, period_of(&e, &p) + p.trial as u64, old.billed)", "endless free trials"),
    ("billing", "let others = (t.allowance(user, &me) - old).max(0);", "let others = 0;", "wipe other plans' approval"),
    ("billing", "store.extend_ttl(&k, ledgers, ledgers);", "", "let the stamp expire early"),
    ("test-dollar", "if has < amount {", "if false {", "spend more than there is"),
    ("test-dollar", "if a.amount < amount {", "if false {", "spend more than was allowed"),
    ("test-dollar", "a.until >= e.ledger().sequence()", "true", "allowances never end"),
    ("test-dollar", "amount: a.amount - amount,", "amount: a.amount,", "allowances are never used up"),
    ("test-dollar", "if amount < 0 {", "if false {", "accept amounts below zero"),
]
missed = 0
for crate, old, new, name in BUGS:
    path = f"{COPY}/contracts/{crate}/src/lib.rs"
    good = open(path, encoding="utf-8", newline="").read()
    if good.count(old) != 1:
        sys.exit(f"cannot plant '{name}': found {good.count(old)} places")
    try:
        open(path, "w", encoding="utf-8", newline="").write(good.replace(old, new))
        run = subprocess.run(["cargo", "test", "-q", "-p", crate], cwd=COPY, env={**os.environ, "CARGO_TARGET_DIR": TARGET}, capture_output=True, text=True, encoding="utf-8", errors="replace")
    finally:
        open(path, "w", encoding="utf-8", newline="").write(good)
    out = run.stdout + run.stderr
    state = "caught" if "test result: FAILED" in out else "DID NOT COMPILE" if run.returncode else "MISSED"
    missed += state != "caught"
    print(f"{state:8} {name}", flush=True)
print(f"\n{len(BUGS) - missed} of {len(BUGS)} caught")
sys.exit(1 if missed else 0)
