import http from "node:http"; import { generateKeyPairSync, createPrivateKey, sign as nsign } from "node:crypto";
import { createRequire } from "node:module"; import { readFileSync } from "node:fs"; import { createHash, randomBytes } from "node:crypto";
// Plays a dishonest seller against the real contracts on Stellar testnet, with a real browser.
// Every account is made and funded by Friendbot for this run and then thrown away.
const need = createRequire(process.env.TOOLS_FROM ?? import.meta.url);
const WASM_DIR = process.env.CARGO_TARGET_DIR ?? "target";
const { Keypair, Networks, Asset, Contract, Address, Operation, TransactionBuilder, nativeToScVal, scValToNative, xdr, rpc, BASE_FEE, SorobanDataBuilder, Transaction, authorizeEntry } = need("@stellar/stellar-sdk");
const NET = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const XLM = 10_000_000n;
const token = Asset.native().contractId(NET);
const xlm = new Contract(token);

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const addr = (kp) => new Address(kp.publicKey()).toScVal();
const i128 = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => nativeToScVal(n, { type: "u32" });

async function account(publicKey, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      return await server.getAccount(publicKey);
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(2000); // the RPC can lag a few ledgers behind
    }
  }
}

async function fund(kp) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
      if (r.ok) return account(kp.publicKey());
    } catch {
      // a dropped connection: try again
    }
    await sleep(3000);
  }
  throw new Error("Friendbot did not fund " + kp.publicKey());
}

async function build(source, op) {
  const acc = await account(source.publicKey());
  return new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: NET })
    .addOperation(op).setTimeout(60).build();
}
async function simulate(source, op) {
  const tx0 = await build(source, op);
  const sim = await patiently(() => server.simulateTransaction(tx0));
  if (rpc.Api.isSimulationError(sim)) return { ok: false, error: sim.error };
  return { ok: true, value: sim.result?.retval ? scValToNative(sim.result.retval) : undefined };
}
// Testnet RPC sometimes answers "preflight queue full; retry later" when busy.
const busy = (e) => e?.code === -32004 || /queue full|retry later|503|429|ECONNRESET|other side closed|fetch failed/i.test(String(e?.message ?? e));
async function patiently(fn, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !busy(e)) throw e;
      await sleep(2000 * (i + 1));
    }
  }
}

const UINT32_MAX = 4294967295n;
let spent = 0n;
const fees = {}; // what each kind of call really cost

// A transaction's own fee field holds at most about 429 XLM. When testnet storage prices
// push a resource fee above that (uploading code does today), the transaction is wrapped
// in a fee bump, whose outer fee can be larger (CAP-0066). Only used when needed.
async function feeBumped(source, op, sim) {
  const data = sim.transactionData.build();
  const realFee = BigInt(data.resourceFee);
  const placeholder = new SorobanDataBuilder(data).setResourceFee(0).build();
  const acc = await account(source.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: NET })
    .addOperation(op).setTimeout(60).setSorobanData(placeholder).build();
  const env = tx.toEnvelope();
  env.v1.tx.ext = xdr.TransactionExt.sorobanData(data);
  const inner = new Transaction(env, NET);
  inner.sign(source);
  const bump = TransactionBuilder.buildFeeBumpTransaction(source, BASE_FEE, inner, NET);
  bump.sign(source);
  console.log(`      (fee bump: resource fee ${fmt(realFee)})`);
  return bump;
}

async function submit(source, op) {
  const draft = await build(source, op);
  const sim = await patiently(() => server.simulateTransaction(draft));
  if (rpc.Api.isSimulationError(sim)) throw new Error("simulation failed: " + sim.error);
  let tx;
  if (BigInt(sim.minResourceFee) + 1000n > UINT32_MAX) {
    if (sim.result?.auth?.length) throw new Error("fee bump with signed entries is not supported here");
    tx = await feeBumped(source, op, sim);
  } else {
    tx = rpc.assembleTransaction(draft, sim).build();
    tx.sign(source);
  }
  const sent = await patiently(() => server.sendTransaction(tx));
  if (sent.status === "ERROR") throw new Error("send failed " + JSON.stringify(sent.errorResult));
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
  if (done.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ${done.status}`);
  const charged = BigInt(done.resultXdr.feeCharged);
  spent += charged;
  if (op.body?.invokeHostFunctionOp?.hostFunction?.invokeContract) { const n = String(op.body.invokeHostFunctionOp.hostFunction.invokeContract.functionName); (fees[n] ??= []).push(charged); }
  return { hash: sent.hash, fee: charged, value: done.returnValue ? scValToNative(done.returnValue) : undefined, raw: done.returnValue };
}
const balance = async (kp, who) => BigInt((await simulate(kp, xlm.call("balance", who))).value);
const fmt = (stroops) => `${Number(stroops) / 1e7} XLM`;





const { chromium } = need("playwright");
const PASS="http://pass.localhost:5200", SHOP="http://seller.localhost:5199", RP="pass.localhost";
const sha=(b)=>createHash("sha256").update(b).digest();
const page_=(t)=>(q,r)=>{r.setHeader("content-type","text/html");r.end(`<h1>${t}</h1>`)};
const s1=http.createServer(page_("sign-in page")).listen(5200), s2=http.createServer(page_("seller")).listen(5199);
const browser=await chromium.launch({channel:"msedge"});
const N=0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
function raw(d){ let o=2; const rd=()=>{ const l=d[o+1]; const v=BigInt("0x"+d.subarray(o+2,o+2+l).toString("hex")); o+=2+l; return v }; const r=rd(); let s=rd(); if(s>N/2n) s=N-s; const p=x=>Buffer.from(x.toString(16).padStart(64,"0"),"hex"); return Buffer.concat([p(r),p(s)]) }
const make=(f,rp)=>f.evaluate(async(rp)=>{ const k=await navigator.credentials.create({publicKey:{challenge:new Uint8Array(32),rp:{name:"x",id:rp},user:{id:crypto.getRandomValues(new Uint8Array(8)),name:"x",displayName:"x"},pubKeyCredParams:[{type:"public-key",alg:-7}],authenticatorSelection:{userVerification:"required",residentKey:"required"}}}); return {id:[...new Uint8Array(k.rawId)],pk:[...new Uint8Array(k.response.getPublicKey())].slice(-65)} },rp);
const touch=async(f,ch,id,rp)=>{ const r=await f.evaluate(async([ch,id,rp])=>{ const a=await navigator.credentials.get({publicKey:{challenge:new Uint8Array(ch),rpId:rp,allowCredentials:[{type:"public-key",id:new Uint8Array(id)}],userVerification:"required"}}); const g=x=>[...new Uint8Array(x)]; return {a:g(a.response.authenticatorData),c:g(a.response.clientDataJSON),s:g(a.response.signature)} },[[...ch],id,rp]); return {a:Buffer.from(r.a),c:Buffer.from(r.c),s:raw(Buffer.from(r.s))} };
async function person(){ const ctx=await browser.newContext(); const page=await ctx.newPage(); await page.goto(PASS); const c=await ctx.newCDPSession(page);
  await c.send("WebAuthn.enable"); const {authenticatorId}=await c.send("WebAuthn.addVirtualAuthenticator",{options:{protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  const k=await make(page,RP); const {credentials}=await c.send("WebAuthn.getCredentials",{authenticatorId});
  const key=createPrivateKey({key:Buffer.from(credentials[0].privateKey,"base64"),format:"der",type:"pkcs8"});
  return {page,id:k.id,pk:Buffer.from(k.pk),key,touch:(ch)=>touch(page,ch,k.id,RP)}; }
// a hand-made sign-in with chosen contents, for things a real browser would never produce
function forge(key,ch,{origin=PASS,cross=false,rp=RP,flags=5,type="webauthn.get"}={}){ const a=Buffer.concat([sha(rp),Buffer.from([flags]),Buffer.from([0,0,0,9])]); const c=Buffer.from(`{"type":"${type}","challenge":"${Buffer.from(ch).toString("base64url")}","origin":"${origin}","crossOrigin":${cross}}`); return {a,c,s:raw(nsign("sha256",Buffer.concat([a,sha(c)]),key))} }
const bytes=(b)=>xdr.ScVal.scvBytes(b); const ent=(k,v)=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:v});
const T=(v)=>xdr.ScVal.scvMap([ent("auth_data",bytes(v.a)),ent("client_data",bytes(v.c)),ent("signature",bytes(v.s))]);
const cad=(c)=>new Address(c).toScVal();
const inv=(contract,fn,args,auth)=>Operation.invokeContractFunction({contract,function:fn,args,auth});
const err=(s,n)=>!s.ok&&String(s.error).includes(`Error(Contract, #${n})`), badSig=(s)=>!s.ok&&/Error\(Crypto, InvalidInput\)/.test(String(s.error));
const why=(s)=>s.ok?"ACCEPTED":(String(s.error).match(/Error\([^)]*\)/)||[String(s.error).slice(0,80)])[0];
// run something as a passkey account: `sign(challenge)` returns the touch
async function asPass(payer,contract,fn,args,sign,send=true){ const d=await build(payer,inv(contract,fn,args)); const sim=await patiently(()=>server.simulateTransaction(d)); if(rpc.Api.isSimulationError(sim)) return {ok:false,error:sim.error};
  const until=sim.latestLedger+60; let seen; const auth=[]; for(const e of sim.result.auth) auth.push(await authorizeEntry(e,async(_,p)=>{ seen=Buffer.from(p); return {signatureScVal:T(await sign(seen))} },until,NET));
  const op=inv(contract,fn,args,auth); const chk=await simulate(payer,op); if(!chk.ok) return {...chk,payload:seen}; if(!send) return {ok:true,payload:seen}; return {ok:true,payload:seen,...await submit(payer,op)} }
// send a transaction the dry run already refuses, using the storage list of a valid one
async function sendAnyway(payer,good,bad){ const g=await build(payer,good); const sim=await patiently(()=>server.simulateTransaction(g)); if(rpc.Api.isSimulationError(sim)) throw new Error("no valid twin: "+sim.error);
  const acc=await account(payer.publicKey()); const tx=new TransactionBuilder(acc,{fee:"20000000",networkPassphrase:NET}).addOperation(bad).setTimeout(60).setSorobanData(sim.transactionData.build()).build(); tx.sign(payer);
  const sent=await patiently(()=>server.sendTransaction(tx)); if(sent.status==="ERROR") return {status:"REJECTED",hash:sent.hash}; const d=await server.pollTransaction(sent.hash,{attempts:40,sleepStrategy:()=>1000}); return {status:d.status,hash:sent.hash} }

const [seller,other,helper]=[0,0,0].map(()=>Keypair.random()); for(const k of [seller,other,helper]) await fund(k);
const W={}; for(const n of ["pass","billing"]){ const wasm=readFileSync(`${WASM_DIR}/wasm32v1-none/release/${n}.wasm`); W[n]=sha(wasm); const has=await server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:W[n]}))); if(!has.entries.length){ const u=await submit(n==="pass"?seller:other,Operation.uploadContractWasm({wasm})); console.log("uploaded",n,fmt(u.fee)); } }
const create=async(h,args)=>Address.fromScVal((await submit(helper,Operation.createCustomContract({address:new Address(helper.publicKey()),wasmHash:h,salt:randomBytes(32),constructorArgs:args}))).raw).toString();
const newPass=(pk,rp=RP,origin=PASS)=>create(W.pass,[bytes(pk),bytes(sha(rp)),bytes(Buffer.from(origin))]);
const [A,B]=[await person(),await person()];
const bill=await create(W.billing,[]); const ada=await newPass(A.pk), ben=await newPass(B.pk);
for(const p of [ada,ben]) await submit(helper,xlm.call("transfer",addr(helper),cad(p),i128(100n*XLM)));
console.log("billing",bill,"\nada",ada,"\nben",ben);
const bal=(c)=>balance(helper,cad(c)); const read=async(f,...a)=>(await simulate(helper,inv(bill,f,a))).value;
const Pd=90; const plan=(k,price,trial)=>submit(k,inv(bill,"create_plan",[addr(k),new Address(token).toScVal(),i128(price*XLM),u64(Pd),u32(trial)]));
await plan(seller,9n,0); await plan(other,5n,0);
const L=(await server.getLatestLedger()).sequence+20000; const subArgs=(who,pl,pr)=>[cad(who),u32(pl),i128(pr*XLM),i128(50n*XLM),u32(L)];
const billOp=(id,t)=>inv(bill,"bill",[u32(id),T(t)]); const tryBill=(id,t)=>simulate(helper,billOp(id,t));
const fresh=async(pl)=>{ const p=(await simulate(helper,inv(bill,"plan",[u32(pl)]))).value; for(;;){ const t=Math.floor(Date.now()/1000)-Number(p.start); if(t%Pd<20&&t%Pd>6) break; await sleep(1500) } await submit(helper,inv(bill,"open",[u32(pl)])) };

console.log("\n-- sign-up");
const fakeKey=generateKeyPairSync("ec",{namedCurve:"P-256"}); 
let r=await asPass(seller,bill,"subscribe",subArgs(ben,0,9n),(p)=>forge(fakeKey.privateKey,p));
check("seller signs Ben up without him: refused",!r.ok&&/Auth|Crypto/.test(String(r.error)),why(r));
r=await asPass(helper,bill,"subscribe",subArgs(ada,0,9n),A.touch); check("Ada subscribes with one fingerprint, no wallet and no key",r.ok&&r.value===0,r.hash);
r=await asPass(helper,bill,"subscribe",subArgs(ben,0,9n),B.touch); check("Ben subscribes the same way",r.ok&&r.value===1,r.hash); const benPay=r.payload;
r=await asPass(helper,bill,"subscribe",subArgs(ben,1,5n),B.touch); check("Ben also joins a second seller; both allowances add up",r.ok&&r.value===2,r.hash);
const jwk=fakeKey.publicKey.export({format:"jwk"}); const fakePk=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,"base64url"),Buffer.from(jwk.y,"base64url")]);
const mule=await newPass(fakePk); r=await asPass(seller,bill,"subscribe",subArgs(mule,0,9n),(p)=>forge(fakeKey.privateKey,p));
check("seller swaps in their own key: they only get an empty account of their own",r.ok&&r.value===3&&(await bal(mule))===0n);

console.log("\n-- the seller's website");
await fresh(0); const before=[await bal(ada),await bal(ben)]; const wrap=(v)=>sha(Buffer.concat([Buffer.from("no-show-no-charge visit v1"),Buffer.from(v)]));
const vBen=wrap(await read("visit",u32(1))), vAda=wrap(await read("visit",u32(0)));
const shop=await B.page.context().newPage(); await shop.goto(SHOP);
const sc=await B.page.context().newCDPSession(shop); await sc.send("WebAuthn.enable"); await sc.send("WebAuthn.addVirtualAuthenticator",{options:{protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
let msg=""; try{ await touch(shop,vBen,B.id,RP) }catch(e){ msg=String(e.message) } check("seller's site asks the browser for Ben's fingerprint key: browser refuses",/SecurityError|relying party|registrable domain/i.test(msg),msg.split("\n")[0].slice(0,110));
const own=await make(shop,"seller.localhost"); r=await tryBill(1,await touch(shop,vBen,own.id,"seller.localhost")); check("seller's site makes its own key for Ben and signs his visit: refused",!r.ok,why(r));

console.log("\n-- faking Ben's visit");
const good=billOp(1,forge(B.key,vBen)); // never sent: only lends its storage list
const tries=[["seller's own key, everything else perfect",forge(fakeKey.privateKey,vBen)],["Ada's real sign-in used for Ben",await A.touch(vAda)],["Ben's payment approval reused as a visit",forge(B.key,benPay)],["Ben's sign-in made inside a hidden frame",forge(B.key,vBen,{cross:true})],["Ben's sign-in made for another website",forge(B.key,vBen,{origin:SHOP})],["a sign-in with nobody touching the device",forge(B.key,vBen,{flags:0})]];
for(const [n,t] of tries){ const s=await tryBill(1,t); const x=await sendAnyway(seller,good,billOp(1,t)); check(`${n}: refused, and FAILED when sent for real`,!s.ok&&x.status==="FAILED",`${why(s)} ${x.hash}`); }
{ const v=await read("visit",u32(1)); const x=await sendAnyway(seller,billOp(1,forge(B.key,wrap(v))),billOp(1,forge(fakeKey.privateKey,wrap(v)))); const st=(await server.getTransaction(x.hash)); check("(the network's own log says a bad signature is why it failed)",JSON.stringify((st.diagnosticEventsXdr??[]).map(d=>{try{return scValToNative(d.event.body.v0.data)}catch{return ""}}),(k,v)=>typeof v==="bigint"?String(v):v).includes("secp256r1"),x.status); }
check("Ben has still paid nothing",(await bal(ben))===before[1]);

console.log("\n-- turning a visit into a payment");
r=await asPass(seller,token,"transfer",[cad(ben),addr(seller),i128(90n*XLM)],(p)=>forge(B.key,wrap(p))); check("seller disguises 'send me 90' as a visit: refused",!r.ok&&/Auth/.test(String(r.error)),why(r));
const ctl=await asPass(seller,token,"transfer",[cad(ben),addr(seller),i128(90n*XLM)],(p)=>forge(B.key,p),false); check("(control: the same transfer signed properly would pass, so that test is fair)",ctl.ok);

console.log("\n-- honest use");
await fresh(0); const t=await A.touch(wrap(await read("visit",u32(0)))); r=await submit(seller,billOp(0,t)); check("Ada really signs in: billed 9, straight to the seller",r.value===9n*XLM&&before[0]-(await bal(ada))===9n*XLM,r.hash);
check("billing her again this month: refused",err(await tryBill(0,t),6));
await fresh(1); const v2=wrap(await read("visit",u32(2))); const t2=await B.touch(v2); await fresh(0); r=await tryBill(1,t2); check("Ben visits the other shop; the first shop tries to use it: refused",err(r,11),why(r));
await fresh(1); const t3=await B.touch(wrap(await read("visit",u32(2)))); r=await submit(other,billOp(2,t3)); const twice=await tryBill(2,t3); check("the shop he did visit is paid 5, nothing more",r.value===5n*XLM&&before[1]-(await bal(ben))===5n*XLM,r.hash);
check("that shop tries to charge the same month twice: refused",err(twice,6),why(twice));
r=await asPass(seller,bill,"cancel",[u32(0)],(p)=>forge(fakeKey.privateKey,p)); check("seller cannot cancel for Ada",!r.ok,why(r));
r=await asPass(helper,bill,"cancel",[u32(0)],A.touch); check("Ada cancels with one fingerprint, and the sign-in is not billed",r.ok&&before[0]-(await bal(ada))===9n*XLM,r.hash);
r=await asPass(helper,bill,"subscribe",subArgs(ada,0,9n),A.touch); check("Ada rejoins: same subscription as before",r.ok&&r.value===0,r.hash);
await fresh(0); r=await submit(seller,billOp(0,await A.touch(wrap(await read("visit",u32(0)))))); check("after rejoining, a later month needs its own visit and is billed once",r.value===9n*XLM&&before[0]-(await bal(ada))===18n*XLM,r.hash);
console.log(`\nFees: ${Object.entries(fees).map(([k,v])=>`${k} ${v.map(fmt).join(", ")}`).join(" | ")}`);
const daily=["open","bill","cancel"], once=Object.keys(fees).filter(k=>!daily.includes(k));
check("everyday calls (open, bill, cancel) cost under 5 XLM",daily.every(k=>fees[k]?.length&&fees[k].every(f=>f<5n*XLM)));
// Setup calls create records, and testnet charges at least a week of storage for each one.
check("one-time setup calls cost under 50 XLM at testnet storage prices",once.every(k=>fees[k].every(f=>f<50n*XLM)));
console.log(`\n${results.filter(Boolean).length} of ${results.length}`); process.exitCode=results.every(Boolean)?0:1; await browser.close(); s1.close(); s2.close();
