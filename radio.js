/* Grant Radio: free listening. Stations picked by OPEN RULES (no payola): every input comes from the chain and the
   weights are published on the page, so the same rules apply to everyone. Artists opt in by submitting music
   they've already minted. (Prototype: submissions are saved in this browser; live version = signed + on chain.) */
"use strict";
const RADIO = { weights: { fresh: 0.35, under: 0.35, passport: 0.30 }, perArtist: 2 };
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function siPick(t) {
  const d = t.d, days = Math.max(0, (Date.now() - t.created) / 864e5);
  const fresh = Math.max(0, 1 - days / 240);                                  // newer releases rank higher
  const under = 1 / (1 + Math.log10(1 + Math.max(0, t.issued || 0)));         // fewer collects = more room to be discovered
  const checks = [!!d.isrc, !!d.credits, !!(rightsOf(t).pl.who && rightsOf(t).cl.who), "allow_sync" in d, CHAIN.splits.has(t.id), !!d.about];
  const passport = checks.filter(Boolean).length / checks.length;            // a complete, honest Music Passport
  const w = RADIO.weights, score = w.fresh * fresh + w.under * under + w.passport * passport;
  const why = [];
  if (fresh > .6) why.push("new release"); if (under > .45) why.push("still undiscovered");
  if (passport >= .8) why.push("complete Passport"); if (CHAIN.splits.has(t.id)) why.push("fair pay shares");
  return { score, why, fresh, under, passport };
}
function spread(list, perArtist = RADIO.perArtist, max = 25) {
  // fair share: while only a few artists are on, the cap rises so stations aren't tiny (2 artists, 25 slots = up to 13 each)
  const n = new Map(), out = [], cap = Math.max(perArtist, Math.ceil(max / (new Set(list.map(t => t.artist)).size || 1)));
  for (const t of list) { if ((n.get(t.artist) || 0) >= cap) continue; n.set(t.artist, (n.get(t.artist) || 0) + 1); out.push(t); if (out.length >= max) break; }
  return out;
}
/* ---------- Live radio (his call 22 Dec 2026: "to be radio, it's a live stream everyone tunes into; that's what separates radio from a playlist") ----------
   Every station has a running order and a clock, so whoever tunes in hears the same song at the same moment, from wherever
   it's up to. No server: every browser works the same schedule out from the time. Each time a station has played all its
   songs (a "cycle") the order is shuffled afresh, the same shuffle for everyone. On air there's no skipping and no choosing:
   a song picked from the station's list plays on demand, and counts as a free play (1 without an account, 3 signed in). */
const LIVE_EPOCH = Date.UTC(2026, 11, 1);
// each song's length in whole seconds, measured 22 Dec 2026 from the file it streams (Vibrr's feed gives the same, rounded down).
// Songs added later use Vibrr's duration_seconds, then a measurement on this device.
const SONG_SECS = {"130256":276,"130258":244,"130259":197,"130260":192,"130261":244,"130262":181,"130263":315,"130264":219,"130265":189,"130266":197,"130267":326,"130268":291,
  "134456":193,"134457":163,"134458":202,"134459":155,"134460":207,"134461":209,"134462":198,"134463":198,"134464":221,"134465":196,"134466":215,"134467":227,"134496":119,"134499":364,"134500":129,"134501":132};
function songSecs(t) { const v = SONG_SECS[t.id] || VR.byId.get(t.id)?.secs || (store.get("dur", {})[t.id] || 0); return v > 0 ? v : 0; }
function measure(t) {
  return new Promise(ok => { const a = new Audio(), done = d => { clearTimeout(tm); a.removeAttribute("src"); if (d > 0) { const m = store.get("dur", {}); m[t.id] = Math.floor(d); store.set("dur", m); } ok(); };
    const tm = setTimeout(() => done(0), 15000); a.preload = "metadata"; a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0); a.onerror = () => done(0); a.src = srcOf(t, 0); });
}
const seedOf = str => { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const liveSet = s => [...new Map(s.tracks.filter(t => songSecs(t) > 0).map(t => [t.id, t])).values()].sort((a, b) => a.id.localeCompare(b.id));
function cycleOrder(set, slug, n, fix = true) {
  const a = set.slice(), r = rng(seedOf(slug + ":" + n));
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  if (fix && a.length > 2 && a[0] === cycleOrder(set, slug, n - 1, false).at(-1)) [a[0], a[1]] = [a[1], a[0]];   // never the same song twice in a row
  return a;
}
// what's on air now and next: [{ t, start, end }] (times in ms)
function liveAt(s, now = Date.now(), count = 1) {
  const set = liveSet(s); if (!set.length) return [];
  const total = set.reduce((n, t) => n + songSecs(t) * 1000, 0);
  let cyc = Math.floor((now - LIVE_EPOCH) / total), at = LIVE_EPOCH + cyc * total, order = cycleOrder(set, s.slug, cyc), i = 0;
  while (at + songSecs(order[i]) * 1000 <= now) { at += songSecs(order[i]) * 1000; i++; }
  const out = [];
  while (out.length < count) {
    const t = order[i], d = songSecs(t) * 1000; out.push({ t, start: at, end: at + d }); at += d; i++;
    if (i >= order.length) { cyc++; order = cycleOrder(set, s.slug, cyc); i = 0; }
  }
  return out;
}
async function tuneIn(slug) {
  const s = radioStations().find(x => x.slug === slug); if (!s) return;
  const missing = s.tracks.filter(t => !songSecs(t));
  if (missing.length) { toast(`Tuning in to ${s.name}…`); for (let i = 0; i < missing.length; i += 4) await Promise.all(missing.slice(i, i + 4).map(measure)); }
  const sched = liveAt(s, Date.now(), 12); if (!sched.length) { toast(`${s.name} has nothing on air right now`); return; }
  const ctx = (s.ctx || `Grant Radio · ${s.name}`) + " · Live", now = sched[0];
  const same = P.live?.slug === slug && P.cur()?.id === now.t.id && P.audio.getAttribute("src");
  P.live = { slug, name: s.name }; P.liveStart = now.start; P.queue = sched.map(x => x.t); P.i = 0; P.ctx = ctx; P.pick = "";
  if (same) { const off = (Date.now() - now.start) / 1000; if (Math.abs(P.audio.currentTime - off) > 2) P.audio.currentTime = off; P.audio.play().catch(() => {}); }
  else loadTrack();
  liveUi(); if (typeof npRender === "function") npRender();
}

function radioStations() {
  const bySi = TRACKS.slice().sort((a, b) => siPick(b).score - siPick(a).score);
  const st = [{ slug: "new-talent", name: "New Talent", blurb: "Newer artists still waiting to be discovered.", tracks: spread(bySi, 2, 25), h: 300 },
              { slug: "fresh", name: "Fresh Drops", blurb: "The newest releases on Grant Music.", tracks: spread(TRACKS.slice().sort((a, b) => b.created - a.created), 3, 25), h: 190 }];
  const g = new Map();
  TRACKS.forEach(t => String(t.d.genre || "").split(/[|,]/).map(x => x.trim()).filter(x => x && x.length < 24)
    .forEach(x => { const k = x.toLowerCase(); if (!g.has(k)) g.set(k, { name: x, list: [] }); if (!g.get(k).list.includes(t)) g.get(k).list.push(t); }));
  [...g.values()].filter(x => x.list.length >= 3).sort((a, b) => b.list.length - a.list.length).slice(0, 8)
    .forEach(x => st.push({ slug: "genre-" + slugify(x.name), name: `${x.name} Radio`, blurb: `${x.name} from across Grant Music, best picks first.`, tracks: spread(x.list.sort((a, b) => siPick(b).score - siPick(a).score), 3, 30), h: hue(x.name) }));
  const subs = store.get("radioSubs", []).map(s => byId.get(String(s.id))).filter(Boolean);
  if (subs.length) st.push({ slug: "submitted", name: "Submitted", blurb: "Music artists submitted for Grant Radio.", tracks: subs, h: 40 });
  st.push({ slug: "favourites", name: "Collectors' Favourites", blurb: "What collectors hold the most.", tracks: spread(TRACKS.slice().sort((a, b) => b.issued - a.issued), 2, 25), h: 140 });
  // Vibrr Radio, live: the songs artists opted in on Vibrr, most played first (plays + reactions straight from Vibrr's feed)
  const vt = typeof VR !== "undefined" && VR.ok ? [...VR.byId.keys()].map(id => byId.get(id)).filter(Boolean).sort((a, b) => VR.byId.get(b.id).plays - VR.byId.get(a.id).plays) : [];
  if (vt.length >= 3) {                     // a station needs a few songs: until then, Vibrr Radio is a link out
    const plays = vt.reduce((n, x) => n + (VR.byId.get(x.id)?.plays || 0), 0);
    st.unshift({ slug: "vibrr-radio", name: "Vibrr Radio", chip: "VIBRR RADIO · LIVE", ctx: "Vibrr Radio · live", eyebrow: "Live from Vibrr Radio",
      blurb: `Live from Vibrr Radio: the approved songs on Vibrr's station, most played first. ${plays.toLocaleString()} plays so far. Plays and reactions come straight from Vibrr.`,
      head: "Most played on Vibrr Radio", tracks: vt, h: 275,
      meta: x => { const v = VR.byId.get(x.id) || { plays: 0, reacts: 0 }; return `${plural(v.plays, "play")}${v.reacts ? ` · ${plural(v.reacts, "reaction")}` : ""}`; } });
  }
  return st.filter(s => s.tracks.length);
}
const stationCard = s => { const on = liveAt(s)[0];
  return `<a class="station" href="#/radio/${enc(s.slug)}" style="--sh:${s.h}">
  <div class="st-art">${mosaic(s.tracks.map(t => t.id))}<span class="st-live"><i class="live-dot"></i>${esc(s.chip || "LIVE · GRANT RADIO")}</span><button class="fab" data-station="${esc(s.slug)}" title="Tune in to ${esc(s.name)}">&#9654;</button></div>
  <div class="c"><div class="t">${esc(s.name)}</div><div class="a">${on ? `On now: ${esc(on.t.title)}` : `${plural(s.tracks.length, "song")} · ${plural(new Set(s.tracks.map(t => t.artist)).size, "artist")}`}</div></div></a>`; };
const playStation = slug => tuneIn(slug);     // every station is live: tuning in joins it wherever it's up to

function radioHome() {
  const st = radioStations();
  view().innerHTML = `
  <section class="manifesto" style="padding:38px 36px"><div class="eyebrow">Grant Radio</div><h1 style="font-size:44px">Free listening. Nobody can pay their way on.</h1>
    <p>No account needed, nothing to buy. Every station is live: tune in and you hear the same song as everyone else, right now, like real radio. For now the open rules below choose the songs; the plan is for a person to listen to every song before it goes on. Every song has a Collect button if it moves you.</p>
    <div class="actions"><button class="btn big" data-station="new-talent">&#9654; Tune in: New Talent</button><a class="btn ghost" href="#/radio/submit">Artists: submit your music</a></div></section>
  <div class="row-head"><h2>Stations</h2><span class="muted small">${plural(st.length, "station")}</span></div>
  <div class="grid">${st.map(stationCard).join("")}</div>
  <div class="pgrid">
    <div class="panel"><h2>How the picks are made</h2>
      <p class="muted" style="margin-top:0">For now, these open rules sort the songs, the same for everyone. Every input is public chain data.</p>
      <div class="legs">
        <div class="leg"><span class="sw" style="background:var(--c1)"></span><b style="font-family:Inter;font-size:14px">Fresh</b><span class="r">newer releases rank higher</span><b>${RADIO.weights.fresh * 100}%</b></div>
        <div class="leg"><span class="sw" style="background:var(--c2)"></span><b style="font-family:Inter;font-size:14px">Undiscovered</b><span class="r">fewer collects = more room to grow</span><b>${RADIO.weights.under * 100}%</b></div>
        <div class="leg"><span class="sw" style="background:var(--c3)"></span><b style="font-family:Inter;font-size:14px">Complete Passport</b><span class="r">credits, owners, permissions, pay shares, story</span><b>${RADIO.weights.passport * 100}%</b></div>
      </div>
      <p class="muted small">Every station shares its slots fairly between artists so nobody dominates. Only music on Grant Music is played: ID-verified artists, every release signed for on chain. Next: a person listens to every song before it goes on, with help from curators with good track records, and every pick logged on chain so anyone can check it.</p>
      <p class="muted small"><b style="color:var(--text)">Vibrr Radio</b> is Vibrr's own live station.${st.some(x => x.slug === "vibrr-radio") ? " Here it plays the approved songs from it, ordered by real plays from Vibrr's feed." : ""} <a href="https://vibrr.ai/radio" target="_blank" rel="noopener" style="color:var(--accent)">Hear the full station on Vibrr ↗</a></p></div>
    <div class="panel"><h2>For artists</h2>
      <ol class="rules">
        <li><b>Opt in.</b> Submit music you've already minted (later: tick "OK for Grant Radio" when you mint on Vibrr).</li>
        <li><b>Free to submit, no pay-to-play, ever.</b> Nobody can buy a spot.</li>
        <li><b>Free plays are promotion</b>, like community radio, but every play has a Collect button and your Passport travels with the song.</li>
        <li><b>Collected from the radio:</b> everyone in the song's split is paid the same as any other sale. The radio takes no extra cut.</li>
        <li><b>Early supporters</b> who collect you off the radio get that status on chain forever.</li>
        <li><b>Leave any time.</b> Later: a radio pool funded by sponsors and supporters, paid to artists per play, on chain.</li>
      </ol>
      <a class="btn" href="#/radio/submit">Submit your music</a></div>
  </div>`;
}
function stationPage(slug) {
  const s = radioStations().find(x => x.slug === slug); if (!s) return notFound();
  LISTS.station = s.tracks;
  view().innerHTML = `<section class="plhead" style="background:linear-gradient(180deg,hsla(${s.h},70%,45%,.25),rgba(14,14,17,.6))">${mosaic(s.tracks.map(t => t.id), "mosaic xl")}
    <div class="plmeta"><div class="eyebrow"><i class="live-dot"></i>${esc(s.eyebrow || "Grant Radio station")} · Live</div><h1>${esc(s.name)}</h1><div class="desc">${esc(s.blurb)}</div>
      <div class="muted small">${plural(s.tracks.length, "song")} · ${plural(new Set(s.tracks.map(t => t.artist)).size, "artist")} · live and free: everyone hears the same song</div>
      <div class="actions"><button class="btn big" data-station="${esc(s.slug)}">&#9654; Tune in</button><button class="btn ghost" id="st-share">Share</button>${s.slug === "vibrr-radio" ? `<a class="btn ghost" href="https://vibrr.ai/radio" target="_blank" rel="noopener">Open Vibrr Radio ↗</a>` : ""}</div></div></section>
    <div class="panel on-air" id="on-air"></div>
    <div class="row-head"><h2>Every song on ${esc(s.name)}</h2><span class="muted small">Tap one to hear it now, on demand (it counts as a free play)</span></div>
    ${listHead(s.head || "Why it's here")}<div class="tracks" data-list="station" data-ctx="${esc(s.name)} · picked">${s.tracks.map((t, i) => trackRow(t, i, { thumb: 1, artist: 1, meta: s.meta || (x => siPick(x).why.join(" · ") || "open-rules pick") })).join("")}</div>`;
  if (s.tracks[0]) setAmbient(s.tracks[0].img);
  const box = $("#on-air"), hm = ms => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const paint = () => { if (!box.isConnected) { clearInterval(tick); return; }
    const sch = liveAt(s, Date.now(), 7), on = sch[0]; if (!on) { box.innerHTML = `<p class="muted">Nothing on air right now.</p>`; return; }
    const pct = Math.min(100, 100 * (Date.now() - on.start) / (on.end - on.start)), mine = P.live?.slug === s.slug && !P.audio.paused;
    box.innerHTML = `<div class="oa-now"><img src="${esc(art(on.t))}" alt=""><div class="oa-m"><div class="eyebrow"><i class="live-dot"></i>On air now</div><b><a href="#/passport/${enc(on.t.id)}">${esc(on.t.title)}</a></b><span class="muted small">${esc(on.t.artist)} · ${esc(on.t.release)}</span>
        <div class="meter"><i style="width:${pct.toFixed(1)}%"></i></div><span class="muted small">${fmt((Date.now() - on.start) / 1000)} of ${fmt((on.end - on.start) / 1000)}</span></div>
        <div class="oa-a">${mine ? `<span class="pill ok">● You're tuned in</span>` : `<button class="btn" data-station="${esc(s.slug)}">&#9654; Tune in</button>`}<a class="btn ghost sm" href="#/passport/${enc(on.t.id)}">Passport · Collect</a></div></div>
      <div class="sub-h">Coming up</div><div class="oa-next">${sch.slice(1).map(x => `<div><span class="muted small oa-t">${hm(x.start)}</span><img src="${esc(art(x.t))}" alt=""><span><b>${esc(x.t.title)}</b> <span class="muted small">${esc(x.t.artist)}</span></span></div>`).join("")}</div>`; };
  const tick = setInterval(paint, 5000); paint();
  $("#st-share").onclick = () => shareModal(`${s.name} on Grant Radio`, location.href);
}
function radioSubmit() {
  const m = me();
  const mine = m ? TRACKS.filter(t => t.author === m || contribs(t.d).some(c => c.w === m) || CHAIN.splits.get(t.id)?.artist === m) : [];
  const subs = store.get("radioSubs", []);
  const st = radioStations().filter(s => s.slug === "new-talent" || s.slug.startsWith("genre-"));
  view().innerHTML = `<div class="row-head" style="margin-top:0"><div><div class="eyebrow">Grant Radio</div><h1 style="margin:0">Submit your music</h1></div><a class="btn ghost sm" href="#/radio">Back to Grant Radio</a></div>
    <p class="muted" style="max-width:760px">Free to submit. No pay-to-play, ever. The plan is for a person to listen to every song before it goes on. Your music must already be minted and live on Grant Music, with your account on the collection or in the Passport's split.</p>
    ${!m ? `<div class="empty-state"><b>Sign in first</b>So we know which minted music is yours.<div class="actions" style="justify-content:center"><button class="btn" id="rs-sign">Sign in with WebAuth</button></div></div>` : `
    <div class="sim" style="grid-template-columns:1fr 360px">
      <div class="panel"><h2>Your minted music <span class="n">${esc(m)}</span></h2>
        ${mine.length ? `<div class="m-list" style="padding:0;max-height:none">${mine.map(t => `<label class="m-row" style="cursor:pointer"><input type="checkbox" value="${esc(t.id)}"${subs.some(s => s.id === t.id) ? " checked disabled" : ""}><img src="${esc(ipfs(t.img))}" alt="" style="width:44px;height:44px;border-radius:6px;object-fit:cover"><span class="m-name"><b>${esc(t.title)}</b><span class="muted">${esc(t.release)}${subs.some(s => s.id === t.id) ? " · submitted" : ""}</span></span></label>`).join("")}</div>`
          : `<p class="muted">No approved music found for ${esc(m)}. Release it on Vibrr, then <a href="#/for-artists" style="color:var(--accent)">submit it to Grant Music</a>.</p>`}</div>
      <div class="panel">
        <label class="field">Best station for it<select id="rs-st">${st.map(s => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join("")}</select></label>
        <label class="field">Why should listeners hear it? (optional)<textarea id="rs-pitch" rows="4" maxlength="400" style="background:var(--panel2);border:1px solid var(--line2);border-radius:10px;padding:10px 12px;color:var(--text)"></textarea></label>
        <label class="field" style="flex-direction:row;gap:8px;align-items:flex-start;color:var(--text)"><input type="checkbox" id="rs-ok" style="margin-top:3px">I own or control these recordings. Free plays on Grant Radio are promotion, collects pay my Passport split, and I can withdraw any time.</label>
        <div class="err" id="rs-err"></div>
        <button class="btn" id="rs-go">Submit for Grant Radio</button>
        <p class="muted small">Prototype: saved in this browser. The live version signs your submission with WebAuth and records it on chain.</p></div>
    </div>
    ${subs.length ? `<div class="row-head"><h2>Your submissions</h2></div><div class="tracks">${subs.map(s => { const t = byId.get(String(s.id)); return t ? `<div class="trk" style="grid-template-columns:minmax(0,1.6fr) 1fr auto"><span class="ti"><img class="th" src="${esc(ipfs(t.img))}" alt=""><span><b>${esc(t.title)}</b><span class="sub">${esc(s.station)} · ${date(s.at)}</span></span></span><span class="muted small">${esc(s.pitch || "")}</span><button class="btn ghost sm" data-withdraw="${esc(t.id)}">Withdraw</button></div>` : ""; }).join("")}</div>` : ""}`}`;
  if ($("#rs-sign")) $("#rs-sign").onclick = accountMenu;
  if ($("#rs-go")) $("#rs-go").onclick = () => {
    const ids = $$('.m-list input[type=checkbox]:checked:not(:disabled)').map(x => x.value);
    if (!ids.length) { $("#rs-err").textContent = "Pick at least one song."; return; }
    if (!$("#rs-ok").checked) { $("#rs-err").textContent = "Tick the box to confirm."; return; }
    const all = store.get("radioSubs", []), station = $("#rs-st").selectedOptions[0]?.textContent || "New Talent", pitch = $("#rs-pitch").value.trim();
    ids.forEach(id => all.push({ id, by: m, station, pitch, at: Date.now() })); store.set("radioSubs", all);
    toast(`Submitted ${plural(ids.length, "song")} for Grant Radio`); route(true);
  };
  $$("[data-withdraw]").forEach(b => b.onclick = () => { store.set("radioSubs", store.get("radioSubs", []).filter(s => s.id !== b.dataset.withdraw)); toast("Withdrawn"); route(true); });
}
VIEWS.radio = parts => parts[1] === "submit" ? radioSubmit() : parts[1] ? stationPage(parts[1]) : radioHome();
document.addEventListener("click", e => { const b = e.target.closest("[data-station]"); if (b) { e.preventDefault(); tuneIn(b.dataset.station); } });
