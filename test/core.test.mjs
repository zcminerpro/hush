import * as H from "../site/hush-core.js";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const hx = H.hex;
assert.equal(hx(H.keccak256("")), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
assert.equal(hx(H.keccak256("transfer(address,uint256)")).slice(0,8), "a9059cbb");
assert.equal(hx(H.keccak256("a".repeat(300))).length, 64);
assert.equal(H.privToAddress(1n), "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf");
// signatures from an independent implementation; we must recover the right address
const msgs = ["hello", H.regText({id:"0xabc",x:"x",ed:"e",ts:1}), "x".repeat(200)];
const sigs = JSON.parse(execFileSync("python3", [new URL("./sigs.py", import.meta.url).pathname, JSON.stringify(msgs), JSON.stringify(msgs.map(m=>hx(H.personalHash(m))))]).toString());
for (const [i, s] of sigs.entries()) {
  const addr = H.privToAddress(BigInt(s.priv));
  let found = null;
  for (const v of [27, 28]) { const sig = "0x" + BigInt(s.r).toString(16).padStart(64,"0") + BigInt(s.s).toString(16).padStart(64,"0") + v.toString(16); if (H.recoverAddress(msgs[i], sig) === addr) found = v; }
  assert.ok(found, "recover " + i);
  const bad = "0x" + BigInt(s.r).toString(16).padStart(64,"0") + BigInt(s.s).toString(16).padStart(64,"0") + "1b";
  assert.notEqual(H.recoverAddress(msgs[i] + "!", bad), addr);
}
// keys, registration
const seed = H.newSeed(), a = await H.keysFromSeed(seed), a2 = await H.keysFromSeed(seed), b = await H.keysFromSeed(H.newSeed()), c = await H.keysFromSeed(H.newSeed());
assert.equal(a.x, a2.x); assert.equal(a.ed, a2.ed); assert.notEqual(a.x, b.x);
const ra = await H.makeReg(a, "alice"), rb = await H.makeReg(b, "bob"), rc = await H.makeReg(c, "carol");
assert.ok(await H.verifyReg(ra)); assert.ok(!(await H.verifyReg({ ...ra, id: "eve" })));
assert.ok(!(await H.verifyReg({ ...ra, x: b.x })));
assert.ok(!(await H.verifyReg(await H.makeReg(a, "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf"))), "wallet reg without wallet sig");
const reg = { alice: ra, bob: rb, carol: rc }, lookup = async id => reg[id];
// normal message
const m = await H.makeMsg(b, "bob", "alice", "hi alice");
const env = await H.seal(a.x, "alice", m, Date.now() + 1e6);
let r = await H.receive(a, "alice", env, lookup, new Set());
assert.ok(r.ok); assert.equal(r.m.body, "hi alice");
// forwarding: bob signed for carol, re-sealed to alice
const mc = await H.makeMsg(b, "bob", "carol", "send her the money");
r = await H.receive(a, "alice", await H.seal(a.x, "alice", mc, Date.now() + 1e6), lookup);
assert.ok(!r.ok); assert.equal(r.why, "not addressed to you");
// replay with a longer expiry: ciphertext no longer opens
await assert.rejects(H.receive(a, "alice", { ...env, exp: env.exp + 9e9 }, lookup));
// duplicate id
r = await H.receive(a, "alice", env, lookup, new Set([m.id])); assert.equal(r.why, "duplicate");
// forged sender
const fake = await H.makeMsg(c, "bob", "alice", "i am bob");
r = await H.receive(a, "alice", await H.seal(a.x, "alice", fake, 0), lookup); assert.ok(!r.ok); assert.equal(r.why, "bad signature");
// wrong key cannot open
await assert.rejects(H.open(b, env));
assert.ok(await H.verifySig(a.ed, H.authText("inbox","alice",5), await H.sign(a, H.authText("inbox","alice",5))));
console.log("core ok", H.dropTag("alice").slice(0,12), await H.fingerprint(a.ed));
