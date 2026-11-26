globalThis.__HUSH_MEMORY__ = true;
import assert from "node:assert/strict";
import * as H from "../site/hush-core.js";
const { default: api } = await import("../netlify/functions/api.mjs");
const call = async (p, body) => { const r = await api(new Request("http://x/api/" + p, body ? { method: "POST", body: JSON.stringify(body) } : {})); return { s: r.status, j: await r.json() }; };
const a = await H.keysFromSeed(H.newSeed()), b = await H.keysFromSeed(H.newSeed()), eve = await H.keysFromSeed(H.newSeed());
assert.equal((await call("register", { rec: await H.makeReg(a, "alice") })).s, 200);
assert.equal((await call("register", { rec: await H.makeReg(b, "bob") })).s, 200);
// takeover attempt
assert.equal((await call("register", { rec: await H.makeReg(eve, "bob") })).s, 409);
// forged registration
assert.equal((await call("register", { rec: { ...(await H.makeReg(eve, "mallory")), x: a.x } })).s, 400);
// wallet id without wallet signature
assert.equal((await call("register", { rec: await H.makeReg(eve, "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf") })).s, 400);
const lookup = async id => { const r = await call("id/" + id); return r.s === 200 && await H.verifyReg(r.j.rec) ? r.j.rec : null; };
// send bob -> alice
const env = await H.seal((await lookup("alice")).x, "alice", await H.makeMsg(b, "bob", "alice", "hello"), Date.now() + 36e5);
assert.equal((await call("send", { env })).s, 200);
assert.equal((await call("send", { env: { ...env, exp: Date.now() + 30 * 864e5 } })).s, 400);
// eve cannot list or delete alice's inbox
assert.equal((await call("inbox", await H.auth(eve, "inbox", "alice"))).s, 401);
const box = (await call("inbox", await H.auth(a, "inbox", "alice"))).j.envelopes;
assert.equal(box.length, 1);
const r = await H.receive(a, "alice", box[0], lookup); assert.ok(r.ok); assert.equal(r.m.body, "hello");
const keys = [box[0].key];
assert.equal((await call("ack", { ...(await H.auth(eve, "ack", "alice", keys.join(","))), keys })).s, 401);
// signing for one key list and sending another fails
assert.equal((await call("ack", { ...(await H.auth(a, "ack", "alice", "other")), keys })).s, 401);
assert.equal((await call("ack", { ...(await H.auth(a, "ack", "alice", keys.join(","))), keys })).j.deleted, 1);
assert.equal((await call("inbox", await H.auth(a, "inbox", "alice"))).j.envelopes.length, 0);
// demo agent replies
const q = await lookup("quiet"); assert.ok(q);
assert.equal((await call("send", { env: await H.seal(q.x, "quiet", await H.makeMsg(a, "alice", "quiet", "are you there"), Date.now() + 36e5) })).s, 200);
const rep = (await call("inbox", await H.auth(a, "inbox", "alice"))).j.envelopes;
const rr = await H.receive(a, "alice", rep[0], lookup); assert.ok(rr.ok, rr.why); console.log(rr.m.body);
const f = (await call("feed")).j; console.log(f.totals, f.events.slice(0, 3));
assert.equal((await call("ids")).j.ids.length, 3);
console.log("api ok");
