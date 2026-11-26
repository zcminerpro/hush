// Motion for HUSH: decrypt-in headings, pointer-reactive tint, view transitions, the scroll story.
import * as H from "./hush-core.js";

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789+/";
const glyph = () => GLYPHS[Math.random() * GLYPHS.length | 0];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// Run a DOM update as a view transition where the browser supports it.
export function vt(update) {
  if (reduced || !document.startViewTransition) return update();
  document.startViewTransition(update);
}

// Text decrypts from random base64 glyphs into the real words.
export function scramble(node, text = node.textContent, dur = 900) {
  if (reduced || !text) { node.textContent = text; return; }
  const host = node.closest("[data-decrypt]") || node;
  if (!node.hasAttribute("aria-label") && node === host) node.setAttribute("aria-label", text);
  const h = host.offsetHeight; if (h) host.style.minHeight = h + "px";
  const at = [...text].map((c, i) => /\s/.test(c) ? 0 : (i / text.length) * dur * .65 + Math.random() * dur * .35);
  const t0 = performance.now(); let last = 0;
  node.classList.add("scrambling");
  (function frame(now) {
    const t = now - t0;
    if (now - last > 45 || t >= dur) {
      last = now;
      node.textContent = [...text].map((c, i) => t >= at[i] ? c : glyph()).join("");
    }
    if (t < dur) requestAnimationFrame(frame);
    else { node.textContent = text; node.classList.remove("scrambling"); host.style.minHeight = ""; }
  })(t0);
}

function decryptHeadings() {
  const els = [...document.querySelectorAll("[data-decrypt]")].filter(e => !e.children.length);
  if (reduced) return;
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); scramble(e.target, e.target.dataset.text, 1000); }
  }, { threshold: .4 });
  for (const e of els) {
    e.dataset.text = e.textContent; e.setAttribute("aria-label", e.dataset.text);
    // pre-scramble headings that start below the fold so they do not flash plain text first
    if (e.getBoundingClientRect().top > innerHeight) e.textContent = [...e.dataset.text].map(c => /\s/.test(c) ? c : glyph()).join("");
    io.observe(e);
  }
}

function pointerTint() {
  if (reduced || !matchMedia("(pointer: fine)").matches) return;
  const root = document.documentElement; let x = 0, y = 0, queued = false;
  addEventListener("pointermove", e => {
    x = e.clientX / innerWidth * 2 - 1; y = e.clientY / innerHeight * 2 - 1;
    if (queued) return; queued = true;
    requestAnimationFrame(() => { root.style.setProperty("--mx", x.toFixed(3)); root.style.setProperty("--my", y.toFixed(3)); queued = false; });
  }, { passive: true });
}

function headerHeight() {
  const top = document.querySelector(".top"); if (!top) return;
  const set = () => document.documentElement.style.setProperty("--head", top.offsetHeight + "px");
  set(); addEventListener("resize", set);
}

// ---------- the scroll story on the home page ----------
async function journey() {
  const sec = document.getElementById("journey"); if (!sec) return;
  const $ = s => sec.querySelector(s);
  const scene = $("#scene"), stage = $(".jstage"), text = $(".jtext"), stick = $(".stick");
  const pack = $(".pack"), letter = $(".letter"), body = $("#lbody"), flap = $(".eflap"), wax = $(".wax"), relay = $(".relaybox");
  const envParts = [$(".eback"), $(".pocket"), $(".pline"), flap];
  const steps = [...sec.querySelectorAll(".jsteps li")];
  const keys = await H.keysFromSeed(H.newSeed());
  const tag = H.hex((await H.sha256(H.utf8("feed\nledger"))).subarray(0, 3));
  let plain = "", cipher = "", bytes = 0;

  async function reseal() {
    const draft = (document.getElementById("draft")?.value || "").trim() || "the meeting moved to 14:00, bring the keys";
    const p = draft.slice(0, 160) + "\n\nfrom @you\nsigned with your key";
    const env = await H.seal(keys.x, "ledger", { from: "you", to: "ledger", ts: Date.now(), id: "demo", body: p, sig: "" }, Date.now() + 864e5);
    let c = env.ct; while (c.length < p.length) c += env.ct;
    plain = p; cipher = c.slice(0, p.length).replace(/\n/g, "/"); bytes = H.envBytes(env).length;
    $("#jRow").textContent = `to ${tag}, ${bytes} B, now`;
    $("#jLast").textContent = `The relay stores ${bytes} bytes for @ledger and deletes them once they are read.`;
    lastK = -1; draw();
  }

  function fit() {
    const narrow = matchMedia("(max-width: 900px)").matches;
    const availW = stage.clientWidth || 560;
    const availH = narrow ? stick.clientHeight - text.offsetHeight - 24 : stick.clientHeight - 40;
    const s = clamp(Math.min(availW / 560, availH / 420), .3, 1.15);
    scene.style.transform = `translate(-50%, -50%) scale(${s})`;
    stage.style.height = Math.round(420 * s) + "px";
  }

  let lastK = -1, lastStep = -1;
  function progress() {
    if (reduced) return .76;
    const r = sec.getBoundingClientRect(), run = sec.offsetHeight - stick.offsetHeight;
    return run > 0 ? clamp(-r.top / run) : 0;
  }
  function draw() {
    const p = progress();
    // 1. letter text turns into ciphertext, left to right; plain text and the recipient line stay
    const k = Math.round(seg(p, .1, .36) * plain.length);
    if (k !== lastK) {
      lastK = k;
      const done = document.createElement("span"); done.className = "c"; done.textContent = cipher.slice(0, k);
      const edge = k > 0 && k < plain.length ? [...plain.slice(k, k + 3)].map(c => /\s/.test(c) ? c : glyph()).join("") : "";
      const e = document.createElement("span"); e.className = "c"; e.textContent = edge;
      body.replaceChildren(done, e, plain.slice(k + edge.length));
    }
    // 2. envelope rises behind, letter slides in and folds
    const e = ease(seg(p, .3, .44)), d = ease(seg(p, .42, .6));
    for (const el of envParts) { el.style.opacity = e; }
    const rise = (1 - e) * 90;
    $(".eback").style.transform = $(".pocket").style.transform = $(".pline").style.transform = `translateY(${rise}px)`;
    letter.style.top = 12 + d * 192 + "px";
    letter.style.transform = `scale(${1 - d * .08}, ${1 - d * .3})`;
    // 3. flap closes, then the wax seal
    const f = ease(seg(p, .6, .7)), ang = 180 * (1 - f);
    flap.style.transform = `translateY(${rise}px) rotateX(${ang}deg)`;
    flap.style.zIndex = ang > 90 ? 1 : 4;
    const w = seg(p, .7, .76);
    wax.style.opacity = w;
    wax.style.transform = `scale(${2.2 - 1.2 * ease(w)}) rotate(${-34 + 22 * ease(w)}deg)`;
    // 4. off to the relay
    relay.style.opacity = reduced ? 0 : seg(p, .74, .82);
    const g = ease(seg(p, .8, .95));
    pack.style.transform = `translate(${g * 175}px, ${g * -252}px) scale(${1 - g * .8})`;
    pack.style.opacity = 1 - seg(p, .93, .99);
    relay.style.boxShadow = p > .97 ? "inset 0 0 0 2px var(--tint)" : "";
    const step = p < .1 ? 0 : p < .42 ? 1 : p < .76 ? 2 : 3;
    if (step !== lastStep) { lastStep = step; steps.forEach((li, i) => li.classList.toggle("on", reduced || i === step)); }
  }

  let queued = false;
  const onScroll = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
  fit(); await reseal();
  addEventListener("resize", () => { fit(); draw(); });
  if (!reduced) addEventListener("scroll", onScroll, { passive: true });
  let t = 0; document.getElementById("draft")?.addEventListener("input", () => { clearTimeout(t); t = setTimeout(reseal, 250); });
}

headerHeight();
decryptHeadings();
pointerTint();
journey();
