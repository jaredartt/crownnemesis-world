// Crown Nemesis World Bible: read-only client. The key below is Supabase's *publishable* key;
// it is meant to be public. Row Level Security allows SELECT only, so visitors cannot change anything.
const SUPABASE_URL = "https://nzqkcnatjucamtpkrjml.supabase.co";
const SUPABASE_KEY = "sb_publishable_55qpezHAtmhYlrlJLA45wQ__adoQnsP";

const TABS = [
  ["characters", "Characters"],
  ["gods", "Gods & Crowns"],
  ["places", "Places"],
  ["timeline", "Timeline"],
  ["chapters", "Chapters"],
  ["notes", "Mysteries & Notes"],
];

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Accepts full http(s) links, or repo-relative image paths like "img/characters/nemesis.webp"
// (relative paths keep working if the site later moves to another domain).
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") || /^img\/[a-z0-9_\-\/.]+$/i.test(u || "") ? esc(u) : "");
const label = (s) => esc(String(s || "").replace(/_/g, " "));

async function get(table, query = "select=*") {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: { apikey: SUPABASE_KEY }, // publishable keys go in apikey only
  });
  if (!r.ok) throw new Error(`${table}: ${r.status}`);
  return r.json();
}

const D = {};
let filter = "all";

async function load() {
  const [characters, locations, gods, crowns, relationships, chapters, events, notes, images, cc] = await Promise.all([
    get("characters", "select=*&order=sort_order,name"),
    get("locations", "select=*&order=name"),
    get("gods", "select=*&order=name"),
    get("crowns", "select=*&order=name"),
    get("relationships", "select=*"),
    get("chapters", "select=*&order=season,number"),
    get("timeline_events", "select=*&order=sort_order"),
    get("notes", "select=*&order=created_at"),
    get("images", "select=*&order=sort_order"),
    get("chapter_characters", "select=*"),
  ]);
  Object.assign(D, { characters, locations, gods, crowns, relationships, chapters, events, notes, images, cc });
  D.char = Object.fromEntries(characters.map((c) => [c.id, c]));
  D.loc = Object.fromEntries(locations.map((l) => [l.id, l]));
  D.chap = Object.fromEntries(chapters.map((c) => [c.id, c]));
  D.god = Object.fromEntries(gods.map((g) => [g.id, g]));
}

function portrait(c) {
  const u = safeUrl(c.portrait_url);
  return `<div class="portrait">${u ? `<img src="${u}" alt="${esc(c.name)}" loading="lazy">` : esc(c.name.replace(/^(Lord|King|Queen)\s+/, "")[0])}</div>`;
}
function badge(c) {
  const out = [];
  if (c.kind) out.push(`<span class="badge ${c.kind === "god" ? "god" : ""}">${label(c.kind)}</span>`);
  if (c.status && c.status !== "alive") out.push(`<span class="badge ${esc(c.status)}">${label(c.status)}</span>`);
  return out.join(" ");
}

const views = {
  characters() {
    const kinds = ["all", ...new Set(D.characters.map((c) => c.kind))];
    const list = D.characters.filter((c) => filter === "all" || c.kind === filter);
    return `<h2>Characters</h2><p class="sub">${D.characters.length} entries. Tap one for backstory and relationships.</p>
      <div class="filters">${kinds.map((k) => `<button class="chip ${k === filter ? "on" : ""}" data-filter="${esc(k)}">${label(k)}</button>`).join("")}</div>
      <div class="grid">${list.map((c) => `<button class="card" data-char="${c.id}">${portrait(c)}<div class="meta"><h3>${esc(c.name)}</h3><div class="role">${esc(c.role || "")}</div>${badge(c)}</div></button>`).join("")}</div>`;
  },
  gods() {
    const gods = D.gods.map((g) => {
      const c = D.char[g.character_id];
      return `<div class="item"><h3>${c ? `<button class="link" data-char="${c.id}">${esc(g.name)}</button>` : esc(g.name)}</h3>
        <div class="k">God of ${esc(g.domain || "?")}${c && c.status !== "alive" ? ` · ${esc(c.status)}` : ""}</div>
        ${c?.summary ? `<p>${esc(c.summary)}</p>` : ""}${g.notes ? `<p>${esc(g.notes)}</p>` : ""}</div>`;
    });
    const crowns = D.crowns.map((c) => `<div class="item"><h3>♛ ${esc(c.name)}</h3>
      <div class="k">${c.country_id ? esc(D.loc[c.country_id]?.name) : "Country: TBD"} · Holder: ${c.holder_id ? esc(D.char[c.holder_id]?.name) : "TBD"} · ${esc(c.status)}</div>
      ${c.power ? `<p><b>Power:</b> ${esc(c.power)}</p>` : ""}${c.cost_or_counter ? `<p><b>Cost / counter:</b> ${esc(c.cost_or_counter)}</p>` : ""}${c.notes ? `<p>${esc(c.notes)}</p>` : ""}</div>`);
    return `<h2>Gods</h2><p class="sub">They live in Elevatia and watch Terrestia.</p><div class="list">${gods.join("") || '<p class="empty">No gods yet.</p>'}</div>
      <h2 style="margin-top:32px">Crowns</h2><div class="list">${crowns.join("") || '<p class="empty">No crowns yet.</p>'}</div>`;
  },
  places() {
    const node = (l) => {
      const kids = D.locations.filter((x) => x.parent_id === l.id);
      return `<li><div class="item"><h3>${esc(l.name)} <span class="badge">${label(l.kind)}</span></h3>${l.summary ? `<p>${esc(l.summary)}</p>` : ""}${l.description ? `<p>${esc(l.description)}</p>` : ""}${l.ruler ? `<div class="k">Ruler: ${esc(l.ruler)}</div>` : ""}</div>${kids.length ? `<ul>${kids.map(node).join("")}</ul>` : ""}</li>`;
    };
    const roots = D.locations.filter((l) => !l.parent_id || !D.loc[l.parent_id]);
    return `<h2>Places</h2><p class="sub">Realms, countries and landmarks.</p><div class="tree"><ul style="border:0;padding:0">${roots.map(node).join("")}</ul></div>`;
  },
  timeline() {
    const who = {};
    return `<h2>Timeline</h2><p class="sub">In story order. Some dates are still undecided.</p>
      <div class="timeline">${D.events.map((e) => `<div class="ev"><div class="when">${esc(e.era || "")}${e.when_label ? " · " + esc(e.when_label) : ""}</div><h3>${esc(e.title)}</h3>${e.description ? `<p>${esc(e.description)}</p>` : ""}${e.location_id ? `<div class="k">📍 ${esc(D.loc[e.location_id]?.name)}</div>` : ""}</div>`).join("") || '<p class="empty">Empty.</p>'}</div>`;
  },
  chapters() {
    if (!D.chapters.length) return `<h2>Chapters</h2><p class="empty">No chapters planned yet. Season 1 will be about 10 to 15 episodes set in Okara.</p>`;
    return `<h2>Chapters</h2><p class="sub">Season by season.</p><div class="list">${D.chapters.map((c) => {
      const cast = D.cc.filter((x) => x.chapter_id === c.id).map((x) => D.char[x.character_id]?.name).filter(Boolean);
      const u = safeUrl(c.published_url);
      return `<div class="item"><h3>S${c.season} · Ch ${c.number}: ${esc(c.title)} <span class="badge">${label(c.status)}</span></h3>
        ${c.summary ? `<p>${esc(c.summary)}</p>` : ""}${cast.length ? `<div class="k">Appears: ${esc(cast.join(", "))}</div>` : ""}${u ? `<p><a href="${u}" target="_blank" rel="noopener">Read it</a></p>` : ""}</div>`;
    }).join("")}</div>`;
  },
  notes() {
    const order = ["mystery", "rule", "decision", "todo", "idea", "season_plan"];
    const heading = { mystery: "Open mysteries", rule: "Rules of the world", decision: "Decisions", todo: "To fix", idea: "Ideas", season_plan: "Season plan" };
    const shown = D.notes.filter((n) => n.category !== "meta");
    return `<h2>Mysteries & Notes</h2><p class="sub">Open questions, rules of the world, and decisions taken.</p>` +
      order.map((cat) => {
        const items = shown.filter((n) => n.category === cat);
        if (!items.length) return "";
        return `<h3 style="margin:22px 0 8px;color:var(--gold);">${esc(heading[cat])}</h3><div class="list">${items.map((n) => `<div class="item"><h3>${esc(n.title)} <span class="badge ${esc(n.status)}">${esc(n.status)}</span></h3>${n.body ? `<p>${esc(n.body)}</p>` : ""}</div>`).join("")}</div>`;
      }).join("");
  },
};

function openChar(id) {
  const c = D.char[id];
  if (!c) return;
  const rels = D.relationships.filter((r) => r.from_id === id || r.to_id === id).map((r) => {
    const otherId = r.from_id === id ? r.to_id : r.from_id;
    const o = D.char[otherId];
    const dir = r.from_id === id ? "→" : "←";
    return `<span class="rel">${dir} <b>${esc(r.kind)}</b> <button class="link" data-char="${otherId}">${esc(o?.name)}</button>${r.description ? ` <span class="k">${esc(r.description)}</span>` : ""}</span>`;
  });
  const imgs = D.images.filter((i) => i.character_id === id && safeUrl(i.url));
  const field = (t, v) => (v ? `<div class="sec"><h4>${t}</h4><p>${esc(v)}</p></div>` : "");
  $("#modal-body").innerHTML = `<div class="hero">${portrait(c)}<div><h2>${esc(c.name)}</h2>${c.alias ? `<div class="k">aka ${esc(c.alias)}</div>` : ""}<div class="role">${esc(c.role || "")}</div>${badge(c)}
      ${c.first_chapter_id ? `<div class="k" style="margin-top:6px">First appearance: S${D.chap[c.first_chapter_id]?.season} Ch ${D.chap[c.first_chapter_id]?.number}</div>` : ""}
      ${c.home_id ? `<div class="k">From: ${esc(D.loc[c.home_id]?.name)}</div>` : ""}</div></div>
    ${field("Summary", c.summary)}${field("Wants", c.goal)}${field("Flaw", c.flaw)}${field("Personality", c.personality)}${field("Appearance", c.appearance)}${field("Backstory", c.backstory)}${field("Secrets", c.secrets)}
    ${rels.length ? `<div class="sec"><h4>Relationships</h4>${rels.join("")}</div>` : ""}
    ${imgs.length ? `<div class="sec"><h4>Gallery</h4><div class="gallery">${imgs.map((i) => `<img src="${safeUrl(i.url)}" alt="${esc(i.title || c.name)}" loading="lazy">`).join("")}</div></div>` : ""}`;
  const m = $("#modal");
  if (!m.open) m.showModal();
  $("#modal-body").scrollTop = 0;
}

function current() {
  const h = location.hash.slice(1);
  return TABS.some(([k]) => k === h) ? h : "characters";
}
function render() {
  const t = current();
  $("#tabs").innerHTML = TABS.map(([k, n]) => `<a href="#${k}" class="${k === t ? "on" : ""}">${n}</a>`).join("");
  $("#view").innerHTML = views[t]();
}

document.addEventListener("click", (e) => {
  const ch = e.target.closest("[data-char]");
  if (ch) return openChar(Number(ch.dataset.char));
  const f = e.target.closest("[data-filter]");
  if (f) { filter = f.dataset.filter; render(); }
  if (e.target.closest("#close") || e.target === $("#modal")) $("#modal").close();
});
window.addEventListener("hashchange", render);

load().then(render).catch((err) => {
  $("#view").innerHTML = `<p class="empty">Could not load the world right now. (${esc(err.message)})</p>`;
});
