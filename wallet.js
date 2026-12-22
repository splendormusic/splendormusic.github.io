/* Grant Music: WebAuth sign-in, what you own, collecting in-app, offline songs and downloads (v0.18.0).
   Collecting = the same on-chain flow Vibrr uses: you send the song's exact on-chain price to Vibrr's split contract with the memo
   "mint,<template>" (or "album,<bundle>" for a whole album), plus ",via:<a>+<b>" for curators and ",ref:splendor" for a sale
   made here. In that one transaction it pays the artist's split, any curators and the market fee, and mints a fresh copy to you.
   You approve the exact transfer in WebAuth; Grant Music never holds money or keys. */
"use strict";
const SDK_URL = "https://cdn.jsdelivr.net/npm/@proton/web-sdk@5.1.0/lib/proton-web-sdk.bundle.js";
const RPCS = ["https://proton.greymass.com", "https://rpc.api.mainnet.metalx.com"];
const APP_ACCOUNT = "splendor";            // shown in WebAuth as the requesting app (his KYC-verified @name); a dedicated @splendormusic account later
const AUDIO_CACHE = "pp-offline-v1";
const WALLET = { link: null, session: null };
const MINTS = new Map(), DL = new Set(), UNNUMBERED = 1e12;  // template -> your best mint number; songs downloading right now

/* ---------- WebAuth ---------- */
function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.ProtonWebSDK) return res();
    const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load WebAuth. Check your connection.")); document.head.append(s);
  });
}
async function waConnect(restore) {
  await loadScript(SDK_URL);
  const r = await window.ProtonWebSDK({
    linkOptions: { endpoints: RPCS, restoreSession: !!restore },
    transportOptions: { requestAccount: APP_ACCOUNT },
    selectorOptions: { appName: "Grant Music", appLogo: new URL("icons/icon-192.png", location.href).href }
  });
  WALLET.link = r?.link || null; WALLET.session = r?.session || null;
  if (WALLET.session) {
    const acc = String(WALLET.session.auth.actor);
    store.set("me", acc); store.set("wa", true); renderMe(); await loadOwned(true);
  }
  return WALLET.session;
}
async function waLogout() {
  try { if (WALLET.link && WALLET.session) await WALLET.link.removeSession(APP_ACCOUNT, WALLET.session.auth); } catch {}
  WALLET.link = WALLET.session = null; store.set("wa", false); renderMe();
}
const verified = () => !!WALLET.session && String(WALLET.session.auth.actor) === me();

const mintTag = id => { const m = MINTS.get(id); return m > 0 && m < UNNUMBERED ? ` #${m}` : ""; };
/* ---------- what you own (read from the chain; remembered for offline) ---------- */
async function loadOwned(rerender) {
  const acc = me(); const before = [...OWN].sort().join();
  OWN.clear(); MINTS.clear();
  if (!acc) { if (rerender) route(true); return; }
  store.get("owned:" + acc, []).forEach(x => { OWN.add(String(x.id)); MINTS.set(String(x.id), +x.mint); });
  try {
    const best = new Map();
    for (let page = 1; page <= 10; page++) {
      const d = await getJSON(`${API}/assets?owner=${enc(acc)}&schema_name=${SCHEMA}&limit=100&page=${page}`);
      d.forEach(a => { const id = String(a.template?.template_id), m = +a.template_mint || UNNUMBERED; if (!best.has(id) || m < best.get(id)) best.set(id, m); });   // a copy minted minutes ago has no number yet
      if (d.length < 100) break;
    }
    OWN.clear(); MINTS.clear(); best.forEach((m, id) => { OWN.add(id); MINTS.set(id, m); });
    store.set("owned:" + acc, [...best.entries()].map(([id, mint]) => ({ id, mint })));
  } catch {}
  if (rerender || [...OWN].sort().join() !== before) { if (!$(".modal-bg") && !document.activeElement?.matches("input,textarea,select")) route(true); }
  if (P.cur()) updateCollectBtn(P.cur());
  if (store.get("autoOffline", false) && OWN.size) saveAllOffline([...OWN], true);
}

/* ---------- collecting ----------
   Follows Vibrr's integration guide (Jim Tacy, 12 Dec 2026): curator share + album prices, live on vibrrsplit since 12 Dec.
   - The price comes from vibrrsplit's own "prices" table on chain and is sent exactly as written (never rounded or rebuilt).
   - A curator (someone's ?via= link) is added only when Vibrr says curation is live, the artist set a share, the curator
     isn't the buyer, and Vibrr's check says both are verified (KYC). Any doubt = the plain memo, which always works.
   - A whole album is one transfer for Vibrr's album price. Nothing is cached for longer than a page view.
   - Since 16 Dec (Vibrr's second guide): up to five curators share the artist's curator share in equal parts, and our partner tag
     goes on the memo once the contract has it registered to our payout account (see DEAL in app.js). Flags are re-read every 2 minutes.
   - If WebAuth times out, no instant retry: we check the chain for the payment first, so nobody pays twice. */
const VIBRR = "https://api.vibrr.ai";
const CUR = { live: false, tags: false, multi: false, max: 1, at: 0, loading: null };
function curation() {                     // Vibrr's switches; a missing field counts as off
  if (CUR.at && Date.now() - CUR.at < 120000) return Promise.resolve(CUR);
  if (CUR.loading) return CUR.loading;
  CUR.loading = vget("/nft/music/curation/status").catch(() => null).then(j => {
    CUR.live = j?.live === true; CUR.tags = j?.partner_tags_live === true; CUR.multi = j?.multi_curator_live === true;
    CUR.max = CUR.multi && Number.isInteger(j?.max_curators) && j.max_curators > 0 ? Math.min(j.max_curators, 5) : 1;
    CUR.at = j ? Date.now() : 0; CUR.loading = null; return CUR;
  });
  return CUR.loading;
}
// a curator link is any Grant Music address with ?via=<account> (or up to five, with commas); it's remembered for this tab only, newest link wins
const memoName = x => isAcct(x) && !/^\.|\.$/.test(x);
const viaList = v => [...new Set(String(v || "").toLowerCase().split(/[,+ ]+/).filter(memoName))].slice(0, 5);
(() => { const v = viaList(new URLSearchParams(location.search).get("via")); if (v.length) ss.set("via", v.join(",")); })();
const viaAccts = () => viaList(ss.get("via", ""));
async function vget(path) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(VIBRR + path, { credentials: "omit", signal: ctl.signal }); if (!r.ok) throw new Error("Vibrr said " + r.status); return await r.json(); }
  finally { clearTimeout(timer); }
}
const songShare = tid => vget(`/nft/music/curator-share/${enc(tid)}`).then(j => +j?.curator_bps || 0).catch(() => 0);
const albumBundle = col => vget(`/nft/music/albums/${enc(col)}/price`).then(j => j?.bundle || null).catch(() => null);
async function pickCurators(buyer, bps) {   // only the ones Vibrr says can be paid, in the order they were named
  await curation();
  if (!CUR.live || !isAcct(buyer) || !(bps > 0)) return [];
  const list = viaAccts().filter(c => c !== buyer);
  const ok = await Promise.all(list.map(c => vget(`/nft/music/curator-eligibility?curator=${enc(c)}&buyer=${enc(buyer)}`).then(j => j?.eligible === true).catch(() => false)));
  return list.filter((c, i) => ok[i]).slice(0, CUR.max);
}
const MEMO_OK = /^(mint|album),\d+(,via:[a-z1-5.]{1,12}(\+[a-z1-5.]{1,12}){0,4})?(,ref:[a-z1-5.]{1,12})?$/;
function buildMemo(base, curators) {
  const memo = base + (curators.length ? `,via:${curators.join("+")}` : "") + (CUR.tags && DEAL.registered && memoName(PARTNER.tag) ? `,ref:${PARTNER.tag}` : "");
  if (!MEMO_OK.test(memo)) throw new Error("This purchase couldn't be put together safely, so nothing was sent.");
  return memo;
}

/* exact prices from the chain: "2.000000 XUSDC" + the token's contract, exactly as vibrrsplit stores them */
function priceRow(x) {
  const price = String(x?.price || ""), m = price.match(/^(\d+(?:\.\d+)?) ([A-Z0-9]{1,7})$/), contract = String(x?.contract || x?.token_contract || "");
  return m && isAcct(contract) ? { price, contract, amt: +m[1], sym: m[2] } : null;
}
const priceRows = body => fetch(`${RPC}/v1/chain/get_table_rows`, { method: "POST", body: JSON.stringify({ json: true, code: SPLITTER, scope: SPLITTER, table: "prices", ...body }) })
  .then(r => { if (!r.ok) throw new Error("chain " + r.status); return r.json(); });
const PRICES = { rows: new Map(), ok: false, at: 0, loading: null };
function loadPrices(force) {
  if (!force && PRICES.ok && Date.now() - PRICES.at < 60000) return Promise.resolve(PRICES);
  if (PRICES.loading) return PRICES.loading;
  PRICES.loading = (async () => {
    try {
      const rows = new Map(); let lb = "";
      for (let i = 0; i < 20; i++) {
        const j = await priceRows({ lower_bound: lb, limit: 500 });
        (j.rows || []).forEach(x => { const p = priceRow(x); if (p) rows.set(String(x.template_id), p); });
        if (!j.more || !j.next_key) break; lb = String(j.next_key);
      }
      PRICES.rows = rows; PRICES.ok = true; PRICES.at = Date.now();
    } catch {}
    PRICES.loading = null; return PRICES;
  })();
  return PRICES.loading;
}
async function freshPrice(tid) {       // read again right before a purchase
  const j = await priceRows({ lower_bound: String(tid), upper_bound: String(tid), limit: 1 }).catch(() => { throw new Error("Couldn't read the price from the chain. Try again in a moment."); });
  const x = j.rows?.[0]; return x && String(x.template_id) === String(tid) ? priceRow(x) : null;
}

function collectInfo(t, again) {
  if (OWN.has(t.id) && !again) return { ok: false, owned: true, why: "You own this" };
  if (CHAIN.paused) return { ok: false, why: "Vibrr's split contract is paused right now" };
  if (!CHAIN.splits.has(t.id)) return { ok: false, why: "Not registered with Vibrr's split contract yet" };
  if (!PRICES.ok) return { ok: false, why: "Checking the price…" };
  const p = PRICES.rows.get(t.id); if (!p) return { ok: false, why: "Not for sale on Vibrr's contract yet" };
  if (!(t.minters || []).includes(SPLITTER)) return { ok: false, why: "The split contract can't mint this collection" };
  if (t.max > 0 && t.issued >= t.max) return { ok: false, why: "Sold out" };
  return { ok: true, p, qty: p.price, label: money(p.amt, p.sym) };
}
function updateCollectBtn(t) {
  const b = $("#p-collect"); if (!b || !t) return;
  if (t.pending) { b.hidden = true; return; }        // a song waiting for approval: listen only
  const ci = collectInfo(t);
  b.hidden = !(ci.ok || ci.owned);
  b.dataset.collect = ci.ok ? t.id : "";
  b.className = "btn sm" + (ci.owned ? " ghost owned" : "");
  b.textContent = ci.owned ? `✓ Yours${mintTag(t.id)}` : `Collect · ${ci.label}`;
}
function freeNote(t) {            // how many of the free plays are left, under the Collect button
  if (typeof freeLeft !== "function") return ""; const left = freeLeft(t), lim = playLimit(t), more = moreIfSignedIn(t);
  if (left === Infinity) return "";
  if (!signedIn()) return `<span class="muted small free-left">${left ? "1 free listen without an account" : "Free listen used"}${more ? ` · <a href="#" data-signin>sign in free for ${plural(more, "more play")}</a>` : ""}</span>`;
  return `<span class="muted small free-left">${left ? `${left} of ${lim} free plays left` : "Your free plays are used: collect it to keep listening"}</span>`;
}
function renderOwnActions(t) {
  const el = $("#own-actions"); if (!el) return;
  const ci = collectInfo(t), more = ci.owned && collectInfo(t, true);
  el.innerHTML = ci.owned
    ? `<span class="pill ok">✓ You own ${mintTag(t.id).trim() || "this"}</span><button class="btn ghost" data-offline="${esc(t.id)}">${OFF.has(t.id) ? "✓ Saved offline" : "⤓ Save offline"}</button><button class="btn ghost" data-dl="${esc(t.id)}">Download file</button>${more.ok ? `<button class="btn ghost" data-collect="${esc(t.id)}" data-again="1">Collect another copy · ${esc(more.label)}</button>` : ""}`
    : (ci.ok ? `<button class="btn" data-collect="${esc(t.id)}">Collect · ${esc(ci.label)}</button>`
    : `<a class="btn ghost" href="${vibrrUrl(t)}" target="_blank" rel="noopener" title="${esc(ci.why)}">Collect on Vibrr ↗</a>`) + freeNote(t);
}
// prices are read once per page: refresh the buttons when they land, and again on each new page
function refreshBuy() {
  if (P.cur()) updateCollectBtn(P.cur());
  const pm = location.hash.match(/^#\/passport\/(\d+)/), t = pm && byId.get(pm[1]);
  if (t) renderOwnActions(t);
  if (/^#\/release\//.test(location.hash) && RELNOW) renderAlbumOffer(RELNOW);
}
loadPrices().then(refreshBuy);
addEventListener("hashchange", () => { if (Date.now() - PRICES.at > 60000) loadPrices(true).then(refreshBuy); });

/* the curator line + split shown before you approve (the curators' share comes out of the artist's part only) */
function legsWithCurators(legs, curators, bps) {
  if (!curators.length || !(bps > 0)) return legs;
  const pct = bps / 100, out = legs.map(l => ({ ...l, roles: [...l.roles] }));
  const art = out.find(l => l.roles.includes("Artist")) || out[0];
  if (art) art.pct = Math.max(0, art.pct - pct);
  const at = out.findIndex(l => l.name); // before the fee lines
  out.splice(at < 0 ? out.length : at, 0, ...curators.map(c => ({ who: c, pct: pct / curators.length, roles: ["Curator"] })));
  return out;
}
// who gets what from one sale. Standard: fee + curators come out of the artist's part. Full split: they come off first, then everyone shares the rest
function saleLegs(ps, curators = [], bps = 0) {
  if (ps.src !== "chain") return legsWithCurators(withFee(ps.legs), curators, bps);
  if (!ps.full) return legsWithCurators(withFee(ps.legs), curators, bps);
  const fee = feeLegs(), cut = curators.length && bps > 0 ? bps / 100 : 0, rest = Math.max(0, 100 - cut - fee.reduce((n, l) => n + l.pct, 0));
  return [...ps.legs.map(l => ({ ...l, pct: l.pct * rest / 100 })), ...(cut ? curators.map(c => ({ who: c, pct: cut / curators.length, roles: ["Curator"] })) : []), ...fee];
}
const viaNote = (bps, curators, checked, full) => {
  const from = full ? "before everyone's shares" : "from the artist's part";
  const v = viaAccts(); if (!v.length || !(bps > 0) || !CUR.live) return "";
  const pc = num(bps / 100), one = v.length === 1, out = v.filter(x => !curators.includes(x));
  if (checked && curators.length) return `<div class="note ok-note" style="margin:0">You came through <b>${esc(atNames(curators))}</b>'s link: they ${curators.length > 1 ? "share" : "get"} <b>${esc(pc)}%</b>${curators.length > 1 ? " equally" : ""}, ${from}.${out.length ? ` ${esc(atNames(out))} can't be credited on this one.` : ""}</div>`;
  if (checked) return `<div class="muted small">You came here through ${esc(atNames(v))}'s link, but they can't be credited on this one (a curator can't be the buyer, and both of you need XPR's identity check). It's a normal collect: nothing changes for you.</div>`;
  return `<div class="muted small">You came here through ${esc(atNames(v))}'s link. Once you sign in we check you're ${one ? "both" : "all"} verified, and if so they ${one ? "get" : "share"} ${esc(pc)}% of the price, ${from}.</div>`;
};
// an album's split: every song's own split, weighted by that song's part of the album price
function albumLegs(b, curators = [], bps = 0) {
  const sh = (b?.shares || []).map(x => parseFloat(x) || 0), tot = sh.reduce((n, x) => n + x, 0), m = new Map();
  if (!(tot > 0) || sh.length !== b.template_ids.length) return null;
  for (let i = 0; i < sh.length; i++) {
    const t = byId.get(String(b.template_ids[i])); if (!t) return null;
    const ps = payShares(t); if (ps.src !== "chain") return null;
    saleLegs(ps, curators, bps).forEach(l => { const k = l.who + "|" + (l.name || (l.roles[0] === "Curator" ? "curator" : "")), x = m.get(k) || { ...l, pct: 0, roles: [] };
      x.pct += l.pct * sh[i] / tot; l.roles.forEach(r => { if (!x.roles.includes(r)) x.roles.push(r); }); m.set(k, x); });
  }
  return [...m.values()].sort((x, y) => (x.name ? 2 : x.roles[0] === "Curator" ? 1 : 0) - (y.name ? 2 : y.roles[0] === "Curator" ? 1 : 0));
}

/* one payment, start to finish: sign in -> show exactly what will be signed -> approve -> a clear result.
   job = { key, plan(buyer) -> { contract, to, qty, memo, label, html }, done(trx) } */
const PEND_MS = 30 * 60 * 1000;
function payFlow(m, job) {
  const go = $("#c-go", m), st = $("#c-status", m), box = $("#c-plan", m);
  let plan = null, planFor = "", mode = "signin";
  const set = (txt, off = false) => { go.textContent = txt; go.disabled = off; };
  const say = (msg, cls = "err") => { st.className = cls; st.innerHTML = msg; };
  const err = e => esc(String(e?.message || e || "Something went wrong").slice(0, 240));
  async function makePlan() {
    set("Checking the price…", true); say("");
    const buyer = String(WALLET.session.auth.actor);
    plan = await job.plan(buyer); planFor = buyer; box.innerHTML = plan.html;
    mode = "pay"; set(`Approve ${plan.label} in WebAuth`);
  }
  async function check() {                 // did an earlier attempt that never answered reach the chain?
    const pend = ss.get(job.key, null); if (!pend) { mode = "plan"; return makePlan(); }
    set("Checking the chain…", true);
    const f = await findTransfer(pend);
    if (f.trx) { ss.set(job.key, null); job.done(f.trx); return; }
    if (f.checked) { ss.set(job.key, null); plan = null; mode = "plan"; say(`No payment from @${esc(pend.from)} has reached the chain, so nothing was taken. You can try again.`, "muted small"); set("Try again"); return; }
    mode = "check"; say("Couldn't reach the chain to check. Wait a minute, then check again."); set("Check the chain again");
  }
  async function pay() {
    const s = WALLET.session, buyer = String(s.auth.actor);
    if (!plan || planFor !== buyer) return makePlan();
    const pend = ss.get(job.key, null);
    if (pend && Date.now() - pend.since < PEND_MS) return check();
    ss.set(job.key, { from: buyer, to: plan.to, contract: plan.contract, qty: plan.qty, memo: plan.memo, since: Date.now() });
    set("Approve in WebAuth…", true); say("");
    try {
      const r = await s.transact({ transaction: { actions: [{ account: plan.contract, name: "transfer",
        data: { from: buyer, to: plan.to, quantity: plan.qty, memo: plan.memo }, authorization: [s.auth] }] } }, { broadcast: true });
      ss.set(job.key, null);
      job.done(r?.processed?.id || r?.transaction_id || r?.payload?.tx || "");
    } catch (e) {
      const o = walletOutcome(e);
      if (o.kind === "cancel") { ss.set(job.key, null); say("You cancelled in WebAuth. Nothing was sent."); set(`Approve ${plan.label} in WebAuth`); return; }
      if (o.kind === "refused") { ss.set(job.key, null); plan = null; mode = "plan"; say(`The contract said no: <b>${esc(o.msg)}</b>. Nothing was charged.`); set("Check again"); return; }
      mode = "check"; say(`We couldn't confirm the payment (${esc(o.msg)}). Don't pay again yet: check your WebAuth wallet, then let us check the chain.`); set("Check the chain");
    }
  }
  go.onclick = async () => {
    try {
      if (mode === "signin" || !verified()) { set("Opening WebAuth…", true); await waConnect(false); if (!verified()) throw new Error("Sign-in was cancelled."); mode = "plan"; }
      if (mode === "check") return await check();
      if (mode === "plan") return await makePlan();
      await pay();
    } catch (e) { say(err(e)); mode = !verified() ? "signin" : plan ? "pay" : "plan"; set(verified() ? "Try again" : "Sign in with WebAuth"); }
  };
  const pend = ss.get(job.key, null);
  if (pend && Date.now() - pend.since < PEND_MS) { mode = "check"; say("Your last attempt here never got an answer from the wallet. Let's check the chain before you pay again.", "muted small"); set("Check my last attempt"); }
  else {
    if (pend) ss.set(job.key, null);
    if (verified()) { mode = "plan"; makePlan().catch(e => { say(err(e)); set("Try again"); }); } else set("Sign in with WebAuth to collect");
  }
}
function walletOutcome(e) {
  const s = String(e?.message || e?.error?.what || e || "");
  if (/cancel|reject|denied|declined|closed by user|user closed/i.test(s)) return { kind: "cancel", msg: s };
  const m = s.match(/assertion failure with message:\s*([^\n"]+)/i);
  if (m) return { kind: "refused", msg: m[1].trim().slice(0, 200) };
  if (/overdrawn balance|insufficient|no balance object|expired transaction|tx_cpu_usage|tx_net_usage|ram_usage|missing authority|unsatisfied_authorization/i.test(s)) return { kind: "refused", msg: s.slice(0, 200) };
  return { kind: "unknown", msg: (s || "no answer from the wallet").slice(0, 160) };
}
// look for the exact transfer on chain (same sender, receiver, amount and memo, after the attempt started)
async function findTransfer(p) {
  if (!p || !isAcct(p.from)) return { checked: false };
  const after = new Date((p.since || Date.now()) - 120000).toISOString();
  for (const h of HYPERION) {
    try {
      const r = await fetch(`${h}/v2/history/get_actions?account=${enc(p.from)}&filter=${enc(p.contract)}:transfer&after=${enc(after)}&limit=50&sort=desc`);
      if (!r.ok) continue;
      const hit = ((await r.json()).actions || []).find(a => { const d = a.act?.data || {};
        return d.from === p.from && d.to === p.to && String(d.memo) === p.memo && (String(d.quantity) === p.qty || (`${d.amount} ${d.symbol}` === p.qty)); });
      return { checked: true, trx: hit?.trx_id || "" };
    } catch {}
  }
  return { checked: false };
}

const UNSURE = `<div class="muted small">We couldn't check how this song's shares are paid right now, so these numbers may be out. The price you pay is right.</div>`;
async function collect(id, again) {
  const t = byId.get(String(id)); if (!t) return;
  const ci = collectInfo(t, again); if (!ci.ok) { toast(ci.why); return; }
  const ps = payShares(t), [bps0] = await Promise.all([viaAccts().length ? songShare(t.id) : 0, curation(), loadDeal()]);
  const planHtml = (label, qty, legs, price, sym, memo, note) => `
      <div class="psong"><img src="${esc(ipfs(t.img))}" alt=""><div class="m"><b>${esc(t.title)}</b><span class="muted small">A fresh copy is minted straight to your account</span></div><b>${esc(label)}<small class="muted" style="display:block;font-weight:500;font-size:11px">${esc(qty)}</small></b></div>
      ${note}
      <div class="sub-h" style="margin:4px 0 0">Where your ${esc(label)} goes</div>${legRows(legs, price, sym)}${sharesUnsure(payShares(t)) ? UNSURE : ""}
      <div class="muted small">You'll approve the exact transfer in WebAuth: ${esc(qty)} to <span class="mono">${SPLITTER}</span> with memo <span class="mono">${esc(memo)}</span>. Grant Music never holds your money.</div>`;
  const m = modal(`<div class="m-head"><div><h3>Collect “${esc(t.title)}”</h3><div class="muted small">${esc(t.artist)} · ${esc(edition(t))}</div></div><button class="x" data-mclose>&times;</button></div>
    <div class="m-body"><div id="c-plan">${planHtml(ci.label, ci.qty, saleLegs(ps), ci.p.amt, ci.p.sym, buildMemo(`mint,${t.id}`, []), viaNote(bps0, [], false, ps.full))}</div><div id="c-status" class="err"></div></div>
    <div class="m-foot"><button class="btn ghost" data-mclose>Cancel</button><button class="btn" id="c-go">Sign in with WebAuth to collect</button></div>`);
  payFlow(m, {
    key: "pend:mint," + t.id,
    async plan(buyer) {
      const p = await freshPrice(t.id); if (!p) throw new Error("This song isn't for sale on Vibrr's contract right now.");
      const [bps] = await Promise.all([viaAccts().length ? songShare(t.id) : 0, curation(), loadDeal(true), loadPayModes()]), curators = await pickCurators(buyer, bps), now = payShares(t);
      const memo = buildMemo(`mint,${t.id}`, curators), label = money(p.amt, p.sym);
      return { contract: p.contract, to: SPLITTER, qty: p.price, memo, label, html: planHtml(label, p.price, saleLegs(now, curators, bps), p.amt, p.sym, memo, viaNote(bps, curators, true, now.full)) };
    },
    done(trx) {
      t.issued++;
      $(".modal", m).innerHTML = `<div class="m-head"><div><h3>It's yours ✓</h3><div class="muted small">“${esc(t.title)}” is now in your account. The artist was paid in the same transaction.</div></div><button class="x" data-mclose>&times;</button></div>
        <div class="m-body"><p style="margin:0">Keep it on this ${platform() === "desktop" ? "computer" : "phone"} so it plays anywhere, even with no signal. You can download the file any time, on any device you sign in on.</p>${trx ? `<a class="pill" target="_blank" rel="noopener" href="${EXPLORER}/transaction/${enc(trx)}">Transaction ${esc(String(trx).slice(0, 10))}… ↗</a>` : ""}</div>
        <div class="m-foot"><button class="btn ghost" data-mclose>Later</button><button class="btn" id="c-keep">⤓ Keep it on this ${platform() === "desktop" ? "computer" : "phone"}</button></div>`;
      $("#c-keep", m).onclick = () => { OWN.add(t.id); closeModal(); toggleOffline(t.id).then(() => { if (!isStandalone() && platform() !== "desktop") getApp("Your music is saved. Add the app to your home screen so it's one tap away and your phone never clears it."); }); };
      MODAL_DIRTY = true; setTimeout(() => loadOwned(true), 2500);
    }
  });
}

/* ---------- a whole album or EP in one signature (the artist sets the album price on Vibrr) ---------- */
let RELNOW = null;
const ALBUM = new Map();          // collection -> { bundle, songs, oneByOne } for this page view
function bundleOk(b) {
  return b && b.pay_to === SPLITTER && /^album,\d+$/.test(String(b.memo || "")) && priceRow({ price: b.price, contract: b.token_contract })
    && Array.isArray(b.template_ids) && b.template_ids.length >= 2;
}
async function renderAlbumOffer(r) {
  RELNOW = r;
  const el = $("#rel-album"); if (!el || !r.collection) return;
  await curation(); if (!CUR.live) return;
  const [b] = await Promise.all([albumBundle(r.collection), loadPrices()]);
  if (RELNOW !== r || !$("#rel-album")) return;
  if (!bundleOk(b)) { el.innerHTML = ""; ALBUM.delete(r.collection); return; }
  const bp = priceRow({ price: b.price, contract: b.token_contract }), ids = b.template_ids.map(String);
  const songs = ids.map(id => byId.get(id)).filter(Boolean);
  if (!songs.some(s => r.tracks.includes(s))) { el.innerHTML = ""; return; }
  const rows = ids.map(id => PRICES.rows.get(id)), same = rows.every(x => x && x.sym === bp.sym && x.contract === bp.contract);
  const oneByOne = same ? rows.reduce((n, x) => n + x.amt, 0) : 0;
  ALBUM.set(r.collection, { b, bp, ids, songs, oneByOne });
  el.innerHTML = `<button class="btn" data-album="${esc(r.collection)}">Collect the ${ids.length <= 7 ? "EP" : "album"} · ${esc(money(bp.amt, bp.sym))}</button>${oneByOne > bp.amt ? `<span class="muted small album-save"><s>${esc(money(oneByOne, bp.sym))}</s> one by one · save ${esc(money(oneByOne - bp.amt, bp.sym))}</span>` : ""}`;
}
// the album or EP price for a release, ready for a data-album button anywhere (the free-plays prompt uses it)
async function albumOfferFor(r) {
  if (!r || !r.collection) return null;
  await curation(); if (!CUR.live) return null;
  const [b] = await Promise.all([albumBundle(r.collection), loadPrices()]); if (!bundleOk(b)) return null;
  const bp = priceRow({ price: b.price, contract: b.token_contract }), ids = b.template_ids.map(String), songs = ids.map(id => byId.get(id)).filter(Boolean);
  if (!songs.some(x => r.tracks.includes(x))) return null;
  const rows = ids.map(id => PRICES.rows.get(id)), same = rows.every(x => x && x.sym === bp.sym && x.contract === bp.contract);
  ALBUM.set(r.collection, { b, bp, ids, songs, oneByOne: same ? rows.reduce((n, x) => n + x.amt, 0) : 0 });
  return { kind: ids.length <= 7 ? "EP" : "album", label: money(bp.amt, bp.sym) };
}
async function albumCollect(col) {
  const a = ALBUM.get(col), r = RELNOW && RELNOW.collection === col ? RELNOW : RELEASES.find(x => x.collection === col); if (!a || !r) return;
  const kind = a.ids.length <= 7 ? "EP" : "album", owned = a.ids.filter(id => OWN.has(id)).length;
  const planHtml = (bp, oneByOne, memo, note, curators = [], bps = 0) => { const legs = albumLegs(a.b, curators, bps); return `
      <div class="psong"><img src="${esc(ipfs(r.img))}" alt=""><div class="m"><b>${esc(r.title)}</b><span class="muted small">${plural(a.ids.length, "song")}: one fresh copy of each, minted to your account in track order</span></div><b>${esc(money(bp.amt, bp.sym))}<small class="muted" style="display:block;font-weight:500;font-size:11px">${esc(bp.price)}</small></b></div>
      ${oneByOne > bp.amt ? `<div class="muted small">One by one these songs cost ${esc(money(oneByOne, bp.sym))}: the ${kind} saves you ${esc(money(oneByOne - bp.amt, bp.sym))}.</div>` : ""}
      ${owned ? `<div class="muted small">You already own ${owned} of these. The ${kind} still mints a fresh copy of every song.</div>` : ""}
      ${note}
      ${legs ? `<div class="sub-h" style="margin:4px 0 0">Where your ${esc(money(bp.amt, bp.sym))} goes</div>${legRows(legs, bp.amt, bp.sym)}${a.songs.some(t => sharesUnsure(payShares(t))) ? UNSURE : ""}` : ""}
      <div class="muted small">Each song's part of the price follows that song's own split on its Music Passport, so co-writers are paid per song. You'll approve one transfer in WebAuth: ${esc(bp.price)} to <span class="mono">${esc(a.b.pay_to)}</span> with memo <span class="mono">${esc(memo)}</span>. Grant Music never holds your money.</div>`; };
  const bps0 = viaAccts().length ? +a.b.curator_bps || 0 : 0;
  await Promise.all([curation(), loadDeal()]);
  const m = modal(`<div class="m-head"><div><h3>Collect the ${kind}</h3><div class="muted small">${esc(r.title)} · ${esc(r.artist)}</div></div><button class="x" data-mclose>&times;</button></div>
    <div class="m-body"><div id="c-plan">${planHtml(a.bp, a.oneByOne, buildMemo(a.b.memo, []), viaNote(bps0, [], false, a.songs.some(t => payShares(t).full)))}</div><div id="c-status" class="err"></div></div>
    <div class="m-foot"><button class="btn ghost" data-mclose>Cancel</button><button class="btn" id="c-go">Sign in with WebAuth to collect</button></div>`);
  payFlow(m, {
    key: "pend:album," + col,
    async plan(buyer) {
      await Promise.all([curation(), loadDeal(true), loadPayModes()]); if (!CUR.live) throw new Error("Album collecting is switched off on Vibrr right now. You can still collect songs one by one.");
      const b = await albumBundle(col); if (!bundleOk(b)) throw new Error("This album doesn't have an album price on Vibrr right now.");
      const bp = priceRow({ price: b.price, contract: b.token_contract }), bps = +b.curator_bps || 0;
      const curators = await pickCurators(buyer, bps), memo = buildMemo(b.memo, curators);
      a.b = b; a.bp = bp;
      return { contract: bp.contract, to: b.pay_to, qty: b.price, memo, label: money(bp.amt, bp.sym), n: b.template_ids.length, html: planHtml(bp, a.oneByOne, memo, viaNote(bps, curators, true, a.songs.some(t => payShares(t).full)), curators, bps) };
    },
    done(trx) {
      a.songs.forEach(s => s.issued++);
      $(".modal", m).innerHTML = `<div class="m-head"><div><h3>The ${kind} is yours ✓</h3><div class="muted small">All ${a.ids.length} songs from “${esc(r.title)}” are now in your account. Every song's split was paid in the same transaction.</div></div><button class="x" data-mclose>&times;</button></div>
        <div class="m-body"><p style="margin:0">They'll show in your Library in a few seconds. Turn on “Keep my music on this device” there to have them all play with no signal.</p>${trx ? `<a class="pill" target="_blank" rel="noopener" href="${EXPLORER}/transaction/${enc(trx)}">Transaction ${esc(String(trx).slice(0, 10))}… ↗</a>` : ""}</div>
        <div class="m-foot"><button class="btn ghost" data-mclose>Done</button><a class="btn" href="#/library">Go to my Library</a></div>`;
      MODAL_DIRTY = true; setTimeout(() => loadOwned(true), 2500);
    }
  });
}

/* ---------- offline songs + downloads (only for music you own) ---------- */
const offKey = id => new URL(`offline/audio/${id}`, location.href).href;
const offArt = id => new URL(`offline/art/${id}`, location.href).href;
async function offlineInit() {
  try { const c = await caches.open(AUDIO_CACHE); (await c.keys()).forEach(r => { const m = new URL(r.url).pathname.match(/\/offline\/audio\/(\d+)$/); if (m) OFF.add(m[1]); }); } catch {}
}
// offline copies use Vibrr's listening copy when there is one (a few MB instead of a big WAV); downloads always get the master
async function fetchAudio(t, master = false) {
  let last; const tried = new Set();
  for (const cid of master || !t.listen ? [t.audio] : [t.listen, t.audio])
    for (let g = 0; g < GATEWAYS.length; g++) {
      const u = ipfs(cid, g); if (!u || tried.has(u)) continue; tried.add(u);
      try { const r = await fetch(u); if (r.ok) { const b = await r.blob(); b.isListen = cid === t.listen && cid !== t.audio; return b; } last = new Error("gateway said " + r.status); } catch (e) { last = e; }
    }
  throw last || new Error("file not found");
}
function refreshOff() {
  $$("[data-offline]").forEach(b => {
    const id = b.dataset.offline, busy = DL.has(id), on = OFF.has(id);
    b.classList.toggle("on", on); b.classList.toggle("busy", busy);
    if (b.classList.contains("btn")) b.textContent = busy ? "Saving…" : on ? "✓ Saved offline" : "⤓ Save offline";
    b.title = busy ? "Saving for offline…" : on ? "Saved offline (click to remove)" : "Save offline";
  });
  $$("[data-offall]").forEach(b => { const ids = b.dataset.offall.split(","); b.textContent = BATCH && ids.some(i => DL.has(i)) ? `Saving ${BATCH}…` : offAllLabel(ids, +b.dataset.of); });
  const n = $("#off-count"); if (n) n.textContent = OFF.size;
}
async function toggleOffline(id) {
  const t = byId.get(String(id)); if (!t || DL.has(t.id)) return;
  if (!OWN.has(t.id)) { toast("Collect this song to keep it offline"); return; }
  const c = await caches.open(AUDIO_CACHE);
  if (OFF.has(t.id)) { await c.delete(offKey(t.id)); await c.delete(offArt(t.id)); OFF.delete(t.id); refreshOff(); toast(`Removed “${t.title}” from this device`); return; }
  DL.add(t.id); refreshOff(); toast(BATCH ? `Saving ${BATCH}: “${t.title}”…` : `Saving “${t.title}” to this device…`);
  try {
    const blob = await fetchAudio(t);
    const type = /^audio\//.test(blob.type) ? blob.type : blob.isListen ? "audio/mp4" : "audio/wav";   // gateways sometimes say octet-stream
    await c.put(offKey(t.id), new Response(blob, { headers: { "Content-Type": type } }));
    try { for (let g = 0; g < GATEWAYS.length; g++) { const r = await fetch(ipfs(t.img, g)); if (r.ok) { await c.put(offArt(t.id), r); break; } } } catch {}
    OFF.add(t.id); navigator.storage?.persist?.().catch(() => {});
    if (!BATCH) toast(`“${t.title}” is saved in Grant Music on this device (${(blob.size / 1e6).toFixed(0)} MB${blob.isListen ? ", the lighter listening copy" : ", the full-quality file"}). It plays with no connection.`, { label: "Open", fn: () => { location.hash = "#/offline"; } });
  } catch (e) { toast(`Couldn't save “${t.title}”: ${e.message}`); }
  DL.delete(t.id); refreshOff();
}
async function saveAllOffline(ids, quiet) {
  if (BATCH) { if (!quiet) toast("Still saving your last lot. Try again when it's done."); return; }
  const todo = ids.filter(id => !OFF.has(id) && !DL.has(id)); if (!todo.length) { if (!quiet) toast("Already on this device ✓ To remove a song, tap its ✓ in your offline music"); return; }
  for (let i = 0; i < todo.length; i++) { if (OFF.has(todo[i])) continue; BATCH = `${i + 1} of ${todo.length}`; await toggleOffline(todo[i]); }
  BATCH = ""; refreshOff(); const ok = todo.filter(id => OFF.has(id)).length;
  toast(ok === todo.length ? `Done: ${plural(ok, "song")} saved in Grant Music on this device. Find them in Library, On this device.` : `Saved ${ok} of ${todo.length}. The rest didn't save: check your signal and space, then try again`, { label: "Open", fn: () => { location.hash = "#/offline"; } }); meter();
}
let BATCH = "";
async function meter() {
  const el = $("#store-meter"); if (!el) return;
  try {
    const e = await navigator.storage.estimate(), used = e.usage || 0, free = Math.max(0, (e.quota || 0) - used);
    const gb = n => n > 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.round(n / 1e6) + " MB";
    el.textContent = `On this device: ${plural(OFF.size, "song")} · using ${gb(used)} · ${gb(free)} free for more`;
  } catch { el.textContent = `On this device: ${plural(OFF.size, "song")}`; }
}
async function offlineUrl(id) {
  if (!OFF.has(String(id))) return null;
  try { const r = await (await caches.open(AUDIO_CACHE)).match(offKey(id), { ignoreVary: true }); return r ? URL.createObjectURL(await r.blob()) : null; } catch { return null; }
}
async function downloadFile(id) {
  const t = byId.get(String(id)); if (!t) return;
  if (!OWN.has(t.id)) { toast("Collect this song to download it"); return; }
  toast(`Preparing “${t.title}”…`);
  try {
    // the offline copy may be the smaller listening copy: only reuse it when it IS the master format
    const r = await (await caches.open(AUDIO_CACHE)).match(offKey(t.id));
    const cached = r ? await r.blob() : null;
    const blob = cached && /wav|wave|flac|aiff|mpeg|mp3/.test(cached.type) ? cached : await fetchAudio(t, true);
    const ext = /mpeg|mp3/.test(blob.type) ? "mp3" : /flac/.test(blob.type) ? "flac" : /aiff/.test(blob.type) ? "aiff" : /mp4|m4a|aac/.test(blob.type) ? "m4a" : "wav";
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `${t.artist} - ${t.title}.${ext}`.replace(/[\/\\:*?"<>|]+/g, " ");
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) { toast(`Couldn't download: ${e.message}`); }
}

/* ---------- Library: your collection + what's on this device ---------- */
function libraryExtras() {
  const owned = [...OWN].map(id => byId.get(id)).filter(Boolean); LISTS.owned = owned;
  const offline = [...OFF].map(id => byId.get(id)).filter(Boolean); LISTS.offline = offline;
  return `<div class="row-head"><h2>Your collection</h2>${owned.length ? `<span class="actions" style="margin:0"><button class="btn ghost sm" id="own-play">&#9654; Play</button><a class="btn ghost sm" href="#/offline">On this device · <span id="off-count">${OFF.size}</span></a></span>` : ""}</div>
    ${owned.length ? `<label class="keep-switch"><input type="checkbox" id="own-keep"${store.get("autoOffline", false) ? " checked" : ""}><span class="sw-ui"></span><span><b>Keep my music on this device</b><small id="store-meter">Songs you own download here so they play with no signal.</small></span></label>` : ""}
    ${!me() ? `<p class="muted">Sign in with WebAuth to see the music you own.</p>` : owned.length ? `${listHead()}<div class="tracks" data-list="owned">${owned.map((t, i) => trackRow(t, i, { thumb: 1, artist: 1, release: 1 })).join("")}</div>`
      : `<p class="muted">${esc(me())} doesn't hold any music NFTs yet. Collect one from any Passport.</p>`}`;
}
function bindLibraryExtras() {
  if ($("#own-play")) $("#own-play").onclick = () => playQueue(LISTS.owned);
  if ($("#own-keep")) $("#own-keep").onchange = e => { store.set("autoOffline", e.target.checked); if (e.target.checked) saveAllOffline(LISTS.owned.map(t => t.id)); else toast("New music won't download automatically. Songs already saved stay on this device."); };
  meter();
}
VIEWS.offline = () => {
  const list = [...OFF].map(id => byId.get(id)).filter(Boolean); LISTS.offline = list;
  view().innerHTML = `<section class="plhead"><div class="mosaic xl liked" style="background:linear-gradient(135deg,#0f766e,#5eead4)">⤓</div>
    <div class="plmeta"><div class="eyebrow">On this device</div><h1>Offline</h1><div class="muted small">${plural(list.length, "song")} you own, saved inside Grant Music on this device. They play with no connection. Saving offline keeps the lighter listening copy where the artist has one; to keep the full-quality file on your computer, use Download on the song's Passport.</div>
    ${list.length ? `<div class="actions"><button class="btn big" id="off-play">&#9654; Play</button><button class="btn ghost" id="off-shuf">&#8644; Shuffle</button></div>` : ""}</div></section>
    ${list.length ? `${listHead()}<div class="tracks" data-list="offline">${list.map((t, i) => trackRow(t, i, { thumb: 1, artist: 1, release: 1 })).join("")}</div>`
      : `<div class="empty-state"><b>Nothing saved yet</b>Tap ⤓ on any song you own to keep it on this device.</div>`}`;
  if (list.length) { $("#off-play").onclick = () => playQueue(list); $("#off-shuf").onclick = () => playQueue(shuffled(list)); }
};

/* ---------- boot ---------- */
offlineInit().then(refreshOff);
document.addEventListener("click", e => {
  const c = e.target.closest("[data-collect]"); if (c && c.dataset.collect) { e.preventDefault(); collect(c.dataset.collect, !!c.dataset.again); return; }
  const al = e.target.closest("[data-album]"); if (al) { e.preventDefault(); albumCollect(al.dataset.album); return; }
  const oa = e.target.closest("[data-offall]"); if (oa) { e.preventDefault(); saveAllOffline(oa.dataset.offall.split(",")); return; }
  const o = e.target.closest("[data-offline]"); if (o) { e.preventDefault(); toggleOffline(o.dataset.offline); return; }
  const d = e.target.closest("[data-dl]"); if (d) { e.preventDefault(); downloadFile(d.dataset.dl); }
});
