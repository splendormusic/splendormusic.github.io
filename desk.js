/* Grant Music: the Artist Desk (#/desk/<artist>), the artist's backend.
   The account that releases the music has creative control: its page, its releases, hiding a release. It can add helpers (a manager, say),
   who edit the page but can't hide releases or add helpers. Nothing here touches anyone's pay: the split lives on chain and each person owns their slice.
   Helpers are a prototype, saved on this device (deskOf / deskSave in app.js); in the live version they're signed and kept on chain.
   v0.19.5 (22 Dec 2026, his yes to the eight picks from Spotify for Artists, Apple Music for Artists, Unchained and Bandcamp):
   tabs, activity feed, splits you're on, earnings by month, release status + codes, a table of every song, milestones with
   share cards, helper roles (page editor / stats only), an Artist Pick with an end date, and the free-plays setting. */

const RELEASE_DESK = "https://grantmusic.vibrr.ai";
const DESK_LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);    // the test copy on the Mac: "look around as" can try every button
const deskCanAct = () => DESK_LOCAL || verified();                              // the live site: only a real WebAuth sign-in changes anything
const deskPageUrl = a => location.origin + location.pathname + "#/artist/" + enc(a.name);

const DTABS = [["overview", "Overview"], ["music", "Music"], ["money", "Money"], ["page", "Page"], ["team", "Team"]];
const usdOf = q => q ? (+q.n || 0) * (STABLE.has(String(q.sym).toUpperCase()) ? 1 : USD[String(q.sym).toUpperCase()] || 0) : 0;
const usd = n => money(Math.round(n * 100 + 1e-7) / 100, "XUSDC");
const DESK = { air: null, sort: "collected", data: null };

function deskPage(name) {
  const m = me();
  if (!name) { const a = artistsOf(m)[0]; if (a) { location.replace("#/desk/" + enc(a.name)); return; } }
  const a = ARTISTS.find(x => x.name === name);
  if (!a) {
    view().innerHTML = `<div class="empty-state"><b>Artist Desk</b>${m ? `@${esc(m)} doesn't release music on Grant Music yet. Release it on Vibrr's release desk and your desk opens here.` : "Sign in with the account you release on."}
      <div class="actions" style="justify-content:center">${m ? `<a class="btn" target="_blank" rel="noopener" href="${RELEASE_DESK}">Open the release desk ↗</a>` : `<button class="btn" id="dk-sign">Sign in with WebAuth</button>`}<a class="btn ghost" href="#/for-artists">For artists</a></div></div>`;
    if ($("#dk-sign")) $("#dk-sign").onclick = accountMenu; return;
  }
  if (!isDeskUser(a, m)) {
    view().innerHTML = `<div class="empty-state"><b>This desk is for ${esc(a.name)}</b>${m ? `@${esc(m)} doesn't release ${esc(a.name)}'s music and isn't one of their helpers.` : "Sign in with the account you release on."}
      <div class="actions" style="justify-content:center"><a class="btn ghost" href="#/artist/${enc(a.name)}">See ${esc(a.name)}'s page</a>${m ? "" : `<button class="btn" id="dk-sign">Sign in</button>`}</div></div>`;
    if ($("#dk-sign")) $("#dk-sign").onclick = accountMenu; return;
  }
  const d = deskOf(a), rel = isReleaser(a, m), ed = canEditPage(a, m), releasers = [...a.accounts], p = profileOf(a.name), avatar = imgUrl(p.avatar) || ipfs(a.img);
  const rels = a.releases.slice().sort((x, y) => relDateOf(y).localeCompare(relDateOf(x)));
  const tab = DTABS.some(x => x[0] === sessionStorage.getItem("dtab")) ? sessionStorage.getItem("dtab") : "overview";
  const off = (icon, title, why) => `<div class="soon"><span>${icon}</span><b>${title}</b><small>${why}</small></div>`;
  const localHidden = (store.get("profile:" + a.name, null) || {}).hiddenCollections || [];
  const baseHidden = ((typeof ARTIST_PROFILES !== "undefined" && ARTIST_PROFILES[a.name]) || {}).hiddenCollections || [];
  const kpi = (id, label) => `<div class="kpi" id="${id}"><b>…</b><span>${label}</span></div>`;
  view().innerHTML = `<section class="desk-head"><img class="dh-av" src="${esc(avatar)}" alt="">
    <div class="dh-txt"><div class="eyebrow">Artist Desk</div><h1>${esc(a.name)}</h1>
      <div class="muted">${rel ? `You release as @${esc(m)}: this desk is yours.` : `You're a helper here (${ed ? "page editor" : "stats only"}). ${atList(releasers)} release${releasers.length === 1 ? "s" : ""} the music.`}</div></div>
    <div class="actions" style="margin:0"><a class="btn ghost" href="#/artist/${enc(a.name)}">View your page</a><button class="btn ghost" id="dk-share" data-safe>Share your page</button></div></section>
    <p class="muted small" style="margin:10px 2px 0">${deskCanAct() ? "" : `<b style="color:var(--text)">You're looking as @${esc(m)}. Sign in with WebAuth to make changes.</b> `}Prototype: page changes and helpers are saved on this device. In the live version every change is signed and kept on chain.</p>
  <div class="subtabs desk-tabs">${DTABS.map(([k, l]) => `<button data-dtab="${k}" data-safe${k === tab ? ` class="on"` : ""}>${l}</button>`).join("")}</div>

  <div class="desk-tab" data-tabbody="overview"${tab === "overview" ? "" : " hidden"}>
    <div class="desk-kpis">${kpi("k-copies", "copies collected")}${kpi("k-buyers", "collectors")}${kpi("k-all", "paid to everyone who made the songs")}${kpi("k-you", `paid to you, @${esc(m)}`)}${kpi("k-plays", "Vibrr Radio plays")}${kpi("k-air", "songs on Grant Radio")}</div>
    <div class="desk-grid">
      <div class="panel wide" id="dk-miles"><h2>Milestones</h2><p class="muted">Reading the payment record…</p></div>
      <div class="panel" id="dk-activity"><h2>Latest activity</h2><p class="muted">Reading the payment record…</p></div>
      <div class="panel" id="dk-top"><h2>Top songs</h2><p class="muted">Reading the payment record…</p></div>
    </div></div>

  <div class="desk-tab" data-tabbody="music"${tab === "music" ? "" : " hidden"}><div class="desk-grid">
    <div class="panel wide"><h2>Releases <span class="n">${rels.length}</span></h2><div class="dk-rels">${rels.map((r, i) => `<div class="dk-rel">
      <img loading="lazy" src="${esc(ipfs(r.img))}" alt="">
      <div class="dk-rm"><b>${esc(r.title)}</b><div class="muted small">${relKind(r)} · ${esc(relYear(r))} · ${plural(r.tracks.length, "song")} · ${r.tracks.reduce((n, t) => n + (t.issued || 0), 0).toLocaleString()} collected</div>
        <div style="margin-top:6px"><span class="pill ok">● Live</span>${releaseMadePill(r) || `<span class="pill warn">Not declared yet</span>`}<span class="pill" id="dk-air-${i}" hidden></span></div>
        <div class="small dk-split" id="dk-split-${i}"><span class="muted">Split:</span> reading…</div></div>
      <div class="dk-ra"><a class="btn ghost sm" href="#/release/${enc(r.key)}">Open</a><a class="btn ghost sm" href="#/passport/release/${enc(r.key)}">Passport</a><button class="btn ghost sm" data-codes="${esc(r.key)}" data-safe>Codes</button>${rel ? `<button class="btn ghost sm" data-hiderel="${esc(r.collection)}">Hide</button>` : ""}${r.tracks.some(t => madeOf(t).code === "none") ? `<a class="btn ghost sm" href="#/submit">Declare</a>` : ""}</div>
    </div>`).join("") || `<p class="muted">No releases yet.</p>`}</div>
      ${localHidden.length || baseHidden.length ? `<div class="sub-h">Hidden</div><div class="dk-log">${localHidden.map(c => `<div class="dk-hid"><span><span class="pill">Hidden</span> ${esc(c)}</span>${rel ? `<button class="btn ghost sm" data-unhide="${esc(c)}">Show it again</button>` : ""}</div>`).join("")}${baseHidden.length ? `<div class="muted small">Old test mints kept off Grant Music: ${baseHidden.map(esc).join(", ")}</div>` : ""}</div>` : ""}
      <p class="muted small" style="margin:12px 0 0">The <b>split</b> is who gets paid from a song's sales, each person with their role, locked in on chain at release. The <b>credits</b> are who did what, shown on each song's Passport, and can include people paid a fee. <b>Codes</b> has the UPC and every ISRC, ready to copy.</p></div>
    <div class="panel wide" id="dk-songs"><h2>Every song</h2><p class="muted">Reading the payment record…</p></div>
    <div class="panel" id="dk-radio"><h2>Grant Radio</h2><p class="muted">Checking what's on air…</p></div>
    <div class="panel"><h2>New music</h2><div class="tools-grid two">
      <a target="_blank" rel="noopener" href="${RELEASE_DESK}"><span>＋</span><b>Release new music ↗</b><small>On Vibrr's release desk</small></a>
      <a href="#/submit"><span>✓</span><b>Declare how it was made</b><small>Human-made or AI-assisted, signed by you</small></a>
      <a href="#/radio/submit"><span>◉</span><b>Submit to Grant Radio</b><small>Up to 3 songs a release</small></a>
      <a href="#/for-artists"><span>★</span><b>Everything you can do here</b><small>For artists</small></a></div>
      <p class="muted small" style="margin:12px 0 0">When you release, name everyone on the split with their role: songwriter, lyricist, guitar, manager, live sound and so on.</p></div>
  </div></div>

  <div class="desk-tab" data-tabbody="money"${tab === "money" ? "" : " hidden"}><div class="desk-grid">
    <div class="panel wide" id="dk-earn"><h2>Earnings by month</h2><p class="muted">Reading the payment record…</p></div>
    <div class="panel wide" id="dk-splits"><h2>Splits</h2><p class="muted">Reading the splits…</p></div>
    <div class="panel wide" id="dk-sales"><h2>Every payment</h2><p class="muted">Reading the payment record…</p></div>
  </div></div>

  <div class="desk-tab" data-tabbody="page"${tab === "page" ? "" : " hidden"}><div class="desk-grid">
    <div class="panel"><h2>Your public page</h2><div class="tools-grid two">
      ${ed ? `<a href="#/artist/${enc(a.name)}"><span>✎</span><b>Edit your page</b><small>Photos, bio, links, videos: on your artist page</small></a>
      <button data-dk="songs"><span>♪</span><b>Lyrics, credits and stories</b><small>Pick a song</small></button>` : off("✎", "Edit your page", "Stats-only helpers can't edit") + off("♪", "Lyrics, credits and stories", "Stats-only helpers can't edit")}
      ${rel ? `<button data-dk="hide"><span>◐</span><b>Hide a release</b><small>Test mints, old versions, mistakes</small></button>` : off("◐", "Hide a release", "Only the release account")}
      <button data-dk="share" data-safe><span>⤴</span><b>Share your page</b><small>Put it in your Instagram and Spotify bio</small></button></div></div>
    <div class="panel" id="dk-pick">${deskPick(a, p, ed)}</div>
    <div class="panel" id="dk-free">${deskFree(a, p, rel)}</div>
    <div class="panel"><h2>Coming</h2><div class="tools-grid two">
      ${off("◎", "Merch and collectables", "On Vibrr")}${off("🎟", "Tour dates and set lists", "Tickets on Vibrr")}${off("⤓", "Press kit", "Photos, bio and music for press")}${off("✉", "Messages to your followers", "When you release")}</div></div>
  </div></div>

  <div class="desk-tab" data-tabbody="team"${tab === "team" ? "" : " hidden"}><div class="desk-grid">
    <div class="panel wide">${deskControl(a, d, m, rel, releasers)}</div>
    <div class="panel wide">${deskOwn(a, rel)}</div>
    <div class="panel wide"><h2>History</h2>${d.log.length ? `<div class="dk-log">${d.log.slice(0, 20).map(e => `<div><span class="muted small">${date(e.at)}</span> ${e.by ? `<b>@${esc(e.by)}</b> ` : ""}${esc(e.what)}</div>`).join("")}</div>`
      : `<p class="muted">Nothing changed yet. Every change shows here, with who made it.</p>`}
      <p class="muted small" style="margin:12px 0 0">In the live version each one is signed and kept on chain, so if there's ever a dispute, everyone can see who changed what.</p></div>
  </div></div>`;
  $$("[data-dtab]").forEach(b => b.onclick = () => { sessionStorage.setItem("dtab", b.dataset.dtab);
    $$("[data-dtab]").forEach(x => x.classList.toggle("on", x === b)); $$("[data-tabbody]").forEach(x => x.hidden = x.dataset.tabbody !== b.dataset.dtab); });
  $("#dk-share").onclick = () => shareModal(`${a.name} on Grant Music`, deskPageUrl(a));
  $$("[data-hiderel]").forEach(b => b.onclick = () => hideReleases(a.name, b.dataset.hiderel));
  $$("[data-codes]").forEach(b => b.onclick = () => deskCodes(relByKey.get(b.dataset.codes)));
  $$("[data-dk]").forEach(b => b.onclick = () => { const k = b.dataset.dk;
    if (k === "hide") hideReleases(a.name); else if (k === "songs") songPicker(a.name); else if (k === "pick") pickModal(a); else shareModal(`${a.name} on Grant Music`, deskPageUrl(a)); });
  const edit = (fn, what) => { const x = deskOf(a); if (fn(x) === false) return; deskSave(a, x, what); route(true); };
  $$("[data-unhide]").forEach(b => b.onclick = () => { const x = store.get("profile:" + a.name, null) || {};
    x.hiddenCollections = (x.hiddenCollections || []).filter(c => c !== b.dataset.unhide); store.set("profile:" + a.name, x);
    const dd = deskOf(a); deskSave(a, dd, `showed ${b.dataset.unhide} again`); toast("It's showing again"); setTimeout(() => location.reload(), 500); });
  $$("[data-unhelp]").forEach(b => b.onclick = () => { const h = b.dataset.unhelp, self = h === m;
    edit(x => { if (!rel && !self) return false; x.helpers = x.helpers.filter(y => y.acc !== h); }, self ? "stopped helping" : `removed @${h} as a helper`);
    if (self) { toast(`You've stopped helping ${a.name}`); location.hash = "#/u/" + enc(m); } });
  $$("[data-role]").forEach(s => s.onchange = () => edit(x => { if (!rel) return false; const h = x.helpers.find(y => y.acc === s.dataset.role); if (!h) return false; h.role = s.value; },
    `made @${s.dataset.role} ${s.value === "stats" ? "stats only" : "a page editor"}`));
  if ($("#dk-help-go")) $("#dk-help-go").onclick = async () => {
    const acc = $("#dk-help-acc").value.trim().toLowerCase().replace(/^@/, ""), role = $("#dk-help-role").value, err = $("#dk-help-err"), x = deskOf(a);
    if (!/^[a-z1-5.]{1,12}$/.test(acc)) { err.textContent = "That isn't an XPR account name: up to 12 letters a-z, numbers 1-5 and dots."; return; }
    if (a.accounts.has(acc) || x.helpers.some(y => y.acc === acc)) { err.textContent = `@${acc} can already use this desk.`; return; }
    err.textContent = "Checking the account…";
    try { const r = await fetch(`${RPC}/v1/chain/get_account`, { method: "POST", body: JSON.stringify({ account_name: acc }) }); if (!r.ok) { err.textContent = `There's no XPR account called @${acc}.`; return; } }
    catch { err.textContent = "Couldn't check the account right now. Try again in a minute."; return; }
    edit(y => { y.helpers = [...y.helpers, { acc, role, by: m, at: Date.now() }]; toast(`@${acc} can use your desk now`); }, `added @${acc} as a helper (${role === "stats" ? "stats only" : "page editor"})`);
  };
  if ($("#dk-free-go")) $("#dk-free-go").onclick = () => { const v = $("#dk-free-n").value, x = store.get("profile:" + a.name, null) || {};
    x.freePlays = v === "off" ? "off" : +v; store.set("profile:" + a.name, x);
    deskSave(a, deskOf(a), v === "off" ? "turned the free-play limit off" : `set free plays to ${v} a song`); toast(v === "off" ? "No limit: anyone can play your songs as often as they like" : `Every song now gets ${v} free plays`); route(true); };
  const setOwn = (list, what) => { const x = store.get("profile:" + a.name, null) || {}; x.ownAccounts = list; store.set("profile:" + a.name, x); deskSave(a, deskOf(a), what); route(true); };
  $$("[data-unown]").forEach(b => b.onclick = () => setOwn((profileOf(a.name).ownAccounts || []).filter(x => x !== b.dataset.unown), `took @${b.dataset.unown} off your own accounts`));
  if ($("#dk-own-go")) $("#dk-own-go").onclick = () => { const acc = $("#dk-own-acc").value.trim().toLowerCase().replace(/^@/, ""), err = $("#dk-own-err");
    if (!/^[a-z1-5.]{1,12}$/.test(acc)) { err.textContent = "That isn't an XPR account name."; return; }
    if (ownAccounts(a).has(acc)) { err.textContent = `@${acc} is already on the list.`; return; }
    setOwn([...(profileOf(a.name).ownAccounts || []), acc], `added @${acc} as one of your own accounts`); };
  deskGuard();
  const tok = DESK.tok = (DESK.tok || 0) + 1;      // a newer render of the desk wins: an older one finishing late writes nothing
  deskFill(a, rels, m, tok); deskRadio(a, rels, tok);
}

/* the numbers behind the desk, read once from the payment record: a whole-album sale sits on every one of its songs, so it counts once */
function deskData(a, m) {
  const tids = [...new Set(a.releases.flatMap(r => r.tracks.map(t => t.id)))], seen = new Set(), sales = [], copies = [], resales = [], buyers = new Set(), own = ownAccounts(a);
  for (const tid of tids) {
    for (const c of CHAIN.collects.get(tid) || []) {
      copies.push({ time: c.time, buyer: c.buyer, tid, own: own.has(c.buyer) }); if (!own.has(c.buyer)) buyers.add(c.buyer);
      if (seen.has(c.trx)) continue; seen.add(c.trx);
      const outs = c.album ? c.album.outs : c.outs, makers = outs.filter(o => !outRole(o, c));
      sales.push({ c, t: byId.get(tid), own: own.has(c.buyer), album: !!c.album, n: c.album ? c.album.n : 1, price: c.album ? c.album.paid : c.paid,
        toAll: makers.reduce((n, o) => n + usdOf(o.q), 0), toYou: makers.filter(o => o.acc === m).reduce((n, o) => n + usdOf(o.q), 0), outs: makers });
    }
    for (const x of CHAIN.resales.get(tid) || []) resales.push({ ...x, tid, t: byId.get(tid), royalty: usdOf({ n: (+x.amount || 0) * (+x.fee || 0), sym: x.sym }) });
  }
  const by = k => (x, y) => x[k] - y[k];
  sales.sort((x, y) => x.c.time - y.c.time); copies.sort(by("time")); resales.sort(by("time"));
  const perSong = new Map(tids.map(id => [id, { sales: 0, earned: 0 }]));
  for (const tid of tids) for (const c of CHAIN.collects.get(tid) || []) { const ps = perSong.get(tid); ps.sales++; ps.earned += usdOf(c.paid); }
  return { tids, sales, copies, fans: copies.filter(c => !c.own), resales, buyers, perSong, toAll: sales.reduce((n, s) => n + s.toAll, 0), toYou: sales.reduce((n, s) => n + s.toYou, 0),
    plays: tids.reduce((n, id) => n + (VR.byId.get(id)?.plays || 0), 0) };
}

async function deskFill(a, rels, m, tok) {
  await CHAIN.ready; if (!$("#dk-miles") || tok !== DESK.tok) return;
  rels.forEach((r, i) => { const s = $("#dk-split-" + i); if (s) s.innerHTML = `<span class="muted">Split:</span> ${deskSplit(r)}`; });
  if (!CHAIN.ok) { ["#dk-miles", "#dk-activity", "#dk-top", "#dk-songs", "#dk-earn", "#dk-sales"].forEach(id => { const el = $(id); if (el) el.insertAdjacentHTML("beforeend", `<p class="err">Couldn't read the payment record right now. Try again in a minute.</p>`); $(id + " > p.muted")?.remove(); }); return; }
  const D = DESK.data = deskData(a, m), set = (id, v) => { const el = $(id); if (el) el.querySelector("b").textContent = v; };
  set("#k-copies", D.fans.length.toLocaleString()); set("#k-buyers", D.buyers.size.toLocaleString()); $("#k-buyers span").textContent = D.buyers.size === 1 ? "collector" : "collectors";
  const tests = D.copies.length - D.fans.length;
  if (tests) $(".desk-kpis").insertAdjacentHTML("afterend", `<p class="muted small" style="margin:-6px 2px 14px">Copies, collectors and milestones count fans only: ${plural(tests, "copy", "copies")} bought by your own accounts (${[...new Set(D.copies.filter(c => c.own).map(c => c.buyer))].map(x => "@" + esc(x)).join(", ")}) are left out. The money they paid is still in Money, because it was really paid. <button class="linkish" data-safe onclick="document.querySelector('[data-dtab=team]').click()">Your own accounts</button></p>`); set("#k-all", usd(D.toAll)); set("#k-you", usd(D.toYou)); set("#k-plays", D.plays.toLocaleString());
  const ms = deskMilestones(a, D);
  $("#dk-miles").innerHTML = deskMilesHtml(ms);
  $$("#dk-miles [data-card]").forEach(b => b.onclick = () => cardModal(a, ms.reached.find(x => x.key === b.dataset.card)));
  deskActivity(a, D, ms); deskTop(a, D); deskSongs(a, D); deskEarn(D); deskSplits(a, D, m, rels); deskPayments(D, m);
}

const kindWord = r => r && relKind(r) === "EP" ? "EP" : r ? relKind(r).toLowerCase() : "release";
// the release account plus the artist's own other accounts (a test account, say): what they buy is real money but never a fan
const ownAccounts = a => new Set([...a.accounts, ...(profileOf(a.name).ownAccounts || [])]);
function deskOwn(a, rel) {
  const extra = (profileOf(a.name).ownAccounts || []).filter(x => !a.accounts.has(x));
  return `<h2>Your own accounts</h2>
    <p class="muted" style="margin-top:0">Accounts that are you: a test account, an old wallet. What they collect is real money, so it stays in Money, but it never counts as a fan, a milestone or a share card.</p>
    <div class="mem-list">${[...a.accounts].map(x => `<div class="mem">${av(x)}<div class="mem-m"><b>@${esc(x)}</b> <span class="pill hot">Release account</span></div><div></div></div>`).join("")}
      ${extra.map(x => `<div class="mem">${av(x)}<div class="mem-m"><b><a href="#/u/${enc(x)}">@${esc(x)}</a></b> <span class="pill">Your account</span></div><div class="mem-a">${rel ? `<button class="btn ghost sm" data-unown="${esc(x)}">Remove</button>` : ""}</div></div>`).join("")}</div>
    ${rel ? `<div class="dk-row" style="margin-top:10px"><input id="dk-own-acc" maxlength="12" placeholder="Another account of yours" autocomplete="off" spellcheck="false"><button class="btn sm" id="dk-own-go">Add</button></div><div class="err" id="dk-own-err"></div>` : ""}`;
}

/* ---- milestones (Apple's "moments to celebrate"): the dates come straight from the payment record ---- */
function deskMilestones(a, D) {
  const reached = [], next = [], at = (list, n) => list.length >= n ? list[n - 1].time : 0;
  const firsts = [], seenB = new Set(); D.fans.forEach(c => { if (!seenB.has(c.buyer)) { seenB.add(c.buyer); firsts.push(c); } });
  const top = a.releases.slice().sort((x, y) => y.tracks.reduce((n, t) => n + (t.issued || 0), 0) - x.tracks.reduce((n, t) => n + (t.issued || 0), 0))[0];
  const ladder = (list, steps, label, one) => { for (const n of steps) { const t = at(list, n); if (t) reached.push({ key: label + n, time: t, big: n.toLocaleString(), label: n === 1 && one ? one : label, rel: top }); else { next.push({ label: n === 1 && one ? one : label, n: n === 1 && one ? "" : n, have: list.length }); break; } } };
  ladder(D.fans, [1, 10, 25, 50, 100, 250, 500, 1000], "copies collected", "first copy collected");
  ladder(firsts, [5, 10, 25, 50, 100, 250], "collectors");
  const al = D.sales.find(s => s.album && !s.own); if (al) reached.push({ key: "album", time: al.c.time, big: "1st", label: `whole ${kindWord(relByKey.get(al.t.key))} sold`, rel: relByKey.get(al.t.key) });
  for (const n of [100, 250, 500, 1000, 2500, 5000, 10000]) { if (D.plays >= n) reached.push({ key: "plays" + n, time: 0, big: n.toLocaleString(), label: "Vibrr Radio plays", rel: top }); else { next.push({ label: "Vibrr Radio plays", n, have: D.plays }); break; } }
  a.releases.slice().sort((x, y) => y.created - x.created).slice(0, 2).forEach(r => reached.push({ key: "rel" + r.key, time: r.created, big: "NEW", label: `${kindWord(r)} out now: ${r.title}`, rel: r }));
  const plays = reached.filter(x => !x.time && x.key.startsWith("plays")); const keepPlays = plays.slice(-1);    // only the biggest plays milestone
  return { reached: reached.filter(x => !x.key.startsWith("plays") || keepPlays.includes(x)).sort((x, y) => (y.time || Date.now()) - (x.time || Date.now())), next };
}
function deskMilesHtml(ms) {
  return `<h2>Milestones</h2>
    <div class="ms-grid">${ms.reached.slice(0, 8).map(x => `<div class="ms-card"><b>${esc(x.big)}</b><span>${esc(x.label)}</span><small class="muted">${x.time ? date(x.time) : "reached"}</small><button class="btn ghost sm" data-card="${esc(x.key)}" data-safe>Make a share card</button></div>`).join("") || `<p class="muted">Your first milestone is your first collector.</p>`}</div>
    ${ms.next.length ? `<div class="sub-h">Next up</div><div class="ms-next">${ms.next.map(x => `<div><div class="small"><b>${x.n ? x.n.toLocaleString() + " " : "Your "}${esc(x.label)}</b> <span class="muted">· ${x.have.toLocaleString()} so far</span></div><div class="meter"><i style="width:${Math.min(100, 100 * x.have / (x.n || 1)).toFixed(1)}%"></i></div></div>`).join("")}</div>` : ""}
    <p class="muted small" style="margin:12px 0 0">Each card is a picture sized for an Instagram or Facebook post, made from your cover art.</p>`;
}

/* ---- a share card: 1080 x 1350, the cover art sharp, the number big ---- */
const loadImage = src => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = src; });
async function drawCard(a, x, withCover = true) {
  const W = 1080, H = 1350, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
  await Promise.all([document.fonts.load('120px "Cenotaph Titling"'), document.fonts.load("700 40px Inter")]).catch(() => {});
  g.fillStyle = "#060607"; g.fillRect(0, 0, W, H);
  const r = x.rel || a.releases[0], S = 760, X = (W - S) / 2, Y = 120;
  if (withCover && r) { try { const im = await loadImage(ipfs(r.img)); g.save(); g.beginPath(); g.roundRect(X, Y, S, S, 28); g.clip(); g.drawImage(im, X, Y, S, S); g.restore(); } catch { withCover = false; } }
  if (!withCover) { g.fillStyle = "#15151a"; g.beginPath(); g.roundRect(X, Y, S, S, 28); g.fill(); }
  try { const logo = await loadImage("icons/grant-g.svg"); g.drawImage(logo, 70, 48, 44, 44); } catch {}
  g.fillStyle = "#f4f4f6"; g.font = '600 26px Inter, sans-serif'; g.textBaseline = "middle"; g.fillText("GRANT MUSIC", 126, 71);
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.font = `${String(x.big).length > 4 ? 110 : 140}px "Cenotaph Titling", Georgia, serif`; g.fillText(String(x.big), W / 2, Y + S + 150);
  const lab = x.label.toUpperCase(); let fs = 40; g.font = `700 ${fs}px Inter, sans-serif`; while (g.measureText(lab).width > W - 140 && fs > 24) { fs -= 2; g.font = `700 ${fs}px Inter, sans-serif`; }
  g.fillText(lab, W / 2, Y + S + 212);
  g.fillStyle = "#a6a6b0"; g.font = '500 30px Inter, sans-serif'; g.fillText(`${a.name} · grantmusic.app`, W / 2, H - 62);
  return cv;
}
async function cardModal(a, x) {
  if (!x) return;
  const m = modal(`<div class="m-head"><div><h3>Share card</h3><div class="muted small">${esc(x.big)} ${esc(x.label)}</div></div><button class="x" data-mclose>&times;</button></div>
    <div class="m-body"><div class="card-prev muted">Making your card…</div></div>
    <div class="m-foot"><button class="btn ghost" data-mclose>Close</button><button class="btn ghost" id="cd-cap" data-safe>Copy a caption</button><a class="btn" id="cd-dl" href="#" download>Save the picture</a></div>`);
  let cv = await drawCard(a, x), url;
  try { url = cv.toDataURL("image/png"); } catch { cv = await drawCard(a, x, false); url = cv.toDataURL("image/png"); }
  $(".card-prev", m).innerHTML = `<img src="${url}" alt="">`;
  const file = `${slugify(a.name)}-${slugify(x.big + " " + x.label)}.png`;
  Object.assign($("#cd-dl", m), { href: url, download: file });
  const cap = x.key.startsWith("rel") ? `${x.rel.title} is out now on Grant Music. Collect it and the money goes straight to everyone who made it 🎸` :
    `${x.big} ${x.label} on Grant Music. Thank you to every single person who collected my music 🎸`;
  $("#cd-cap", m).onclick = () => copy(cap + "\n" + deskPageUrl(a), "Caption copied");
  if (navigator.canShare && navigator.share) { cv.toBlob(b => { const f = new File([b], file, { type: "image/png" }); if (navigator.canShare({ files: [f] }) && $("#cd-dl", m)) {
    $("#cd-dl", m).insertAdjacentHTML("beforebegin", `<button class="btn ghost" id="cd-share" data-safe>Share…</button>`); $("#cd-share", m).onclick = () => navigator.share({ files: [f], text: cap }).catch(() => {}); } }); }
}

/* ---- activity (Bandcamp's feed): every sale, resale, release and milestone, newest first ---- */
function deskActivity(a, D, ms) {
  const el = $("#dk-activity"); if (!el) return;
  const songA = t => t ? `<a href="#/passport/${enc(t.id)}">${esc(t.title)}</a>` : "a song";
  const ev = [
    ...D.sales.map(s => ({ time: s.c.time, html: `<span class="ev-i">◆</span>${acctLink(s.c.buyer)}${s.own ? ` <span class="pill">your own account</span>` : ""} collected ${s.album ? `the whole ${kindWord(relByKey.get(s.t.key))} <a href="#/passport/release/${enc(s.t.key)}">${esc(s.t.release)}</a> (${s.n} songs)` : songA(s.t)} · <b>${esc(money(s.price.n, s.price.sym))}</b>${s.c.via?.length ? ` <span class="muted">through ${acctLink(s.c.via[0])}'s curator link</span>` : ""}` })),
    ...D.resales.map(x => ({ time: x.time, html: `<span class="ev-i">⇄</span>${acctLink(x.seller)} sold their copy${x.mint ? ` #${x.mint}` : ""} of ${songA(x.t)} to ${acctLink(x.buyer)} · ${esc(money(x.amount, x.sym))}${x.royalty ? ` <span class="muted">(your royalty ${esc(usd(x.royalty))})</span>` : ""}` })),
    ...a.releases.map(r => ({ time: r.created, html: `<span class="ev-i">♪</span>You released <a href="#/release/${enc(r.key)}">${esc(r.title)}</a>` })),
    ...ms.reached.filter(x => x.time && !x.key.startsWith("rel")).map(x => ({ time: x.time + 1, html: `<span class="ev-i">★</span>Milestone: <b>${esc(x.big)} ${esc(x.label)}</b>` }))
  ].sort((x, y) => y.time - x.time);
  const list = n => ev.slice(0, n).map(e => `<div><span class="muted small">${date(e.time)}</span> ${e.html}</div>`).join("");
  el.innerHTML = `<h2>Latest activity</h2><div class="dk-log dk-feed">${list(10) || `<p class="muted">Nothing yet. Every collect shows here the moment it happens.</p>`}</div>${ev.length > 10 ? `<button class="btn ghost sm" id="dk-more" data-safe style="margin-top:10px">Show all ${ev.length}</button>` : ""}`;
  if ($("#dk-more")) $("#dk-more").onclick = () => { $(".dk-feed", el).innerHTML = list(ev.length); $("#dk-more").remove(); };
}
function deskTop(a, D) {
  const el = $("#dk-top"); if (!el) return;
  const songs = D.tids.map(id => byId.get(id)).filter(Boolean), score = t => (t.issued || 0) * 4 + (VR.byId.get(t.id)?.plays || 0);
  const top = songs.slice().sort((x, y) => score(y) - score(x)).slice(0, 6);
  el.innerHTML = `<h2>Top songs</h2>${top.map(t => `<a class="m-row" href="#/passport/${enc(t.id)}"><img src="${esc(ipfs(t.img))}" alt="" style="width:40px;height:40px;border-radius:8px;object-fit:cover"><span class="m-name"><b>${esc(t.title)}</b><small class="muted">${plural(t.issued || 0, "copy", "copies")} collected · ${plural(VR.byId.get(t.id)?.plays || 0, "Vibrr Radio play")}</small></span></a>`).join("")}
    <button class="btn ghost sm" data-safe style="margin-top:10px" onclick="document.querySelector('[data-dtab=music]').click()">See every song</button>`;
}

/* ---- every song (Spotify's song table) ---- */
function deskSongs(a, D) {
  const el = $("#dk-songs"); if (!el || !D) return;
  const rows = D.tids.map(id => byId.get(id)).filter(Boolean).map(t => ({ t, plays: VR.byId.get(t.id)?.plays || 0, collected: t.issued || 0, sales: D.perSong.get(t.id).sales, earned: D.perSong.get(t.id).earned,
    air: !!(DESK.air && DESK.air.has(t.id)), lyrics: !!lyricsOf(t).lyrics, isrc: String(t.d.isrc || "") }));
  const cols = [["title", "Song"], ["plays", "Vibrr Radio plays"], ["collected", "Collected"], ["earned", "Earned"], ["air", "On Grant Radio"], ["lyrics", "Lyrics"]];
  const k = DESK.sort, dir = k === "title" ? 1 : -1;
  rows.sort((x, y) => k === "title" ? x.t.title.localeCompare(y.t.title) : dir * ((+x[k]) - (+y[k])) || x.t.title.localeCompare(y.t.title));
  el.innerHTML = `<h2>Every song <span class="n">${rows.length}</span></h2>
    <div class="tbl-wrap"><table class="dk-table"><thead><tr>${cols.map(([c, l]) => `<th${c === "title" ? "" : ` class="num"`}><button data-sort="${c}" data-safe${c === k ? ` class="on"` : ""}>${l}${c === k ? " ↓" : ""}</button></th>`).join("")}</tr></thead>
      <tbody>${rows.map(x => `<tr><td><a class="dk-song" href="#/passport/${enc(x.t.id)}"><img loading="lazy" src="${esc(ipfs(x.t.img))}" alt=""><span><b>${esc(x.t.title)}</b><small class="muted">${esc(x.t.release)}${x.isrc ? ` · ${esc(x.isrc)}` : ""}</small></span></a></td>
        <td class="num">${x.plays.toLocaleString()}</td><td class="num">${x.collected.toLocaleString()}</td><td class="num">${x.earned ? esc(usd(x.earned)) : "–"}</td>
        <td class="num">${DESK.air === null ? `<span class="muted">…</span>` : x.air ? "✓ On air" : `<span class="muted">–</span>`}</td><td class="num">${x.lyrics ? "✓" : `<a class="muted" href="#/passport/${enc(x.t.id)}">add</a>`}</td></tr>`).join("")}</tbody></table></div>
    <p class="muted small" style="margin:12px 0 0">Earned = what each song's sales brought in before the split, an album sale shared across its songs. Plays come from Vibrr Radio's feed; plays on Grant Music itself are next (they need Vibrr to keep the count).</p>`;
  $$("[data-sort]", el).forEach(b => b.onclick = () => { DESK.sort = b.dataset.sort; deskSongs(a, DESK.data); });
}

/* ---- earnings by month (Unchained's royalties chart): stacked bars, one axis, US$ ---- */
const EARN_SERIES = [["single", "Single songs", "#338ced"], ["album", "Albums and EPs", "#e76624"], ["resale", "Resale royalties", "#00a888"]];
function deskEarn(D) {
  const el = $("#dk-earn"); if (!el) return;
  const key = ms => { const d = new Date(ms); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  const first = Math.min(...[...D.sales.map(s => s.c.time), ...D.resales.map(x => x.time)].filter(Boolean), Date.now());
  const months = [], d0 = new Date(first); d0.setDate(1);
  for (const d = new Date(d0.getFullYear(), d0.getMonth(), 1); d <= new Date(); d.setMonth(d.getMonth() + 1)) months.push({ k: key(d), d: new Date(d), single: 0, album: 0, resale: 0 });
  const byK = new Map(months.map(x => [x.k, x]));
  D.sales.forEach(s => { const x = byK.get(key(s.c.time)); if (x) x[s.album ? "album" : "single"] += s.toAll; });
  D.resales.forEach(r => { const x = byK.get(key(r.time)); if (x) x.resale += r.royalty; });
  const total = months.reduce((n, x) => n + x.single + x.album + x.resale, 0);
  const label = x => x.d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
  if (!total) { el.innerHTML = `<h2>Earnings by month</h2><p class="muted">Nothing yet. Your first sale starts the chart.</p>`; return; }
  const W = 760, H = 260, L = 54, R = 10, T = 12, B = 34, iw = W - L - R, ih = H - T - B;
  const max = Math.max(...months.map(x => x.single + x.album + x.resale)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(s => max / s <= 4) || Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step, y = v => T + ih - ih * v / top, bw = Math.min(46, iw / months.length * 0.62), gap = iw / months.length;
  const ticks = []; for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const bars = months.map((x, i) => { let base = 0; const cx = L + gap * i + gap / 2, parts = EARN_SERIES.filter(([k]) => x[k] > 0);
    const segs = parts.map(([k, , col], j) => { const y0 = y(base), y1 = y(base + x[k]); base += x[k]; const h = Math.max(1, y0 - y1 - (j ? 2 : 0)), yy = y1;
      const last = j === parts.length - 1, r = Math.min(4, h, bw / 2), x0 = cx - bw / 2;
      return last ? `<path fill="${col}" d="M${x0},${yy + h}V${yy + r}Q${x0},${yy} ${x0 + r},${yy}H${x0 + bw - r}Q${x0 + bw},${yy} ${x0 + bw},${yy + r}V${yy + h}Z"/>` : `<rect fill="${col}" x="${x0}" y="${yy}" width="${bw}" height="${h}"/>`; }).join("");
    return `<g class="eb" data-i="${i}">${segs}<rect class="hit" x="${L + gap * i}" y="${T}" width="${gap}" height="${ih}" fill="transparent"/></g>`; }).join("");
  const xl = months.map((x, i) => (months.length <= 8 || i % Math.ceil(months.length / 8) === 0) ? `<text x="${L + gap * i + gap / 2}" y="${H - 12}" text-anchor="middle">${esc(x.d.toLocaleDateString(undefined, { month: "short" }))}${x.d.getMonth() === 0 || i === 0 ? " " + String(x.d.getFullYear()).slice(2) : ""}</text>` : "").join("");
  el.innerHTML = `<h2>Earnings by month</h2>
    <div class="earn-head"><div><b class="earn-big">${esc(usd(total))}</b><span class="muted small"> paid to everyone who made the songs since ${esc(label(months[0]))}</span></div><button class="btn ghost sm" id="earn-tbl" data-safe>Show as a table</button></div>
    <div class="legend">${EARN_SERIES.map(([, l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join("")}</div>
    <div class="chart-box"><svg class="earn-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Earnings by month, US dollars">
      ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v ? "$" + v.toLocaleString() : "0"}</text>`).join("")}
      ${bars}${xl}</svg><div class="tip" hidden></div></div>
    <div class="earn-table" hidden><table class="dk-table"><thead><tr><th>Month</th>${EARN_SERIES.map(([, l]) => `<th class="num">${l}</th>`).join("")}<th class="num">Total</th></tr></thead>
      <tbody>${months.slice().reverse().map(x => `<tr><td>${esc(label(x))}</td>${EARN_SERIES.map(([k]) => `<td class="num">${x[k] ? esc(usd(x[k])) : "–"}</td>`).join("")}<td class="num"><b>${esc(usd(x.single + x.album + x.resale))}</b></td></tr>`).join("")}</tbody></table></div>
    <p class="muted small" style="margin:12px 0 0">Sales count what went to the people on each split (Vibrr's fee and curator shares left out). Resale royalties go to the account that released the song. XPR amounts are shown at today's price.</p>`;
  const box = $(".chart-box", el), tip = $(".tip", el);
  $$(".eb", el).forEach(g => { const x = months[+g.dataset.i];
    g.onmouseenter = g.onmousemove = e => { const bb = box.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(label(x))}</b>${EARN_SERIES.map(([k, l, c]) => `<div><i style="background:${c}"></i>${l}<span>${x[k] ? esc(usd(x[k])) : "–"}</span></div>`).join("")}<div class="tt"><span>Total</span><span>${esc(usd(x.single + x.album + x.resale))}</span></div>`;
      tip.hidden = false; const tx = Math.min(e.clientX - bb.left + 14, bb.width - tip.offsetWidth - 4); tip.style.left = Math.max(4, tx) + "px"; tip.style.top = Math.max(0, e.clientY - bb.top - tip.offsetHeight - 10) + "px"; g.classList.add("on"); };
    g.onmouseleave = () => { tip.hidden = true; g.classList.remove("on"); }; });
  $("#earn-tbl").onclick = () => { const t = $(".earn-table", el), show = t.hidden; t.hidden = !show; box.hidden = show; $(".legend", el).hidden = show; $("#earn-tbl").textContent = show ? "Show as a chart" : "Show as a table"; };
}

/* ---- splits (Unchained): your own releases, and other artists' songs you're on ---- */
function deskSplits(a, D, m, rels) {
  const el = $("#dk-splits"); if (!el) return;
  const mine = new Set(D.tids), onOthers = new Map();
  for (const [tid, sp] of CHAIN.splits) { if (mine.has(tid)) continue; const i = sp.wallets.indexOf(m); if (i < 0) continue; const t = byId.get(tid); if (!t) continue;
    const k = t.key; if (!onOthers.has(k)) onOthers.set(k, { r: relByKey.get(k), tids: [], pct: new Set() }); onOthers.get(k).tids.push(tid); onOthers.get(k).pct.add(+(sp.bps[i] / 100).toFixed(2)); }
  const others = [...onOthers.values()].filter(x => x.r).map(x => ({ ...x, got: relSales(x.tids, m).you }));
  const sumMap = mp => [...mp.entries()].reduce((n, [sym, v]) => n + usdOf({ n: v, sym }), 0);
  const fromOthers = others.reduce((n, x) => n + sumMap(x.got), 0);
  const yourPct = r => { const s = r.tracks.map(t => CHAIN.splits.get(t.id)).filter(Boolean).map(sp => sp.wallets.indexOf(m) > -1 ? +(sp.bps[sp.wallets.indexOf(m)] / 100).toFixed(2) : 0);
    if (!s.length) return "not locked in yet"; const u = [...new Set(s)]; return u.length === 1 ? `you get ${u[0]}%` : `you get ${Math.min(...u)}–${Math.max(...u)}% (differs by song)`; };
  el.innerHTML = `<h2>Splits</h2>
    <div class="totals"><div class="stat"><b>${esc(usd(D.toYou))}</b><span>to you from your releases</span></div><div class="stat"><b>${esc(usd(fromOthers))}</b><span>to you from other artists' songs</span></div><div class="stat"><b>${esc(usd(Math.max(0, D.toAll - D.toYou)))}</b><span>to the others on your splits</span></div></div>
    <div class="sub-h">Your releases</div>
    <div class="dk-log">${rels.map(r => `<div class="dk-sp"><a href="#/passport/release/${enc(r.key)}"><b>${esc(r.title)}</b></a> <span class="muted small">· ${yourPct(r)}</span><div class="small">${deskSplit(r)}</div></div>`).join("")}</div>
    <div class="sub-h">Splits you're on</div>
    ${others.length ? `<div class="dk-log">${others.map(x => `<div class="dk-sp"><a href="#/passport/release/${enc(x.r.key)}"><b>${esc(x.r.title)}</b></a> <span class="muted small">by ${esc(x.r.artist)} · ${[...x.pct].join("/")}% · ${plural(x.tids.length, "song")}</span><div class="small">Paid to you: <b>${esc(usd(sumMap(x.got)))}</b></div></div>`).join("")}</div>`
      : `<p class="muted" style="margin:0">You're not on any other artist's split yet. When someone adds @${esc(m)} to a song's split (a guitar part, a co-write), it shows here with what it's paid you.</p>`}
    <p class="muted small" style="margin:12px 0 0">Each person owns their slice of a split: nobody can change your share without your OK. Every payout lands in each wallet the moment a sale happens.</p>`;
}
function deskPayments(D, m) {
  const el = $("#dk-sales"); if (!el) return;
  const rows = D.sales.slice().reverse();
  el.innerHTML = `<h2>Every payment <span class="n">${rows.length}</span></h2>
    ${rows.length ? `<div class="tbl-wrap"><table class="dk-table"><thead><tr><th>Date</th><th>What</th><th>Collector</th><th class="num">Price</th><th class="num">To you</th><th class="num">Receipt</th></tr></thead><tbody>
      ${rows.map(s => `<tr><td>${date(s.c.time)}</td><td>${s.album ? `${esc(s.t.release)} <span class="muted small">(whole ${kindWord(relByKey.get(s.t.key))})</span>` : `<a href="#/passport/${enc(s.t.id)}">${esc(s.t.title)}</a>`}</td><td>${acctLink(s.c.buyer)}${s.own ? ` <span class="muted small">(yours)</span>` : ""}</td>
        <td class="num">${esc(money(s.price.n, s.price.sym))}</td><td class="num">${s.toYou ? esc(usd(s.toYou)) : "–"}</td><td class="num"><a target="_blank" rel="noopener" href="${EXPLORER}/transaction/${enc(s.c.trx)}">View ↗</a></td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">No sales through Vibrr's split contract yet.</p>`}
    <p class="muted small" style="margin:12px 0 0">Every sale pays out on chain the moment it happens, so this is a record, not money waiting to be paid. Each receipt opens the transaction on the XPR explorer.</p>`;
}

/* ---- the UPC and every ISRC, ready to copy (Unchained's release page) ---- */
function deskCodes(r) {
  if (!r) return;
  const upc = String(r.d?.upc || r.tracks[0]?.d.upc || "").trim(), rows = r.tracks.map(t => [t.title, String(t.d.isrc || "").trim()]);
  const all = [`${r.title}${upc ? ` · UPC ${upc}` : ""}`, ...rows.map(([n, i]) => `${n}: ${i || "no ISRC"}`)].join("\n");
  const m = modal(`<div class="m-head"><div><h3>Codes</h3><div class="muted small">${esc(r.title)}</div></div><button class="x" data-mclose>&times;</button></div>
    <div class="m-body"><div class="dk-codes"><div><span>UPC</span><b class="mono">${upc ? esc(upc) : `<span class="muted">none minted</span>`}</b>${upc ? `<button class="btn ghost sm" data-cp="${esc(upc)}">Copy</button>` : ""}</div>
      ${rows.map(([n, i]) => `<div><span>${esc(n)}</span><b class="mono">${i ? esc(i) : `<span class="muted">no ISRC</span>`}</b>${i ? `<button class="btn ghost sm" data-cp="${esc(i)}">Copy</button>` : ""}</div>`).join("")}</div></div>
    <div class="m-foot"><button class="btn ghost" data-mclose>Close</button><button class="btn" id="cd-all">Copy them all</button></div>`);
  $$("[data-cp]", m).forEach(b => b.onclick = () => copy(b.dataset.cp, "Copied"));
  $("#cd-all", m).onclick = () => copy(all, "All the codes are copied");
}

/* ---- Artist Pick (Spotify): pin a release with a note, and an end date if you like ---- */
function deskPick(a, p, ed) {
  const pk = p.pick, r = pk?.release && a.releases.find(x => x.title.toLowerCase() === String(pk.release).toLowerCase()), live = r && pickLive(pk);
  return `<h2>Artist Pick</h2>
    ${r ? `<div class="m-row" style="cursor:default"><img src="${esc(ipfs(r.img))}" alt="" style="width:56px;height:56px;border-radius:10px;object-fit:cover"><span class="m-name"><b>${esc(r.title)}</b>
      <small class="muted">${pk.note ? `“${esc(pk.note)}”` : "No note"}</small><small class="muted">${live ? (pk.until ? `On your page until ${date(new Date(pk.until + "T12:00:00").getTime())}` : "On your page, no end date") : `Ended ${date(new Date(pk.until + "T12:00:00").getTime())}: not showing`}</small></span></div>`
      : `<p class="muted" style="margin:0">Nothing pinned. Your pick sits at the top of your page, with a note to fans: a new single, a gig, a song that means something right now.</p>`}
    <div class="actions" style="margin:12px 0 0">${ed ? `<button class="btn ghost sm" data-dk="pick">${r ? "Change your pick" : "Pin a release"}</button>` : `<span class="muted small">Stats-only helpers can't change it</span>`}</div>`;
}
function pickModal(a) {
  const p = profileOf(a.name), pk = p.pick || {};
  const m = modal(`<div class="m-head"><div><h3>Artist Pick</h3><div class="muted small">${esc(a.name)}</div></div><button class="x" data-mclose>&times;</button></div>
    <div class="m-body"><label>Pin a release<select id="pk-rel"><option value="">None</option>${a.releases.map(r => `<option${String(pk.release || "").toLowerCase() === r.title.toLowerCase() ? " selected" : ""}>${esc(r.title)}</option>`).join("")}</select></label>
      <label>A note for fans<input id="pk-note" maxlength="160" value="${esc(pk.note || "")}" placeholder="Out now. Recorded live in one take."></label>
      <label>Show it until (leave empty to keep it up)<input id="pk-until" type="date" min="${todayIso()}" value="${esc(pk.until || "")}"></label></div>
    <div class="m-foot"><button class="btn ghost" data-mclose>Cancel</button><button class="btn" id="pk-go">Save</button></div>`);
  $("#pk-go", m).onclick = () => { const rel = $("#pk-rel", m).value, x = store.get("profile:" + a.name, null) || {};
    x.pick = rel ? { release: rel, note: $("#pk-note", m).value.trim(), until: $("#pk-until", m).value || "" } : null; store.set("profile:" + a.name, x);
    deskSave(a, deskOf(a), rel ? `pinned ${rel}${x.pick.until ? ` until ${x.pick.until}` : ""}` : "took the Artist Pick down"); closeModal(); toast(rel ? "Pinned on your page" : "Artist Pick taken down"); route(true); };
}

/* ---- free plays: 3 is the standard; the release account can raise it or turn the limit off ---- */
function deskFree(a, p, rel) {
  const v = p.freePlays === "off" ? "off" : String(Math.max(FREE_PLAYS, +p.freePlays || FREE_PLAYS)), opts = [["3", "3 (the standard)"], ["5", "5"], ["10", "10"], ["25", "25"], ["off", "No limit"]];
  return `<h2>Free plays</h2>
    <p style="margin-top:0">${v === "off" ? "No limit: anyone can play your songs as often as they like." : `Every song someone picks gets <b>${v} full plays</b> free, then they're asked to collect it.`}</p>
    ${rel ? `<div class="dk-row"><select id="dk-free-n">${opts.map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${l}</option>`).join("")}</select><button class="btn sm" id="dk-free-go">Save</button></div>` : `<p class="muted small">Only the release account changes this.</p>`}
    <p class="muted small" style="margin:12px 0 0">Whole songs, never short clips. Grant Radio is always free, whatever you choose, and people who own a song play it without limit. It can't go below 3.</p>`;
}

const atList = l => l.map(x => "@" + esc(x)).join(", ").replace(/, ([^,]*)$/, " and $1");

function deskControl(a, d, m, rel, releasers) {
  return `<h2>Who looks after this page</h2>
    <div class="mem-list">${releasers.map(x => `<div class="mem">${av(x)}<div class="mem-m"><b><a href="#/u/${enc(x)}">@${esc(x)}</a></b> <span class="pill hot">Release account</span>${x === m ? ` <span class="pill">You</span>` : ""}
        <div class="muted small">Creative control: the page, the releases, hiding a release</div></div><div></div></div>`).join("")}
      ${d.helpers.map(h => `<div class="mem">${av(h.acc)}<div class="mem-m"><b><a href="#/u/${enc(h.acc)}">@${esc(h.acc)}</a></b> <span class="pill">Helper</span>${h.acc === m ? ` <span class="pill">You</span>` : ""}
        <div class="muted small">Added ${date(h.at)}. ${h.role === "stats" ? "Stats only: sees the desk, changes nothing" : "Page editor: edits the page, lyrics, credits and the Artist Pick"}</div></div>
        <div class="mem-a">${rel ? `<select data-role="${esc(h.acc)}" aria-label="What @${esc(h.acc)} can do"><option value="editor"${h.role === "stats" ? "" : " selected"}>Page editor</option><option value="stats"${h.role === "stats" ? " selected" : ""}>Stats only</option></select><button class="btn ghost sm" data-unhelp="${esc(h.acc)}">Remove</button>` : h.acc === m ? `<button class="btn ghost sm" data-unhelp="${esc(m)}">Stop helping</button>` : ""}</div></div>`).join("")}</div>
    ${rel ? `<div class="sub-h">Add a helper</div><div class="dk-row"><input id="dk-help-acc" maxlength="12" placeholder="Their XPR account" autocomplete="off" spellcheck="false"><select id="dk-help-role" aria-label="What they can do"><option value="editor">Page editor</option><option value="stats">Stats only</option></select><button class="btn sm" id="dk-help-go">Add</button></div>
      <div class="err" id="dk-help-err"></div><p class="muted small" style="margin:0">A manager, say. A <b>page editor</b> edits your page, lyrics, credits and Artist Pick. <b>Stats only</b> sees the desk (sales, splits, every song) and changes nothing. No helper can hide releases, add helpers or touch anyone's pay.</p>` : ""}
    <details class="tech-d" style="margin-top:14px"><summary>How it works</summary><ul class="dk-rules">
      <li>The account that releases the music has creative control: the page, the releases, and hiding a release, with one signature.</li>
      <li>Nothing on this desk changes anyone's pay. The split lives on chain, and each person owns their slice.</li>
      <li>Hiding a release stops new sales. When a new version replaces it, the same split comes across and old links forward to it. Nobody's share changes without their OK.</li>
      <li>Lost wallet: your backup account, or ID-verified recovery after 7 days' notice, the same as the split.</li>
      <li>Falling out: anyone on a release's split can raise a dispute. Grant Music freezes changes to the page while it's sorted, and the history shows every change.</li>
      <li>Bands: release from a band account, not one member's own wallet.</li></ul></details>`;
}

function deskGuard() {
  if (deskCanAct()) return;
  $$("#view .desk-tab button:not([data-safe])").forEach(b => b.onclick = e => { e.preventDefault(); toast("Sign in with WebAuth to make changes"); accountMenu(); });
  $$("#view .desk-tab input, #view .desk-tab select").forEach(x => x.disabled = true);
}

function relSales(tids, acc) {          // sales of these songs from the payment record; a whole-album sale sits on every one of its songs, so count it once
  const seen = new Set(), sales = [], all = new Map(), you = new Map(), add = (map, q) => map.set(q.sym, (map.get(q.sym) || 0) + q.n);
  let copies = 0, resold = 0;
  for (const tid of new Set(tids)) {
    resold += (CHAIN.resales.get(tid) || []).length;
    for (const c of CHAIN.collects.get(tid) || []) {
      copies++; if (seen.has(c.trx)) continue; seen.add(c.trx);
      (c.album ? c.album.outs : c.outs).forEach(o => { if (outRole(o, c)) return; add(all, o.q); if (acc && o.acc === acc) add(you, o.q); });
      sales.push({ c, t: byId.get(tid) });
    }
  }
  sales.sort((x, y) => y.c.time - x.c.time);
  return { copies, resold, sales, all, you };
}

function deskSplit(r) {
  if (!CHAIN.ok) return `<span class="muted">couldn't check right now</span>`;
  const sp = r.tracks.map(t => CHAIN.splits.get(t.id));
  if (sp.every(s => !s)) return `<span class="muted">not locked in on chain yet, so sales go to the artist</span>`;
  const key = s => s ? s.wallets.map((w, i) => w + ":" + s.bps[i]).join(",") : "";
  if (new Set(sp.map(key)).size > 1) return `<span class="muted">differs by song: see each song's Passport</span>`;
  return sp[0].wallets.map((w, i) => `@${esc(w)} ${+(sp[0].bps[i] / 100).toFixed(2)}%`).join(" · ");
}

async function deskRadio(a, rels, tok) {
  const cols = [...new Set(rels.map(r => r.collection))], tids = new Set(rels.flatMap(r => r.tracks.map(t => t.id)));
  let on = null;
  try { const r = await fetch(`https://api.vibrr.ai/api/radio/tracks?limit=100&sort=latest&collection=${cols.map(enc).join(",")}`); if (r.ok) on = ((await r.json()).tracks || []).filter(x => tids.has(String(x.template_id))); } catch {}
  const el = $("#dk-radio"); if (!el || tok !== DESK.tok) return;
  DESK.air = on ? new Set(on.map(x => String(x.template_id))) : null;
  const k = $("#k-air b"); if (k) k.textContent = on ? on.length.toLocaleString() : "–";
  if (on) rels.forEach((r, i) => { const n = r.tracks.filter(t => DESK.air.has(t.id)).length, p = $("#dk-air-" + i); if (p && n) { p.hidden = false; p.className = "pill hot"; p.textContent = `◉ ${n} on Grant Radio`; } });
  if (on && DESK.data) deskSongs(a, DESK.data);
  const subs = store.get("radioSubs", []).filter(s => tids.has(String(s.id)) && !(on || []).some(x => String(x.template_id) === String(s.id)));
  const row = (t, note) => t ? `<a class="m-row" href="#/passport/${enc(t.id)}"><img src="${esc(ipfs(t.img))}" alt="" style="width:40px;height:40px;border-radius:8px;object-fit:cover"><span class="m-name"><b>${esc(t.title)}</b><small class="muted">${esc(note)}</small></span></a>` : "";
  el.innerHTML = `<h2>Grant Radio${on ? ` <span class="n">${on.length} on air</span>` : ""}</h2>
    ${on === null ? `<p class="muted">Couldn't check Grant Radio right now.</p>` : on.length ? on.map(x => row(byId.get(String(x.template_id)), x.album_title || "")).join("") : `<p class="muted">None of your songs are on air yet.</p>`}
    ${subs.length ? `<div class="sub-h">Waiting for our listeners</div>${subs.map(s => row(byId.get(String(s.id)), `Submitted ${date(s.at)}`)).join("")}` : ""}
    <p class="muted small" style="margin:12px 0">You submit up to 3 songs a release, and our listeners choose which go on air, for 3 months at a time. While Grant Radio is starting out, listeners can take more of a release's best songs.</p>
    <a class="btn ghost sm" href="#/radio/submit">Submit songs</a>`;
}

VIEWS.desk = (parts, rest) => deskPage(rest);
