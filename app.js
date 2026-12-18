// Crown Nemesis: Jared's personal story workspace.
// The key below is Supabase's *publishable* key, public by design. What each visitor can do is decided by
// Row Level Security in the database: everyone can read public rows, only users listed in `admins` can write.
const SUPABASE_URL = "https://nzqkcnatjucamtpkrjml.supabase.co";
const SUPABASE_KEY = "sb_publishable_55qpezHAtmhYlrlJLA45wQ__adoQnsP";
const BUCKET = "story-images";

// Only these are shown on the site. The other pages (gods, crowns, places, drafts, gallery, lore, production, updates)
// still exist in the code and the database for Claude's reference, but are not reachable from the front end.
const SECTIONS = [
  ["episodes", "Episodes", "script"],
  ["characters", "Characters", "users"],
  ["map", "Map", "map-2"],
  ["timeline", "Timeline", "timeline"],
];

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Accepts full http(s) links, or repo-relative image paths like "img/characters/nemesis.webp".
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") || /^img\/[a-z0-9_\-\/.]+$/i.test(u || "") ? esc(u) : "");
const label = (s) => esc(String(s || "").replace(/[_-]/g, " "));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Tabler icon (files live in /icons/outline and /icons/filled). Never draw custom icons.
const ic = (name, kind = "outline", cls = "") => `<i class="ti ${cls}" style="--i:url(icons/${kind}/${name}.svg)" aria-hidden="true"></i>`;

/* ===================== Auth + API ===================== */
const SESSION_KEY = "cn_session";
let session = null;
try { session = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { session = null; }
let isAdmin = false;
const saveSession = (s) => { session = s; s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); };
const fromTokenResponse = (t) => ({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at || Math.floor(Date.now() / 1000) + (t.expires_in || 3600), email: t.user?.email || session?.email });

async function authCall(path, body, method = "POST", bearer) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.msg || j.error_description || j.message || `Error ${r.status}`);
  return j;
}

async function accessToken() {
  if (!session) return null;
  if (session.expires_at * 1000 - Date.now() > 60000) return session.access_token;
  try {
    saveSession(fromTokenResponse(await authCall("token?grant_type=refresh_token", { refresh_token: session.refresh_token })));
    return session.access_token;
  } catch {
    saveSession(null);
    isAdmin = false;
    return null;
  }
}

// Counts this page's own writes in flight, so live sync (sync.js) never redraws in the middle of a save.
const WRITES = { n: 0, last: 0 };
async function api(path, opts = {}) {
  if ((opts.method || "GET") === "GET") return apiCall(path, opts);
  WRITES.n++;
  try { return await apiCall(path, opts); } finally { WRITES.n--; WRITES.last = Date.now(); }
}
async function apiCall(path, { method = "GET", body, headers = {} } = {}) {
  const t = await accessToken();
  const h = { apikey: SUPABASE_KEY, ...(t ? { Authorization: `Bearer ${t}` } : {}), ...headers };
  let payload = body;
  if (body !== undefined && !(body instanceof Blob)) { h["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const r = await fetch(SUPABASE_URL + path, { method, headers: h, body: payload });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.message || j.error || j.msg || `Error ${r.status}`);
  }
  return r.status === 204 ? null : r.json().catch(() => null);
}
const get = (table, query = "select=*") => api(`/rest/v1/${table}?${query}`);
const REP = { Prefer: "return=representation" };
const db = {
  insert: (t, row) => api(`/rest/v1/${t}`, { method: "POST", body: row, headers: REP }).then((r) => r[0]),
  update: (t, id, row) => api(`/rest/v1/${t}?id=eq.${id}`, { method: "PATCH", body: row, headers: REP }).then((r) => r[0]),
  remove: (t, id) => api(`/rest/v1/${t}?id=eq.${id}`, { method: "DELETE" }),
  setting: (key, value) => api(`/rest/v1/site_settings?on_conflict=key`, { method: "POST", body: { key, value }, headers: { Prefer: "resolution=merge-duplicates" } }),
};

/* ===================== Data ===================== */
const D = {};
let cur = null;
const ui = { filter: "all", q: "", cls: "", from: "", ep: null, cols: localStorage.getItem("cn_cols") === "1", ci: 0 };

async function load() {
  const [characters, locations, gods, crowns, relationships, chapters, events, notes, images, cc, settings, versions, fragments, steps, ecc, maps, pins, lvers, cplaces, frames] = await Promise.all([
    get("characters", "select=*&order=sort_order,name"),
    get("locations", "select=*&order=name"),
    get("gods", "select=*&order=name"),
    get("crowns", "select=*&order=name"),
    get("relationships", "select=*&order=id"),
    get("chapters", "select=*&order=season,number"),
    get("timeline_events", "select=*&order=sort_order"),
    get("notes", "select=*&order=id"),
    get("images", "select=*&order=sort_order,id"),
    get("chapter_characters", "select=*"),
    get("site_settings", "select=*").catch(() => []),
    get("story_versions", "select=*&order=sort_order,id").catch(() => []),
    get("fragments", "select=*&order=sort_order,id").catch(() => []),
    get("production_steps", "select=*&order=plan.desc,sort_order").catch(() => []),
    get("timeline_event_characters", "select=*").catch(() => []),
    get("map_versions", "select=*&order=sort_order,id").catch(() => []),
    get("map_pins", "select=*").catch(() => []),
    get("location_versions", "select=*&order=id").catch(() => []),
    get("character_places", "select=*&order=id").catch(() => []),
    get("script_frames", "select=*&order=sort_order,id").catch(() => []),
  ]);
  Object.assign(D, { characters, locations, gods, crowns, relationships, chapters, events, notes, images, cc, versions, fragments, steps, ecc, maps, pins, lvers, cplaces, frames });
  D.set = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  D.char = Object.fromEntries(characters.map((c) => [c.id, c]));
  D.slug = Object.fromEntries(characters.map((c) => [c.slug, c]));
  D.loc = Object.fromEntries(locations.map((l) => [l.id, l]));
  D.chap = Object.fromEntries(chapters.map((c) => [c.id, c]));
}
async function checkAdmin() {
  isAdmin = false;
  if (!(await accessToken())) return;
  try { isAdmin = (await get("admins", "select=user_id")).length > 0; } catch { isAdmin = false; }
}

// When a dialog opens, put focus on the dialog itself: otherwise the first button (Back) shows a focus ring.
const _showModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () {
  if (!this.hasAttribute("tabindex")) this.setAttribute("tabindex", "-1");
  _showModal.call(this);
  if (document.activeElement && document.activeElement !== this && document.activeElement.matches?.("button,a")) this.focus({ preventScroll: true });
};

// Confirmation pop-up for anything destructive. Resolves true (confirmed) or false (cancelled / Esc / tap outside).
function askConfirm({ title, text = "", ok = "Delete", icon = "trash" }) {
  return new Promise((resolve) => {
    let d = $("#confirm");
    if (!d) { d = document.createElement("dialog"); d.id = "confirm"; d.setAttribute("aria-labelledby", "cf-title"); document.body.appendChild(d); }
    d.innerHTML = `<div class="cf"><h2 id="cf-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ""}<div class="cf-act"><button class="btn" type="button" data-no>Cancel</button><button class="btn cf-yes" type="button" data-yes>${ic(icon)}<span>${esc(ok)}</span></button></div></div>`;
    let done = false;
    const end = (v) => { if (done) return; done = true; d.removeEventListener("click", onClick); d.removeEventListener("close", onClose); if (d.open) d.close(); resolve(v); };
    const onClick = (e) => { if (e.target.closest("[data-yes]")) end(true); else if (e.target.closest("[data-no]") || e.target === d) end(false); };
    const onClose = () => end(false);
    d.addEventListener("click", onClick); d.addEventListener("close", onClose);
    d.showModal();
  });
}

// A dialog with one button per option; resolves to the chosen value, or null when cancelled.
function askChoice({ title, text = "", options }) {
  return new Promise((resolve) => {
    let d = $("#confirm");
    if (!d) { d = document.createElement("dialog"); d.id = "confirm"; d.setAttribute("aria-labelledby", "cf-title"); document.body.appendChild(d); }
    d.innerHTML = `<div class="cf"><h2 id="cf-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ""}<div class="cf-list">${options.map((o, i) => `<button class="btn" type="button" data-opt="${i}">${o.icon ? ic(o.icon) : ""}<span>${esc(o.label)}</span></button>`).join("")}</div><div class="cf-act"><button class="btn" type="button" data-no>Cancel</button></div></div>`;
    let done = false;
    const end = (v) => { if (done) return; done = true; d.removeEventListener("click", onClick); d.removeEventListener("close", onClose); if (d.open) d.close(); resolve(v); };
    const onClick = (e) => { const b = e.target.closest("[data-opt]"); if (b) end(options[Number(b.dataset.opt)].value); else if (e.target.closest("[data-no]") || e.target === d) end(null); };
    const onClose = () => end(null);
    d.addEventListener("click", onClick); d.addEventListener("close", onClose);
    d.showModal();
  });
}

/* ===================== Building blocks ===================== */
const KIND_TONE = {
  god: ["var(--ink)", "#fff"],
  mortal: ["var(--soft)", "var(--ink)"],
  divine_helper: ["var(--accent-soft)", "var(--accent-ink)"],
  wanderer: ["var(--line)", "var(--ink)"],
  other: ["var(--soft)", "var(--ink)"],
};
const toneStyle = (c) => { const [bg, fg] = KIND_TONE[c?.kind] || KIND_TONE.other; return `--tone:${bg};--tone-ink:${fg}`; };
const initial = (c) => esc((c.name || "?").replace(/^(Lord|Lady|King|Queen|Prince|Princess)\s+/i, "")[0] || "?");
const photo = (c) => { const u = safeUrl(c.portrait_url || D.images.find((i) => i.character_id === c.id)?.url); return u ? `<img src="${u}" alt="${esc(c.name)}" loading="lazy" decoding="async">` : ""; };
const dot = (c) => `<span class="dot" style="${toneStyle(c)}">${photo(c) || initial(c)}</span>`;
const tags = (c) => {
  const out = [];
  if (c.kind) out.push(`<span class="tag ${c.kind === "god" ? "is-god" : ""}">${label(c.kind)}</span>`);
  if (c.status && c.status !== "alive") out.push(`<span class="tag ${esc(c.status)}">${label(c.status)}</span>`);
  return out.length ? `<div class="tags">${out.join("")}</div>` : "";
};
const publicNotes = (cat) => D.notes.filter((n) => n.category === cat);
const open = (slug, inner, cls = "") => `<button class="${cls}" type="button" data-open="${esc(slug)}">${inner}</button>`;
const editBtn = (table, id, extra = "") => (isAdmin ? `<button class="edit-btn ${extra}" type="button" data-edit="${table}:${id}" aria-label="Edit">${ic("pencil")}</button>` : "");
const newBtn = (table, text) => (isAdmin ? `<button class="btn primary" type="button" data-new="${table}">${ic("plus")} ${text}</button>` : "");
const pageHead = (title, count, action = "") => `<header class="page-head"><div><h1 class="page-title">${esc(title)}</h1>${count ? `<p class="count">${esc(count)}</p>` : ""}</div>${action}</header>`;
const emptyBox = (text, table, btnText) => `<div class="empty"><p>${esc(text)}</p>${newBtn(table, btnText)}</div>`;
const ago = (iso) => {
  const s = (new Date(iso) - Date.now()) / 1000;
  const f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [u, n] of [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]]) if (Math.abs(s) >= n) return f.format(Math.round(s / n), u);
  return "just now";
};

/* ===================== Pages ===================== */
function home() {
  const big = [
    ["episodes", "Episodes", "script", "green", plural(D.chapters.length, "episode", "episodes")],
    ["characters", "Characters", "users", "yellow", plural(D.characters.length, "character", "characters")],
    ["map", "Map", "map-2", "blue", "The world, country by country"],
    ["timeline", "Timeline", "timeline", "red", plural(D.events.length, "event", "events")],
  ];
  const bigHtml = big.map(([k, n, icon, c, sub], i) => `<a class="mm-tile evg" data-c="${c}" href="#${k}" style="--i:${i}"><span class="mm-lab">${ic(icon)}<b>${n}</b></span></a>`).join("");
  return `<div class="wrap view-in">
    <header class="home-head"><h1 class="home-title"><span>Crown</span><span>Nemesis</span></h1><span class="logo" aria-hidden="true">${ic("crown")}</span></header>
    ${D.set.premise ? `<p class="premise">${esc(D.set.premise)}</p>` : ""}
    <div class="mm-big">${bigHtml}</div>
  </div>`;
}

function charGrid() {
  const q = ui.q.trim().toLowerCase();
  const list = D.characters.filter((c) => (ui.filter === "all" || c.kind === ui.filter)
    && (!ui.cls || (c.class || "") === ui.cls) && (!ui.from || String(c.home_id) === ui.from)
    && (!q || `${c.name} ${c.alias || ""} ${c.role || ""} ${c.class || ""} ${D.loc[c.home_id]?.name || ""}`.toLowerCase().includes(q)));
  if (!list.length) return D.characters.length ? `<div class="empty"><p>No one matches that.</p></div>` : emptyBox("No characters yet.", "characters", "New character");
  return `<div class="grid">${list.map((c, i) => open(c.slug, `<span class="art" style="${toneStyle(c)}">${photo(c) || `<b>${initial(c)}</b>`}</span><span class="info"><h3>${esc(c.name)}</h3>${c.role || c.class ? `<span class="role">${esc([c.role, c.class].filter(Boolean).join(" · "))}</span>` : ""}${tags(c)}</span>`, "card").replace('class="card"', `class="card" style="--i:${i}"`)).join("")}</div>`;
}
const filterChips = () => ["all", ...new Set(D.characters.map((c) => c.kind).filter(Boolean))].map((k) => `<button class="chip ${k === ui.filter ? "on" : ""}" type="button" data-filter="${esc(k)}" aria-pressed="${k === ui.filter}">${label(k)}</button>`).join("");
const selectOpts = (items, cur, all) => `<option value="">${all}</option>${items.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(t)}</option>`).join("")}`;

function characters() {
  const classes = [...new Set(D.characters.map((c) => c.class).filter(Boolean))].sort().map((c) => [c, c]);
  const homes = [...new Set(D.characters.map((c) => c.home_id).filter(Boolean))].map((id) => [id, D.loc[id]?.name]).filter((x) => x[1]).sort((x, y) => x[1].localeCompare(y[1]));
  return `<div class="wrap view-in">${pageHead("Characters", plural(D.characters.length, "character", "characters"), newBtn("characters", "New character"))}
    <div class="tools"><label class="searchbox">${ic("search")}<input class="search" id="q" type="search" placeholder="Search by name, class or place" aria-label="Search characters" value="${esc(ui.q)}" autocomplete="off"></label>
    <select class="input pick-sel" data-sel="cls" aria-label="Class">${selectOpts(classes, ui.cls, "Any class")}</select>
    <select class="input pick-sel" data-sel="from" aria-label="Place of birth">${selectOpts(homes, ui.from, "Any place")}</select></div>
    <div class="chips" id="chips" style="margin:-18px 0 32px">${filterChips()}</div>
    <div id="grid">${charGrid()}</div></div>`;
}

function gods() {
  const palette = [["var(--ink)", "#fff"], ["var(--accent)", "var(--ink)"], ["var(--soft)", "var(--ink)"], ["var(--accent-soft)", "var(--accent-ink)"], ["var(--line)", "var(--ink)"]];
  const cards = D.gods.map((g, i) => {
    const c = D.char[g.character_id];
    const [bg, fg] = palette[i % palette.length];
    const status = c && c.status !== "alive" ? `<span class="tag">${label(c.status)}</span>` : "";
    const inner = `<span class="of">God of</span><span class="domain display">${esc(g.domain || "?")}</span><span class="who"><span>${esc(g.name)}</span>${status}</span>`;
    const style = `--i:${i};--tone:${bg};--tone-ink:${fg}`;
    const body = c ? open(c.slug, inner, "god").replace('class="god"', `class="god" style="${style}"`) : `<div class="god" style="${style}">${inner}</div>`;
    return `<div class="cell">${body}${editBtn("gods", g.id)}</div>`;
  });
  return `<div class="wrap view-in">${pageHead("Gods", plural(D.gods.length, "god", "gods"), newBtn("gods", "New god"))}${cards.length ? `<div class="gods">${cards.join("")}</div>` : emptyBox("No gods yet.", "gods", "New god")}</div>`;
}

function crowns() {
  const items = D.crowns.map((c, i) => {
    const holder = c.holder_id ? D.char[c.holder_id] : null;
    const country = c.country_id ? D.loc[c.country_id] : null;
    const fact = (k, v) => (v ? `<div><span class="label">${k}</span><p>${v}</p></div>` : "");
    return `<article class="crown" style="animation-delay:${i * 70}ms">${editBtn("crowns", c.id)}<span class="ico">${ic("crown", "filled")}</span><h3>${esc(c.name)}</h3>
      <div class="facts">${fact("Power", esc(c.power))}${fact("Cost or counter", esc(c.cost_or_counter))}${fact("Country", country ? esc(country.name) : "")}${fact("Worn by", holder ? `<a href="#crowns/${esc(holder.slug)}">${esc(holder.name)}</a>` : "")}${fact("Status", c.status !== "active" ? label(c.status) : "")}${fact("Notes", esc(c.notes))}</div></article>`;
  });
  return `<div class="wrap view-in">${pageHead("Crowns", plural(D.crowns.length, "crown", "crowns"), newBtn("crowns", "New crown"))}${items.length ? `<div class="crowns">${items.join("")}</div>` : emptyBox("No crowns yet.", "crowns", "New crown")}</div>`;
}

function places() {
  const kids = (id) => D.locations.filter((l) => l.parent_id === id);
  const people = (id) => {
    const p = D.characters.filter((c) => c.home_id === id);
    return p.length ? `<div class="people">${p.map((c) => open(c.slug, `${dot(c)}<span>${esc(c.name)}</span>`, "person")).join("")}</div>` : "";
  };
  const roots = D.locations.filter((l) => !l.parent_id || !D.loc[l.parent_id]);
  const block = (l) => `<section class="place">${editBtn("locations", l.id)}<span class="tag kind">${label(l.kind)}</span><h2>${esc(l.name)}</h2>${l.summary ? `<p>${esc(l.summary)}</p>` : ""}${l.description ? `<p>${esc(l.description)}</p>` : ""}${l.ruler ? `<p>Ruled by ${esc(l.ruler)}</p>` : ""}${people(l.id)}
    ${kids(l.id).length ? `<div class="subplaces">${kids(l.id).map((k) => `<div class="sub">${editBtn("locations", k.id)}<span class="tag">${label(k.kind)}</span><h3>${esc(k.name)}</h3>${k.summary ? `<p>${esc(k.summary)}</p>` : ""}${k.description ? `<p>${esc(k.description)}</p>` : ""}${people(k.id)}</div>`).join("")}</div>` : ""}</section>`;
  return `<div class="wrap view-in">${pageHead("Places", plural(D.locations.length, "place", "places"), newBtn("locations", "New place"))}${roots.length ? `<div class="places">${roots.map(block).join("")}</div>` : emptyBox("No places yet.", "locations", "New place")}</div>`;
}

const VSTATUS = { current: "Used in the bible", draft: "Latest draft", earlier: "Earlier concept", idea: "Idea" };
const KIND_ICON = { scene: "message-circle", idea: "bulb", world: "world", outline: "list-numbers" };
function proseHtml(text) {
  return String(text || "").split(/\n{2,}/).map((p) => {
    const m = p.match(/^([^—\n]{1,26}) — ([\s\S]+)$/);
    return m ? `<p class="line"><span class="who">${esc(m[1])}</span>${esc(m[2])}</p>` : `<p>${esc(p)}</p>`;
  }).join("");
}
function fragHtml(f) {
  const d = f.source_date ? new Date(f.source_date + "T00:00:00").toLocaleDateString("en", { month: "short", year: "numeric" }) : "";
  return `<details class="frag"><summary>${ic(KIND_ICON[f.kind] || "bulb", "outline", "k")}<span class="ft">${esc(f.title)}</span>${f.take ? `<span class="tag">${esc(f.take)}</span>` : ""}${d ? `<span class="fd">${d}</span>` : ""}${ic("chevron-down", "outline", "chev")}</summary><div class="fbody">${isAdmin ? `<button class="btn small" type="button" data-edit="fragments:${f.id}">${ic("pencil")} Edit</button>` : ""}${proseHtml(f.body)}</div></details>`;
}
function drafts() {
  const frs = (vid) => D.fragments.filter((f) => f.version_id === vid);
  const loose = D.fragments.filter((f) => !f.version_id);
  const actions = isAdmin ? `<div class="head-actions">${newBtn("story_versions", "New version")}<button class="btn" type="button" data-new="fragments">${ic("plus")} New fragment</button></div>` : "";
  const head = pageHead("Drafts", `${plural(D.versions.length, "version", "versions")} · ${plural(D.fragments.length, "fragment", "fragments")}`, actions);
  const lede = `<p class="lede">Different takes on the story. They don't coexist: in the end one of them becomes canon. Nothing here is lore yet.</p>`;
  let i = 0;
  const vs = D.versions.map((v) => `<section class="version" style="--i:${i++}">${editBtn("story_versions", v.id)}<span class="tag vs-${esc(v.status)}">${VSTATUS[v.status] || label(v.status)}</span><h2>${esc(v.name)}</h2>${v.summary ? `<p class="vsum">${esc(v.summary)}</p>` : ""}<div class="frags">${frs(v.id).map(fragHtml).join("") || `<p class="none">${v.status === "current" ? "This version lives in the Characters, Gods, Crowns, Places and Timeline pages." : "No scenes written down for this version yet."}</p>`}</div></section>`).join("");
  const lo = loose.length ? `<section class="version loose" style="--i:${i++}"><span class="tag">Not tied to a version</span><h2>Loose ideas</h2><div class="frags">${loose.map(fragHtml).join("")}</div></section>` : "";
  return `<div class="wrap view-in">${head}${lede}${vs}${lo}${!vs && !lo ? emptyBox("No drafts yet.", "story_versions", "New version") : ""}</div>`;
}

function gallery() {
  const head = pageHead("Gallery", plural(D.images.length, "image", "images"), newBtn("images", "Add image"));
  const items = D.images.filter((i) => safeUrl(i.url));
  if (!items.length) return `<div class="wrap view-in">${head}${emptyBox("No images yet.", "images", "Add image")}</div>`;
  return `<div class="wrap view-in">${head}<div class="masonry">${items.map((im, i) => {
    const who = im.character_id ? D.char[im.character_id] : null;
    const title = im.title || who?.name || "";
    return `<figure class="shot" style="--i:${Math.min(i, 14)}">${editBtn("images", im.id)}<button type="button" class="shot-btn" data-view="${im.id}" aria-label="Open ${esc(title || "image")}"><img src="${safeUrl(im.url)}" alt="${esc(title)}" loading="lazy"></button>${title ? `<figcaption>${esc(title)}</figcaption>` : ""}</figure>`;
  }).join("")}</div></div>`;
}

const NOTE_GROUPS = [["rule", "Rules of the world"], ["mystery", "Mysteries"], ["decision", "Decisions"], ["todo", "To do"], ["idea", "Ideas"], ["season_plan", "Season plan"], ["meta", "Working notes"]];
function lore() {
  let i = 0;
  const html = NOTE_GROUPS.map(([cat, title]) => {
    const items = publicNotes(cat);
    if (!items.length) return "";
    return `<section class="lore-group"><h2>${title}</h2><div class="lore-list">${items.map((n) => `<article class="note" style="--i:${i++}">${editBtn("notes", n.id)}<div class="tags">${isAdmin ? `<span class="tag ${n.is_public ? "public" : "private"}">${ic(n.is_public ? "lock-open" : "lock")}${n.is_public ? "On the site" : "Private"}</span>` : ""}${n.status !== "open" ? `<span class="tag ${n.status === "resolved" ? "solved" : ""}">${label(n.status)}</span>` : ""}</div><h3>${esc(n.title)}</h3>${n.body ? `<p>${esc(n.body)}</p>` : ""}</article>`).join("")}</div></section>`;
  }).join("");
  return `<div class="wrap view-in">${pageHead("Lore", plural(D.notes.length, "note", "notes"), newBtn("notes", "New note"))}${html || emptyBox("No notes yet.", "notes", "New note")}</div>`;
}

function production() {
  const plans = {};
  D.steps.forEach((s) => (plans[s.plan] ||= []).push(s));
  const sum = (p) => plans[p].reduce((n, s) => n + Number(s.hours), 0);
  const names = Object.keys(plans).sort((x, y) => sum(x) - sum(y));
  const blocks = names.map((p, k) => {
    const list = plans[p];
    const total = list.reduce((n, s) => n + Number(s.hours), 0);
    const rows = list.map((s) => `<li class="ps-row">${editBtn("production_steps", s.id)}<div class="ps-top"><span class="ps-name">${esc(s.step)}</span><span class="ps-h">${Number(s.hours)} h</span></div><div class="ps-bar"><i style="width:${total ? (Number(s.hours) / total) * 100 : 0}%"></i></div>${s.notes ? `<p>${esc(s.notes)}</p>` : ""}</li>`).join("");
    return `<section class="plan" style="--i:${k}"><div class="plan-head"><h2>${esc(p)}</h2><span class="plan-total">${total} h</span></div><ol class="ps">${rows}</ol></section>`;
  }).join("");
  const note = D.set.production_assumptions ? `<p class="lede">${esc(D.set.production_assumptions)}</p>` : "";
  return `<div class="wrap view-in">${pageHead("Production", "How long one episode takes", newBtn("production_steps", "New step"))}${note}${blocks || emptyBox("No plan yet.", "production_steps", "New step")}</div>`;
}
const REPO = "jaredartt/crownnemesis-world";
function updates() {
  return `<div class="wrap view-in">${pageHead("Updates", "Every change to the site and its content, newest first")}<p class="lede">Changes to the design are saved automatically in GitHub. The content (characters, lore, drafts, images) is saved there as a snapshot every hour. To go back to an earlier point, tell Claude which one.</p><div class="upd" id="upd" aria-live="polite"><div class="skel" style="height:90px"></div></div></div>`;
}
async function loadUpdates() {
  const box = $("#upd");
  if (!box) return;
  try {
    let list = D.updates;
    if (!list) {
      const cached = JSON.parse(sessionStorage.getItem("cn_updates") || "null");
      if (cached && Date.now() - cached.t < 300000) list = cached.list;
      else {
        const r = await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=100`);
        if (!r.ok) throw new Error("GitHub said " + r.status);
        list = (await r.json()).map((x) => ({ sha: x.sha, date: x.commit.author.date, msg: x.commit.message }));
        sessionStorage.setItem("cn_updates", JSON.stringify({ t: Date.now(), list }));
      }
      D.updates = list;
    }
    const day = (d) => new Date(d).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const hour = (d) => new Date(d).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" });
    let last = "", i = 0, html = "";
    for (const u of list) {
      const lines = u.msg.split("\n").filter((l) => l.trim() && !/^(Co-Authored-By|Claude-Session):/i.test(l));
      const content = /^Content snapshot/i.test(lines[0] || "");
      const d = day(u.date);
      if (d !== last) { html += `<h2 class="upd-day">${d}</h2>`; last = d; }
      html += `<article class="upd-item" style="--i:${Math.min(i++, 10)}"><div class="upd-top"><span class="tag ${content ? "" : "site"}">${content ? "Content" : "Site"}</span><span class="fd">${hour(u.date)}</span><a class="sha" href="https://github.com/${REPO}/commit/${u.sha}" target="_blank" rel="noopener" aria-label="Open this change on GitHub">${u.sha.slice(0, 7)} ${ic("external-link")}</a></div><h3>${esc(lines[0] || "Update")}</h3>${lines.length > 1 ? `<p>${esc(lines.slice(1).join(" "))}</p>` : ""}</article>`;
    }
    box.innerHTML = html || `<p class="none">No updates yet.</p>`;
  } catch (err) {
    box.innerHTML = `<p class="none">Couldn't load the update list (${esc(err.message)}). Try again in a minute.</p>`;
  }
}


/* ===================== Episodes: the script, frame by frame ===================== */
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let nameIndex = null, nameKey = "";
function nameRe() {
  const key = D.characters.map((c) => c.id + c.name + (c.alias || "")).join("|");
  if (nameIndex && key === nameKey) return nameIndex;
  const map = new Map();
  const add = (n, c) => { n = (n || "").trim(); if (n.length >= 3 && !map.has(n.toLowerCase())) map.set(n.toLowerCase(), c); };
  for (const c of D.characters) {
    add(c.name, c);
    String(c.alias || "").split(/[,;/]/).forEach((x) => add(x, c));
    add(c.name.replace(/^(Lord|Lady|King|Queen|Prince|Princess|Captain)\s+/i, ""), c);
    if (c.name.includes("&")) c.name.split("&").forEach((x) => add(x, c));
  }
  const names = [...map.keys()].sort((x, y) => y.length - x.length);
  nameKey = key;
  nameIndex = { map, re: names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${names.map(reEsc).join("|")})(?![\\p{L}\\p{N}])`, "giu") : null };
  return nameIndex;
}
// Plain text with character names turned into links.
function linkNames(text) {
  const { map, re } = nameRe();
  if (!re) return esc(text);
  let out = "", last = 0;
  for (const m of text.matchAll(re)) {
    const c = map.get(m[0].toLowerCase());
    out += esc(text.slice(last, m.index)) + (c ? `<button class="who-link" type="button" data-open="${esc(c.slug)}">${esc(m[0])}</button>` : esc(m[0]));
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}
// One renderer for the script, used by the read view and by the editor (mode "edit" keeps every typed character in the DOM):
//   (tone)            grey
//   [Place] / [scene, Place]   a place chip that opens the map (the last part that is a known place is the link)
//   names             linked; in a dialogue line only the speaker (before the first ":") is, what is said stays plain text
const placeByName = (inner) => {
  const parts = inner.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) { const l = D.locations.find((x) => (x.name || "").trim().toLowerCase() === parts[i]); if (l) return l; }
  return null;
};
function scriptInline(text, say, mode, ch) {
  const edit = mode === "edit", { map, re } = nameRe();
  // men = a name mentioned in the text (description, spoken words, (tone)); otherwise it is the speaker's grey chip
  const names = (t, men) => {
    if (!re) return esc(t);
    const cls = men ? "men" : "who-link";
    let out = "", last = 0;
    for (const m of t.matchAll(re)) {
      const c = map.get(m[0].toLowerCase()); if (!c) continue;
      out += esc(t.slice(last, m.index)) + (edit ? `<span class="${cls}">${esc(m[0])}</span>` : `<button class="${cls}" type="button" data-open="${esc(c.slug)}">${esc(m[0])}</button>`);
      last = m.index + m[0].length;
    }
    return out + esc(t.slice(last));
  };
  // the first ":" (outside (tone) and [place]) ends the speaker. It is not shown: the chip already says who speaks.
  const cut = say ? text.replace(/\([^)]*\)|\[[^\]]*\]/g, (m) => " ".repeat(m.length)).indexOf(":") : -1;
  const colon = edit ? `<span class="colon">:</span>` : "";
  let pos = 0, html = "";
  for (const part of text.split(/(\([^)]*\)|\[[^\]]*\])/)) {
    const at = pos; pos += part.length;
    if (/^\(.*\)$/.test(part)) html += `<span class="tone">${names(part, true)}</span>`;
    else if (/^\[.*\]$/.test(part)) {
      const inner = part.slice(1, -1), loc = placeByName(inner);
      html += edit ? `<span class="place-chip${loc ? "" : " nolink"}"><span class="br">[</span>${esc(inner)}<span class="br">]</span></span>`
        : loc ? `<button class="place-chip" type="button" data-place="${loc.id}" data-ep="${ch || ""}">${esc(inner)}</button>` : `<span class="place-chip nolink">${esc(inner)}</span>`;
    } else if (cut < 0) html += names(part, true);
    else if (at > cut) html += names(part, true);
    else if (at + part.length <= cut) html += names(part);
    else html += names(part.slice(0, cut - at)) + colon + names(part.slice(cut - at + 1), true);
  }
  return html;
}
// A line is dialogue when it starts with "Name:" (the old "- Name: text" still works too), a leading "\" forces description.
// The name is 1-2 capitalised words (or any known character, any case), optionally followed by a (tone), then ":".
// Commas, digits and long phrases are never a name, so "Medium shot of Mako, crossed arms: ..." and "10:30" stay description.
function speakerOf(text) {
  const blank = String(text || "").replace(/\([^)]*\)|\[[^\]]*\]/g, (m) => " ".repeat(m.length));
  const i = blank.indexOf(":");
  if (i < 1 || i > 40) return null;
  const head = blank.slice(0, i).trim();
  if (!/^\p{L}[\p{L}'’.\-]*(?:\s+[\p{L}'’.\-]+){0,2}$/u.test(head)) return null;
  const known = D.characters && nameRe().map.has(head.toLowerCase());
  if (!known && !(/^\p{Lu}/u.test(head) && head.split(/\s+/).length <= 2)) return null;
  return head;
}
// Lines that are dialogue are blue; everything else is description (black).
function scriptHtml(body, ch) {
  return String(body || "").split(/\n/).map((raw) => {
    const line = raw.trim();
    if (!line) return "";
    const m = line.match(/^[-–—]\s*(.*)$/);
    if (m) return `<p class="s-say">${scriptInline(m[1], true, "view", ch)}</p>`;
    if (line[0] === "\\") return `<p class="s-do">${scriptInline(line.slice(1).trim(), false, "view", ch)}</p>`;
    return speakerOf(line) ? `<p class="s-say">${scriptInline(line, true, "view", ch)}</p>` : `<p class="s-do">${scriptInline(line, false, "view", ch)}</p>`;
  }).join("");
}
/* story parts: each frame has a number (script_frames.chunk). The rhombus next to "Frame N" shows it; it is an outline, and every time the number changes along the episode it flips between outline and solid. */
const chunkOf = (f) => Math.max(1, Number(f?.chunk) || 1);
function chunkRuns(ch) { // frame id -> { n: part number, solid: this run is a solid rhombus }
  const m = new Map(); let run = 0, prev = null;
  for (const f of frameList(ch)) { const n = chunkOf(f); if (prev === null || n !== prev) run++; prev = n; m.set(f.id, { n, solid: run % 2 === 0 }); }
  return m;
}
function chunkMark(f) {
  const c = chunkRuns(f.chapter_id).get(f.id) || { n: chunkOf(f), solid: false }, cls = `s-ck${c.solid ? " on" : ""}`;
  return isAdmin
    ? `<button type="button" class="${cls}" data-chunk="${f.id}" aria-label="Topic ${c.n}, tap to change"><span>${c.n}</span></button>`
    : `<span class="${cls}" aria-label="Topic ${c.n}"><span>${c.n}</span></span>`;
}
const frameCard = (f, i) => `<article class="s-frame" data-frame="${f.id}" style="--i:${i}"><header><span class="s-hd">${chunkMark(f)}<span class="s-no">Frame ${i + 1}</span></span></header><div class="s-body">${scriptHtml(f.body, f.chapter_id) || `<p class="muted">Empty frame.</p>`}</div>${typeof shotRefs === "function" ? shotRefs(f.body) : ""}</article>`;
const frameEditor = (f, chId, ref = "") => `<form class="s-frame s-edit" data-frame-form="${f ? f.id : ""}" data-ch="${chId}" data-ref="${ref}"><div class="s-ed s-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Frame text" spellcheck="true" data-ph="What happens in this frame?"></div><textarea name="body" hidden>${esc(f?.body || "")}</textarea><div class="actions">${f ? `<button class="btn danger" type="button" data-frame-del="${f.id}">${ic("trash")}</button>` : ""}<span class="grow"></span><button class="btn" type="button" data-frame-cancel>${ic("x")}</button><button class="btn primary" type="submit" aria-label="Save frame">${ic("check")}</button></div></form>`;

/* ---- script editor: what you edit is what you get ----
   A contenteditable that shows the frame exactly as it is rendered (dialogue bar, grey (tone), name chips). A line that starts with "Name:" (or the old "- ")
   becomes a dialogue line; Backspace at the start of a dialogue line turns it back into description.
   The plain text ("- Name: text" per line) is kept in the hidden textarea, which is what gets saved. */
const edInline = (text, say) => scriptInline(text, say, "edit");
// read the editor's DOM (whatever the browser made of it) into lines + the caret position {line, off}
function edRead(root) {
  const sel = getSelection(), inside = sel.rangeCount && root.contains(sel.anchorNode);
  const an = inside ? sel.anchorNode : null, ao = inside ? sel.anchorOffset : 0;
  const lines = []; let cur = null, caret = null;
  let pend = false;
  const begin = (say, raw) => { cur = { say, raw: !!raw, text: "" }; lines.push(cur); if (pend) { pend = false; caret = { line: cur, off: 0 }; } };
  const mark = () => { if (!cur) { if (lines.length) cur = lines[lines.length - 1]; else begin(false); } caret = { line: cur, off: cur.text.length }; };
  const walk = (node) => {
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (an === node && ao === i) { if (k.nodeType === 1 && /^(P|DIV|LI)$/.test(k.nodeName)) pend = true; else mark(); }
      if (k.nodeType === 3) {
        const parts = k.data.replace(/\u200b/g, "").split(/\r?\n/);
        parts.forEach((part, n) => { if (n) begin(cur ? cur.say : false); if (!cur) begin(false); if (k === an) { const before = k.data.slice(0, ao).replace(/\u200b/g, "").split(/\r?\n/); if (before.length - 1 === n) caret = { line: cur, off: cur.text.length + before[n].length }; } cur.text += part; });
      } else if (k.nodeName === "BR") {
        const next = k.nextSibling;
        if (next && !(next.nodeType === 3 && !next.data) && !(next.nodeName === "BR" && !next.nextSibling)) { const say = cur ? cur.say : false; cur = null; begin(say); }
      } else if (k.nodeType === 1) {
        if (/^(P|DIV|LI)$/.test(k.nodeName)) { begin(k.classList.contains("s-say"), k.classList.contains("s-raw")); walk(k); cur = null; }
        else walk(k);
      }
    }
    if (an === node && ao === kids.length) mark();
  };
  walk(root);
  return { lines, caret };
}
function edPlace(root, idx, off) {
  const p = root.children[idx]; if (!p) return;
  const r = document.createRange(), w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let acc = 0, n, done = false;
  while ((n = w.nextNode())) { if (acc + n.data.length >= off) { r.setStart(n, off - acc); done = true; break; } acc += n.data.length; }
  if (!done) { r.setStart(p, 0); if (p.lastChild && p.lastChild.nodeType === 3) r.setStart(p.lastChild, p.lastChild.data.length); }
  r.collapse(true);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
}
function edApply(root, lines, caret, force) {
  let ci = caret ? lines.indexOf(caret.line) : -1, co = caret ? caret.off : 0;
  for (const l of lines) if (!l.say) {
    const m = l.text.match(/^[-–—]\s+/);
    if (m) { l.say = true; l.raw = false; l.text = l.text.slice(m[0].length); if (l === caret?.line) co = Math.max(0, co - m[0].length); }
    else if (!l.raw && speakerOf(l.text)) l.say = true; // "Name:" makes a dialogue line
  }
  // blank lines stay while you edit (so Enter always does something); they are dropped from the saved text below
  const keep = lines;
  const html = keep.length ? keep.map((l) => `<p class="${l.say ? "s-say" : l.raw ? "s-do s-raw" : "s-do"}">${l.text ? edInline(l.text, l.say) : "<br>"}</p>`).join("") : `<p class="s-do"><br></p>`;
  const changed = force || root.innerHTML.replace(/(place-chip[^"]*?) on"/g, '$1"') !== html;
  if (changed) { root.innerHTML = html; if (ci >= 0) edPlace(root, ci, co); }
  root.classList.toggle("is-empty", !keep.some((l) => l.text.trim() || l.say) && keep.length <= 1); // the hint goes away as soon as you start a dialogue line
  edPush(root, keep, ci, co);
  const form = root.closest("form"); if (form) form.elements.body.value = keep.filter((l) => l.text.trim()).map((l) => (l.say ? "- " : l.raw && speakerOf(l.text) ? "\\" : "") + l.text.trim()).join("\n");
}
/* ---- undo / redo inside a frame editor (Cmd/Ctrl+Z, Cmd+Shift+Z, Cmd/Ctrl+Y). The editor redraws its own HTML, which wipes the browser's
   built-in undo, so it keeps its own history: a snapshot of the lines + caret, grouped so a burst of typing is one step. ---- */
function edPush(root, lines, ci, co) {
  if (root._silent) return;
  const l = lines.map((x) => ({ s: !!x.say, r: !!x.raw, t: x.text })), key = JSON.stringify(l);
  const struct = l.length + ":" + l.map((x) => (x.s ? 1 : 0)).join("");
  const h = root._h || (root._h = { u: [], r: [], cur: null, t: 0 });
  const snap = { l, key, struct, ci, co };
  if (!h.cur) { h.cur = snap; return; }
  if (h.cur.key === key) { h.cur.ci = ci; h.cur.co = co; return; } // caret moved only
  const now = Date.now(), changed = struct !== h.cur.struct;
  if (now - h.t > 900 || changed) h.u.push(h.cur); // a pause, or Enter / a line becoming dialogue, starts a new step
  if (h.u.length > 200) h.u.shift();
  h.cur = snap; h.r = [];
  h.t = changed ? 0 : now; // typing right after Enter etc. is its own step
}
function edHistory(root, dir) {
  const h = root._h; if (!h || !h.cur) return;
  const from = dir === "undo" ? h.u : h.r, to = dir === "undo" ? h.r : h.u;
  if (!from.length) return;
  to.push(h.cur); h.cur = from.pop(); h.t = 0;
  const lines = h.cur.l.map((x) => ({ say: x.s, raw: x.r, text: x.t }));
  root._silent = true;
  try { edApply(root, lines, h.cur.ci >= 0 ? { line: lines[h.cur.ci], off: h.cur.co } : null, true); } finally { root._silent = false; }
}
function initScriptEd(form, focus = true) {
  const root = form.querySelector(".s-ed"); if (!root) return;
  const initial = form.elements.body.value.split(/\n/).map((raw) => { const t = raw.trim(), m = t.match(/^[-–—]\s*(.*)$/); if (m) return { say: true, text: m[1] }; if (t[0] === "\\") return { say: false, raw: true, text: t.slice(1).trim() }; return { say: false, text: t }; }).filter((l) => l.text);
  edApply(root, initial, null, true);
  let composing = false;
  // Just typed the ":" that ends a speaker's name -> put the space after it right away, so the words never touch the name
  const spaceAfterName = (caret) => {
    const l = caret?.line; if (!l || l.raw) return;
    const blank = l.text.replace(/\([^)]*\)|\[[^\]]*\]/g, (m) => " ".repeat(m.length)), i = blank.indexOf(":");
    if (i < 1 || caret.off !== i + 1 || l.text[i + 1] === " " || !(l.say || speakerOf(l.text))) return;
    l.text = l.text.slice(0, i + 1) + " " + l.text.slice(i + 1); caret.off++;
  };
  const sync = (ev) => {
    if (composing) return;
    const { lines, caret } = edRead(root);
    if (ev && String(ev.data || "").slice(-1) === ":") spaceAfterName(caret);
    else if (ev && ev.data === " " && caret?.line && !caret.line.raw) { // you typed your own space after the automatic one: keep just one
      const l = caret.line, i = l.text.replace(/\([^)]*\)|\[[^\]]*\]/g, (m) => " ".repeat(m.length)).indexOf(":");
      if (i > 0 && caret.off === i + 3 && l.text[i + 1] === " " && l.text[i + 2] === " " && (l.say || speakerOf(l.text))) { l.text = l.text.slice(0, i + 2) + l.text.slice(i + 3); caret.off--; }
    }
    edApply(root, lines, caret);
  };
  root.addEventListener("input", sync);
  root.addEventListener("compositionstart", () => { composing = true; });
  root.addEventListener("compositionend", (e) => { composing = false; sync(e); });
  root.addEventListener("paste", (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData("text/plain").replace(/\r/g, ""); document.execCommand("insertText", false, t); });
  // Enter: handled on beforeinput (reliable in Safari and on phone keyboards, where keydown can be a generic "Process" key)
  root.addEventListener("beforeinput", (e) => {
    if (e.inputType === "historyUndo" || e.inputType === "historyRedo") { e.preventDefault(); edHistory(root, e.inputType === "historyUndo" ? "undo" : "redo"); return; } // Edit menu, phone keyboards, shake
    if (e.inputType !== "insertParagraph" && e.inputType !== "insertLineBreak") return;
    e.preventDefault();
    const sel = getSelection();
    if (sel.rangeCount && !sel.isCollapsed && root.contains(sel.anchorNode)) sel.getRangeAt(0).deleteContents();
    const { lines, caret: c } = edRead(root);
    if (!lines.length) lines.push({ say: false, text: "" });
    const caret = c || { line: lines[lines.length - 1], off: lines[lines.length - 1].text.length }; // no readable caret: continue at the end
    const i = lines.indexOf(caret.line), l = caret.line;
    if (l.say && !l.text.trim()) { l.say = false; edApply(root, lines, { line: l, off: 0 }, true); return; }
    if (caret.off === 0 && l.text) { // at the very start of a line: open a new line ABOVE it and stay on that one (an empty line only shows while you are on it)
      const above = { say: false, text: "" }; lines.splice(i, 0, above); /* the new line above is plain; the dialogue line keeps its dialogue */ edApply(root, lines, { line: above, off: 0 }, true); return;
    }
    const rest = l.text.slice(caret.off), next = { say: rest ? l.say : false, text: rest }; l.text = l.text.slice(0, caret.off); // Enter at the end starts a plain line: type "Name:" to make it dialogue
    lines.splice(i + 1, 0, next); edApply(root, lines, { line: next, off: 0 }, true);
  });
  root.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
      e.preventDefault(); edHistory(root, e.key.toLowerCase() === "y" || e.shiftKey ? "redo" : "undo"); return;
    }
    if (e.isComposing) return;
    const sel = getSelection();
    if (e.key === "Backspace" && sel.isCollapsed) {
      const { lines, caret } = edRead(root);
      if (caret && caret.off === 0 && caret.line.say) { e.preventDefault(); caret.line.say = false; caret.line.raw = true; edApply(root, lines, caret, true); }
    }
  });
  root.addEventListener("focus", () => { if (!root.firstElementChild) edApply(root, [], null, true); });
  if (focus) { root.focus(); const last = root.children.length - 1; if (last >= 0) edPlace(root, last, root.children[last].textContent.length); }
}
const epRank = (id) => Number(episodeRank(id)) || 1e9;
const evTag = (e) => `<span class="ev-tag evg" data-c="${esc(e.color || "blue")}"><i></i>${esc(e.title)}</span>`;

function episodes() {
  if (ui.ep) {
    const ch = D.chap[ui.ep];
    if (!ch) { ui.ep = null; return episodes(); }
    const evs = D.events.filter((e) => e.chapter_id === ch.id).sort((x, y) => Number(x.sort_order) - Number(y.sort_order));
    const frs = D.frames.filter((f) => f.chapter_id === ch.id);
    const cols = ui.cols && frs.length > 0; // columns by topic (the button left of Settings)
    return `<div class="wrap view-in${cols ? " cols-on" : ""}"><header class="page-head"><div><h1 class="page-title">${esc(epLabel(ch.id))}</h1><p class="count">${plural(frs.length, "frame", "frames")}</p></div></header>
      ${cols ? colsHtml(ch.id) : `${lab("From the timeline")}
      <div class="ev-tags">${evs.map(evTag).join("") || `<span class="muted">No events linked to this episode.</span>`}</div>
      <div class="s-frames">${frs.map(frameCard).join("")}</div>
      ${isAdmin ? `<div class="s-add" id="s-add"><button class="btn primary" type="button" data-frame-add="${ch.id}">${ic("plus")} Add frame</button></div>` : frs.length ? "" : `<p class="muted" style="margin-top:32px">Nothing written yet.</p>`}`}</div>`;
  }
  const list = D.chapters.slice().sort((x, y) => epRank(x.id) - epRank(y.id) || x.number - y.number);
  return `<div class="wrap view-in">${pageHead("Episodes", plural(list.length, "episode", "episodes"))}
    ${list.length ? `<div class="ep-list">${list.map((c, i) => {
      const n = D.frames.filter((f) => f.chapter_id === c.id).length;
      return `<a class="ep-item" href="#episodes/ep-${c.id}" style="--i:${i}"><span class="ep-n">${esc(epLabel(c.id))}</span><small>${plural(n, "frame", "frames")}</small>${ic("chevron-right", "outline", "ep-go")}</a>`;
    }).join("")}</div>` : `<div class="empty"><p>No episodes yet. Group events into an episode on the Timeline and it appears here.</p></div>`}</div>`;
}

const PAGES = { home, characters, gods, crowns, places, episodes, drafts, gallery, lore, production, updates };

/* ===================== Character sheet ===================== */
const LABEL_IC = { Class: "shield", From: "map-pin", "First appears": "flag", Summary: "file-text", Wants: "target", Flaw: "heart-broken", Personality: "mood-smile", Appearance: "eye", Backstory: "book", Secrets: "lock", "Where they live over time": "map-2", Relationships: "users", Gallery: "photo", "From the timeline": "timeline" };
const lab = (t) => `<span class="label lab">${LABEL_IC[t] ? ic(LABEL_IC[t]) : ""}<span>${t}</span></span>`;
function sheetHtml(c) {
  const block = (title, text) => (text ? `<div class="block">${lab(title)}<p>${esc(text)}</p></div>` : "");
  const imgs = D.images.filter((i) => i.character_id === c.id && safeUrl(i.url) && i.url !== c.portrait_url);
  const first = c.first_chapter_id ? D.chap[c.first_chapter_id] : null;
  const facts = [
    c.class ? ["Class", c.class] : null,
    c.home_id && D.loc[c.home_id] ? ["From", D.loc[c.home_id].name] : null,
    first ? ["First appears", `Season ${first.season}, chapter ${first.number}`] : null,
  ].filter(Boolean);

  let relHtml;
  if (isAdmin) {
    const mine = D.relationships.filter((r) => r.from_id === c.id || r.to_id === c.id);
    relHtml = `<div class="block"><div class="block-head">${lab("Relationships")}<button class="btn small" type="button" data-add-rel="${c.id}">${ic("plus")} Add</button></div><div class="rels">${mine.map((r) => {
      const out = r.from_id === c.id;
      const o = D.char[out ? r.to_id : r.from_id];
      return o ? `<div class="relwrap"><button class="rel" type="button" data-open="${esc(o.slug)}">${dot(o)}<span class="name">${esc(o.name)}</span><span class="kinds"><span class="tag">${ic(out ? "arrow-right" : "arrow-left")}${label(r.kind)}</span>${r.since_chapter_id && D.chap[r.since_chapter_id] ? `<span class="tag">Since ${esc(epLabel(r.since_chapter_id).split(" · ")[0])}</span>` : ""}</span>${r.description ? `<span class="why">${esc(r.description)}</span>` : ""}</button>${editBtn("relationships", r.id)}</div>` : "";
    }).join("")}</div></div>`;
  } else {
    const rels = new Map();
    D.relationships.forEach((r) => {
      if (r.from_id !== c.id && r.to_id !== c.id) return;
      const other = r.from_id === c.id ? r.to_id : r.from_id;
      if (!rels.has(other)) rels.set(other, { kinds: new Set(), why: [] });
      const e = rels.get(other);
      e.kinds.add(r.kind);
      if (r.description) e.why.push(r.description);
    });
    relHtml = rels.size ? `<div class="block">${lab("Relationships")}<div class="rels" style="margin-top:12px">${[...rels].map(([id, e]) => { const o = D.char[id]; return o ? `<button class="rel" type="button" data-open="${esc(o.slug)}">${dot(o)}<span class="name">${esc(o.name)}</span><span class="kinds">${[...e.kinds].map((k) => `<span class="tag">${label(k)}</span>`).join("")}</span>${e.why.length ? `<span class="why">${e.why.map(esc).join(" ")}</span>` : ""}</button>` : ""; }).join("")}</div></div>` : "";
  }

  const gallery = isAdmin || imgs.length
    ? `<div class="block"><div class="block-head">${lab("Gallery")}${isAdmin ? `<button class="btn small" type="button" data-add-img="${c.id}">${ic("photo")} Add image</button><input type="file" accept="image/*" hidden data-gallery-file="${c.id}">` : ""}</div>${imgs.length ? `<div class="gallery">${imgs.map((i) => `<figure><img src="${safeUrl(i.url)}" alt="${esc(i.title || c.name)}" loading="lazy">${isAdmin ? `<button class="edit-btn" type="button" data-del-img="${i.id}" aria-label="Delete image">${ic("trash")}</button>` : ""}</figure>`).join("")}</div>` : ""}</div>`
    : "";

  const stays = D.cplaces.filter((r) => r.character_id === c.id).sort((x, y) => rankOf(x.from_chapter_id) - rankOf(y.from_chapter_id));
  const staysHtml = isAdmin || stays.length
    ? `<div class="block"><div class="block-head">${lab("Where they live over time")}${isAdmin ? `<button class="btn small" type="button" data-add-cplace="${c.id}">${ic("plus")} Add</button>` : ""}</div><div class="stays">${c.home_id && D.loc[c.home_id] ? `<div class="stay"><span class="tag">Start</span><span>${esc(D.loc[c.home_id].name)}</span></div>` : ""}${stays.map((r) => `<div class="stay"><span class="tag">${r.from_chapter_id ? esc(epLabel(r.from_chapter_id).split(" · ")[0]) : "Start"}</span><span>${esc(D.loc[r.location_id]?.name || "")}${r.role ? ` <em>${esc(r.role)}</em>` : ""}</span>${editBtn("character_places", r.id, "inline")}</div>`).join("")}</div></div>`
    : "";
  return `${isAdmin ? `<button class="iconbtn sheet-edit" type="button" data-edit="characters:${c.id}" aria-label="Edit character">${ic("pencil")}</button>` : ""}
    <div class="sheet-art" style="${toneStyle(c)}">${photo(c) || `<b>${initial(c)}</b>`}</div>
    <div class="sheet-main">
      <div>${tags(c)}<h2 id="sheet-title">${esc(c.name)}</h2>${c.role || c.alias ? `<p class="role">${esc([c.role, c.alias && `also known as ${c.alias}`].filter(Boolean).join(" · "))}</p>` : ""}</div>
      ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div>${lab(k)}<p>${esc(v)}</p></div>`).join("")}</div>` : ""}
      ${block("Summary", c.summary)}${block("Wants", c.goal)}${block("Flaw", c.flaw)}${block("Personality", c.personality)}${block("Appearance", c.appearance)}${block("Backstory", c.backstory)}${block("Secrets", c.secrets)}
      ${staysHtml}${relHtml}${gallery}
    </div>`;
}

/* ===================== Editing ===================== */
const OPT = {
  ckind: ["mortal", "god", "divine_helper", "wanderer", "other"],
  cstatus: ["alive", "dead", "exiled", "missing", "unknown"],
  lkind: ["place", "realm", "country", "region", "city", "forest", "landmark"],
  chstatus: ["idea", "planned", "scripted", "drawing", "published"],
  crstatus: ["active", "lost", "destroyed", "unknown"],
  ncat: ["rule", "mystery", "decision", "todo", "idea", "season_plan", "meta"],
  nstatus: ["open", "resolved", "dropped"],
};
const F = (k, t, l, o = {}) => ({ k, t, l, ...o });
const SCHEMA = {
  characters: { one: "character", slug: true, defaults: { kind: "mortal", status: "alive", sort_order: 100, is_main: false }, fields: [
    F("name", "text", "Name", { req: 1 }), F("alias", "text", "Also known as"), F("kind", "select", "Kind", { opts: OPT.ckind, req: 1 }), F("role", "text", "Role"), F("status", "select", "Status", { opts: OPT.cstatus, req: 1 }),
    F("portrait_url", "image", "Portrait", { folder: "characters" }),
    F("summary", "area", "Summary"), F("goal", "area", "Wants"), F("flaw", "area", "Flaw"), F("personality", "area", "Personality"), F("appearance", "area", "Appearance"), F("backstory", "area", "Backstory"), F("secrets", "area", "Secrets"),
    F("class", "text", "Class (mage, swordsman, rogue…)"), F("home_id", "ref", "From", { ref: "locations" }), F("first_chapter_id", "ref", "First appears", { ref: "chapters" }), F("is_main", "bool", "Main character"), F("sort_order", "number", "List order", { req: 1 })] },
  gods: { one: "god", defaults: {}, fields: [
    F("character_id", "ref", "Character", { ref: "characters" }), F("name", "text", "Name", { req: 1 }), F("domain", "text", "Domain"), F("symbol", "text", "Symbol"), F("realm_id", "ref", "Realm", { ref: "locations" }), F("powers", "area", "Powers"), F("notes", "area", "Notes")] },
  crowns: { one: "crown", defaults: { status: "active" }, fields: [
    F("name", "text", "Name", { req: 1 }), F("country_id", "ref", "Country", { ref: "locations" }), F("holder_id", "ref", "Worn by", { ref: "characters" }), F("given_by_god_id", "ref", "Given by", { ref: "gods" }), F("power", "area", "Power"), F("cost_or_counter", "area", "Cost or counter"), F("status", "select", "Status", { opts: OPT.crstatus, req: 1 }), F("notes", "area", "Notes"), F("image_url", "image", "Image", { folder: "gallery" })] },
  locations: { one: "place", slug: true, defaults: { kind: "place" }, fields: [
    F("name", "text", "Name", { req: 1 }), F("kind", "select", "Kind", { opts: OPT.lkind, req: 1 }), F("parent_id", "ref", "Inside", { ref: "locations" }), F("summary", "area", "Summary"), F("description", "area", "Description"), F("ruler", "text", "Ruler"), F("image_url", "image", "Image", { folder: "places" })] },
  chapters: { one: "chapter", defaults: { season: 1, status: "planned" }, fields: [
    F("season", "number", "Season", { req: 1 }), F("number", "number", "Chapter number", { req: 1 }), F("title", "text", "Title", { req: 1 }), F("summary", "area", "Summary"), F("status", "select", "Status", { opts: OPT.chstatus, req: 1 }), F("location_id", "ref", "Set in", { ref: "locations" }), F("published_url", "text", "Link where it is published"), F("cover_url", "image", "Cover", { folder: "chapters" }), F("notes", "area", "Notes"), F("cast", "cast", "Cast")] },
  timeline_events: { one: "event", defaults: { color: "blue" }, fields: [
    F("title", "text", "Title", { req: 1 }), F("icon", "icon", "Icon"), F("color", "category", "Category", { opts: ["red", "blue", "yellow"], names: { blue: "Calm", red: "Tension", yellow: "Uncertainty" }, req: 1 }), F("description", "area", "Description"), F("ecast", "cast", "Characters"),
    F("location_id", "ref", "Where", { ref: "locations" }), F("chapter_id", "ref", "Episode", { ref: "chapters" }), F("sort_order", "hidden", "", { step: "any" }), F("lift", "hidden", "", { step: "any" })] },
  map_versions: { one: "map", defaults: { sort_order: 10 }, fields: [
    F("name", "text", "Name", { req: 1 }), F("image_url", "image", "Map image", { folder: "maps", req: 1 }), F("from_chapter_id", "ref", "Shows the world as of", { ref: "chapters" }), F("note", "area", "What changed"), F("sort_order", "number", "Order", { req: 1, step: "any" })] },
  location_versions: { one: "change", defaults: {}, fields: [
    F("location_id", "ref", "Place", { ref: "locations", req: 1 }), F("from_chapter_id", "ref", "From episode", { ref: "chapters" }), F("name", "text", "New name"), F("ruler", "text", "Ruler"), F("summary", "area", "What it is like now"), F("notes", "area", "Notes")] },
  character_places: { one: "stay", defaults: {}, fields: [
    F("character_id", "ref", "Character", { ref: "characters", req: 1 }), F("location_id", "ref", "Lives in", { ref: "locations", req: 1 }), F("from_chapter_id", "ref", "From episode", { ref: "chapters" }), F("role", "text", "As (king, exile, guard…)")] },
  notes: { one: "note", defaults: { category: "idea", status: "open", is_public: false }, fields: [
    F("title", "text", "Title", { req: 1 }), F("category", "select", "Type", { opts: OPT.ncat, req: 1 }), F("body", "area", "Note"), F("status", "select", "Status", { opts: OPT.nstatus, req: 1 }), F("is_public", "bool", "Show on the site")] },
  production_steps: { one: "step", defaults: { plan: "Target: 20 hours", hours: 1, sort_order: 10 }, fields: [
    F("plan", "text", "Plan", { req: 1 }), F("step", "text", "Step", { req: 1 }), F("hours", "number", "Hours", { req: 1, step: "any" }), F("notes", "area", "Notes"), F("sort_order", "number", "Order", { req: 1, step: "any" })] },
  story_versions: { one: "version", defaults: { status: "draft", sort_order: 100 }, fields: [
    F("name", "text", "Name", { req: 1 }), F("status", "select", "Status", { opts: ["current", "draft", "earlier", "idea"], req: 1 }), F("summary", "area", "What it is"), F("sort_order", "number", "Order", { req: 1 })] },
  fragments: { one: "fragment", defaults: { kind: "scene", sort_order: 100 }, fields: [
    F("title", "text", "Title", { req: 1 }), F("version_id", "ref", "Version", { ref: "story_versions" }), F("kind", "select", "Kind", { opts: ["scene", "idea", "world", "outline"], req: 1 }), F("take", "text", "Take (latest, older, idea...)"), F("body", "area", "Text", { rows: 14 }), F("source_date", "text", "Date written (YYYY-MM-DD)"), F("sort_order", "number", "Order", { req: 1 })] },
  images: { one: "image", defaults: { kind: "art", sort_order: 100 }, fields: [
    F("url", "image", "Image", { folder: "gallery", req: 1 }), F("title", "text", "Title"), F("caption", "area", "Caption"), F("character_id", "ref", "Character", { ref: "characters" }), F("sort_order", "number", "Order", { req: 1 })] },
  relationships: { one: "relationship", defaults: {}, fields: [
    F("from_id", "ref", "From", { ref: "characters", req: 1 }), F("to_id", "ref", "To", { ref: "characters", req: 1 }), F("kind", "text", "Kind (friend, enemy, mentor...)", { req: 1 }), F("description", "area", "What is between them"), F("since_chapter_id", "ref", "Since episode", { ref: "chapters" })] },
};
const REF_LABEL = {
  characters: (r) => r.name, locations: (r) => r.name, gods: (r) => r.name,
  chapters: (r) => (typeof epLabel === "function" ? `${epLabel(r.id)}${r.status === "published" ? " ✓" : ""}` : `S${r.season} · ${r.number}. ${r.title}`),
  story_versions: (r) => r.name,
};
const refRows = (t) => ({ characters: D.characters, locations: D.locations, gods: D.gods, chapters: D.chapters, story_versions: D.versions }[t] || []);

const slugify = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
function uniqueSlug(name, rows) {
  const base = slugify(name); let s = base, n = 2;
  const taken = new Set(rows.map((r) => r.slug));
  while (taken.has(s)) s = `${base}-${n++}`;
  return s;
}

const editor = $("#editor");
let ed = null; // current editor state

function fieldHtml(f, v, defaults) {
  const id = `f-${f.k}`;
  const lab = `<label class="label" for="${id}">${esc(f.l)}</label>`;
  const req = f.req ? " required" : "";
  if (f.t === "text") return `<div class="field">${lab}<input class="input" id="${id}" name="${f.k}" value="${esc(v ?? "")}"${req} autocomplete="off"></div>`;
  if (f.t === "area") return `<div class="field">${lab}<textarea class="input" id="${id}" name="${f.k}" rows="${f.rows || 4}">${esc(v ?? "")}</textarea></div>`;
  if (f.t === "number") return `<div class="field">${lab}<input class="input" id="${id}" name="${f.k}" type="number" inputmode="decimal" step="${f.step || 1}" value="${esc(v ?? "")}"${req}></div>`;
  if (f.t === "select") return `<div class="field">${lab}<select class="input" id="${id}" name="${f.k}"${req}>${f.opts.map((o) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${f.names ? esc(f.names[o]) : label(o)}</option>`).join("")}</select></div>`;
  if (f.t === "ref") {
    const rows = refRows(f.ref).slice().sort((a, b) => (f.ref === "chapters" ? Number(episodeRank(a.id)) - Number(episodeRank(b.id)) : REF_LABEL[f.ref](a).localeCompare(REF_LABEL[f.ref](b))));
    return `<div class="field">${lab}<select class="input" id="${id}" name="${f.k}"${req}>${f.req ? "" : `<option value="">None</option>`}${rows.map((r) => `<option value="${r.id}" ${r.id === v ? "selected" : ""}>${esc(REF_LABEL[f.ref](r))}</option>`).join("")}</select></div>`;
  }
  if (f.t === "bool") return `<div class="field"><label class="switch"><input type="checkbox" id="${id}" name="${f.k}" ${v ? "checked" : ""}><span>${esc(f.l)}</span></label></div>`;
  if (f.t === "image") {
    const u = safeUrl(v);
    return `<div class="field"><span class="label">${esc(f.l)}</span><div class="imgfield" data-img-field="${f.k}" data-folder="${f.folder}"><span class="thumb">${u ? `<img src="${u}" alt="">` : ic("photo")}</span><div class="row"><button class="btn small" type="button" data-upload>${ic("upload")} ${u ? "Replace" : "Upload"}</button><button class="btn small ghost" type="button" data-clear-img ${u ? "" : "hidden"}>${ic("trash")} Remove</button></div><input type="hidden" name="${f.k}" value="${esc(v ?? "")}"><input type="file" accept="image/*" hidden></div></div>`;
  }
  if (f.t === "category") {
    const cur = f.opts.includes(v) ? v : f.opts[0];
    return `<div class="field"><span class="label">${esc(f.l)}</span><div class="cats" role="radiogroup">${f.opts.map((o) => `<label class="cat evg" data-c="${o}"><input type="radio" name="${f.k}" value="${o}" ${o === cur ? "checked" : ""}><i></i><span>${esc(f.names[o])}</span></label>`).join("")}</div></div>`;
  }
  if (f.t === "icon") {
    const name = /^[a-z0-9-]+$/.test(v || "") ? v : "";
    return `<div class="field"><span class="label">${esc(f.l)}</span><div class="iconpick" data-icon-field="${f.k}"><button class="iconpick-btn" type="button" data-icon-toggle aria-label="Choose an icon" title="Choose an icon">${ic(name || "mood-plus")}</button><input type="hidden" name="${f.k}" value="${esc(name)}"><div class="iconpick-panel" hidden><input class="input" type="search" placeholder="Search icons: sword, crown, fire, heart…" data-icon-q autocomplete="off"><div class="iconpick-grid"></div></div></div></div>`;
  }
  if (f.t === "hidden") return `<input type="hidden" name="${f.k}" value="${esc(v ?? "")}">`;
  if (f.t === "cast") {
    const on = new Set((ed.cast || []));
    return `<div class="field"><span class="label">${esc(f.l)}</span><div class="picks">${D.characters.map((c) => `<label class="pick"><input type="checkbox" name="cast" value="${c.id}" ${on.has(c.id) ? "checked" : ""}><span>${esc(c.name)}</span></label>`).join("") || '<span class="muted">Add characters first.</span>'}</div></div>`;
  }
  return "";
}

// Event editor: the icon button sits right next to the event name.
function titleIconRow(d) {
  const name = /^[a-z0-9-]+$/.test(d.icon || "") ? d.icon : "";
  return `<div class="field"><div class="iconpick" data-icon-field="icon"><div class="titlerow"><button class="iconpick-btn" type="button" data-icon-toggle aria-label="Choose an icon" title="Choose an icon">${ic(name || "mood-plus")}</button><input class="input" id="f-title" name="title" value="${esc(d.title ?? "")}" required autocomplete="off" placeholder="Event name" aria-label="Event name"></div><input type="hidden" name="icon" value="${esc(name)}"><div class="iconpick-panel" hidden><input class="input" type="search" placeholder="Search icons: sword, crown, fire, heart…" data-icon-q autocomplete="off"><div class="iconpick-grid"></div></div></div></div>`;
}
function openEditor(table, row, extra = {}) {
  const cfg = SCHEMA[table];
  ed = { table, cfg, row, extra };
  if (table === "chapters" && row) ed.cast = D.cc.filter((x) => x.chapter_id === row.id).map((x) => x.character_id);
  if (table === "timeline_events" && row) ed.cast = D.ecc.filter((x) => x.event_id === row.id).map((x) => x.character_id);
  const base = { ...cfg.defaults, ...extra };
  if (!row) {
    if (table === "timeline_events" && base.sort_order == null) base.sort_order = (D.events.reduce((m, e) => Math.max(m, Number(e.sort_order)), 0) || 0) + 10;
    if (table === "timeline_events" && base.lift == null) base.lift = 110;
    if (table === "chapters") { const s = base.season; base.number = D.chapters.filter((c) => c.season === s).reduce((m, c) => Math.max(m, c.number), 0) + 1; }
  }
  const data = row || base;
  $("#ed-body").innerHTML = `<form class="form" id="ed-form" novalidate><h2 id="ed-title">${row ? "Edit" : "New"} ${cfg.one}</h2>
    ${cfg.fields.map((f) => {
      if (table === "timeline_events" && f.k === "title") return "";
      if (table === "timeline_events" && f.k === "icon") return titleIconRow(data);
      return fieldHtml(f, data[f.k], base);
    }).join("")}
    <p class="msg" id="ed-msg" role="alert"></p>
    <div class="actions">${row ? `<button class="btn danger" type="button" data-del-row>${ic("trash")} Delete</button>` : ""}<span class="grow"></span><button class="btn" type="button" data-ed-cancel>Cancel</button><button class="btn primary" type="submit">${ic("device-floppy")} Save</button></div></form>`;
  if (!editor.open) editor.showModal();
  $("#ed-body").scrollTop = 0;
}

function openSimpleEditor(title, inner) {
  ed = null;
  $("#ed-body").innerHTML = `<div class="form"><h2 id="ed-title">${esc(title)}</h2>${inner}</div>`;
  if (!editor.open) editor.showModal();
  $("#ed-body").scrollTop = 0;
}

function openPremiseEditor() {
  openSimpleEditor("Story summary", `<form id="premise-form" class="form" style="padding:0"><div class="field"><label class="label" for="f-premise">Shown on the home page</label><textarea class="input" id="f-premise" name="premise" rows="8">${esc(D.set.premise || "")}</textarea></div><p class="msg" id="ed-msg" role="alert"></p><div class="actions"><span class="grow"></span><button class="btn" type="button" data-ed-cancel>Cancel</button><button class="btn primary" type="submit">${ic("device-floppy")} Save</button></div></form>`);
}

function openAuth(mode = "login") {
  if (isAdmin) {
    openSimpleEditor("Account", `<p class="muted">Signed in${session?.email ? ` as ${esc(session.email)}` : ""}. Only you can edit.</p>
      <form id="pw-form" class="form" style="padding:0"><div class="field"><label class="label" for="f-newpw">New password</label><input class="input" id="f-newpw" name="pw" type="password" minlength="8" autocomplete="new-password" required></div><p class="msg" id="ed-msg" role="alert"></p><button class="btn primary" type="submit">${ic("key")} Change password</button></form>
      <button class="btn" type="button" data-signout>${ic("logout")} Sign out</button>`);
  } else if (session) {
    openSimpleEditor("Account", `<p class="muted">This account can look around but can't edit. Tell Claude to give it edit access.</p><button class="btn" type="button" data-signout>${ic("logout")} Sign out</button>`);
  } else {
    const setup = mode === "setup";
    openSimpleEditor(setup ? "Create account" : "Sign in", `<form id="auth-form" class="form" style="padding:0" data-mode="${mode}">
      <div class="field"><label class="label" for="f-email">Email</label><input class="input" id="f-email" name="email" type="email" autocomplete="username" required inputmode="email"></div>
      <div class="field"><label class="label" for="f-pw">Password</label><input class="input" id="f-pw" name="password" type="password" minlength="${setup ? 8 : 1}" autocomplete="${setup ? "new-password" : "current-password"}" required></div>
      <p class="msg" id="ed-msg" role="alert"></p>
      <button class="btn primary" type="submit">${ic("login")} ${setup ? "Create account" : "Sign in"}</button></form>`);
  }
}

let toastTimer;
function toast(text, err = false) {
  const t = $("#toast");
  t.className = err ? "err" : "";
  t.innerHTML = `${ic(err ? "alert-circle" : "check")}<span>${esc(text)}</span>`;
  requestAnimationFrame(() => t.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), err ? 5000 : 2200);
}
const setMsg = (text, ok = false) => { const m = $("#ed-msg"); if (m) { m.textContent = text; m.className = `msg ${ok ? "ok" : ""}`; } };

/* ---- images: shrink in the browser, upload to Supabase Storage ---- */
async function shrink(file, max = 1000) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  let blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.86));
  if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => c.toBlob(r, "image/png"));
  return blob;
}
const publicUrl = (path) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
async function uploadImage(file, folder) {
  const blob = await shrink(file, folder === "maps" ? 2600 : 1000);
  const ext = blob.type === "image/webp" ? "webp" : "png";
  const path = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  await api(`/storage/v1/object/${BUCKET}/${path}`, { method: "POST", body: blob, headers: { "Content-Type": blob.type, "cache-control": "max-age=31536000" } });
  return publicUrl(path);
}
async function deleteStored(url) {
  const prefix = publicUrl("");
  if (url && url.startsWith(prefix)) { try { await api(`/storage/v1/object/${BUCKET}/${url.slice(prefix.length)}`, { method: "DELETE" }); } catch { /* best effort */ } }
}

/* ---- saving ---- */
async function refresh(animate = false) {
  await load();
  view.classList.toggle("no-anim", !animate);
  if (!(mounted && mounted.refresh && mounted.refresh())) renderSection();
  const slug = decodeURIComponent(location.hash.slice(1)).split("/")[1];
  if (sheet.open) {
    const c = slug && D.slug[slug];
    if (c) $("#sheet-body").innerHTML = sheetHtml(c); else sheet.close();
  }
  window.syncShown?.();
}

async function saveEditor(form) {
  const { table, cfg, row } = ed;
  const vals = {};
  for (const f of cfg.fields) {
    if (f.t === "cast") continue;
    const el = form.elements[f.k];
    if (f.t === "hidden") { vals[f.k] = el.value === "" ? null : Number(el.value); continue; }
    if (f.t === "bool") vals[f.k] = el.checked;
    else if (f.t === "number") vals[f.k] = el.value === "" ? null : Number(el.value);
    else if (f.t === "ref") vals[f.k] = el.value === "" ? null : Number(el.value);
    else vals[f.k] = el.value.trim() === "" && !f.req ? null : el.value.trim();
  }
  for (const f of cfg.fields) if (f.req && (vals[f.k] === null || vals[f.k] === "" || Number.isNaN(vals[f.k]))) { setMsg(`${f.l} is required.`); return; }
  if (table === "relationships" && vals.from_id === vals.to_id) { setMsg("Pick two different characters."); return; }
  if (cfg.slug && !row) vals.slug = uniqueSlug(vals.name, table === "characters" ? D.characters : D.locations);
  const saved = row ? await db.update(table, row.id, vals) : await db.insert(table, vals);
  if (row && row.portrait_url && vals.portrait_url !== row.portrait_url) deleteStored(row.portrait_url);
  if (row && table === "images" && row.url !== vals.url) deleteStored(row.url);
  if (table === "timeline_events") {
    const want = new Set([...form.querySelectorAll('input[name="cast"]:checked')].map((i) => Number(i.value)));
    const have = new Set(D.ecc.filter((x) => x.event_id === saved.id).map((x) => x.character_id));
    for (const id of have) if (!want.has(id)) await api(`/rest/v1/timeline_event_characters?event_id=eq.${saved.id}&character_id=eq.${id}`, { method: "DELETE" });
    for (const id of want) if (!have.has(id)) await db.insert("timeline_event_characters", { event_id: saved.id, character_id: id });
  }
  if (table === "chapters") {
    const want = new Set([...form.querySelectorAll('input[name="cast"]:checked')].map((i) => Number(i.value)));
    const have = new Set(D.cc.filter((x) => x.chapter_id === saved.id).map((x) => x.character_id));
    for (const id of have) if (!want.has(id)) await api(`/rest/v1/chapter_characters?chapter_id=eq.${saved.id}&character_id=eq.${id}`, { method: "DELETE" });
    for (const id of want) if (!have.has(id)) await db.insert("chapter_characters", { chapter_id: saved.id, character_id: id });
  }
  return saved;
}

/* ===================== Router + shell ===================== */
const sheet = $("#sheet");
const viewer = $("#viewer");
const view = $("#view");
const hooks = window.PAGE_HOOKS || {};
let mounted = null;
Object.entries(hooks).forEach(([k, h]) => { PAGES[k] = h.page; });
const NAV = [["home", "Main menu"], ...SECTIONS.map(([k, n]) => [k, n])];

function setAcct() {
  const b = $("#acct");
  // Signed in: no button at all (there is no "Sign out"). Signed out: the Sign in button.
  b.innerHTML = `${ic("login")}<span>Sign in</span>`;
  b.removeAttribute("data-signout");
  b.hidden = !!session;
  b.setAttribute("aria-label", "Sign in");
}
function renderSection() {
  if (mounted) { try { mounted.unmount?.(); } catch (e) { console.error(e); } mounted = null; }
  const hook = hooks[cur];
  view.innerHTML = PAGES[cur]();
  document.body.classList.toggle("canvas-page", !!hook?.canvas);
  document.body.classList.toggle("on-home", cur === "home");
  view.setAttribute("aria-busy", "false");
  if (hook) { mounted = hook; hook.mount?.(); }
  if (cur === "updates") loadUpdates();
  document.title = cur === "home" ? "Crown Nemesis" : `${NAV.find(([k]) => k === cur)[1]} · Crown Nemesis`;
  colsUi();
}

function route() {
  if (!D.characters) return; // still loading; the first route() runs after load
  const [s, slug] = decodeURIComponent(location.hash.slice(1)).split("/");
  const sec = s === "home" || SECTIONS.some(([k]) => k === s) ? s : "home";
  if (s === "setup" && !session && !editor.open) openAuth("setup");
  let epChange = false;
  if (sec === "episodes") {
    const m = /^ep-(\d+)$/.exec(slug || "");
    const want = m ? Number(m[1]) : slug && D.slug[slug] ? ui.ep : null;
    if (want !== ui.ep) { ui.ep = want; epChange = true; }
  }
  if (sec !== cur || epChange) {
    cur = sec;
    view.classList.remove("no-anim");
    renderSection();
    window.scrollTo(0, 0);
  }
  const c = slug && D.slug[slug];
  if (c) {
    $("#sheet-body").innerHTML = sheetHtml(c);
    if (!sheet.open) sheet.showModal();
    $("#sheet-body").scrollTop = 0;
  } else {
    if (slug && !/^ep-\d+$/.test(slug)) replaceHash(`#${cur}`);
    if (sheet.open) sheet.close();
  }
}

/* ===================== Icon picker (all Tabler outline icons, searchable) ===================== */
let iconIndex = null;
const loadIcons = () => (iconIndex ||= fetch("icons/index.json").then((r) => r.json()).then((rows) => rows.map(([n, tg]) => ({ n, w: `${n.replace(/-/g, " ")} ${tg || ""}`.split(/[\s-]+/) }))).catch(() => (iconIndex = null, [])));
let iconSeq = 0;
async function renderIconGrid(box) {
  const seq = ++iconSeq;
  const q = box.querySelector("[data-icon-q]").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all = await loadIcons();
  if (seq !== iconSeq) return;
  let hits = q.length ? all.filter((i) => q.every((w) => i.w.some((t) => t.startsWith(w)))) : all.filter((i) => ["sword", "crown", "skull", "flame", "heart", "star", "moon", "sun", "bolt", "key", "eye", "ghost", "wand", "shield", "map-pin", "users", "mood-sad", "swords", "tree", "mountain", "cloud", "droplet", "feather", "book", "bell", "diamond", "world", "home", "ship", "compass"].includes(i.n));
  if (q.length) hits = hits.sort((x, y) => (y.n.startsWith(q[0]) - x.n.startsWith(q[0])) || x.n.length - y.n.length);
  const grid = box.querySelector(".iconpick-grid");
  const cur = box.querySelector('input[type="hidden"]').value;
  grid.innerHTML = `<button type="button" class="ip none ${cur ? "" : "on"}" data-icon-pick="" title="No icon">${ic("circle-off")}</button>` + hits.slice(0, 119).map((i) => `<button type="button" class="ip ${i.n === cur ? "on" : ""}" data-icon-pick="${i.n}" title="${i.n}">${ic(i.n)}</button>`).join("") + (hits.length ? "" : `<p class="muted">No icon matches that.</p>`);
}
function setIcon(box, name) {
  box.querySelector('input[type="hidden"]').value = name;
  box.querySelector(".iconpick-btn").innerHTML = ic(name || "mood-plus");
  box.querySelector(".iconpick-panel").hidden = true;
}

/* ===================== Back button: remembers where you came from ===================== */
const navStack = [location.hash || "#"];
window.addEventListener("hashchange", () => {
  const h = location.hash || "#";
  if (navStack.length > 1 && h === navStack[navStack.length - 2]) navStack.pop();
  else if (h !== navStack[navStack.length - 1]) navStack.push(h);
  $("#back").hidden = navStack.length < 2;
});
function replaceHash(h) { navStack[navStack.length - 1] = h; location.replace(h); }
function goBack() {
  if (navStack.length > 1) history.back();
  else if (sheet.open) sheet.close();
  else location.hash = "#home";
}

/* ===================== Events ===================== */
let armTimer;
document.addEventListener("selectionchange", () => {
  document.querySelectorAll(".s-ed .place-chip.on").forEach((c) => c.classList.remove("on"));
  const n = getSelection().anchorNode, chip = n && (n.nodeType === 3 ? n.parentElement : n)?.closest?.(".s-ed .place-chip");
  if (chip) chip.classList.add("on"); // while the caret is inside a place chip its [brackets] show
});
document.addEventListener("click", async (e) => {
  const t = e.target;
  const pl = t.closest("[data-place]");
  if (pl) { goToPlace(Number(pl.dataset.place), Number(pl.dataset.ep) || null); return; }
  const o = t.closest("[data-open]");
  if (o) { if (editor.open) editor.close(); location.hash = `${cur}/${o.dataset.open}`; return; }
  const f = t.closest("[data-filter]");
  if (f) { ui.filter = f.dataset.filter; $("#chips").innerHTML = filterChips(); $("#grid").innerHTML = charGrid(); return; }
  const it = t.closest("[data-icon-toggle]");
  if (it) { const box = it.closest(".iconpick"), p = box.querySelector(".iconpick-panel"); p.hidden = !p.hidden; if (!p.hidden) { renderIconGrid(box); box.querySelector("[data-icon-q]").focus(); } return; }
  const ip = t.closest("[data-icon-pick]");
  if (ip) { setIcon(ip.closest(".iconpick"), ip.dataset.iconPick); return; }
  if (t.closest("#back,[data-back]")) { goBack(); return; }
  const cfm = t.closest("[data-chunk-from]");
  if (cfm) { const r = cfm.getBoundingClientRect(); frameSel(null); chunkMenuShow({ dataset: { chunk: cfm.dataset.chunkFrom } }, r); return; }
  const fmv = t.closest("[data-frame-mv]");
  if (fmv) { frameMenuHide(); frameSel(null); await frameMove(fmv.dataset.fid, fmv.dataset.frameMv); return; }
  const ckSet = t.closest("[data-chunk-set]");
  if (ckSet) { await chunkSet(ckSet.dataset.fid, Number(ckSet.dataset.chunkSet)); return; }
  const ckBtn = t.closest("[data-chunk]");
  if (ckBtn) { if (isAdmin) { frameSel(null); chunkMenuShow(ckBtn); } return; }
  const fa = t.closest("[data-frame-add]");
  if (fa) { const box = $("#s-add"); flipRun(() => { box.innerHTML = frameEditor(null, fa.dataset.frameAdd); initScriptEd(box.querySelector("form")); }); return; }
  const fe = t.closest("[data-frame-edit]");
  if (fe) { frameMenuHide(); const f = D.frames.find((x) => String(x.id) === fe.dataset.frameEdit), card = document.querySelector(`.s-frame[data-frame="${fe.dataset.frameEdit}"]`); if (f && card) flipRun(() => { card.outerHTML = frameEditor(f, f.chapter_id); initScriptEd(document.querySelector(`[data-frame-form="${f.id}"]`)); }); return; }
  const fi = t.closest("[data-frame-ins]");
  if (fi) {
    frameMenuHide();
    const card = document.querySelector(`.s-frame[data-frame="${fi.dataset.fid}"]`), f = D.frames.find((x) => String(x.id) === fi.dataset.fid);
    if (f && card) {
      const above = fi.dataset.frameIns === "above"; let form;
      flipRun(() => {
        card.insertAdjacentHTML(above ? "beforebegin" : "afterend", frameEditor(null, f.chapter_id, `${fi.dataset.frameIns}:${f.id}`));
        form = above ? card.previousElementSibling : card.nextElementSibling;
        frameSel(null); initScriptEd(form);
      });
      form.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    }
    return;
  }
  const fcx = t.closest("[data-frame-cancel]");
  if (fcx) { frameClose(fcx.closest("form.s-edit")); return; }
  // tap a frame (admin): select it, tap again or tap elsewhere to unselect. Only a selected frame can be dragged.
  const fc = t.closest(".s-frame[data-frame]");
  if (isAdmin && fc && !fc.classList.contains("s-edit") && !t.closest("a,button,input,textarea,[contenteditable],[data-place]")) {
    if (frameDrag.moved) return;
    const menuOpen = !$("#fr-menu")?.hidden;
    if (fc.classList.contains("sel") && menuOpen) frameSel(null);   // second tap closes everything
    else { frameSel(fc); frameMenuShow(fc, e.clientX, e.clientY); }
    return;
  }
  if (!fc && !t.closest("#fr-menu")) frameSel(null);
  if (!t.closest("#ck-menu")) chunkMenuHide();
  const fd = t.closest("[data-frame-del]");
  if (fd) {
    if (!(await askConfirm({ title: "Delete this frame?", text: "The script text in it will be lost." }))) return;
    const dBefore = tlSnap();
    try { const fid = Number(fd.dataset.frameDel), chId = D.frames.find((x) => x.id === fid)?.chapter_id; await db.remove("script_frames", fid); flipRun(() => { localChange(() => { D.frames = D.frames.filter((x) => x.id !== fid); }); fd.closest("form.s-edit")?.remove(); frameRenum(chId); }); toast("Frame deleted"); await tlCommit("Delete frame", dBefore); } catch (err) { toast(err.message, true); }
    return;
  }
  if (t.closest("#close") || t === sheet) { sheet.close(); return; }
  if (t.closest("#ed-close") || t === editor || t.closest("[data-ed-cancel]")) { editor.close(); return; }
  if (t.closest("#acct") && !session) { openAuth(); return; }
  const acp = t.closest("[data-add-cplace]");
  if (acp) { openEditor("character_places", null, { character_id: Number(acp.dataset.addCplace) }); return; }

  const vw = t.closest("[data-view]");
  if (vw) {
    const im = D.images.find((x) => String(x.id) === vw.dataset.view);
    if (im) {
      const who = im.character_id ? D.char[im.character_id] : null;
      const title = im.title || who?.name || "";
      $("#v-body").innerHTML = `<img src="${safeUrl(im.url)}" alt="${esc(title)}">${title || im.caption ? `<figcaption>${title ? `<h3>${esc(title)}</h3>` : ""}${im.caption ? `<p>${esc(im.caption)}</p>` : ""}${who ? `<button class="btn small" type="button" data-open="${esc(who.slug)}" data-close-viewer>${ic("user")} ${esc(who.name)}</button>` : ""}</figcaption>` : ""}`;
      viewer.showModal();
    }
    return;
  }
  if (t.closest("#v-close") || t === viewer) { viewer.close(); return; }
  if (t.closest("[data-close-viewer]")) viewer.close();
  const n = t.closest("[data-new]");
  if (n) { openEditor(n.dataset.new, null); return; }
  const ee = t.closest("[data-edit]");
  if (ee) {
    const [table, id] = ee.dataset.edit.split(":");
    if (table === "site") return openPremiseEditor();
    const row = { characters: D.characters, locations: D.locations, gods: D.gods, crowns: D.crowns, relationships: D.relationships, chapters: D.chapters, timeline_events: D.events, notes: D.notes, images: D.images, production_steps: D.steps, map_versions: D.maps, location_versions: D.lvers, character_places: D.cplaces, story_versions: D.versions, fragments: D.fragments }[table].find((r) => String(r.id) === id);
    if (row) openEditor(table, row);
    return;
  }
  const ar = t.closest("[data-add-rel]");
  if (ar) { openEditor("relationships", null, { from_id: Number(ar.dataset.addRel) }); return; }
  const ai = t.closest("[data-add-img]");
  if (ai) { $(`[data-gallery-file="${ai.dataset.addImg}"]`).click(); return; }
  const di = t.closest("[data-del-img]");
  if (di) {
    if (!(await askConfirm({ title: "Delete this image?", text: "It is removed from the site and from storage." }))) return;
    const img = D.images.find((x) => String(x.id) === di.dataset.delImg);
    try { await db.remove("images", img.id); await deleteStored(img.url); await refresh(); toast("Image deleted"); } catch (err) { toast(err.message, true); }
    return;
  }
  const up = t.closest("[data-upload]");
  if (up) { up.closest(".imgfield").querySelector('input[type="file"]').click(); return; }
  const ci = t.closest("[data-clear-img]");
  if (ci) {
    const w = ci.closest(".imgfield");
    w.querySelector('input[type="hidden"]').value = "";
    w.querySelector(".thumb").innerHTML = ic("photo");
    ci.hidden = true;
    w.querySelector("[data-upload]").lastChild.textContent = " Upload";
    return;
  }
  const dr = t.closest("[data-del-row]");
  if (dr) {
    const tl = ed.table === "timeline_events" || ed.table === "chapters";
    if (!(await askConfirm({ title: `Delete this ${ed.cfg.one}?`, text: tl ? "You can bring it back with Undo on the Timeline." : "This can't be undone." }))) return;
    dr.disabled = true;
    try {
      const { table, row } = ed;
      const before = table === "timeline_events" || table === "chapters" ? tlSnap() : null;
      await db.remove(table, row.id);
      if (row.portrait_url) deleteStored(row.portrait_url);
      if (table === "images") deleteStored(row.url);
      editor.close();
      if (table === "characters" && sheet.open) sheet.close();
      await refresh();
      if (before) await tlCommit(`Delete ${table === "chapters" ? "episode" : "event"}`, before);
      toast(`${ed.cfg.one[0].toUpperCase() + ed.cfg.one.slice(1)} deleted`);
    } catch (err) { dr.disabled = false; setMsg(err.message); }
    return;
  }
  if (t.closest("[data-signout]")) {
    saveSession(null); isAdmin = false; editor.close(); setAcct(); await refresh(); toast("Signed out"); return;
  }
});

document.addEventListener("input", (e) => {
  if (e.target.matches?.("[data-icon-q]")) { renderIconGrid(e.target.closest(".iconpick")); return; }
  if (e.target.id === "q") { ui.q = e.target.value; $("#grid").innerHTML = charGrid(); }
});

document.addEventListener("change", async (e) => {
  const inp = e.target;
  if (inp.dataset?.sel) { ui[inp.dataset.sel] = inp.value; $("#grid").innerHTML = charGrid(); return; }
  if (inp.type !== "file" || !inp.files?.[0]) return;
  const file = inp.files[0];
  inp.value = "";
  try {
    if (inp.dataset.galleryFile) {
      toast("Uploading…");
      const url = await uploadImage(file, "gallery");
      await db.insert("images", { url, kind: "art", character_id: Number(inp.dataset.galleryFile), sort_order: 100 });
      await refresh();
      toast("Image added");
    } else {
      const w = inp.closest(".imgfield");
      toast("Uploading…");
      const url = await uploadImage(file, w.dataset.folder);
      w.querySelector('input[type="hidden"]').value = url;
      w.querySelector(".thumb").innerHTML = `<img src="${safeUrl(url)}" alt="">`;
      w.querySelector("[data-clear-img]").hidden = false;
      w.querySelector("[data-upload]").lastChild.textContent = " Replace";
      toast("Image ready. Save to keep it.");
    }
  } catch (err) { toast(err.message || "Upload failed", true); }
});

document.addEventListener("submit", async (e) => {
  const form = e.target;
  e.preventDefault();
  const btn = form.querySelector('[type="submit"]');
  if (btn) btn.disabled = true;
  const fBefore = form.dataset.frameForm !== undefined && isAdmin ? tlSnap() : null; // so the frame change can be undone (Cmd+Z / Ctrl+Z)
  try {
    if (form.id === "ed-form") {
      if (!form.reportValidity()) return;
      const tlTable = ed.table === "timeline_events" || ed.table === "chapters", before = tlTable ? tlSnap() : null;
      const saved = await saveEditor(form);
      if (!saved) return;
      editor.close();
      await refresh();
      if (before) await tlCommit(`${ed.row ? "Edit" : "Add"} ${ed.table === "chapters" ? "episode" : "event"}`, before);
      toast("Saved");
      if (ed.table === "characters" && !ed.row) location.hash = `#characters/${saved.slug}`;
    } else if (form.dataset.frameForm !== undefined) {
      const body = form.elements.body.value.trim();
      if (!body) { toast("Write something first", true); return; }
      const id = form.dataset.frameForm;
      const row = id ? await db.update("script_frames", Number(id), { body, updated_at: new Date().toISOString() })
        : await db.insert("script_frames", { chapter_id: Number(form.dataset.ch), body, sort_order: frameSortFor(form.dataset.ch, form.dataset.ref), chunk: chunkFor(form.dataset.ch, form.dataset.ref) });
      frameSaved(form, row); toast("Saved");
      await tlCommit(id ? "Edit frame" : "Add frame", fBefore);
    } else if (form.id === "premise-form") {
      await db.setting("premise", form.elements.premise.value.trim());
      editor.close(); await refresh(); toast("Saved");
    } else if (form.id === "auth-form") {
      const { email, password } = Object.fromEntries(new FormData(form));
      if (form.dataset.mode === "setup") {
        await authCall("signup", { email, password });
        setMsg("Account created. Tell Claude “done” so it can give you edit access.", true);
        return;
      }
      saveSession(fromTokenResponse(await authCall("token?grant_type=password", { email, password })));
      await checkAdmin();
      setAcct();
      editor.close();
      await refresh();
      toast(isAdmin ? "Signed in. Editing is on." : "Signed in, but this account can't edit yet.");
    } else if (form.id === "pw-form") {
      await authCall("user", { password: form.elements.pw.value }, "PUT", await accessToken());
      form.reset();
      setMsg("Password changed.", true);
    }
  } catch (err) {
    setMsg(err.message || "Something went wrong.");
  } finally {
    if (btn) btn.disabled = false;
  }
});

sheet.addEventListener("close", () => {
  $("#sheet-body").innerHTML = "";
  const slug = decodeURIComponent(location.hash.slice(1)).split("/")[1];
  if (slug && D.slug[slug]) { if (navStack.length > 1) history.back(); else replaceHash(`#${cur}`); }
});
window.addEventListener("hashchange", route);

(async () => {
  try {
    const hadSession = !!session;
    await accessToken();
    if (hadSession && !session) setTimeout(() => toast("Your sign-in expired. Sign in again (top-right) to edit.", true), 1200);
    await Promise.all([load(), checkAdmin()]);
    if (isAdmin) await load(); // reload with the admin token so private notes are included
    setAcct(); $("#back").hidden = navStack.length < 2; route(); window.syncShown?.();
  } catch (err) {
    view.setAttribute("aria-busy", "false");
    view.innerHTML = `<div class="wrap"><div class="empty"><p>The world could not load. Refresh to try again. (${esc(err.message)})</p></div></div>`;
  }
})();

// iOS Safari ignores user-scalable=no: stop its page-level pinch so only the canvas zooms
for (const t of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1 && e.scale && e.scale !== 1) e.preventDefault(); }, { passive: false });


/* ---- settings (top right): light / dark / system and the shot drawings ---- */
function applyTheme() {
  const t = localStorage.getItem("cn_theme") || "system", dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const tc = $("#tc"); if (tc) tc.content = dark ? "#0e0d16" : "#ffffff";
}
function initSettings() {
  const btn = $("#settings"); if (!btn) return;
  btn.innerHTML = ic("settings");
  const pop = document.createElement("div"); pop.className = "set-pop"; pop.id = "set-pop"; pop.hidden = true; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Settings");
  const seg = (key, opts) => `<div class="seg" data-set="${key}">${opts.map(([v, label, icon]) => `<button type="button" data-v="${v}">${icon ? ic(icon) : ""}<span>${label}</span></button>`).join("")}</div>`;
  pop.innerHTML = `<div class="set-row"><span class="set-l">Theme</span>${seg("theme", [["light", "Light", "sun"], ["dark", "Dark", "moon"], ["system", "System", "device-desktop"]])}</div>
    <div class="set-row"><span class="set-l">Shot drawings</span>${seg("shots", [["show", "Show"], ["hide", "Hide"]])}</div>
    <div class="set-row"><span class="set-l">Highlight names</span>${seg("names", [["on", "On"], ["off", "Off"]])}</div>`;
  document.body.appendChild(pop);
  const sync = () => {
    const cur = { theme: localStorage.getItem("cn_theme") || "system", shots: localStorage.getItem("cn_shots") === "hide" ? "hide" : "show", names: localStorage.getItem("cn_names") === "off" ? "off" : "on" };
    for (const g of pop.querySelectorAll("[data-set]")) for (const b of g.querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === cur[g.dataset.set]);
  };
  const open = (on) => { pop.hidden = !on; btn.setAttribute("aria-expanded", String(on)); if (on) sync(); };
  btn.addEventListener("click", () => open(pop.hidden));
  pop.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]"); if (!b) return;
    const key = b.closest("[data-set]").dataset.set;
    if (key === "theme") { localStorage.setItem("cn_theme", b.dataset.v); applyTheme(); }
    else if (key === "names") { localStorage.setItem("cn_names", b.dataset.v); document.documentElement.dataset.names = b.dataset.v; }
    else { localStorage.setItem("cn_shots", b.dataset.v); document.documentElement.dataset.shots = b.dataset.v; }
    sync();
  });
  document.addEventListener("click", (e) => { if (!pop.hidden && !e.target.closest("#set-pop, #settings")) open(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { open(false); btn.focus(); } });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
}
initSettings();


/* ---- script frames: select (tap), insert above / below, drag to reorder (only the selected frame can be dragged) ---- */
const frameDrag = { moved: false, on: false };
function frameSel(card) {
  for (const c of document.querySelectorAll(".s-frame.sel")) if (c !== card) c.classList.remove("sel");
  if (card) card.classList.add("sel"); else frameMenuHide();
}
// the choice list that pops up next to a selected frame (tap or right-click)
function frameMenuHide() { const m = $("#fr-menu"); if (m) { m.classList.remove("on"); m.hidden = true; } }
function frameMenuShow(card, x, y) {
  let m = $("#fr-menu");
  if (!m) { m = document.createElement("div"); m.id = "fr-menu"; m.className = "cv-menu fr-menu"; m.hidden = true; document.body.appendChild(m); }
  const id = card.dataset.frame;
  const fr = D.frames.find((x) => String(x.id) === id), mates = fr && $("#s-cols") ? frameList(fr.chapter_id).filter((x) => chunkOf(x) === chunkOf(fr)) : [], at = mates.indexOf(fr);
  const mv = (dir, icon, label, ok) => (ok ? `<button type="button" data-frame-mv="${dir}" data-fid="${id}">${ic(icon)}<span>${label}</span></button>` : "");
  m.innerHTML = `<button type="button" data-frame-edit="${id}">${ic("pencil")}<span>Edit</span></button><button type="button" data-frame-ins="above" data-fid="${id}">${ic("row-insert-top")}<span>Insert above</span></button><button type="button" data-frame-ins="below" data-fid="${id}">${ic("row-insert-bottom")}<span>Insert below</span></button>${mv("up", "arrow-up", "Move up", at > 0)}${mv("down", "arrow-down", "Move down", at >= 0 && at < mates.length - 1)}${$("#s-cols") ? `<button type="button" data-chunk-from="${id}">${ic("arrows-exchange")}<span>Topic</span></button>` : ""}`;
  m.hidden = false; m.classList.remove("on"); frameMenuY = scrollY; frameMenuX = scrollX;
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  m.style.top = `${Math.max(8, Math.min(y + 6, innerHeight - h - 8))}px`;
  void m.offsetWidth; m.classList.add("on");
}
document.addEventListener("contextmenu", (e) => {
  const card = isAdmin && e.target.closest?.(".s-frame[data-frame]");
  if (!card) return;
  e.preventDefault(); frameSel(card); frameMenuShow(card, e.clientX, e.clientY);
});
/* the number chooser that opens from a rhombus: 1 ... (highest part + 1), the last one starts a new part */
function chunkMenuHide() { const m = $("#ck-menu"); if (m) { m.classList.remove("on"); m.hidden = true; } }
function chunkMenuShow(btn, rect) {
  const id = btn.dataset.chunk, f = D.frames.find((x) => String(x.id) === id); if (!f) return;
  const list = frameList(f.chapter_id), top = Math.max(...list.map(chunkOf)), cur = chunkOf(f);
  let m = $("#ck-menu");
  if (!m) { m = document.createElement("div"); m.id = "ck-menu"; m.className = "cv-menu ck-menu"; m.hidden = true; document.body.appendChild(m); }
  m.innerHTML = `<p>Topic</p><div class="ck-grid">${Array.from({ length: top + 1 }, (_, i) => i + 1).map((n) => `<button type="button" class="${n === cur ? "on" : ""}" data-chunk-set="${n}" data-fid="${id}" aria-label="${n === top + 1 ? `New part ${n}` : `Part ${n}`}">${n}</button>`).join("")}</div>`;
  m.hidden = false; m.classList.remove("on"); frameMenuY = scrollY; frameMenuX = scrollX;
  const r = rect || btn.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  m.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - h - 8))}px`;
  void m.offsetWidth; m.classList.add("on");
}
async function chunkSet(id, n) {
  chunkMenuHide();
  const f = D.frames.find((x) => String(x.id) === String(id)); if (!f || chunkOf(f) === n) return;
  const before = tlSnap();
  try {
    await db.update("script_frames", f.id, { chunk: n });
    localChange(() => { f.chunk = n; });
    chunkPaint(f.chapter_id); colPlace(f);
    await tlCommit("Change topic", before);
  } catch (err) { toast(err.message, true); }
}
/* ---- Episodes: frames in columns by topic (the button left of Settings; arrows on phones) ---- */
/* FLIP: whatever frames / columns / buttons end up somewhere else after fn() glide there (ease-out); the ones that stay put do nothing */
function flipRun(fn) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return fn();
  const els = () => [...document.querySelectorAll(".s-frame, .s-col, .col-add, #s-add")];
  const kk = (el) => el.classList.contains("s-col") ? "c" + el.dataset.col : el.classList.contains("col-add") ? "a" + el.closest(".s-col")?.dataset.col : el.id === "s-add" ? "s" : el.dataset.frame ? "f" + el.dataset.frame : "e" + (el.dataset.ref || el.dataset.frameForm || "n");
  const at = (el) => { const r = el.getBoundingClientRect(); return r.width ? { x: r.left + scrollX, y: r.top + scrollY } : null; };
  const before = new Map(); for (const el of els()) { const p = at(el); if (p) before.set(kk(el), p); }
  const out = fn();
  const now = els().map((el) => ({ el, k: kk(el), p: at(el) })).filter((o) => o.p);
  const start = new Map(); // columns that moved: where they start from (cards inside them are measured relative to that)
  for (const o of now) if (o.el.classList.contains("s-col") && before.has(o.k)) start.set(o.k, { x: before.get(o.k).x - o.p.x, y: before.get(o.k).y - o.p.y });
  const go = [];
  for (const o of now) {
    const b = before.get(o.k); if (!b) continue; // new elements just appear
    let dx = b.x - o.p.x, dy = b.y - o.p.y;
    if (!o.el.classList.contains("s-col")) { const cs = start.get("c" + o.el.closest(".s-col")?.dataset.col); if (cs) { dx -= cs.x; dy -= cs.y; } }
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    o.el.style.transition = "none"; o.el.style.transform = `translate(${dx}px,${dy}px)`; go.push(o.el);
  }
  if (!go.length) return out;
  void document.body.offsetHeight;
  for (const el of go) { el.style.transition = "transform .45s cubic-bezier(.16,1,.3,1)"; el.style.transform = ""; setTimeout(() => { el.style.transition = ""; }, 500); }
  return out;
}
const colsPhone = () => matchMedia("(max-width: 759px)").matches;
function framesByChunk(ch) { // [[topic number, frames in order], ...] sorted by topic number
  const m = new Map();
  for (const f of frameList(ch)) { const n = chunkOf(f); if (!m.has(n)) m.set(n, []); m.get(n).push(f); }
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}
function colHtml(n, list, c, idx) {
  const last = list[list.length - 1];
  return `<section class="s-col${c === ui.ci ? " cur" : ""}" data-col="${n}" style="--c:${c}"><header class="s-col-h"><span class="s-ck${c % 2 ? " on" : ""}" aria-hidden="true"><span>${n}</span></span><span class="s-col-t">Topic ${n}</span><small>${plural(list.length, "frame", "frames")}</small></header><div class="s-col-body">${list.map((f) => frameCard(f, idx ? idx.get(f.id) : 0)).join("")}${isAdmin && last ? `<button class="btn small col-add" type="button" data-frame-ins="below" data-fid="${last.id}">${ic("plus")} Add frame</button>` : ""}</div></section>`;
}
function colsHtml(ch) {
  const idx = new Map(frameList(ch).map((f, i) => [f.id, i]));
  return `<div class="s-cols" id="s-cols" style="--ci:${Math.max(0, Math.min(ui.ci, framesByChunk(ch).length - 1))}"><div class="s-track">${framesByChunk(ch).map(([n, list], c) => colHtml(n, list, c, idx)).join("")}</div></div>`;
}
function colsGo(i) { // phone: show column i (the others hide); desktop shows all, so only the arrows' state matters
  const box = $("#s-cols"), cs = box ? [...box.querySelectorAll(".s-col")] : [], old = ui.ci;
  ui.ci = Math.max(0, Math.min(cs.length - 1, i));
  cs.forEach((c, k) => { if (c.classList.contains("cur") !== (k === ui.ci)) c.classList.toggle("cur", k === ui.ci); });
  if (box) box.dataset.dir = ui.ci >= old ? "next" : "prev";
  const p = $("#col-prev"), nx = $("#col-next"); if (p) p.disabled = !box || ui.ci <= 0; if (nx) nx.disabled = !box || ui.ci >= cs.length - 1;
}
function colsUi() { // the button + arrows next to Settings
  const box = $("#top-cols"); if (!box) return;
  const show = cur === "episodes" && !!ui.ep && D.frames.some((f) => f.chapter_id === ui.ep), on = show && ui.cols && !!$("#s-cols");
  box.hidden = !show;
  const t = $("#col-tgl"); t.classList.toggle("on", on); t.setAttribute("aria-pressed", String(on));
  t.setAttribute("aria-label", on ? "Back to the single list" : "Show frames in columns by topic"); t.title = on ? "Single list" : "Columns by topic";
  document.body.classList.toggle("cols-mode", on);
  colsGo(ui.ci);
}
function colsToggle() {
  if (document.querySelector(".s-edit")) { toast("Save or close the open frame editors first", true); return; }
  ui.cols = !ui.cols; localStorage.setItem("cn_cols", ui.cols ? "1" : "0");
  frameSel(null); chunkMenuHide(); view.classList.remove("no-anim");
  renderSection(); scrollTo(0, 0);
}
function colsTidy(ch) { // after a change: drop empty columns, refresh counts, numbers, "Add frame" targets
  const box = $("#s-cols"); if (!box) return;
  for (const c of [...box.querySelectorAll(".s-col")]) {
    const cards = [...c.querySelectorAll(".s-frame[data-frame]")];
    if (!cards.length && !c.querySelector(".s-edit")) { c.remove(); continue; }
    const k = c.querySelector(".s-col-h small"); if (k) k.textContent = plural(cards.length, "frame", "frames");
    const ad = c.querySelector(".col-add"); if (ad && cards.length) ad.dataset.fid = cards[cards.length - 1].dataset.frame;
  }
  [...box.querySelectorAll(".s-col")].forEach((c, i) => { c.style.setProperty("--c", i); c.querySelector(".s-col-h .s-ck")?.classList.toggle("on", i % 2 === 1); });
  colsGo(ui.ci);
}
function colPlace(f) { // a frame changed topic or position: move its card to the right column in place (open editors stay untouched)
  const box = $("#s-cols"), card = box?.querySelector(`.s-frame[data-frame="${f.id}"]`); if (!card) return;
  let col;
  flipRun(() => {
    const n = chunkOf(f); col = box.querySelector(`.s-col[data-col="${n}"]`);
    if (!col) {
      const t = document.createElement("template"); t.innerHTML = colHtml(n, [], 0).trim(); col = t.content.firstElementChild; col.classList.remove("cur");
      const after = [...box.querySelectorAll(".s-col")].find((c) => Number(c.dataset.col) > n);
      box.querySelector(".s-track").insertBefore(col, after || null);
      if (isAdmin) col.querySelector(".s-col-body").insertAdjacentHTML("beforeend", `<button class="btn small col-add" type="button" data-frame-ins="below" data-fid="${f.id}">${ic("plus")} Add frame</button>`);
    }
    const body = col.querySelector(".s-col-body"), order = new Map(frameList(f.chapter_id).map((x, i) => [String(x.id), i])), mine = order.get(String(f.id));
    const next = [...body.querySelectorAll(":scope > .s-frame[data-frame]")].find((c) => c !== card && order.get(c.dataset.frame) > mine);
    body.insertBefore(card, next || body.querySelector(".col-add") || null);
    colsTidy(f.chapter_id);
    const idx = [...box.querySelectorAll(".s-col")].indexOf(col); if (colsPhone() && idx >= 0) colsGo(idx);
  });
  card.scrollIntoView({ block: "nearest", inline: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
async function frameMove(id, dir) { // columns: move a frame up or down inside its topic
  const f = D.frames.find((x) => String(x.id) === String(id)); if (!f) return;
  const col = frameList(f.chapter_id).filter((x) => chunkOf(x) === chunkOf(f)), tgt = col[col.indexOf(f) + (dir === "up" ? -1 : 1)]; if (!tgt) return;
  const L = frameList(f.chapter_id).filter((x) => x.id !== f.id), k = L.indexOf(tgt);
  const so = dir === "up" ? sortBetween(L[k - 1], L[k]) : sortBetween(L[k], L[k + 1]), before = tlSnap();
  try {
    await db.update("script_frames", f.id, { sort_order: so });
    localChange(() => { f.sort_order = so; });
    colPlace(f); frameRenum(f.chapter_id);
    await tlCommit("Move frame", before);
  } catch (err) { toast(err.message, true); }
}
function initCols() {
  const t = $("#col-tgl"); if (!t) return;
  t.innerHTML = ic("layout-kanban"); $("#col-prev").innerHTML = ic("chevron-left"); $("#col-next").innerHTML = ic("chevron-right");
  t.addEventListener("click", colsToggle);
  $("#col-prev").addEventListener("click", () => colsGo(ui.ci - 1));
  $("#col-next").addEventListener("click", () => colsGo(ui.ci + 1));
}
initCols();
let frameMenuY = 0, frameMenuX = 0;
addEventListener("scroll", () => { if (!frameDrag.on && (Math.abs(scrollY - frameMenuY) > 12 || Math.abs(scrollX - frameMenuX) > 12)) { frameMenuHide(); chunkMenuHide(); } }, { passive: true });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.target.closest("[contenteditable],input,textarea")) { frameSel(null); chunkMenuHide(); } });
const frameList = (ch) => D.frames.filter((f) => String(f.chapter_id) === String(ch)).sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || a.id - b.id);
// a sort_order between two neighbours (or 10 past the end)
function sortBetween(prev, next) {
  if (prev && next) return (Number(prev.sort_order) + Number(next.sort_order)) / 2;
  if (prev) return Number(prev.sort_order) + 10;
  if (next) return Number(next.sort_order) - 10;
  return 10;
}
/* ---- frame editors are independent: saving, cancelling or deleting one only touches that frame (other open editors keep their text) ---- */
function localChange(fn) { const clean = window.syncClean?.(); fn(); if (clean) window.syncShown?.(); } // keep live sync in step with our own edits
const frameEl = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); const el = t.content.firstElementChild; el.style.animation = "none"; return el; };
const addFrameBtn = (ch) => `<button class="btn primary" type="button" data-frame-add="${ch}">${ic("plus")} Add frame</button>`;
function chunkPaint(ch) { // numbers and outline/solid of every rhombus in this episode (after a change, insert, delete or move)
  for (const [id, c] of chunkRuns(ch)) {
    const b = document.querySelector(`.s-frame[data-frame="${id}"] .s-ck`); if (!b) continue;
    b.classList.toggle("on", c.solid); b.firstElementChild.textContent = c.n;
    b.setAttribute("aria-label", isAdmin ? `Topic ${c.n}, tap to change` : `Topic ${c.n}`);
  }
}
function frameRenum(ch) { // "Frame N" labels and the count follow the saved order; open editors are left alone
  const list = frameList(ch); chunkPaint(ch); colsTidy(ch);
  list.forEach((f, i) => { const c = document.querySelector(`.s-frame[data-frame="${f.id}"]`); if (c) { c.style.setProperty("--i", i); const n = c.querySelector(".s-no"); if (n) n.textContent = `Frame ${i + 1}`; } });
  const cnt = document.querySelector(".page-head .count"); if (cnt && ui.ep && String(ui.ep) === String(ch)) cnt.textContent = plural(list.length, "frame", "frames");
}
function frameClose(form) { // X: drop this editor only
  if (!form) return;
  const box = form.closest("#s-add");
  if (box) { flipRun(() => { box.innerHTML = addFrameBtn(form.dataset.ch); }); return; }
  const f = form.dataset.frameForm && D.frames.find((x) => String(x.id) === form.dataset.frameForm);
  flipRun(() => { if (f) form.replaceWith(frameEl(frameCard(f, frameList(f.chapter_id).findIndex((x) => x.id === f.id)))); else form.remove(); colsTidy(form.dataset.ch); });
}
function frameSaved(form, row) { flipRun(() => frameSaved0(form, row)); }
function frameSaved0(form, row) { // check: swap this editor for the saved frame
  localChange(() => {
    const i = D.frames.findIndex((x) => x.id === row.id);
    if (i >= 0) D.frames[i] = { ...D.frames[i], ...row }; else D.frames.push(row);
  });
  const card = frameEl(frameCard(D.frames.find((x) => x.id === row.id) || row, 0));
  const box = form.closest("#s-add");
  if (box) { document.querySelector(".s-frames")?.appendChild(card); box.innerHTML = addFrameBtn(row.chapter_id); }
  else form.replaceWith(card);
  frameRenum(row.chapter_id);
}
document.addEventListener("keydown", async (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k !== "z" && k !== "y") return;
  if (cur !== "episodes" || !isAdmin || e.isComposing) return; // the timeline has its own handler (tlKey)
  if (e.target.closest?.("input,textarea,select,[contenteditable]") || editor.open || document.querySelector("dialog[open]:not(#sheet), .s-edit")) return;
  e.preventDefault();
  if (TLH.busy) return;
  await tlhStep(k === "y" || e.shiftKey ? "redo" : "undo");
  const x = scrollX, y = scrollY; view.classList.add("no-anim"); frameSel(null); renderSection(); scrollTo(x, y); window.syncShown?.();
});
function chunkFor(ch, ref) { // a new frame joins the story part of the frame it is inserted next to (above or below), or of the last frame
  const list = frameList(ch), m = String(ref || "").match(/^(above|below):(\d+)$/), at = m && list.find((f) => String(f.id) === m[2]);
  return chunkOf(at || list[list.length - 1]);
}
function frameSortFor(ch, ref) {
  const list = frameList(ch), m = String(ref || "").match(/^(above|below):(\d+)$/);
  if (!m) return list.length ? Number(list[list.length - 1].sort_order) + 10 : 10;
  const i = list.findIndex((f) => String(f.id) === m[2]);
  if (i < 0) return list.length ? Number(list[list.length - 1].sort_order) + 10 : 10;
  return m[1] === "above" ? sortBetween(list[i - 1], list[i]) : sortBetween(list[i], list[i + 1]);
}
document.addEventListener("pointerdown", (e) => {
  const card = e.target.closest?.(".s-frame.sel");
  if (!card || !isAdmin || e.button > 0 || e.target.closest("button,a,[data-place]") || card.closest("#s-cols")) return; // no dragging in columns: use Move up / down or the topic number
  const cards = [...card.parentElement.querySelectorAll(":scope > .s-frame[data-frame]")];
  const idx0 = cards.indexOf(card); if (idx0 < 0) return;
  const gap = parseFloat(getComputedStyle(card.parentElement).rowGap) || 18;
  const pageY = (r) => r.top + scrollY;
  const rects = cards.map((c) => c.getBoundingClientRect());
  const mid = rects.map((r) => pageY(r) + r.height / 2), h = rects[idx0].height + gap;
  const st = { x: e.clientX, y: e.clientY + scrollY, cy: e.clientY, on: false, idx: idx0, raf: 0 };
  const place = () => {
    const dy = st.cy + scrollY - st.y;
    card.style.transform = `translateY(${dy}px)`;
    const c = mid[idx0] + dy;
    let n = 0; cards.forEach((_, i) => { if (i !== idx0 && mid[i] < c) n++; });
    st.idx = n;
    cards.forEach((el, i) => {
      if (i === idx0) return;
      const sh = n > idx0 && i > idx0 && i <= n ? -h : n < idx0 && i >= n && i < idx0 ? h : 0;
      el.style.transform = sh ? `translateY(${sh}px)` : "";
    });
  };
  const loop = () => {
    if (!st.on) return;
    const vh = innerHeight, z = 90;
    const sp = st.cy < z ? -Math.ceil((z - st.cy) / 6) : st.cy > vh - z ? Math.ceil((st.cy - (vh - z)) / 6) : 0;
    if (sp) { scrollBy(0, sp); place(); }
    st.raf = requestAnimationFrame(loop);
  };
  const move = (ev) => {
    st.cy = ev.clientY;
    if (!st.on) {
      if (Math.hypot(ev.clientX - st.x, ev.clientY + scrollY - st.y) < 5) return;
      st.on = true; frameDrag.moved = true; frameDrag.on = true; frameMenuHide(); card.classList.add("drag");
      cards.forEach((el) => { if (el !== card) el.classList.add("shift"); });
      try { card.setPointerCapture(e.pointerId); } catch (_) {}
      st.raf = requestAnimationFrame(loop);
    }
    ev.preventDefault(); place();
  };
  const end = async (ev) => {
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", end); document.removeEventListener("pointercancel", end);
    if (!st.on) return;
    cancelAnimationFrame(st.raf); st.on = false; frameDrag.on = false;
    const to = ev.type === "pointercancel" ? idx0 : st.idx;
    setTimeout(() => { frameDrag.moved = false; }, 60);
    // where every card is on screen right now (so it can glide from there into its final place)
    const from = cards.map((c) => c.getBoundingClientRect().top);
    card.classList.remove("drag"); cards.forEach((el) => { el.classList.remove("shift"); el.style.transform = ""; });
    const rest = cards.filter((c) => c !== card);
    if (to !== idx0) {
      rest.splice(to, 0, card); // new place in the DOM and the numbers
      const parent = card.parentElement; rest.forEach((c) => parent.appendChild(c));
      rest.forEach((c, i) => { const n = c.querySelector(".s-no"); if (n) n.textContent = `Frame ${i + 1}`; });
    } else rest.splice(idx0, 0, card);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const moved = [];
      cards.forEach((c, i) => { const dy = from[i] - c.getBoundingClientRect().top; if (Math.abs(dy) > 1) { c.style.transition = "none"; c.style.transform = `translateY(${dy}px)`; moved.push(c); } });
      void document.body.offsetHeight;
      moved.forEach((c) => { c.style.transition = "transform .38s cubic-bezier(.16,1,.3,1)"; c.style.transform = ""; setTimeout(() => { c.style.transition = ""; }, 420); });
    }
    if (to === idx0) return;
    // one row changes: the moved frame gets a sort_order between its new neighbours
    const f = D.frames.find((x) => String(x.id) === card.dataset.frame), list = frameList(f.chapter_id).filter((x) => x.id !== f.id);
    const so = sortBetween(list[to - 1], list[to]), ck = chunkOf(list[to] || list[to - 1] || f);
    const before = typeof tlSnap === "function" ? tlSnap() : null;
    f.sort_order = so; f.chunk = ck; chunkPaint(f.chapter_id);
    try { await db.update("script_frames", f.id, { sort_order: so, chunk: ck }); if (before) await tlCommit("Move frame", before); }
    catch (err) { toast(err.message, true); await refresh(); }
  };
  document.addEventListener("pointermove", move, { passive: false }); document.addEventListener("pointerup", end); document.addEventListener("pointercancel", end);
});
