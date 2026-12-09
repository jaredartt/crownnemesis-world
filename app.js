// Crown Nemesis world site: read-only client.
// The key below is Supabase's *publishable* key, public by design. Row Level Security allows SELECT only,
// and only on public rows, so visitors cannot change or see anything private.
const SUPABASE_URL = "https://nzqkcnatjucamtpkrjml.supabase.co";
const SUPABASE_KEY = "sb_publishable_55qpezHAtmhYlrlJLA45wQ__adoQnsP";

const SECTIONS = [
  ["characters", "Characters"],
  ["gods", "Gods"],
  ["crowns", "Crowns"],
  ["places", "Places"],
  ["timeline", "Timeline"],
  ["chapters", "Chapters"],
  ["lore", "Lore"],
];

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Accepts full http(s) links, or repo-relative image paths like "img/characters/nemesis.webp".
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") || /^img\/[a-z0-9_\-\/.]+$/i.test(u || "") ? esc(u) : "");
const label = (s) => esc(String(s || "").replace(/[_-]/g, " "));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function get(table, query = "select=*") {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, { headers: { apikey: SUPABASE_KEY } });
  if (!r.ok) throw new Error(`${table}: ${r.status}`);
  return r.json();
}

const D = {};
let cur = null; // current section
const ui = { filter: "all", q: "" };

async function load() {
  const [characters, locations, gods, crowns, relationships, chapters, events, notes, images, cc, settings] = await Promise.all([
    get("characters", "select=*&order=sort_order,name"),
    get("locations", "select=*&order=name"),
    get("gods", "select=*&order=name"),
    get("crowns", "select=*&order=name"),
    get("relationships", "select=*"),
    get("chapters", "select=*&order=season,number"),
    get("timeline_events", "select=*&order=sort_order"),
    get("notes", "select=*&order=id"),
    get("images", "select=*&order=sort_order"),
    get("chapter_characters", "select=*"),
    get("site_settings", "select=*").catch(() => []),
  ]);
  Object.assign(D, { characters, locations, gods, crowns, relationships, chapters, events, notes, images, cc });
  D.set = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  D.char = Object.fromEntries(characters.map((c) => [c.id, c]));
  D.slug = Object.fromEntries(characters.map((c) => [c.slug, c]));
  D.loc = Object.fromEntries(locations.map((l) => [l.id, l]));
  D.chap = Object.fromEntries(chapters.map((c) => [c.id, c]));
}

/* ---------- small building blocks ---------- */
const KIND_TONE = {
  god: ["var(--yellow)", "var(--ink)"],
  mortal: ["var(--violet)", "#fff"],
  divine_helper: ["var(--mint)", "var(--ink)"],
  wanderer: ["var(--blue)", "#fff"],
  other: ["var(--pink)", "#fff"],
};
const toneStyle = (c) => {
  const [bg, fg] = KIND_TONE[c?.kind] || KIND_TONE.other;
  return `--tone:${bg};--tone-ink:${fg}`;
};
const initial = (c) => esc((c.name || "?").replace(/^(Lord|Lady|King|Queen|Prince|Princess)\s+/i, "")[0] || "?");
const photo = (c) => {
  const u = safeUrl(c.portrait_url);
  return u ? `<img src="${u}" alt="${esc(c.name)}" loading="lazy" decoding="async">` : "";
};
const dot = (c) => `<span class="dot" style="${toneStyle(c)}">${photo(c) || initial(c)}</span>`;
const tags = (c) => {
  const out = [];
  if (c.kind) out.push(`<span class="tag ${c.kind === "god" ? "god" : ""}">${label(c.kind)}</span>`);
  if (c.status && c.status !== "alive") out.push(`<span class="tag ${esc(c.status)}">${label(c.status)}</span>`);
  return out.length ? `<div class="tags">${out.join("")}</div>` : "";
};
const arrow = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const crownSvg = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18.5h18l-1.6-10-4.9 4.4L12 5.5l-2.5 7.4-4.9-4.4z"/><rect x="3" y="19.8" width="18" height="2" rx="1"/></svg>`;
const publicNotes = (cat) => D.notes.filter((n) => n.category === cat);
const pageHead = (title, lede) => `<header class="page-head"><h1 class="page-title">${esc(title)}</h1>${lede ? `<p class="lede">${esc(lede)}</p>` : ""}</header>`;
const open = (slug, inner, cls = "") => `<button class="${cls}" type="button" data-open="${esc(slug)}">${inner}</button>`;

/* ---------- pages ---------- */
function home() {
  const counts = {
    characters: plural(D.characters.length, "character", "characters"),
    gods: plural(D.gods.length, "god", "gods"),
    crowns: plural(D.crowns.length, "crown", "crowns"),
    places: plural(D.locations.length, "place", "places"),
    timeline: plural(D.events.length, "event", "events"),
    chapters: D.chapters.length ? plural(D.chapters.length, "chapter", "chapters") : "Coming soon",
    lore: plural(D.notes.length, "entry", "entries"),
  };
  const tones = [["var(--violet)", "#fff"], ["var(--yellow)", "var(--ink)"], ["var(--pink)", "#fff"], ["var(--mint)", "var(--ink)"], ["var(--blue)", "#fff"], ["var(--ink)", "#fff"], ["var(--soft)", "var(--ink)"]];
  const tiles = SECTIONS.map(([k, n], i) => `<a class="tile" href="#${k}" style="--tone:${tones[i][0]};--tone-ink:${tones[i][1]}">${arrow}<h3>${n}</h3><p>${counts[k]}</p></a>`).join("");
  const mysteries = publicNotes("mystery").slice(0, 3);
  return `<div class="wrap view-in">
    <section class="hero">
      <div class="orbs" aria-hidden="true"><i></i><i></i><i></i></div>
      <span class="pill">Spoilers ahead</span>
      <h1><span>Crown</span><span>Nemesis</span></h1>
      ${D.set.tagline ? `<p class="tagline">${esc(D.set.tagline)}</p>` : ""}
      ${D.set.premise ? `<p class="premise">${esc(D.set.premise)}</p>` : ""}
      <div class="row"><a class="btn primary" href="#characters">Meet the characters ${arrow}</a><a class="btn ghost" href="#timeline">See the timeline</a></div>
    </section>
    <h2 class="section-title">Explore</h2>
    <div class="tiles">${tiles}</div>
    ${mysteries.length ? `<h2 class="section-title">Unanswered</h2><div class="mysteries">${mysteries.map((n) => `<a class="mystery" href="#lore"><h3>${esc(n.title)}</h3>${n.body ? `<p>${esc(n.body)}</p>` : ""}</a>`).join("")}</div>` : ""}
  </div>`;
}

function charGrid() {
  const q = ui.q.trim().toLowerCase();
  const list = D.characters.filter((c) => (ui.filter === "all" || c.kind === ui.filter) && (!q || `${c.name} ${c.alias || ""} ${c.role || ""}`.toLowerCase().includes(q)));
  if (!list.length) return `<p class="empty">No one matches that yet.</p>`;
  return `<div class="grid">${list.map((c, i) => open(c.slug, `<span class="art" style="${toneStyle(c)}">${photo(c) || `<b>${initial(c)}</b>`}</span><span class="info"><h3>${esc(c.name)}</h3>${c.role ? `<span class="role">${esc(c.role)}</span>` : ""}${tags(c)}</span>`, "card").replace('class="card"', `class="card" style="--i:${i}"`)).join("")}</div>`;
}
const filterChips = () => ["all", ...new Set(D.characters.map((c) => c.kind).filter(Boolean))].map((k) => `<button class="chip ${k === ui.filter ? "on" : ""}" type="button" data-filter="${esc(k)}" aria-pressed="${k === ui.filter}">${label(k)}</button>`).join("");

function characters() {
  return `<div class="wrap view-in">${pageHead("Characters", "Everyone in the story, gods and mortals.")}
    <div class="tools"><div class="chips" id="chips">${filterChips()}</div><input class="search" id="q" type="search" placeholder="Search" aria-label="Search characters" value="${esc(ui.q)}" autocomplete="off"></div>
    <div id="grid">${charGrid()}</div></div>`;
}

function gods() {
  const home = D.locations.find((l) => l.slug === "elevatia");
  const palette = [["var(--yellow)", "var(--ink)"], ["var(--violet)", "#fff"], ["var(--pink)", "#fff"], ["var(--mint)", "var(--ink)"], ["var(--blue)", "#fff"]];
  const cards = D.gods.map((g, i) => {
    const c = D.char[g.character_id];
    const [bg, fg] = palette[i % palette.length];
    const status = c && c.status !== "alive" ? `<span class="tag">${label(c.status)}</span>` : "";
    const inner = `<span class="of">God of</span><span class="domain display">${esc(g.domain || "?")}</span><span class="who"><span>${esc(g.name)}</span>${status}</span>`;
    return c ? open(c.slug, inner, "god").replace('class="god"', `class="god" style="--i:${i};--tone:${bg};--tone-ink:${fg}"`) : `<div class="god" style="--i:${i};--tone:${bg};--tone-ink:${fg}">${inner}</div>`;
  });
  return `<div class="wrap view-in">${pageHead("Gods", home?.summary || "")}<div class="gods">${cards.join("") || '<p class="empty">No gods yet.</p>'}</div></div>`;
}

function crowns() {
  const items = D.crowns.map((c, i) => {
    const holder = c.holder_id ? D.char[c.holder_id] : null;
    const country = c.country_id ? D.loc[c.country_id] : null;
    const fact = (k, v) => (v ? `<div><span class="label">${k}</span><p>${v}</p></div>` : "");
    return `<article class="crown" style="animation-delay:${i * 70}ms"><span class="ico">${crownSvg}</span><h3>${esc(c.name)}</h3>
      <div class="facts">${fact("Power", esc(c.power))}${fact("Cost or counter", esc(c.cost_or_counter))}${fact("Country", country ? esc(country.name) : "")}${fact("Worn by", holder ? `<a href="#crowns/${esc(holder.slug)}">${esc(holder.name)}</a>` : "")}${fact("Notes", esc(c.notes))}</div></article>`;
  });
  return `<div class="wrap view-in">${pageHead("Crowns", "Gifts from the gods to kings and queens.")}<div class="crowns">${items.join("") || '<p class="empty">No crowns yet.</p>'}</div></div>`;
}

function places() {
  const kids = (id) => D.locations.filter((l) => l.parent_id === id);
  const peopleOf = (id) => D.characters.filter((c) => c.home_id === id);
  const people = (id) => {
    const p = peopleOf(id);
    return p.length ? `<div class="people">${p.map((c) => open(c.slug, `${dot(c)}<span>${esc(c.name)}</span>`, "person")).join("")}</div>` : "";
  };
  const roots = D.locations.filter((l) => !l.parent_id || !D.loc[l.parent_id]);
  const block = (l) => `<section class="place"><span class="tag kind">${label(l.kind)}</span><h2>${esc(l.name)}</h2>${l.summary ? `<p>${esc(l.summary)}</p>` : ""}${l.description ? `<p>${esc(l.description)}</p>` : ""}${l.ruler ? `<p>Ruled by ${esc(l.ruler)}</p>` : ""}${people(l.id)}
    ${kids(l.id).length ? `<div class="subplaces">${kids(l.id).map((k) => `<div class="sub"><span class="tag">${label(k.kind)}</span><h3>${esc(k.name)}</h3>${k.summary ? `<p>${esc(k.summary)}</p>` : ""}${k.description ? `<p>${esc(k.description)}</p>` : ""}${people(k.id)}</div>`).join("")}</div>` : ""}</section>`;
  return `<div class="wrap view-in">${pageHead("Places", "Realms, countries and landmarks.")}<div class="places">${roots.map(block).join("") || '<p class="empty">No places yet.</p>'}</div></div>`;
}

function timeline() {
  const eras = [];
  D.events.forEach((e) => {
    const name = e.era || "Timeline";
    let g = eras.find((x) => x.name === name);
    if (!g) eras.push((g = { name, items: [] }));
    g.items.push(e);
  });
  let i = 0;
  const html = eras.map((g) => `<section class="era"><h2>${esc(g.name)}</h2><div class="events">${g.items.map((e) => `<article class="event" style="--i:${i++}">${e.when_label ? `<span class="tag">${esc(e.when_label)}</span>` : ""}<h3>${esc(e.title)}</h3>${e.description ? `<p>${esc(e.description)}</p>` : ""}${e.location_id && D.loc[e.location_id] ? `<div class="tags"><span class="tag">${esc(D.loc[e.location_id].name)}</span></div>` : ""}</article>`).join("")}</div></section>`).join("");
  return `<div class="wrap view-in">${pageHead("Timeline", "In story order.")}${html || '<p class="empty">Nothing here yet.</p>'}</div>`;
}

function chapters() {
  if (!D.chapters.length) return `<div class="wrap view-in">${pageHead("Chapters", "Season by season.")}<p class="empty">Chapters will show up here as they are published.</p></div>`;
  const seasons = [...new Set(D.chapters.map((c) => c.season))];
  let i = 0;
  return `<div class="wrap view-in">${pageHead("Chapters", "Season by season.")}${seasons.map((s) => `<h2 class="season">Season ${s}</h2><div class="chapters">${D.chapters.filter((c) => c.season === s).map((c) => {
    const cast = D.cc.filter((x) => x.chapter_id === c.id).map((x) => D.char[x.character_id]).filter(Boolean);
    const u = safeUrl(c.published_url);
    return `<article class="chapter" style="--i:${i++}"><span class="n">${esc(c.number)}</span><h3>${esc(c.title)}</h3>${c.summary ? `<p>${esc(c.summary)}</p>` : ""}${cast.length ? `<div class="people">${cast.map((p) => open(p.slug, `${dot(p)}<span>${esc(p.name)}</span>`, "person")).join("")}</div>` : ""}${u ? `<a class="btn" href="${u}" target="_blank" rel="noopener">Read ${arrow}</a>` : `<span class="tags"><span class="tag">${label(c.status)}</span></span>`}</article>`;
  }).join("")}</div>`).join("")}</div>`;
}

function lore() {
  const groups = [["rule", "Rules of the world"], ["mystery", "Mysteries"], ["season_plan", "The plan"]];
  let i = 0;
  const html = groups.map(([cat, title]) => {
    const items = publicNotes(cat);
    if (!items.length) return "";
    return `<section class="lore-group"><h2>${title}</h2><div class="lore-list">${items.map((n) => `<article class="note" style="--i:${i++}">${n.status === "resolved" ? '<span class="tag solved">Solved</span>' : ""}<h3>${esc(n.title)}</h3>${n.body ? `<p>${esc(n.body)}</p>` : ""}</article>`).join("")}</div></section>`;
  }).join("");
  return `<div class="wrap view-in">${pageHead("Lore", "How the world works, and what is still unanswered.")}${html || '<p class="empty">Nothing here yet.</p>'}</div>`;
}

const PAGES = { home, characters, gods, crowns, places, timeline, chapters, lore };

/* ---------- character sheet ---------- */
function sheetHtml(c) {
  const rels = new Map();
  D.relationships.forEach((r) => {
    if (r.from_id !== c.id && r.to_id !== c.id) return;
    const other = r.from_id === c.id ? r.to_id : r.from_id;
    if (!rels.has(other)) rels.set(other, { kinds: new Set(), why: [] });
    const e = rels.get(other);
    e.kinds.add(r.kind);
    if (r.description) e.why.push(r.description);
  });
  const block = (title, text) => (text ? `<div class="block"><span class="label">${title}</span><p>${esc(text)}</p></div>` : "");
  const imgs = D.images.filter((i) => i.character_id === c.id && safeUrl(i.url));
  const first = c.first_chapter_id ? D.chap[c.first_chapter_id] : null;
  const facts = [
    c.home_id && D.loc[c.home_id] ? ["From", D.loc[c.home_id].name] : null,
    first ? ["First appears", `Season ${first.season}, chapter ${first.number}`] : null,
  ].filter(Boolean);
  return `<div class="sheet-art" style="${toneStyle(c)}">${photo(c) || `<b>${initial(c)}</b>`}</div>
    <div class="sheet-main">
      <div>${tags(c)}<h2 id="sheet-title">${esc(c.name)}</h2>${c.role || c.alias ? `<p class="role">${esc([c.role, c.alias && `also known as ${c.alias}`].filter(Boolean).join(" · "))}</p>` : ""}</div>
      ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div><span class="label">${k}</span><p>${esc(v)}</p></div>`).join("")}</div>` : ""}
      ${block("Summary", c.summary)}${block("Wants", c.goal)}${block("Flaw", c.flaw)}${block("Personality", c.personality)}${block("Appearance", c.appearance)}${block("Backstory", c.backstory)}${block("Secrets", c.secrets)}
      ${rels.size ? `<div class="block"><span class="label">Relationships</span><div class="rels" style="margin-top:12px">${[...rels].map(([id, e]) => { const o = D.char[id]; return o ? `<button class="rel" type="button" data-open="${esc(o.slug)}">${dot(o)}<span class="name">${esc(o.name)}</span><span class="kinds">${[...e.kinds].map((k) => `<span class="tag">${label(k)}</span>`).join("")}</span>${e.why.length ? `<span class="why">${e.why.map(esc).join(" ")}</span>` : ""}</button>` : ""; }).join("")}</div></div>` : ""}
      ${imgs.length ? `<div class="block"><span class="label">Gallery</span><div class="gallery" style="margin-top:12px">${imgs.map((i) => `<img src="${safeUrl(i.url)}" alt="${esc(i.title || c.name)}" loading="lazy">`).join("")}</div></div>` : ""}
    </div>`;
}

/* ---------- router ---------- */
const sheet = $("#sheet");
const view = $("#view");
const drawer = $("#drawer");
const menuBtn = $("#menu");

function setMenu(openIt) {
  drawer.classList.toggle("open", openIt);
  drawer.toggleAttribute("inert", !openIt);
  menuBtn.setAttribute("aria-expanded", String(openIt));
  $(".menu-label").textContent = openIt ? "Close" : "Menu";
  document.body.classList.toggle("menu-open", openIt);
}

function buildNav() {
  $("#links").innerHTML = SECTIONS.map(([k, n]) => `<a href="#${k}" data-nav="${k}">${n}</a>`).join("");
  $("#drawer-links").innerHTML = SECTIONS.map(([k, n], i) => `<a href="#${k}" data-nav="${k}" style="--i:${i}">${n}<small>${esc(navHint(k))}</small></a>`).join("");
}
function navHint(k) {
  const n = { characters: D.characters.length, gods: D.gods.length, crowns: D.crowns.length, places: D.locations.length, timeline: D.events.length, chapters: D.chapters.length, lore: D.notes.length }[k];
  return n ?? "";
}
function markNav() {
  document.querySelectorAll("[data-nav]").forEach((a) => (a.dataset.nav === cur ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
}

function renderSection() {
  view.innerHTML = PAGES[cur]();
  view.setAttribute("aria-busy", "false");
  document.title = cur === "home" ? "Crown Nemesis" : `${SECTIONS.find(([k]) => k === cur)[1]} · Crown Nemesis`;
  markNav();
}

function route() {
  const [s, slug] = decodeURIComponent(location.hash.slice(1)).split("/");
  const sec = s === "home" || SECTIONS.some(([k]) => k === s) ? s : "home";
  setMenu(false);
  if (sec !== cur) {
    cur = sec;
    renderSection();
    window.scrollTo(0, 0);
  }
  const c = slug && D.slug[slug];
  if (c) {
    $("#sheet-body").innerHTML = sheetHtml(c);
    if (!sheet.open) sheet.showModal();
    $("#sheet-body").scrollTop = 0;
  } else {
    if (slug) location.replace(`#${cur}`);
    if (sheet.open) sheet.close();
  }
}

/* ---------- events ---------- */
document.addEventListener("click", (e) => {
  const o = e.target.closest("[data-open]");
  if (o) { location.hash = `${cur}/${o.dataset.open}`; return; }
  const f = e.target.closest("[data-filter]");
  if (f) { ui.filter = f.dataset.filter; $("#chips").innerHTML = filterChips(); $("#grid").innerHTML = charGrid(); return; }
  if (e.target.closest("#close") || e.target === sheet) { sheet.close(); return; }
  if (e.target.closest("a[href^='#']") && drawer.classList.contains("open")) setMenu(false);
});
document.addEventListener("input", (e) => {
  if (e.target.id === "q") { ui.q = e.target.value; $("#grid").innerHTML = charGrid(); }
});
sheet.addEventListener("close", () => {
  if (location.hash.includes("/")) location.hash = `#${cur}`;
});
menuBtn.addEventListener("click", () => setMenu(!drawer.classList.contains("open")));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) setMenu(false); });
window.addEventListener("hashchange", route);
window.addEventListener("scroll", () => $("#bar").classList.toggle("scrolled", window.scrollY > 8), { passive: true });

load()
  .then(() => { buildNav(); route(); })
  .catch((err) => {
    view.setAttribute("aria-busy", "false");
    view.innerHTML = `<div class="wrap"><p class="empty">The world could not load right now. Refresh to try again. (${esc(err.message)})</p></div>`;
  });
