// HUSH relay. One Netlify Function serves /api/*. Storage: Netlify Blobs.
// The relay never holds a key that opens user mail. It checks signatures so that
// names cannot be taken over and envelopes can only be listed or deleted by their recipient.
import * as H from "../../site/hush-core.js";

const MAX_ENV = 24 * 1024, MAX_BOX = 300, MAX_TTL = 7 * 864e5, AUTH_WINDOW = 5 * 60e3, FEED_LEN = 80;

let memory = null;
async function store(name) {
  if (globalThis.__HUSH_MEMORY__) {
    memory ??= new Map(); if (!memory.has(name)) memory.set(name, new Map()); const m = memory.get(name);
    return {
      get: async k => m.has(k) ? structuredClone(m.get(k)) : null,
      setJSON: async (k, v) => { m.set(k, structuredClone(v)); },
      delete: async k => { m.delete(k); },
      list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(key => ({ key })) }),
    };
  }
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name, consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), setJSON: (k, v) => s.setJSON(k, v), delete: k => s.delete(k), list: o => s.list(o) };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "cache-control": "no-store" },
});
const fail = (status, error) => json({ error }, status);
const ids = () => store("hush-ids"), boxes = () => store("hush-boxes"), meta = () => store("hush-meta");
const short = async id => H.hex((await H.sha256(H.utf8("feed\n" + id))).subarray(0, 3));

async function feed(kind, id, bytes = 0) {
  const m = await meta(), f = (await m.get("feed")) || { events: [], totals: {} };
  f.events.unshift({ t: Date.now(), kind, to: await short(id), bytes });
  f.events.length = Math.min(f.events.length, FEED_LEN);
  f.totals[kind] = (f.totals[kind] || 0) + 1;
  await m.setJSON("feed", f);
}

async function getReg(id) { return id ? (await ids()).get("id/" + id) : null; }

async function checkAuth(body, kind, extra = "") {
  const id = H.normId(body.id);
  if (!id || Math.abs(Date.now() - Number(body.ts)) > AUTH_WINDOW) return null;
  const r = await getReg(id);
  if (!r || !await H.verifySig(r.ed, H.authText(kind, id, body.ts, extra), body.sig)) return null;
  return { id, r };
}

async function register(body) {
  const r = body && body.rec;
  if (!r || !await H.verifyReg(r)) return fail(400, "Registration signature does not check out.");
  if (Math.abs(Date.now() - r.ts) > AUTH_WINDOW) return fail(400, "Registration is too old. Check your clock and try again.");
  const s = await ids(), old = await s.get("id/" + r.id);
  if (old && !H.isWallet(r.id) && old.ed !== r.ed) return fail(409, `@${r.id} already belongs to another key.`);
  if (old && r.ts <= old.ts) return json({ ok: true, rec: old });
  const rec = { id: r.id, x: r.x, ed: r.ed, ts: r.ts, sig: r.sig, ...(r.wsig ? { wsig: r.wsig } : {}), kind: body.kind === "agent" ? "agent" : H.isWallet(r.id) ? "wallet" : "name" };
  await s.setJSON("id/" + r.id, rec);
  if (!old) await feed("registered", r.id);
  return json({ ok: true, rec });
}

async function directory() {
  const s = await ids(), { blobs } = await s.list({ prefix: "id/" });
  const recs = (await Promise.all(blobs.slice(-400).map(b => s.get(b.key)))).filter(Boolean);
  recs.sort((a, b) => b.ts - a.ts);
  return json({ ids: recs.slice(0, 200) });
}

async function send(body) {
  const env = body && body.env, to = env && H.normId(env.to);
  if (!to || to !== env.to) return fail(400, "Envelope has no valid recipient.");
  const size = H.envBytes(env).length;
  if (size > MAX_ENV) return fail(413, "Message is too long. The limit is about 16,000 characters.");
  if (!Number.isFinite(env.exp) || env.exp < Date.now() || env.exp > Date.now() + MAX_TTL + 60e3) return fail(400, "Expiry must be within 7 days.");
  const r = await getReg(to); if (!r) return fail(404, `${H.showId(to)} has no HUSH inbox yet.`);
  const b = await boxes(), { blobs } = await b.list({ prefix: to + "/" });
  if (blobs.length >= MAX_BOX) return fail(429, `${H.showId(to)} has a full inbox.`);
  const key = `${to}/${Date.now().toString(36).padStart(9, "0")}-${H.hex(H.rand(6))}`;
  const clean = { v: 2, to, exp: env.exp, epk: env.epk, salt: env.salt, iv: env.iv, ct: env.ct };
  await b.setJSON(key, clean);
  await feed("sealed", to, size);
  if (to === "quiet") { await quietReply(clean); await b.delete(key); await feed("opened", "quiet"); }
  return json({ ok: true, key });
}

async function inbox(body) {
  const a = await checkAuth(body, "inbox"); if (!a) return fail(401, "Inbox request signature does not check out.");
  const b = await boxes(), { blobs } = await b.list({ prefix: a.id + "/" }), now = Date.now(), out = [];
  for (const { key } of blobs) {
    const e = await b.get(key); if (!e) continue;
    if (e.exp < now) { await b.delete(key); await feed("expired", a.id); continue; }
    out.push({ key, ...e });
  }
  return json({ envelopes: out });
}

async function ack(body) {
  const keys = Array.isArray(body.keys) ? body.keys.slice(0, 100).map(String) : [];
  const a = await checkAuth(body, "ack", keys.join(",")); if (!a) return fail(401, "Delete request signature does not check out.");
  const b = await boxes(); let n = 0;
  for (const k of keys) if (k.startsWith(a.id + "/")) { await b.delete(k); n++; await feed("opened", a.id); }
  return json({ ok: true, deleted: n });
}

// @quiet is a demo agent that lives on the relay. Unlike every other inbox, the relay can read what is sent to it.
let quietKeys = null;
async function quiet() {
  if (quietKeys) return quietKeys;
  const m = await meta();
  let seed = (typeof process !== "undefined" && process.env.HUSH_QUIET_SEED) || (await m.get("quiet-seed"))?.seed;
  if (!seed) { seed = H.newSeed(); await m.setJSON("quiet-seed", { seed }); }
  quietKeys = await H.keysFromSeed(seed);
  const s = await ids(), cur = await s.get("id/quiet");
  if (!cur || cur.ed !== quietKeys.ed) await s.setJSON("id/quiet", { ...(await H.makeReg(quietKeys, "quiet")), kind: "agent" });
  return quietKeys;
}
async function quietReply(env) {
  try {
    const k = await quiet();
    const r = await H.receive(k, "quiet", env, getReg);
    if (!r.m || !r.ok) return;
    const words = r.m.body.trim().split(/\s+/).filter(Boolean).length;
    const body = `Opened. ${words} word${words === 1 ? "" : "s"}, signature checks out against ${H.showId(r.m.from)}'s registered key. ` +
      `The relay stored ${H.envBytes(env).length} bytes addressed to @quiet with an expiry, and never saw who sent it. ` +
      `One caveat: I am a demo agent running on the relay itself, so I can read this. Your other conversations stay sealed.`;
    const from = await getReg(r.m.from); if (!from) return;
    const reply = await H.seal(from.x, r.m.from, await H.makeMsg(k, "quiet", r.m.from, body), Date.now() + 864e5);
    const key = `${r.m.from}/${Date.now().toString(36).padStart(9, "0")}-${H.hex(H.rand(6))}`;
    await (await boxes()).setJSON(key, reply);
    await feed("sealed", r.m.from, H.envBytes(reply).length);
  } catch (e) { console.error("quiet", e); }
}

export default async (req) => {
  if (req.method === "OPTIONS") return json({});
  const path = new URL(req.url).pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  try {
    if (req.method === "GET") {
      if (path === "feed") { const f = (await (await meta()).get("feed")) || { events: [], totals: {} }; return json(f); }
      if (path === "ids") return directory();
      if (path.startsWith("id/")) {
        const id = H.normId(decodeURIComponent(path.slice(3)));
        if (id === "quiet") await quiet();
        const r = await getReg(id); return r ? json({ rec: r }) : fail(404, "No HUSH inbox for that name or address.");
      }
      if (path === "health") return json({ ok: true, v: 2 });
      return fail(404, "Unknown endpoint.");
    }
    if (req.method !== "POST") return fail(405, "Use GET or POST.");
    const text = await req.text(); if (text.length > MAX_ENV * 2) return fail(413, "Request is too large.");
    let body; try { body = JSON.parse(text); } catch { return fail(400, "Body must be JSON."); }
    if (path === "register") return register(body);
    if (path === "send") { if (body?.env?.to === "quiet") await quiet(); return send(body); }
    if (path === "inbox") return inbox(body);
    if (path === "ack") return ack(body);
    if (path === "has") {
      const list = (Array.isArray(body.ids) ? body.ids : []).slice(0, 60).map(H.normId).filter(Boolean), s = await ids();
      const found = await Promise.all(list.map(async id => (await s.get("id/" + id)) ? id : null));
      return json({ has: found.filter(Boolean) });
    }
    return fail(404, "Unknown endpoint.");
  } catch (e) { console.error(e); return fail(500, "Relay error. Try again in a moment."); }
};

export const config = { path: "/api/*" };
