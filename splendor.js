/* Splendor Music: curation that runs itself, on chain (v0.13.0, 12 Dec 2026, his design).
   AI-generated music is not welcome on Splendor. Music here is recorded by people; if AI assisted (an AI drummer or bass
   player, like a drum machine or a bass loop would), the artist says how in their own words, and that gets reviewed.
   1. The artist releases on Vibrr, signs in here and SIGNS A DECLARATION from their own wallet: how it was made (recorded
      and made completely by people, or recorded by people assisted with AI + how), and that it's their own work. Each line
      is a 0.0001 XPR transfer to the curation account with the declaration as its memo: public, dated, permanent.
   2. Lachlan listens (Review page, only for the curation account), writes the badge note listeners see for AI-assisted
      music, and signs "Splendor approved" back to the artist. Declined and taken-down work the same way.
   3. Every song then shows its badge, and its ISRC is checked against the public record (Deezer), so anyone can see the
      match with Spotify, Apple Music and the rest.
   Memos (v2, readable in the WebAuth window):
     Splendor declaration | <collection> | all songs | human-made | <promise>
     Splendor declaration | <collection> | songs 130256 130260 | AI-assisted | <promise>
     Splendor AI use | <collection> | <how they used AI, in their words>
     Splendor approved | <collection> | Welcome to Splendor Music | badge: <note listeners see>
     Splendor declined | <collection> | <reason>          Splendor removed | <collection> | <reason>
   (v1 declarations, with "AI help: ..." after the made field, still read.)
   Only declarations FROM the collection's author count, and only decisions FROM the curation account. */
"use strict";
const CURATOR = "splendor";                   // the curation account (moving to its own account: see memory)
const DECL_SELF_TO = "lachlangrant";          // while @splendor curates, it can't send to itself: its own declarations go here
const SPL_SINCE = "2026-12-12T00:00:00.000Z"; // nothing before this exists
const FEE = [{ contract: "eosio.token", sym: "XPR", qty: "0.0001 XPR", amount: "0.0001", unit: 0.0001 },
             { contract: "xtokens", sym: "XUSDC", qty: "0.000001 XUSDC", amount: "0.000001", unit: 0.000001 }];
const PROMISE = "Recorded by people. My own work, or I hold the rights. All true.";
const SPL = { ok: false, rows: [], decl: new Map(), dec: new Map(), pool: [], ready: Promise.resolve() };
const cleanText = (s, max) => { s = String(s || "").replace(/[|\r\n\t]+/g, " / ").replace(/\s+/g, " ").trim(); while (new TextEncoder().encode(s).length > max) s = s.slice(0, -1); return s; };

/* ---------- reading the record ---------- */
async function fetchT(url, ms = 7000) {
  const c = new AbortController(), tm = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { signal: c.signal }); } finally { clearTimeout(tm); }
}
function splRow(a) {
  const d = a?.act?.data || {}, memo = String(d.memo || "");
  if (!/^splendor (declaration|ai use|approved|declined|removed) \|/i.test(memo)) return null;
  const ts = String(a["@timestamp"] || ""), time = Date.parse(/z$/i.test(ts) ? ts : ts + "Z") || 0;
  return { from: String(d.from || ""), to: String(d.to || ""), memo: memo.slice(0, 256), time, trx: String(a.trx_id || ""), seq: +a.global_sequence || time };
}
async function loadCuration() {
  const q = f => `account=${CURATOR}&filter=${f.contract}:transfer&@transfer.amount=${f.amount}&@transfer.symbol=${f.sym}&after=${SPL_SINCE}&sort=asc&limit=500`;
  for (const h of ["https://proton.eosusa.io", ...HYPERION.filter(x => x !== "https://proton.eosusa.io")]) {
    try {
      const rows = [];
      for (const f of FEE) {
        try {
          for (let skip = 0; skip < 5000; skip += 500) {
            const r = await fetchT(`${h}/v2/history/get_actions?${q(f)}&skip=${skip}`);
            if (!r.ok) throw new Error(r.status);
            const j = await r.json();
            if (!j || !("total" in j) || !Array.isArray(j.actions || [])) throw new Error("bad answer");   // an empty error page isn't "no submissions"
            const a = j.actions || []; a.forEach(x => { const row = splRow(x); if (row) rows.push(row); });
            if (a.length < 500) break;
          }
        } catch (e) { if (f.sym === "XPR") throw e; }      // XPR is the main record; the XUSDC fallback is a bonus
      }
      SPL.ok = true; applyRows(rows); store.set("spl.rows", SPL.rows.slice(-2000)); return;
    } catch {}
  }
  applyRows(store.get("spl.rows", []));            // offline / history servers down: the last record we read
}
function applyRows(rows) {
  const seen = new Set();
  const k = r => (r.trx || r.seq) + "|" + r.from + "|" + r.memo;
  SPL.rows = rows.filter(r => r && !seen.has(k(r)) && seen.add(k(r))).sort((a, b) => a.seq - b.seq);
  SPL.decl.clear(); SPL.dec.clear();
  const recFor = (col, r) => {
    const key = col + "|" + r.from;
    if (!SPL.decl.has(key)) SPL.decl.set(key, { col, from: r.from, all: null, songs: new Map(), words: "", first: r.time, last: r.time, trx: r.trx });
    const rec = SPL.decl.get(key); rec.last = r.time; rec.trx = r.trx; return rec;
  };
  for (const r of SPL.rows) {
    const p = r.memo.split("|").map(x => x.trim()), kind = p[0].toLowerCase().replace(/^splendor\s+/, ""), col = String(p[1] || "").toLowerCase();
    if (!isAcct(col)) continue;
    const toUs = r.to === CURATOR || (r.from === CURATOR && r.to === DECL_SELF_TO);
    if (kind === "declaration" && toUs) {
      const scope = String(p[2] || "").toLowerCase(), made = String(p[3] || "").toLowerCase();
      if (made !== "human-made" && made !== "ai-assisted") continue;
      const v1help = /^ai help:/i.test(p[4] || "") ? String(p[4]).replace(/^ai help:\s*/i, "").split(",").map(x => x.trim().toLowerCase()).filter(x => x && x !== "none" && x !== "artwork") : [];
      const e = { made: made === "ai-assisted" || v1help.length ? "assisted" : "human", time: r.time, trx: r.trx };
      const rec = recFor(col, r);
      if (scope === "all songs") { rec.all = e; rec.songs.clear(); rec.words = ""; }
      else if (/^songs [0-9 ]+$/.test(scope)) scope.slice(6).split(/\s+/).filter(Boolean).forEach(id => rec.songs.set(id, e));
    } else if (kind === "ai use" && toUs) {
      recFor(col, r).words = cleanText(p.slice(2).join(" / "), 240);
    } else if (r.from === CURATOR && ["approved", "declined", "removed"].includes(kind)) {
      const badge = p.slice(3).find(x => /^badge:/i.test(x));
      SPL.dec.set(col, { state: kind, note: String(p[2] || "").slice(0, 160), badge: badge ? cleanText(badge.replace(/^badge:\s*/i, ""), 120) : "", time: r.time, trx: r.trx, to: r.to });
    }
  }
}
const declOf = (col, author) => SPL.decl.get(col + "|" + author) || null;
function approvalOf(col, author) {
  const dec = SPL.dec.get(col), rec = declOf(col, author), manual = typeof SPLENDOR_APPROVED !== "undefined" && Object.prototype.hasOwnProperty.call(SPLENDOR_APPROVED.collections || {}, col);
  if (dec?.state === "removed") return { state: "removed", dec, rec };
  if (dec?.state === "approved") return { state: "approved", dec, rec };
  if (author === CURATOR && rec) return { state: "approved", self: true, rec };
  if (manual) return { state: "approved", manual: true, rec };
  if (dec?.state === "declined" && (!rec || rec.last <= dec.time)) return { state: "declined", dec, rec };
  if (rec) return { state: "submitted", rec, dec };
  return { state: "none" };
}
const isApproved = t => { const c = t.collection || {}; return approvalOf(c.collection_name, c.author).state === "approved"; };

/* ---------- labels: how each song was made ---------- */
function madeOf(t) {
  const rec = declOf(t.collection, t.author), e = rec && (rec.songs.get(String(t.id)) || rec.all);
  if (!e) return { code: "none", short: "Not declared", text: "Not declared yet" };
  const dec = SPL.dec.get(t.collection), badge = dec?.state === "approved" ? dec.badge : "";
  return e.made === "human"
    ? { code: "human", short: "Human-made", text: "Recorded and made completely by people.", time: e.time, trx: e.trx }
    : { code: "assisted", short: "AI-assisted", text: "Recorded by people, assisted with AI.", words: rec.words, badge, time: e.time, trx: e.trx };
}
function madeBadge(t) {
  const m = madeOf(t); if (m.code === "none") return "";
  const tip = m.code === "human" ? "Human-made: recorded and made completely by people" : `AI-assisted${m.badge ? ": " + m.badge : m.words ? ": " + m.words : ""}`;
  return `<span class="made-badge ${m.code}" title="${esc(tip)}">${m.code === "human" ? "HUMAN-MADE" : "AI-ASSISTED"}</span>`;
}
function releaseMadePill(r) {
  const ms = r.tracks.map(madeOf), codes = new Set(ms.map(m => m.code));
  if (codes.size === 1 && codes.has("none")) return "";
  const note = ms.find(m => m.badge)?.badge;
  const label = codes.has("human") && codes.has("assisted") ? "Human-made + AI-assisted" : codes.has("assisted") ? `AI-assisted${note ? ": " + note : ""}` : "Human-made";
  return `<span class="pill ${codes.has("assisted") ? "warn" : "ok"}" title="Declared by the artist, signed on chain">${esc(label)}</span>`;
}
const madePf = t => { const m = madeOf(t); return `<div class="pf"><div class="k">How it was made</div><div class="v">${m.code === "human" ? "✓ " : ""}${esc(m.short)}</div></div>`; };
function madePanel(t) {
  const m = madeOf(t), d = t.d || {}, isrc = String(d.isrc || "").trim();
  const links = [["Spotify", d.spotify], ["YouTube Music", d.youtube]].filter(x => /^https:\/\//.test(x[1] || ""));
  return `<div class="panel wide made-panel"><h2>How it was made</h2>
    ${m.code === "none" ? `<p class="muted" style="margin:0">${esc(t.artist)} hasn't declared how this song was made yet.</p>`
      : `<div class="made-big ${m.code}">${m.code === "human" ? "✓ Human-made" : `AI-assisted${m.badge ? `<span class="made-note">${esc(m.badge)}</span>` : ""}`}</div>
         <p style="margin:6px 0 0">${esc(m.text)}</p>
         ${m.words ? `<p class="made-words">“${esc(m.words)}”<span class="muted small">${esc(t.artist)}, on how AI was used</span></p>` : ""}
         <p class="muted small" style="margin:8px 0 0">Declared by the artist and signed from their own wallet on ${esc(date(m.time))}. ${m.trx ? `<a target="_blank" rel="noopener" style="color:var(--accent)" href="${EXPLORER}/transaction/${enc(m.trx)}">See the signed declaration ↗</a>` : ""}</p>`}
    ${isrc ? `<div class="match" id="isrc-match" data-isrc="${esc(isrc)}"><span class="muted small">Checking the public record for ISRC ${esc(isrc)}…</span></div>` : ""}
    ${links.length ? `<div style="margin-top:10px">${links.map(([n, u]) => `<a class="pill" target="_blank" rel="noopener" href="${esc(u)}">${n} ↗</a>`).join("")}</div>` : ""}
  </div>`;
}

/* ---------- the match: ISRC against the public record ----------
   Deezer's public API has no CORS, only JSONP, so the lookup runs inside a SANDBOXED frame (its own blank origin: it can't
   touch this page, your sign-in or your storage) and posts back only the facts we read. Cached for a week. */
function isrcRecord(isrc) {
  isrc = String(isrc || "").trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(isrc)) return Promise.resolve(null);
  const ck = "isrc:" + isrc, c = store.get(ck, null);
  if (c && Date.now() - c.at < 7 * 864e5) return Promise.resolve(c.r);
  return new Promise(res => {
    const f = document.createElement("iframe"), id = "m" + Math.random().toString(36).slice(2);
    f.setAttribute("sandbox", "allow-scripts"); f.style.display = "none"; f.title = "ISRC check";
    let tm;
    const done = (v, keep) => { removeEventListener("message", on); clearTimeout(tm); f.remove(); if (keep) store.set(ck, { at: Date.now(), r: v }); res(v); };
    const on = e => {
      if (e.source !== f.contentWindow || !e.data || e.data.id !== id) return;
      const d = e.data.d;
      if (d && d.error) return done(null, +d.error.code === 800);       // 800 = no such ISRC (keep); quota/other errors: try again next time
      if (!d || !d.title) return done(null, false);
      const link = /^https:\/\/www\.deezer\.com\//.test(String(d.link || "")) ? String(d.link) : "";
      done({ title: String(d.title).slice(0, 200), artist: String(d.artist?.name || "").slice(0, 120), album: String(d.album?.title || "").slice(0, 200),
             names: (Array.isArray(d.contributors) ? d.contributors : []).map(x => String(x?.name || "").slice(0, 120)).slice(0, 12),
             released: String(d.release_date || "").slice(0, 10), link }, true);
    };
    addEventListener("message", on); tm = setTimeout(() => done(null, false), 9000);
    f.srcdoc = `<script>function cb(d){parent.postMessage({id:${JSON.stringify(id)},d:d},"*")}<\/script><script src="https://api.deezer.com/track/isrc:${isrc}?output=jsonp&callback=cb" onerror="cb(null)"><\/script>`;
    document.body.append(f);
  });
}
const normName = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
function matchOf(t, rec) {
  if (!rec) return { state: "none" };
  const a = normName(t.title), b = normName(rec.title), names = [rec.artist, ...rec.names].map(normName).filter(Boolean), me_ = normName(t.artist);
  const title = a === b || (a && b && (a.startsWith(b) || b.startsWith(a)));
  const artist = names.some(n => n === me_ || (me_ && (n.includes(me_) || me_.includes(n))));
  return { state: title && artist ? "match" : "differs", title, artist, rec };
}
function matchHtml(t, m, isrc) {
  if (m.state === "none") return `<span class="muted small">No public streaming record found for ISRC ${esc(isrc)} yet.</span>`;
  const r = m.rec, src = r.link ? `<a target="_blank" rel="noopener" style="color:var(--accent)" href="${esc(r.link)}">Deezer ↗</a>` : "Deezer";
  if (m.state === "match") return `<span class="match-ok">✓ Matches the public record</span> <span class="muted small">ISRC ${esc(isrc)} is “${esc(r.title)}” by ${esc(r.artist)}${r.album ? `, from ${esc(r.album)}` : ""}${r.released ? ` (${esc(relDate(r.released))})` : ""} · ${src}</span>`;
  return `<span class="match-warn">⚠ Doesn't match the public record</span> <span class="muted small">ISRC ${esc(isrc)} is registered as “${esc(r.title)}” by ${esc(r.artist)} · ${src}</span>`;
}
async function fillMatch(t, el = $("#isrc-match")) {
  if (!el) return; const isrc = el.dataset.isrc || String(t.d?.isrc || "").trim(); if (!isrc) return;
  const m = matchOf(t, await isrcRecord(isrc));
  if (el.isConnected) el.innerHTML = matchHtml(t, m, isrc);
  return m;
}

/* ---------- signing (artist declarations + curator decisions) ---------- */
async function rpcBalance(code, acc, sym) {
  const c = new AbortController(), tm = setTimeout(() => c.abort(), 6000);
  try {
    const res = await fetch(`${RPC}/v1/chain/get_currency_balance`, { method: "POST", body: JSON.stringify({ code, account: acc, symbol: sym }), signal: c.signal });
    const j = await res.json(); return parseFloat(String((Array.isArray(j) && j[0]) || "0")) || 0;
  } finally { clearTimeout(tm); }
}
async function feeFor(acc, n) {
  for (const f of FEE) { try { if (await rpcBalance(f.contract, acc, f.sym) >= f.unit * n) return f; } catch {} }
  throw new Error(`Your account needs a tiny bit of XPR to sign this: ${n === 1 ? "0.0001 XPR" : `${(0.0001 * n).toFixed(4)} XPR`} (a fraction of a cent). Add a little XPR in WebAuth, then try again.`);
}
async function signMemos(to, memos) {
  const s = WALLET.session; if (!s || !verified()) throw new Error("Sign in with WebAuth first.");
  const from = String(s.auth.actor), f = await feeFor(from, memos.length);
  const actions = memos.map(memo => ({ account: f.contract, name: "transfer", data: { from, to, quantity: f.qty, memo }, authorization: [s.auth] }));
  const r = await s.transact({ transaction: { actions } }, { broadcast: true });
  const trx = r?.processed?.id || r?.transaction_id || r?.payload?.tx || "";
  // show it straight away (the history servers catch up within a minute)
  applyRows([...SPL.rows, ...memos.map((memo, i) => ({ from, to, memo, time: Date.now(), trx, seq: Number.MAX_SAFE_INTEGER - 1000 + i }))]);
  store.set("spl.rows", SPL.rows.slice(-2000));
  return trx;
}
const signErr = e => { const o = typeof walletOutcome === "function" ? walletOutcome(e) : { kind: "unknown", msg: String(e?.message || e) };
  return o.kind === "cancel" ? "You cancelled in WebAuth. Nothing was signed." : esc(String(o.msg || e?.message || e || "Something went wrong").slice(0, 240)); };
const bytes = s => new TextEncoder().encode(s).length;
function declMemos(col, ids, aiIds, words) {
  const p = (scope, made) => `Splendor declaration | ${col} | ${scope} | ${made} | ${PROMISE}`;
  if (!aiIds.length) return [p("all songs", "human-made")];
  const out = aiIds.length === ids.length ? [p("all songs", "AI-assisted")] : [p("all songs", "human-made")];
  if (aiIds.length < ids.length) {
    let chunk = [];
    for (const id of aiIds) {
      const next = [...chunk, id];
      if (bytes(p("songs " + next.join(" "), "AI-assisted")) > 256 && chunk.length) { out.push(p("songs " + chunk.join(" "), "AI-assisted")); chunk = [id]; }
      else chunk = next;
    }
    if (chunk.length) out.push(p("songs " + chunk.join(" "), "AI-assisted"));
  }
  const head = `Splendor AI use | ${col} | `;
  out.push(head + cleanText(words, 256 - bytes(head)));
  return out;
}

/* ---------- the artist's side: Submit your music ---------- */
// songs from the whole verified pool (approved or not), so artists and the curator can hear what's waiting
function poolReleases(filter) {
  const by = new Map();
  for (const t of SPL.pool) {
    const c = t.collection || {}, d = t.immutable_data || {}; if (!d.audio || !filter(c)) continue;
    const col = c.collection_name, id = String(t.template_id), known = byId.get(id), sn = splitName(d);
    const tr = known || { id, collection: col, key: col + "~" + sn.rel.trim().toLowerCase(), title: sn.title, release: sn.rel.trim(),
      artist: String(d.artist || "").trim() || c.name || col, d, img: d.img || d.image, audio: d.audio,
      listen: d.listen || VR.byId.get(id)?.listen || "", schema: t.schema?.schema_name || SCHEMA, max: +t.max_supply, issued: +t.issued_supply,
      created: +t.created_at_time, author: c.author, pending: true };
    if (!by.has(col)) by.set(col, { col, author: c.author, name: c.name || col, tracks: [], img: tr.img, artist: tr.artist });
    by.get(col).tracks.push(tr);
  }
  const tn = t => { const n = parseInt(String(t.d.track ?? "").replace(/[^0-9]/g, ""), 10); return n > 0 ? n : 1e9; };
  for (const g of by.values()) {
    g.tracks.sort((x, y) => tn(x) - tn(y) || x.created - y.created);
    g.titles = [...new Set(g.tracks.map(t => t.release))];
    g.created = Math.max(...g.tracks.map(t => t.created));
  }
  return [...by.values()].sort((a, b) => b.created - a.created);
}
const STATE_PILL = {
  approved: `<span class="pill ok">✓ Live on Splendor</span>`, submitted: `<span class="pill hot">Waiting for a listen</span>`,
  declined: `<span class="pill warn">Not approved</span>`, removed: `<span class="pill warn">Taken down</span>`, none: `<span class="pill">Not submitted</span>`
};
function groupMade(g) {
  const codes = g.tracks.map(t => madeOf(t).code);
  if (codes.every(c => c === "none")) return "";
  const h = codes.filter(c => c === "human").length, a = codes.filter(c => c === "assisted").length;
  return `<span class="muted small">${[h ? `${h} human-made` : "", a ? `${a} AI-assisted` : ""].filter(Boolean).join(" · ")}</span>`;
}
function submitPage() {
  const m = me(), v = verified();
  const intro = `<section class="manifesto" style="padding:34px 36px"><div class="eyebrow">For artists</div><h1 style="font-size:40px">Submit your music</h1>
    <p>Music on Splendor is recorded by people. If AI assisted, you say how, in your own words, and every song shows it. AI-generated music isn't welcome here.</p>
    <p class="muted" style="margin-top:8px">You sign your declaration from your own wallet, so it's on the record for good. It costs 0.0001 XPR a line, a fraction of a cent.</p>
    <div class="steps three" style="margin-top:18px">
      <div class="step"><span class="k">1</span><b>Release on Vibrr</b><p>Mint it on <a href="https://vibrr.ai" target="_blank" rel="noopener" style="color:var(--accent)">Vibrr</a> with your credits and ISRC codes.</p></div>
      <div class="step"><span class="k">2</span><b>Sign your declaration</b><p>Recorded completely by people, or by people assisted with AI, and that it's your own work.</p></div>
      <div class="step"><span class="k">3</span><b>I listen</b><p>Every release is heard. When it's approved, its badge is set, a “Splendor approved” note lands in your wallet and it goes live.</p></div>
    </div></section>`;
  if (!m || !v) {
    view().innerHTML = intro + `<div class="empty-state"><b>Sign in with the account you release on</b>Your declaration is signed from that account, so we know it's really you.<div class="actions" style="justify-content:center"><button class="btn" id="sb-sign">Sign in with WebAuth</button></div></div>`;
    $("#sb-sign").onclick = accountMenu; return;
  }
  const mine = poolReleases(c => c.author === m);
  const kycd = KYC.ok.has(m);
  view().innerHTML = intro + `<div class="row-head"><h2>Your releases</h2><span class="muted small">on Vibrr as @${esc(m)}</span></div>
    ${mine.length ? `<div class="sub-list">${mine.map(g => { const a = approvalOf(g.col, g.author);
      return `<div class="panel sub-card" data-col="${esc(g.col)}">
        <img src="${esc(ipfs(g.img))}" alt="">
        <div class="sub-main"><b>${esc(g.titles.join(" · "))}</b><div class="muted small">${esc(g.artist)} · ${plural(g.tracks.length, "song")}</div>
          <div style="margin-top:8px">${STATE_PILL[a.state]} ${groupMade(g)}</div>
          ${a.state === "declined" ? `<div class="muted small" style="margin-top:6px">Note from Splendor: ${esc(a.dec.note || "no reason given")}. You can update your declaration and submit again.</div>` : ""}
          ${a.state === "removed" ? `<div class="muted small" style="margin-top:6px">Taken down: ${esc(a.dec.note || "no reason given")}.</div>` : ""}
          ${a.state === "approved" && a.self ? `<div class="muted small" style="margin-top:6px">Your own release as Splendor's curator: live as soon as it's declared.</div>` : ""}
        </div>
        <div class="sub-acts">${a.state === "removed" ? "" : `<button class="btn ${a.rec ? "ghost " : ""}sm" data-declare="${esc(g.col)}">${a.rec ? "Update declaration" : a.state === "approved" ? "Declare how it was made" : "Submit"}</button>`}
          <button class="btn ghost sm" data-hear="${esc(g.col)}">▶ Hear it</button></div>
      </div>`; }).join("")}</div>`
      : `<div class="empty-state"><b>No music found for @${esc(m)}</b>${kycd || !SPL.pool.length ? "Release it on Vibrr first, with this account as the collection's creator, then come back." : "Every artist on Splendor is ID-verified. Verify your identity in WebAuth, then come back."}</div>`}
    <p class="muted small" style="margin-top:18px">What you sign is public: anyone can check it on the XPR Network. A false declaration can get your music taken down.</p>`;
  const byCol = new Map(mine.map(g => [g.col, g]));
  $$("[data-hear]").forEach(b => b.onclick = () => playQueue(byCol.get(b.dataset.hear).tracks, 0, "Your release"));
  $$("[data-declare]").forEach(b => b.onclick = () => declareModal(byCol.get(b.dataset.declare)));
}
function declareModal(g) {
  const ids = g.tracks.map(t => t.id), prev = approvalOf(g.col, g.author).rec;
  const md = modal(`<div class="m-head"><div><h3>Declare how it was made</h3><div class="muted small">${esc(g.titles.join(" · "))} · ${plural(g.tracks.length, "song")}</div></div><button class="x" data-mclose>&times;</button></div>
    <div class="m-body decl">
      <div class="decl-box">
        <div class="decl-h">1 · How was it recorded?</div>
        <label class="opt-card"><input type="radio" name="dmade" value="human" checked><span><b>Recorded and made completely by people</b><small>Every part played, sung and produced by people.</small></span></label>
        <label class="opt-card"><input type="radio" name="dmade" value="assisted"><span><b>Recorded by people, assisted with AI</b><small>You played or sang it, and AI helped, the way a drum machine or a bass loop would.</small></span></label>
        <div id="d-ai" hidden class="d-ai">
          <label class="field">Tell us how you used AI in the recording of this release
            <textarea id="d-words" rows="3" maxlength="200" placeholder="e.g. AI drummer and AI bass player, but I played the guitar and sang the words."></textarea></label>
          <div class="d-count muted small"><span id="d-left">200</span> characters left · this is shown to listeners, in your words</div>
          <div class="d-songs"><span class="muted small" id="d-songs-sum">On all ${plural(ids.length, "song")}</span>${ids.length > 1 ? ` <button type="button" class="linkish" id="d-songs-btn">Only some songs?</button>` : ""}
            <div id="d-songs" hidden>${g.tracks.map(t => `<label class="m-row tight"><input type="checkbox" data-song="${esc(t.id)}" checked><span>${esc(t.title)}</span></label>`).join("")}</div></div>
        </div>
        <p class="decl-firm">AI-generated music isn't welcome on Splendor. If a prompt made the song, it doesn't belong here.</p>
      </div>
      <div class="decl-box">
        <div class="decl-h">2 · Your declarations</div>
        <label class="m-row"><input type="checkbox" id="d-own"><span>It's my own work, or I have the rights to release it.</span></label>
        <label class="m-row"><input type="checkbox" id="d-true"><span>Everything I've said here is true. I understand a false declaration can get my music taken down.</span></label>
      </div>
      <details class="decl-sign"><summary class="muted small">What you'll sign (public, on chain)</summary><pre class="memo" id="d-memo"></pre></details>
      <div id="d-status" class="err"></div>
    </div>
    <div class="m-foot"><button class="btn ghost" data-mclose>Cancel</button><button class="btn" id="d-go" disabled>Sign with WebAuth</button></div>`);
  const W = $("#d-words", md);
  if (prev) {                                    // updating: start from what they declared last time
    const anyAi = [prev.all, ...prev.songs.values()].some(e => e?.made === "assisted");
    if (anyAi) { $("input[value=assisted]", md).checked = true; W.value = prev.words || "";
      if (prev.all?.made !== "assisted") $$("[data-song]", md).forEach(c => c.checked = prev.songs.get(c.dataset.song)?.made === "assisted"); }
  }
  if ($("#d-songs-btn", md)) $("#d-songs-btn", md).onclick = () => { $("#d-songs", md).hidden = false; $("#d-songs-btn", md).hidden = true; };
  const plan = () => {
    const made = $("input[name=dmade]:checked", md).value, words = cleanText(W.value, 220);
    const aiIds = made === "assisted" ? $$("[data-song]", md).filter(i => i.checked).map(i => i.dataset.song) : [];
    return { made, words, aiIds, memos: declMemos(g.col, ids, aiIds, words) };
  };
  const refresh = () => {
    const p = plan(), ai = p.made === "assisted";
    $("#d-ai", md).hidden = !ai; $("#d-left", md).textContent = 200 - W.value.length;
    $("#d-songs-sum", md).textContent = p.aiIds.length === ids.length ? `On all ${plural(ids.length, "song")}` : `On ${p.aiIds.length} of ${ids.length} songs`;
    if (p.aiIds.length < ids.length) { $("#d-songs", md).hidden = false; if ($("#d-songs-btn", md)) $("#d-songs-btn", md).hidden = true; }
    $("#d-memo", md).textContent = p.memos.join("\n\n");
    const okAi = !ai || (p.words.length >= 8 && p.aiIds.length);
    $("#d-go", md).disabled = !(okAi && $("#d-own", md).checked && $("#d-true", md).checked);
    const cost = (0.0001 * p.memos.length).toFixed(4).replace(/0+$/, "");
    $("#d-go", md).textContent = `Sign with WebAuth · ${cost} XPR`;
    $("#d-status", md).textContent = ai && !okAi && W.value.length ? "Tell us a little more about how AI was used." : "";
  };
  md.addEventListener("change", refresh); W.addEventListener("input", refresh); refresh();
  $("#d-go", md).onclick = async () => {
    const b = $("#d-go", md), st = $("#d-status", md), p = plan();
    b.disabled = true; b.textContent = "Approve in WebAuth…"; st.textContent = "";
    try {
      const to = String(WALLET.session?.auth?.actor || "") === CURATOR ? DECL_SELF_TO : CURATOR;
      await signMemos(to, p.memos);
      MODAL_DIRTY = true; closeModal();
      const live = approvalOf(g.col, g.author).state === "approved";
      toast(live ? "Declared ✓ Your badges update now (refreshing…)" : "Submitted ✓ I'll listen, and you'll get a note in your wallet");
      if (live) setTimeout(() => location.reload(), 1600); else route(true);
    } catch (e) { st.innerHTML = signErr(e); refresh(); }
  };
}

/* ---------- the curator's side: Review (only for the curation account, signed in) ---------- */
const groupHasAi = g => g.tracks.some(t => madeOf(t).code === "assisted");
// an AI-assisted release approved without a badge note: ask once (inline, no browser dialog) before signing
const BADGE_ASKED = new Set();
function confirm_(col) {
  if (BADGE_ASKED.has(col)) return true;
  BADGE_ASKED.add(col); const e = $(`[data-err="${col}"]`); if (e) e.textContent = "No badge note yet: listeners will see just “AI-assisted” plus the artist's words. Tap Approve again to go ahead, or add a note.";
  return false;
}
function reviewPage() {
  if (me() !== CURATOR || !verified()) { view().innerHTML = `<div class="empty-state"><b>For Splendor's curator</b>Sign in as @${CURATOR} with WebAuth to review submissions.<div class="actions" style="justify-content:center"><button class="btn" id="rv-sign">Sign in with WebAuth</button></div></div>`; $("#rv-sign").onclick = accountMenu; return; }
  const all = poolReleases(() => true).map(g => ({ ...g, a: approvalOf(g.col, g.author) }));
  const waiting = all.filter(g => g.a.state === "submitted"), live = all.filter(g => g.a.state === "approved"), other = all.filter(g => g.a.state === "declined" || g.a.state === "removed");
  const card = (g, acts) => `<div class="panel rv-card" data-col="${esc(g.col)}">
      <div class="rv-top"><img src="${esc(ipfs(g.img))}" alt=""><div><b>${esc(g.titles.join(" · "))}</b><div class="muted small">${esc(g.artist)} · @${esc(g.author)} ${KYC.ok.has(g.author) ? "· ✓ ID-verified" : ""} · ${plural(g.tracks.length, "song")}</div>
        <div style="margin-top:6px">${STATE_PILL[g.a.state]} ${groupMade(g)} ${g.a.rec ? `<a class="muted small" target="_blank" rel="noopener" href="${EXPLORER}/transaction/${enc(g.a.rec.trx)}">declaration ↗</a>` : ""}</div></div></div>
      ${listHead("ISRC")}<div class="tracks" data-list="rv-${esc(g.col)}">${g.tracks.map((t, i) => trackRow(t, i, { meta: x => x.d.isrc ? "ISRC " + x.d.isrc : "no ISRC" })).join("")}</div>
      ${g.a.rec && [g.a.rec.all, ...g.a.rec.songs.values()].some(e => e?.made === "assisted") ? `<div class="rv-words"><b>How they used AI</b> <span class="muted small">(${g.tracks.filter(t => madeOf(t).code === "assisted").length} of ${g.tracks.length} songs)</span><p>“${esc(g.a.rec.words || "no details given")}”</p></div>` : ""}
      <div class="rv-match" data-match="${esc(g.col)}"><button class="btn ghost sm" data-check="${esc(g.col)}">Check ISRCs against the public record</button></div>
      <div class="rv-acts">${acts}</div><div class="err" data-err="${esc(g.col)}"></div></div>`;
  view().innerHTML = `<div class="row-head" style="margin-top:0"><div><div class="eyebrow">Splendor · curator</div><h1 style="margin:0">Review</h1></div></div>
    <p class="muted">Listen, check the match, then approve or decline. Each decision is signed from @${CURATOR} (0.0001 XPR to the artist, with your note in the memo).</p>
    <div class="row-head"><h2>Waiting for a listen</h2><span class="muted small">${waiting.length}</span></div>
    ${waiting.length ? waiting.map(g => card(g, `${groupHasAi(g) ? `<input class="rv-note rv-badge" data-badge="${esc(g.col)}" maxlength="60" placeholder="Badge note listeners see, e.g. AI drums and bass">` : ""}<button class="btn sm" data-dec="approved" data-c="${esc(g.col)}">✓ Approve</button>
        <input class="rv-note" data-note="${esc(g.col)}" maxlength="120" placeholder="Reason, if you decline"><button class="btn ghost sm" data-dec="declined" data-c="${esc(g.col)}">Decline</button>`)).join("") : `<p class="muted">Nothing waiting right now.</p>`}
    <div class="row-head"><h2>Live on Splendor</h2><span class="muted small">${live.length}</span></div>
    ${live.map(g => card(g, g.author === CURATOR ? `<span class="muted small">Your own release</span>` : `<input class="rv-note" data-note="${esc(g.col)}" maxlength="120" placeholder="Reason for taking it down"><button class="btn ghost sm" data-dec="removed" data-c="${esc(g.col)}">Take down</button>`)).join("")}
    ${other.length ? `<div class="row-head"><h2>Declined or taken down</h2></div>${other.map(g => card(g, `<span class="muted small">${esc(g.a.dec?.note || "")}</span> <button class="btn ghost sm" data-dec="approved" data-c="${esc(g.col)}">Approve after all</button>`)).join("")}` : ""}
    ${SPL.ok ? "" : `<p class="note">Couldn't read the latest record from the chain, so this may be behind. Reload in a minute.</p>`}`;
  const by = new Map(all.map(g => [g.col, g]));
  for (const g of all) LISTS["rv-" + g.col] = g.tracks;
  $$("[data-check]").forEach(b => b.onclick = async () => {
    const g = by.get(b.dataset.check), box = b.parentElement; box.innerHTML = `<span class="muted small">Checking ${plural(g.tracks.length, "song")}…</span>`;
    const res = await Promise.all(g.tracks.map(async t => { const isrc = String(t.d.isrc || "").trim(); return { t, isrc, m: isrc ? matchOf(t, await isrcRecord(isrc)) : { state: "noisrc" } }; }));
    const n = res.filter(x => x.m.state === "match").length;
    box.innerHTML = `<b>${n} of ${g.tracks.length} match the public record</b>` + res.map(x => `<div class="small" style="margin-top:4px">${esc(x.t.title)}: ${x.m.state === "noisrc" ? `<span class="muted">no ISRC on chain</span>` : matchHtml(x.t, x.m, x.isrc)}</div>`).join("");
  });
  $$("[data-dec]").forEach(b => b.onclick = async () => {
    const col = b.dataset.c, g = by.get(col), state = b.dataset.dec, err = $(`[data-err="${col}"]`);
    const note = String($(`[data-note="${col}"]`)?.value || "").replace(/[|\n\r]+/g, " ").trim().slice(0, 120);
    if ((state === "declined" || state === "removed") && !note) { err.textContent = "Add a short reason first: the artist sees it."; return; }
    const badge = state === "approved" ? cleanText($(`[data-badge="${col}"]`)?.value || "", 80) : "";
    if (state === "approved" && groupHasAi(g) && !badge && !confirm_(col)) return;
    const memo = `Splendor ${state} | ${col} | ${state === "approved" ? "Welcome to Splendor Music" : note}${badge ? ` | badge: ${badge}` : ""}`;
    b.disabled = true; err.textContent = "";
    try { await signMemos(g.author, [memo]); toast(state === "approved" ? "Approved ✓ It's live (refreshing…)" : state === "declined" ? "Declined. The artist gets your note." : "Taken down (refreshing…)"); setTimeout(() => location.reload(), 1600); }
    catch (e) { b.disabled = false; err.innerHTML = signErr(e); }
  });
}
