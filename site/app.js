import * as H from "./hush-core.js";
import { CONFIG, DROP_INIT } from "./config.js";
import { $, el, toast, ago, api, wireChrome } from "./ui.js";
import { scramble, vt } from "./motion.js";
wireChrome();

const LS = {
  get(k, d) { try { const v = localStorage.getItem("hush2." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("hush2." + k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem("hush2." + k); } catch { } },
};
const SS = {
  get(k) { try { return sessionStorage.getItem("hush2." + k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem("hush2." + k, v); } catch { } },
  del(k) { try { sessionStorage.removeItem("hush2." + k); } catch { } },
};

let me = null;            // { id, keys, kind }
let threads = {};         // peer -> { items: [], unread: 0 }
let current = null;       // open peer id
let pollTimer = 0;
let fresh = null;         // incoming message to decrypt on screen

// ---------- lookups, with key pinning for names ----------
const cache = new Map();
async function lookup(id) {
  id = H.normId(id); if (!id) return null;
  if (cache.has(id) && Date.now() - cache.get(id).at < 60e3) return cache.get(id).r;
  let r; try { r = (await api("id/" + encodeURIComponent(id))).rec; } catch { return null; }
  if (!r || r.id !== id || !await H.verifyReg(r)) return null;
  if (!H.isWallet(id)) {
    const pins = LS.get("pins", {});
    if (pins[id] && pins[id] !== r.ed) { r.changed = true; }
    else if (!pins[id]) { pins[id] = r.ed; LS.set("pins", pins); }
  }
  cache.set(id, { r, at: Date.now() }); return r;
}

// ---------- wallet ----------
const eth = () => window.ethereum;
const hexUtf8 = s => "0x" + H.hex(H.utf8(s));
async function walletAccount() {
  if (!eth()) throw new Error("No browser wallet found. Install MetaMask or Rabby, or open your inbox with a name instead.");
  const [a] = await eth().request({ method: "eth_requestAccounts" });
  return a.toLowerCase();
}
async function personalSign(addr, text) { return eth().request({ method: "personal_sign", params: [hexUtf8(text), addr] }); }
const walletMsg = e => e && e.code === 4001 ? "You declined in the wallet. Nothing was signed." : (e && e.message) || String(e);

async function signInWallet() {
  const errBox = $("#wErr"); errBox.textContent = "";
  try {
    const addr = await walletAccount();
    let seed = SS.get("ws." + addr);
    if (!seed) {
      const text = H.deriveText(addr), sig = await personalSign(addr, text);
      if (H.recoverAddress(text, sig) !== addr) throw new Error("The wallet signed with a different address. Switch accounts and try again.");
      seed = await H.seedFromWalletSig(sig);
    }
    const keys = await H.keysFromSeed(seed);
    let rec = null; try { rec = (await api("id/" + addr)).rec; } catch { }
    if (!rec || rec.ed !== keys.ed || rec.x !== keys.x) {
      if (rec) toast("This wallet gave a different key than last time. Re-registering; older unread mail may not open.", 6000);
      const r = { id: addr, x: keys.x, ed: keys.ed, ts: Date.now() };
      r.sig = await H.sign(keys, H.regText(r));
      r.wsig = await personalSign(addr, H.regText(r));
      await api("register", { rec: r });
    }
    SS.set("ws." + addr, seed);
    LS.set("ident", { kind: "wallet", id: addr });
    await start({ id: addr, keys, kind: "wallet" });
  } catch (e) { errBox.textContent = walletMsg(e); }
}

// ---------- names ----------
async function signInName(name, seed) {
  const id = H.normId(name);
  if (!id || H.isWallet(id)) throw new Error("Use 3 to 20 letters, digits or _, starting with a letter.");
  seed = seed || H.newSeed();
  const keys = await H.keysFromSeed(seed);
  const existing = await lookup(id);
  if (!existing || existing.ed !== keys.ed) {
    if (existing) throw new Error(`@${id} is taken. Pick another name, or restore it from its backup.`);
    await api("register", { rec: await H.makeReg(keys, id) });
  }
  LS.set("ident", { kind: "name", id, seed });
  await start({ id, keys, kind: "name" });
}

// ---------- app ----------
async function start(ident) {
  me = ident; threads = LS.get("t." + me.id, {});
  $("#signin").hidden = true; $("#app").hidden = false;
  $("#whoId").textContent = H.showId(me.id); $("#whoId").title = me.id;
  $("#whoFp").textContent = "key " + await H.fingerprint(me.keys.ed);
  $("#backupBtn").hidden = me.kind !== "name";
  renderThreads();
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === "drop") showTab("drop");
  else if (h.startsWith("to=")) openThread(h.slice(3));
  poll(); clearInterval(pollTimer); pollTimer = setInterval(() => document.visibilityState === "visible" && poll(), 6000);
}
const saveThreads = () => LS.set("t." + me.id, threads);

function push(peer, item) {
  const t = threads[peer] ||= { items: [], unread: 0 };
  t.items.push(item); t.items = t.items.slice(-500);
  if (item.dir === "in" && peer !== current) t.unread++;
  saveThreads(); renderThreads(); if (peer === current) renderMsgs();
}

function renderThreads() {
  const list = $("#threads"); list.textContent = "";
  const peers = Object.keys(threads).sort((a, b) => (threads[b].items.at(-1)?.ts || 0) - (threads[a].items.at(-1)?.ts || 0));
  if (!peers.length) { list.append(el("p", { class: "note", style: "margin:0" }, "None yet.")); return; }
  for (const p of peers) {
    const t = threads[p], last = t.items.at(-1);
    list.append(el("button", { "aria-current": p === current ? "true" : false, onclick: () => openThread(p) },
      el("b", {}, H.showId(p), t.unread ? el("span", { class: "dot", "aria-label": t.unread + " unread" }) : null),
      el("span", {}, last ? (last.dir === "out" ? "You: " : "") + last.body : "")));
  }
}

async function openThread(peer) {
  const id = H.normId(peer); $("#newErr").textContent = "";
  if (!id) { $("#newErr").textContent = "That is not a name or a 0x address."; return; }
  if (id === me.id) { $("#newErr").textContent = "That is you."; return; }
  vt(() => {
    showTab("msg", true);
    current = id; threads[id] ||= { items: [], unread: 0 }; threads[id].unread = 0; saveThreads();
    $("#blank").hidden = true; $("#convo").hidden = false;
    $("#peerName").textContent = H.showId(id); $("#peerName").title = id;
    $("#peerInfo").textContent = "Checking their inbox...";
    renderThreads(); renderMsgs();
  });
  const r = await lookup(id);
  if (current !== id) return;
  $("#peerInfo").textContent = !r ? "No HUSH inbox here yet. They need to open one before you can write."
    : r.changed ? "Warning: this name's key changed since you first talked. Messages are not being sent."
    : `Key ${await H.fingerprint(r.ed)}${id === "quiet" ? ". Demo agent on the relay: it can read what you send it." : ""}`;
  $("#sendBtn").disabled = !r || !!r.changed;
  if (matchMedia("(min-width: 761px)").matches) $("#txt").focus();
}

function renderMsgs() {
  const box = $("#msgs"); box.textContent = "";
  const t = threads[current]; if (!t) return;
  if (!t.items.length) box.append(el("p", { class: "note", style: "margin:auto;text-align:center" }, "Messages are sealed in this page before they are sent."));
  for (const m of t.items) {
    const note = m.dir === "out" ? `sealed ${ago(m.ts)}` : m.ok ? `signature verified, ${ago(m.ts)}` : `not verified: ${m.note || "unknown"}. Do not trust who it claims to be from.`;
    const b = el("span", { class: "mb" }, m.body);
    box.append(el("div", { class: "msg " + (m.dir === "out" ? "me" : "") + (m.dir === "in" && !m.ok ? " bad" : "") }, b, el("span", { class: "m" }, note)));
    if (m === fresh) { fresh = null; scramble(b, m.body, Math.min(1400, 500 + m.body.length * 6)); }
  }
  box.scrollTop = box.scrollHeight;
}

async function send(e) {
  e.preventDefault();
  const text = $("#txt").value.trim(); if (!text || !current) return;
  const btn = $("#sendBtn"); btn.disabled = true; btn.textContent = "Sealing...";
  try {
    const r = await lookup(current);
    if (!r) throw new Error("No HUSH inbox at that name or address.");
    if (r.changed) throw new Error("Their key changed. Not sending.");
    const hours = Number($("#ttl").value);
    const env = await H.seal(r.x, current, await H.makeMsg(me.keys, me.id, current, text), Date.now() + hours * 36e5);
    await api("send", { env });
    $("#txt").value = "";
    push(current, { dir: "out", body: text, ts: Date.now() });
    if (current === "quiet") setTimeout(poll, 1200);
  } catch (err) { toast(err.message, 4500); }
  btn.disabled = false; btn.textContent = "Seal and send";
}

let polling = false;
async function poll() {
  if (!me || polling) return; polling = true;
  try {
    const { envelopes } = await api("inbox", await H.auth(me.keys, "inbox", me.id));
    const seen = new Set(LS.get("seen." + me.id, [])), done = [];
    for (const env of envelopes) {
      try {
        const r = await H.receive(me.keys, me.id, env, lookup, seen);
        done.push(env.key);
        if (!r.m || r.why === "duplicate" || r.why === "not addressed to you") continue;
        seen.add(r.m.id);
        const item = { dir: "in", body: String(r.m.body), ts: r.m.ts, ok: r.ok, note: r.why };
        if (r.m.from === current) fresh = item;
        push(r.m.from, item);
      } catch { /* cannot open with this key: leave it on the relay */ }
    }
    LS.set("seen." + me.id, [...seen].slice(-3000));
    if (done.length) await api("ack", { ...(await H.auth(me.keys, "ack", me.id, done.join(","))), keys: done });
  } catch (e) { console.warn(e); }
  polling = false;
}

// ---------- tabs ----------
function showTab(which, inner) {
  const drop = which === "drop";
  if (!inner && ($("#paneDrop").hidden !== !drop)) return vt(() => showTab(which, true));
  $("#tabMsg").setAttribute("aria-selected", String(!drop)); $("#tabDrop").setAttribute("aria-selected", String(drop));
  $("#paneMsg").hidden = drop; $("#paneDrop").hidden = !drop;
  if (drop) setupDrop();
}

// ---------- dead drop ----------
const rpc = async (method, params) => {
  const r = await fetch(CONFIG.RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
};
const CHAIN_HEX = "0x" + CONFIG.CHAIN_ID.toString(16);
async function ensureChain() {
  const c = await eth().request({ method: "eth_chainId" });
  if (c.toLowerCase() === CHAIN_HEX) return;
  try { await eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }); }
  catch (e) {
    if (e.code !== 4902) throw e;
    await eth().request({ method: "wallet_addEthereumChain", params: [{ chainId: CHAIN_HEX, chainName: CONFIG.CHAIN_NAME, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [CONFIG.RPC], blockExplorerUrls: [CONFIG.EXPLORER] }] });
  }
}
async function waitReceipt(hash) {
  for (let i = 0; i < 90; i++) { const r = await rpc("eth_getTransactionReceipt", [hash]).catch(() => null); if (r) return r; await new Promise(r => setTimeout(r, 2000)); }
  throw new Error("Still waiting for the transaction. Check it in the explorer.");
}
let dropReady = false;
function setupDrop() {
  if (dropReady) return; dropReady = true;
  const box = $("#deployBox");
  if (!CONFIG.DROP) {
    $("#dropBtn").disabled = true; $("#scanBtn").disabled = true;
    $("#dropErr").textContent = "The drop contract is not live yet.";
    if (new URLSearchParams(location.search).has("deploy")) {
      box.hidden = false;
      box.append(el("button", { class: "btn small", type: "button", onclick: deploy }, "Deploy the drop contract"), el("p", { class: "note" }, "Sends one transaction with the 28-byte contract. Put the resulting address into config.js."));
    }
  }
  renderDrops();
}
async function deploy() {
  const box = $("#deployBox");
  try {
    const from = await walletAccount(); await ensureChain();
    const hash = await eth().request({ method: "eth_sendTransaction", params: [{ from, data: DROP_INIT }] });
    box.append(el("p", { class: "note" }, "Sent " + hash + ". Waiting..."));
    const r = await waitReceipt(hash);
    box.append(el("p", {}, el("b", {}, "Contract: " + r.contractAddress), el("br"), "Block: " + parseInt(r.blockNumber, 16)));
  } catch (e) { box.append(el("p", { class: "err" }, walletMsg(e))); }
}
async function sendDrop(e) {
  e.preventDefault(); const err = $("#dropErr"); err.textContent = "";
  const to = H.normId($("#dropTo").value), text = $("#dropTxt").value.trim();
  if (!to) { err.textContent = "Enter a @name or a 0x address."; return; }
  if (!text) { err.textContent = "Write a message first."; return; }
  const btn = $("#dropBtn"); btn.disabled = true;
  try {
    const r = await lookup(to); if (!r) throw new Error(`${H.showId(to)} has no HUSH key yet, so there is nothing to seal to.`);
    if (r.changed) throw new Error("Their key changed since you first talked. Not sending.");
    const env = await H.seal(r.x, to, await H.makeMsg(me.keys, me.id, to, text), 0);
    const { v, epk, salt, iv, ct } = env, data = H.dropTag(to) + H.hex(H.utf8(JSON.stringify({ v, epk, salt, iv, ct })));
    const from = await walletAccount(); await ensureChain();
    const hash = await eth().request({ method: "eth_sendTransaction", params: [{ from, to: CONFIG.DROP, data }] });
    $("#dropCost").textContent = "Sent. Waiting for the block...";
    await waitReceipt(hash);
    $("#dropCost").replaceChildren("Written to chain. ", el("a", { href: `${CONFIG.EXPLORER}/tx/${hash}`, target: "_blank", rel: "noopener" }, "View transaction"));
    $("#dropTxt").value = "";
  } catch (e2) { err.textContent = walletMsg(e2); }
  btn.disabled = false;
}
function renderDrops() {
  const box = $("#drops"); box.textContent = "";
  const list = LS.get("drops." + me.id, []);
  if (!list.length) box.append(el("p", { class: "note" }, "Nothing found yet."));
  for (const d of list.slice().reverse()) box.append(el("div", { class: "msg" + (d.ok ? "" : " bad") }, d.body,
    el("span", { class: "m" }, `from ${H.showId(d.from)}${d.ok ? ", signature verified" : ", not verified: " + d.note}, block ${d.block}. `, el("a", { href: `${CONFIG.EXPLORER}/tx/${d.tx}`, target: "_blank", rel: "noopener" }, "transaction"))));
}
async function scanDrops() {
  const info = $("#scanInfo"), btn = $("#scanBtn"); btn.disabled = true;
  try {
    const tag = H.dropTag(me.id), latest = parseInt(await rpc("eth_blockNumber", []), 16);
    let from = Math.max(LS.get("dropScan." + me.id, 0) + 1, CONFIG.DROP_BLOCK), step = 2_000_000;
    const list = LS.get("drops." + me.id, []), have = new Set(list.map(d => d.tx + d.idx));
    while (from <= latest) {
      const to = Math.min(latest, from + step - 1);
      info.textContent = `Reading blocks ${from.toLocaleString("en")} to ${to.toLocaleString("en")}...`;
      let logs;
      try { logs = await rpc("eth_getLogs", [{ address: CONFIG.DROP, topics: [tag], fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }]); }
      catch (e) { if (step > 5000) { step = Math.floor(step / 4); continue; } throw e; }
      for (const l of logs) {
        if (have.has(l.transactionHash + l.logIndex)) continue;
        try {
          const env = { ...JSON.parse(H.fromUtf8(H.unhex(l.data))), to: me.id, exp: 0 };
          const r = await H.receive(me.keys, me.id, env, lookup);
          if (r.m && r.why !== "not addressed to you") list.push({ from: r.m.from, body: String(r.m.body), ok: r.ok, note: r.why, block: parseInt(l.blockNumber, 16), tx: l.transactionHash, idx: l.logIndex });
        } catch { /* not for this key */ }
      }
      LS.set("dropScan." + me.id, to); from = to + 1;
    }
    LS.set("drops." + me.id, list);
    info.textContent = `Checked up to block ${latest.toLocaleString("en")}.`; renderDrops();
  } catch (e) { info.textContent = "Could not read the chain: " + e.message; }
  btn.disabled = false;
}

// ---------- wiring ----------
$("#useWallet").onclick = signInWallet;
$("#useName").onclick = async () => { $("#nErr").textContent = ""; try { await signInName($("#nameIn").value); toast("Name claimed. Save your backup from the sidebar."); } catch (e) { $("#nErr").textContent = e.message; } };
$("#nameIn").onkeydown = e => { if (e.key === "Enter") $("#useName").click(); };
$("#restoreBtn").onclick = async () => {
  $("#rErr").textContent = "";
  const m = $("#restoreIn").value.trim().match(/^hush2:([a-z][a-z0-9_]{2,19}):([A-Za-z0-9+/=]{44})$/);
  if (!m) { $("#rErr").textContent = "That does not look like a HUSH backup. It starts with hush2:"; return; }
  try { const keys = await H.keysFromSeed(m[2]), r = await lookup(m[1]); if (r && r.ed !== keys.ed) throw new Error("This backup does not match the key registered for @" + m[1] + "."); await signInName(m[1], m[2]); } catch (e) { $("#rErr").textContent = e.message; }
};
$("#newForm").onsubmit = e => { e.preventDefault(); openThread($("#newTo").value); $("#newTo").value = ""; };
$("#tryQuiet").onclick = () => openThread("quiet");
$("#compose").onsubmit = send;
$("#txt").onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $("#compose").requestSubmit(); };
$("#clearBtn").onclick = () => { if (!current) return; delete threads[current]; saveThreads(); current = null; $("#convo").hidden = true; $("#blank").hidden = false; renderThreads(); };
$("#tabMsg").onclick = () => showTab("msg");
$("#tabDrop").onclick = () => showTab("drop");
$("#dropForm").onsubmit = sendDrop;
$("#scanBtn").onclick = scanDrops;
$("#shareBtn").onclick = () => { const link = `${location.origin}/app#to=${me.id}`; navigator.clipboard.writeText(link).then(() => toast("Link copied: " + link), () => toast(link, 6000)); };
$("#backupBtn").onclick = () => {
  const b = $("#backupBox"); if (!b.hidden) { b.hidden = true; return; }
  const id = LS.get("ident", {}); b.hidden = false;
  b.replaceChildren(el("p", { class: "note" }, "Anyone with this text can read your mail and write as you. Keep it somewhere safe."), el("div", { class: "backup" }, `hush2:${id.id}:${id.seed}`));
};
$("#outBtn").onclick = () => { if (me?.kind === "wallet") SS.del("ws." + me.id); LS.del("ident"); location.href = "/app"; };
window.addEventListener("hashchange", () => { if (!me) return; const h = decodeURIComponent(location.hash.slice(1)); if (h === "drop") showTab("drop"); else if (h.startsWith("to=")) openThread(h.slice(3)); });

// ---------- boot ----------
(async () => {
  const id = LS.get("ident", null);
  try {
    if (id?.kind === "name" && id.seed) return await start({ id: id.id, keys: await H.keysFromSeed(id.seed), kind: "name" });
    if (id?.kind === "wallet" && SS.get("ws." + id.id)) return await start({ id: id.id, keys: await H.keysFromSeed(SS.get("ws." + id.id)), kind: "wallet" });
  } catch (e) { console.warn(e); }
  $("#signin").hidden = false;
  if (!await H.keysFromSeed(H.newSeed()).then(() => true, () => false)) {
    $("#wErr").textContent = $("#nErr").textContent = "This browser is too old for HUSH encryption (needs X25519 and Ed25519). Update it and reload.";
  }
})();
