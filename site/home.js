import * as H from "./hush-core.js";
import { CONFIG } from "./config.js";
import { $, el, ago, api, wireChrome, toast } from "./ui.js";
wireChrome();

// Live envelope: real encryption to a throwaway key that only exists in this tab.
const env = $("#env"), draft = $("#draft");
const demo = await H.keysFromSeed(H.newSeed());
let timer = 0, n = 0;
async function reseal() {
  const text = draft.value.trim(), my = ++n;
  if (!text) { env.classList.remove("sealed"); $("#ct").textContent = "Write something below. It is encrypted in this page as you type."; $("#size").textContent = "Nothing sealed yet."; return; }
  const e = await H.seal(demo.x, "ledger", { from: "you", to: "ledger", ts: Date.now(), id: "demo", body: text, sig: "" }, Date.now() + 864e5);
  if (my !== n) return;
  $("#ct").textContent = e.ct;
  if (!env.classList.contains("sealed")) { env.classList.add("sealed"); env.classList.remove("bump"); void env.offsetWidth; env.classList.add("bump"); }
  $("#size").textContent = `Sealed: ${H.envBytes(e).length} bytes, opens with one key.`;
}
draft.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(reseal, 90); });
reseal();

// Relay ledger
const words = { sealed: "Sealed", opened: "Opened and deleted", registered: "New inbox", expired: "Expired unread" };
let lastT = 0;
async function poll() {
  try {
    const f = await api("feed");
    $("#live").textContent = "Relay online"; $("#live").classList.add("on");
    const body = $("#feed"); body.textContent = "";
    for (const e of f.events.slice(0, 40)) body.append(el("tr", { class: e.t > lastT && lastT ? "new" : "" },
      el("td", { class: "k" }, words[e.kind] || e.kind), el("td", { class: "h" }, "to " + e.to), el("td", { class: "n" }, e.bytes ? e.bytes + " B" : ""), el("td", { class: "n" }, ago(e.t))));
    lastT = f.events[0]?.t || lastT;
    $("#feedEmpty").hidden = f.events.length > 0;
    if (f.events.length >= 3) {
      const items = f.events.slice(0, 12).map(e => el("span", {}, el("b", {}, words[e.kind] || e.kind), `to ${e.to}${e.bytes ? ", " + e.bytes + " B" : ""}, ${ago(e.t)}`));
      $("#ticker").replaceChildren(...items, ...items.map(n => n.cloneNode(true)));
    }
    const t = f.totals || {};
    $("#totals").replaceChildren(...[["sealed", "envelopes sealed"], ["opened", "opened and deleted"], ["registered", "inboxes"]].map(([k, l]) => el("div", {}, el("b", {}, String(t[k] || 0)), el("span", {}, l))));
  } catch { $("#live").textContent = "Relay offline"; $("#live").classList.remove("on"); }
}
poll(); setInterval(() => document.visibilityState === "visible" && poll(), 5000);

if (CONFIG.TOKEN_CA) {
  $("#tokenText").textContent = `${CONFIG.TICKER} is live on Pons, on Robinhood Chain. Using HUSH does not require holding it. Tap the address to copy it.`;
  const b = $("#ca"); b.hidden = false; b.textContent = CONFIG.TOKEN_CA;
  b.onclick = () => navigator.clipboard.writeText(CONFIG.TOKEN_CA).then(() => toast("Address copied"));
}
