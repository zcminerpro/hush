import { CONFIG } from "./config.js";
export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
};
export function toast(text, ms = 2600) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = el("div", { class: "toast", role: "status" }, text); document.body.append(t); setTimeout(() => t.remove(), ms);
}
export const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? `${Math.floor(s)} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
export const api = async (p, body) => {
  const r = await fetch("/api/" + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({ error: "The relay is not reachable." }));
  if (!r.ok) throw new Error(j.error || "Relay answered " + r.status);
  return j;
};

// Token button and links that depend on settings
export function wireChrome() {
  const t = $(".top .token");
  if (t) {
    if (CONFIG.TOKEN_CA) { t.textContent = CONFIG.TICKER + " " + CONFIG.TOKEN_CA.slice(0, 6) + "..." + CONFIG.TOKEN_CA.slice(-4); t.href = "/#token"; }
    else { t.textContent = CONFIG.TICKER + " soon"; t.href = "/#token"; }
  }
  document.querySelectorAll("[data-x]").forEach(a => { if (CONFIG.X_URL) { a.href = CONFIG.X_URL; a.target = "_blank"; a.rel = "noopener"; } else a.remove(); });
  document.querySelectorAll("[data-ca]").forEach(renderCA);
  document.querySelectorAll("[data-gh]").forEach(a => { if (CONFIG.GITHUB_URL) a.href = CONFIG.GITHUB_URL; else a.remove(); });
}

// Contract address box: a reserved slot before launch, address + copy + buy after.
export function renderCA(box) {
  const ca = CONFIG.TOKEN_CA;
  box.classList.toggle("live", !!ca);
  if (!ca) {
    box.replaceChildren(el("span", { class: "lab" }, "CA"), el("span", { class: "val" }, "Contract address appears here at launch"));
    return;
  }
  const copy = el("button", { class: "cbtn", type: "button", onclick: () => navigator.clipboard.writeText(ca).then(() => toast("Contract address copied"), () => toast(ca, 8000)) }, "Copy");
  box.replaceChildren(
    el("span", { class: "lab" }, "CA"),
    el("span", { class: "val", title: ca }, ca),
    copy,
    el("a", { class: "cbtn buy", href: CONFIG.PONS_URL.replace(/\/$/, "") + "/launchpad/" + ca, target: "_blank", rel: "noopener" }, "Buy on Pons"));
}
