import { CONFIG } from "./config.js";
import { $, el, ago, api, toast, wireChrome } from "./ui.js";
import { reduced } from "./motion.js";
wireChrome();

const FACTORY = "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e";
const T_LAUNCH = "0x8d4aad4953d0ca700d468f3753aa14432d1b35b43ec6409f051fb6aa43a89607";
const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
const PONS = "https://ponsfamily.com/launchpad/";
const ZERO = "0x0000000000000000000000000000000000000000";
const BACK_MIN = 120, MAX_CARDS = 48;

const hex = n => "0x" + n.toString(16);
const topicAddr = t => ("0x" + t.slice(26)).toLowerCase();
const pad = a => "0x" + a.slice(2).toLowerCase().padStart(64, "0");
const short = a => a.slice(0, 6) + "..." + a.slice(-4);

async function rpc(method, params) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(CONFIG.RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    if (r.status === 429) { await new Promise(r => setTimeout(r, 800 * (i + 1))); continue; }
    const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
  }
  throw new Error("The chain RPC is busy. Try again in a moment.");
}
function decodeStr(h) {
  try {
    if (h && h.length === 66) return decodeURIComponent(h.slice(2).replace(/(00)+$/, "").replace(/(..)/g, "%$1"));
    if (!h || h.length < 130) return ""; const len = parseInt(h.slice(66, 130), 16);
    return decodeURIComponent(h.slice(130, 130 + len * 2).replace(/(..)/g, "%$1"));
  } catch { return ""; }
}
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, n);
async function multicall(calls) {
  const w = n => n.toString(16).padStart(64, "0");
  const data = "0x82ad56cb" + w(32) + w(calls.length) + calls.map((c, i) => w(calls.length * 32 + i * 160)).join("")
    + calls.map(([to, sel]) => to.slice(2).toLowerCase().padStart(64, "0") + w(1) + w(96) + w(4) + sel.slice(2).padEnd(64, "0")).join("");
  const h = String(await rpc("eth_call", [{ to: MULTICALL, data }, "latest"])).slice(2);
  const at = b => parseInt(h.slice(b * 2, b * 2 + 64), 16);
  const list = at(0), base = list + 32;
  return calls.map((_, i) => { const e = base + at(base + i * 32); if (!at(e)) return null; const b = e + at(e + 32); return "0x" + h.slice((b + 32) * 2, (b + 32 + at(b)) * 2); });
}
const symCache = new Map();
async function names(tokens) {
  const need = [...new Set(tokens)].filter(t => !symCache.has(t));
  for (let i = 0; i < need.length; i += 80) {
    const part = need.slice(i, i + 80);
    try {
      const res = await multicall(part.flatMap(t => [[t, "0x06fdde03"], [t, "0x95d89b41"]]));
      part.forEach((t, k) => symCache.set(t, { name: clean(decodeStr(res[2 * k]), 48), sym: clean(decodeStr(res[2 * k + 1]), 16) }));
    } catch { /* names stay unknown; the card shows the address */ }
  }
}

// Block time: work it out from the head and an older block once.
const chain = { head: 0, headTs: 0, rate: .1 };
async function clock() {
  const h = await rpc("eth_getBlockByNumber", ["latest", false]);
  chain.head = parseInt(h.number, 16); chain.headTs = parseInt(h.timestamp, 16) * 1000;
  if (chain.rate === .1) {
    const o = await rpc("eth_getBlockByNumber", [hex(chain.head - 20000), false]).catch(() => null);
    if (o) chain.rate = Math.max(.02, (chain.headTs / 1000 - parseInt(o.timestamp, 16)) / 20000);
  }
}
const blockTime = b => chain.headTs - (chain.head - b) * chain.rate * 1000;

function parseLaunch(l) {
  const pair = ("0x" + l.data.slice(2 + 24, 2 + 64)).toLowerCase();
  return { token: topicAddr(l.topics[1]), curve: topicAddr(l.topics[2]), dev: topicAddr(l.topics[3]), block: parseInt(l.blockNumber, 16), tx: l.transactionHash, pair };
}

// ---------- cards ----------
const shown = new Map(), queue = []; let revealing = false;
let inboxes = new Set();

function card(L) {
  const n = symCache.get(L.token) || {}, p = L.pair !== ZERO ? symCache.get(L.pair) : null;
  const sym = n.sym ? "$" + n.sym : short(L.token), tilt = ((parseInt(L.token.slice(-2), 16) % 7) - 3) * .45;
  const has = inboxes.has(L.dev);
  const c = el("article", { class: "lcard", style: `--tilt:${tilt}deg` },
    Date.now() - blockTime(L.block) < 30 * 60e3 ? el("div", { class: "lstamp", "aria-hidden": "true" }, el("span", {}, "NEW")) : null,
    el("h2", { class: "lsym", title: L.token, style: `font-size:${sym.length <= 6 ? 46 : sym.length <= 9 ? 36 : 28}px` }, sym),
    el("p", { class: "lname" }, n.name || "Name not read yet"),
    el("dl", { class: "lmeta" },
      el("dt", {}, "Launched"), el("dd", { "data-t": blockTime(L.block) }, ago(blockTime(L.block))),
      el("dt", {}, "Dev"), el("dd", { class: "mono", title: L.dev }, short(L.dev)),
      el("dt", {}, "Paired with"), el("dd", {}, L.pair === ZERO ? "ETH" : (p?.sym || short(L.pair)))),
    el("p", { class: "linbox " + (has ? "yes" : "no") }, has ? "Dev has a HUSH inbox" : "Dev has no HUSH inbox yet"),
    el("div", { class: "row" },
      has ? el("a", { class: "btn small", href: "/app#to=" + L.dev }, "Write to dev")
          : el("button", { class: "btn small ghost", type: "button", onclick: () => invite(sym, L) }, "Invite the dev"),
      el("a", { class: "lx", href: PONS + L.token, target: "_blank", rel: "noopener" }, "Pons"),
      el("a", { class: "lx", href: `${CONFIG.EXPLORER}/tx/${L.tx}`, target: "_blank", rel: "noopener" }, "Tx")));
  return c;
}
function invite(sym, L) {
  const text = `Dev of ${sym}: I want to ask you something in private. Open a HUSH inbox with your launch wallet (${short(L.dev)}) at ${location.origin}/app`;
  navigator.clipboard.writeText(text).then(() => toast("Invite copied. Post it under their launch or in their chat."), () => toast(text, 8000));
}

function enqueue(list) {
  for (const L of list) if (!shown.has(L.token)) { shown.set(L.token, L); queue.push(L); }
  queue.sort((a, b) => a.block - b.block);
  if (!revealing) reveal();
}
async function reveal() {
  revealing = true;
  const box = $("#cards");
  while (queue.length) {
    const L = queue.shift(), c = card(L);
    if (!reduced) c.classList.add("enter");
    box.prepend(c);
    while (box.children.length > MAX_CARDS) box.lastElementChild.remove();
    $("#lempty").hidden = true;
    $("#lcount").textContent = `Newest first, ${box.children.length} shown`;
    if (!reduced) await new Promise(r => setTimeout(r, queue.length > 10 ? 160 : 650));
  }
  revealing = false;
}
async function checkInboxes(devs) {
  try { const { has } = await api("has", { ids: [...new Set(devs)] }); has.forEach(d => inboxes.add(d)); } catch { }
}

// ---------- live feed ----------
let from = 0;
async function poll(first) {
  try {
    await clock();
    if (!from) from = chain.head - Math.round(BACK_MIN * 60 / chain.rate);
    if (chain.head < from) return;
    const logs = [];
    for (let s = from; s <= chain.head; s += 100000) logs.push(...await rpc("eth_getLogs", [{ fromBlock: hex(s), toBlock: hex(Math.min(chain.head, s + 99999)), address: FACTORY, topics: [T_LAUNCH] }]));
    from = chain.head + 1;
    let list = logs.map(parseLaunch).filter(L => !shown.has(L.token));
    if (first) list = list.slice(-24);
    if (list.length) {
      await Promise.all([names(list.flatMap(L => L.pair !== ZERO ? [L.token, L.pair] : [L.token])), checkInboxes(list.map(L => L.dev))]);
      enqueue(list);
    } else if (first) $("#lempty").hidden = false;
    $("#live").textContent = "Live from Robinhood Chain"; $("#live").classList.add("on");
  } catch (e) { $("#live").textContent = "Chain not reachable, retrying"; $("#live").classList.remove("on"); }
}
poll(true);
setInterval(() => document.visibilityState === "visible" && poll(false), 6000);
setInterval(() => document.querySelectorAll("[data-t]").forEach(d => d.textContent = ago(+d.dataset.t)), 15000);

// ---------- find the dev of any token ----------
$("#find").onsubmit = async e => {
  e.preventDefault();
  const err = $("#findErr"), t = $("#findIn").value.trim().toLowerCase();
  err.textContent = "";
  if (!/^0x[0-9a-f]{40}$/.test(t)) { err.textContent = "Paste a token address: 0x followed by 40 characters."; return; }
  const btn = e.submitter || $("#find .btn"); btn.disabled = true; err.textContent = "Searching the Pons launch records...";
  try {
    await clock();
    let found = null, step = 4_000_000;
    for (let hi = chain.head; hi > 0 && !found;) {
      const lo = Math.max(0, hi - step + 1);
      let logs;
      try { logs = await rpc("eth_getLogs", [{ fromBlock: hex(lo), toBlock: hex(hi), address: FACTORY, topics: [T_LAUNCH, pad(t)] }]); }
      catch (x) { if (step > 50000) { step = Math.floor(step / 4); continue; } throw x; }
      if (logs.length) found = parseLaunch(logs[0]);
      hi = lo - 1;
    }
    if (!found) { err.textContent = "That address was not launched through Pons."; return; }
    await Promise.all([names([found.token, ...(found.pair !== ZERO ? [found.pair] : [])]), checkInboxes([found.dev])]);
    err.textContent = "";
    const c = card(found); c.classList.add("found");
    if (!reduced) c.classList.add("enter");
    document.querySelectorAll(".lcard.found").forEach(x => x.remove());
    $("#cards").prepend(c);
    c.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  } catch (x) { err.textContent = x.message; }
  btn.disabled = false;
};
