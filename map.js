// Map of Terrestria: uploaded map images, one per moment of the story ("as of episode N"), with a pin for every country.
// Tap a country to see who lives there at that moment. Places and people can change from episode to episode.
const MP = { vp: null, cur: null, sel: null, placing: null, press: null, size: null, focus: null };

const rankOf = (chId) => (chId ? Number(episodeRank(chId)) || 0 : 0);
const mpVersions = () => D.maps.slice().sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || a.id - b.id);
const mpCur = () => D.maps.find((m) => m.id === MP.cur) || mpVersions()[0];
const mpAsOf = () => rankOf(mpCur()?.from_chapter_id);

function locAt(loc, asOf) {
  const rows = D.lvers.filter((v) => v.location_id === loc.id && rankOf(v.from_chapter_id) <= asOf).sort((a, b) => rankOf(b.from_chapter_id) - rankOf(a.from_chapter_id));
  const v = rows[0];
  return { name: v?.name || loc.name, summary: v?.summary || loc.summary, ruler: v?.ruler || loc.ruler, notes: v?.notes, version: v };
}
function charLoc(c, asOf) {
  const rows = D.cplaces.filter((r) => r.character_id === c.id && rankOf(r.from_chapter_id) <= asOf).sort((a, b) => rankOf(b.from_chapter_id) - rankOf(a.from_chapter_id));
  if (rows[0]) return { id: rows[0].location_id, role: rows[0].role };
  return c.home_id ? { id: c.home_id } : null;
}
function inside(locId) {
  const out = new Set([locId]);
  let grew = true;
  while (grew) { grew = false; for (const l of D.locations) if (l.parent_id && out.has(l.parent_id) && !out.has(l.id)) { out.add(l.id); grew = true; } }
  return out;
}

// From a place chip (e.g. on a timeline event): open the map version that shows it, centred on its pin.
function goToPlace(locId, chapterId) {
  const rank = rankOf(chapterId);
  const withPin = mpVersions().filter((m) => D.pins.some((p) => p.map_id === m.id && p.location_id === locId));
  const v = withPin.filter((m) => rankOf(m.from_chapter_id) <= rank).pop() || withPin[0];
  if (v) MP.cur = v.id;
  MP.focus = locId;
  if (!v) toast("That place isn't pinned on the map yet.", true);
  if (location.hash === "#map") renderSection(); else location.hash = "#map";
}
function mpFocus() {
  const id = MP.focus; MP.focus = null;
  const pin = id && D.pins.find((p) => p.map_id === mpCur()?.id && p.location_id === id);
  if (!pin || !MP.size) return false;
  const r = MP.vp.rect(), phone = innerWidth < 760, k = clamp(Math.max((MP.fitK || MP.vp.k) * 2.2, 0.7), MP.vp.min, 1.4);
  const x = pin.x / 100 * MP.size.w, y = pin.y / 100 * MP.size.h;
  MP.vp.animateTo((phone ? r.width : r.width - 400) / 2 - x * k, r.height * (phone ? 0.26 : 0.5) - y * k, k, 1100);
  mpSelect(id);
  return true;
}

function mapPage() {
  const v = mpCur();
  const tabs = mpVersions().map((m) => `<button type="button" class="mp-tab ${m.id === v?.id ? "on" : ""}" data-mv="${m.id}">${esc(m.name)}${m.from_chapter_id ? `<small>${esc(epLabel(m.from_chapter_id).split(" · ")[0])}</small>` : ""}</button>`).join("");
  const admin = isAdmin ? `<div class="cv-tools cv-ui" id="mp-tools">${v ? cvBtn("pencil", "Edit this map", 'data-mp="edit"') : ""}${cvBtn("photo-plus", "Add a map", 'data-mp="new"')}${v ? `<i class="sep"></i>${cvBtn("zoom-out", "Zoom out", 'data-z="-1"')}${cvBtn("zoom-in", "Zoom in", 'data-z="1"')}${cvBtn("focus-2", "Fit", "data-fit")}` : ""}</div>` : (v ? `<div class="cv-tools cv-ui" id="mp-tools">${cvBtn("zoom-out", "Zoom out", 'data-z="-1"')}${cvBtn("zoom-in", "Zoom in", 'data-z="1"')}${cvBtn("focus-2", "Fit", "data-fit")}</div>` : "");
  const empty = !v ? `<div class="mp-empty"><h2>The map is empty</h2><p>${isAdmin ? "Upload the first map of Terrestria. You can add new versions later as the world changes." : "No map yet."}</p>${isAdmin ? `<button class="btn primary" type="button" data-mp="new">${ic("photo-plus")} Add the first map</button>` : ""}</div>` : "";
  return `<section class="cv mp" id="cv" aria-label="Map of Terrestria">
    <div class="cv-grid" id="cv-grid"></div>
    <div class="cv-world" id="cv-world">${v?.image_url ? `<img class="mp-img" id="mp-img" src="${safeUrl(v.image_url)}" alt="${esc(v.name)}" draggable="false">` : ""}<div id="mp-pins"></div></div>
    ${empty}
    ${v ? `<nav class="mp-tabs cv-ui" id="mp-tabs" aria-label="Map versions">${tabs}</nav>` : ""}
    ${isAdmin && v ? `<div class="mp-tray cv-ui" id="mp-tray"></div>` : ""}
    <aside class="mp-panel cv-ui" id="mp-panel" hidden></aside>
    ${admin}
  </section>`;
}

function mpMount() {
  MP.sel = null; MP.placing = null; MP.press = null; MP.size = null;
  if (!MP.cur || !D.maps.find((m) => m.id === MP.cur)) MP.cur = mpVersions()[0]?.id ?? null;
  const el = $("#cv");
  MP.vp = new Viewport(el, $("#cv-world"), { min: 0.15, max: 4, onChange: mpOnView });
  el.addEventListener("pointerdown", mpDown);
  el.addEventListener("click", mpClick);
  window.addEventListener("pointermove", mpMove);
  window.addEventListener("pointerup", mpUp);
  const img = $("#mp-img");
  if (img) { if (img.complete && img.naturalWidth) mpReady(img); else img.addEventListener("load", () => mpReady(img), { once: true }); }
  mpTray();
}
function mpUnmount() {
  MP.vp?.destroy(); MP.vp = null;
  window.removeEventListener("pointermove", mpMove); window.removeEventListener("pointerup", mpUp);
}
function mpReady(img) {
  MP.size = { w: img.naturalWidth, h: img.naturalHeight };
  img.style.width = `${MP.size.w}px`; img.style.height = `${MP.size.h}px`;
  img.classList.add("in");
  mpPins();
  if (MP.keep) { MP.vp.set(MP.keep.x, MP.keep.y, MP.keep.k); MP.keep = null; } else mpFit(true); // keep pan/zoom when live sync redraws

  if (MP.focus) setTimeout(mpFocus, 250);
}
function mpFit(first) {
  if (!MP.size) return;
  const r = MP.vp.rect(), pad = innerWidth < 760 ? 24 : 110;
  const k = clamp(Math.min((r.width - pad * 2) / MP.size.w, (r.height - pad * 2 - 40) / MP.size.h), MP.vp.min, 1.2);
  MP.fitK = k;
  const x = (r.width - MP.size.w * k) / 2, y = (r.height - MP.size.h * k) / 2 + 24;
  if (first) { MP.vp.set(x, y + 30, k * 0.94); MP.vp.animateTo(x, y, k, 1000); } else MP.vp.animateTo(x, y, k, 800);
}
function mpOnView(vp) {
  const g = $("#cv-grid"); if (!g) return;
  const s = 36 * vp.k;
  g.style.backgroundSize = `${s}px ${s}px`; g.style.backgroundPosition = `${vp.x}px ${vp.y}px`;
  document.querySelectorAll("#mp-pins .pin").forEach((p) => { p.style.transform = `translate(${p.dataset.x}px,${p.dataset.y}px) scale(${1 / vp.k})`; });
}

function mpPins() {
  const box = $("#mp-pins"), v = mpCur(); if (!box || !v || !MP.size) return;
  const asOf = mpAsOf();
  box.innerHTML = D.pins.filter((p) => p.map_id === v.id && D.loc[p.location_id]).map((p, i) => {
    const l = D.loc[p.location_id], name = locAt(l, asOf).name;
    return `<div class="pin evg ${MP.sel === l.id ? "sel" : ""}" data-pin="${p.id}" data-loc="${l.id}" data-x="${p.x / 100 * MP.size.w}" data-y="${p.y / 100 * MP.size.h}" style="--i:${i};transform:translate(${p.x / 100 * MP.size.w}px,${p.y / 100 * MP.size.h}px) scale(${1 / MP.vp.k})"><div class="ev-arm"></div><div class="ev-mk"></div><div class="ev-lab" data-hit>${esc(name)}</div></div>`;
  }).join("");
}
function mpTray() {
  const t = $("#mp-tray"), v = mpCur(); if (!t || !v) return;
  const used = new Set(D.pins.filter((p) => p.map_id === v.id).map((p) => p.location_id));
  const todo = D.locations.filter((l) => l.kind === "country" && !used.has(l.id));
  t.innerHTML = todo.length ? `<span class="tray-t">${ic("map-pin")} Place on the map</span>${todo.map((l) => `<button type="button" class="chip ${MP.placing === l.id ? "on" : ""}" data-place="${l.id}">${esc(l.name)}</button>`).join("")}` : "";
  t.classList.toggle("on", todo.length > 0);
}

function mpDown(e) {
  if (e.target.closest(".cv-ui")) return;
  const vp = MP.vp; if (vp.pinching) return;
  const pin = e.target.closest(".pin");
  if (pin) {
    MP.press = { kind: "pin", id: Number(pin.dataset.pin), loc: Number(pin.dataset.loc), sx: e.clientX, sy: e.clientY, pid: e.pointerId, moved: false, el: pin };
    return;
  }
  if (MP.placing && e.target.closest("#mp-img")) { MP.press = { kind: "place", sx: e.clientX, sy: e.clientY, pid: e.pointerId, moved: false }; vp.beginPan(e); return; }
  vp.beginPan(e);
  MP.press = { kind: "bg", sx: e.clientX, sy: e.clientY, pid: e.pointerId, moved: false };
}
function mpMove(e) {
  const p = MP.press; if (!p || p.pid !== e.pointerId || !MP.vp || MP.vp.pinching) return;
  if (!p.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) p.moved = true;
  if (p.kind === "pin" && p.moved && isAdmin) {
    const w = MP.vp.toWorld(e.clientX, e.clientY);
    p.el.dataset.x = clamp(w.x, 0, MP.size.w); p.el.dataset.y = clamp(w.y, 0, MP.size.h);
    p.el.style.transform = `translate(${p.el.dataset.x}px,${p.el.dataset.y}px) scale(${1 / MP.vp.k})`;
    p.el.classList.add("dragging");
  }
}
async function mpUp(e) {
  const p = MP.press; if (!p || p.pid !== e.pointerId) return;
  MP.press = null;
  if (p.kind === "pin") {
    if (p.moved && isAdmin) {
      const x = Math.round(Number(p.el.dataset.x) / MP.size.w * 1000) / 10, y = Math.round(Number(p.el.dataset.y) / MP.size.h * 1000) / 10;
      const row = D.pins.find((q) => q.id === p.id); Object.assign(row, { x, y });
      p.el.classList.remove("dragging");
      try { await db.update("map_pins", p.id, { x, y }); } catch (err) { toast(err.message, true); }
    } else if (!p.moved) mpSelect(p.loc);
  } else if (p.kind === "place" && !p.moved && MP.placing) {
    const w = MP.vp.toWorld(e.clientX, e.clientY);
    const x = Math.round(clamp(w.x / MP.size.w, 0, 1) * 1000) / 10, y = Math.round(clamp(w.y / MP.size.h, 0, 1) * 1000) / 10;
    const loc = MP.placing; MP.placing = null; $("#cv").classList.remove("placing");
    try { const row = await db.insert("map_pins", { map_id: mpCur().id, location_id: loc, x, y }); D.pins.push(row); mpPins(); mpTray(); mpSelect(loc); } catch (err) { toast(err.message, true); }
  } else if (p.kind === "bg" && !p.moved && MP.sel) mpSelect(null);
}
function mpClick(e) {
  const z = e.target.closest("[data-z]");
  if (z) { const r = MP.vp.rect(), k = clamp(MP.vp.k * (Number(z.dataset.z) > 0 ? 1.3 : 0.77), MP.vp.min, MP.vp.max); MP.vp.stop(); MP.vp.zoomAt(r.left + r.width / 2, r.top + r.height / 2, k / MP.vp.k); return; }
  if (e.target.closest("[data-fit]")) { mpFit(); return; }
  const tab = e.target.closest("[data-mv]");
  if (tab) { MP.cur = Number(tab.dataset.mv); MP.sel = null; renderSection(); return; }
  const pl = e.target.closest("[data-place]");
  if (pl) { MP.placing = MP.placing === Number(pl.dataset.place) ? null : Number(pl.dataset.place); $("#cv").classList.toggle("placing", !!MP.placing); mpTray(); if (MP.placing) toast("Tap the map where it goes"); return; }
  const a = e.target.closest("[data-mp]");
  if (a) mpAction(a.dataset.mp, a);
}
function mpAction(act, el) {
  const v = mpCur();
  if (act === "new") openEditor("map_versions", null, { sort_order: (D.maps.reduce((m, x) => Math.max(m, Number(x.sort_order)), 0) || 0) + 10 });
  else if (act === "edit" && v) openEditor("map_versions", v);
  else if (act === "close") mpSelect(null);
  else if (act === "unpin") mpUnpin();
  else if (act === "ledit") openEditor("locations", D.loc[MP.sel]);
  else if (act === "lver") openEditor("location_versions", null, { location_id: MP.sel, from_chapter_id: mpCur()?.from_chapter_id ?? null });
  else if (act === "cplace") openEditor("character_places", null, { location_id: MP.sel, from_chapter_id: mpCur()?.from_chapter_id ?? null });
  else if (act === "lverEdit") openEditor("location_versions", D.lvers.find((x) => String(x.id) === el.dataset.id));
}
async function mpUnpin() {
  const v = mpCur(), pin = D.pins.find((p) => p.map_id === v.id && p.location_id === MP.sel);
  if (!pin) return;
  if (!(await askConfirm({ title: `Remove ${D.loc[MP.sel]?.name || "this place"} from this map?`, text: "The place itself stays; only its pin on this map goes.", ok: "Remove" }))) return;
  try { await db.remove("map_pins", pin.id); D.pins = D.pins.filter((p) => p.id !== pin.id); MP.sel = null; mpPins(); mpTray(); mpSelect(null); toast("Removed from this map"); } catch (err) { toast(err.message, true); }
}
function mpSelect(locId) {
  MP.sel = locId;
  document.querySelectorAll("#mp-pins .pin").forEach((p) => p.classList.toggle("sel", Number(p.dataset.loc) === locId));
  const panel = $("#mp-panel");
  if (!locId) { panel.classList.remove("on"); setTimeout(() => { if (!MP.sel) panel.hidden = true; }, 450); return; }
  const l = D.loc[locId], asOf = mpAsOf(), info = locAt(l, asOf);
  const ids = inside(locId);
  const folks = D.characters.map((c) => ({ c, at: charLoc(c, asOf) })).filter((x) => x.at && ids.has(x.at.id));
  const subs = D.locations.filter((x) => x.parent_id === locId);
  const vers = D.lvers.filter((x) => x.location_id === locId).sort((a, b) => rankOf(a.from_chapter_id) - rankOf(b.from_chapter_id));
  panel.innerHTML = `<button class="cv-btn close" type="button" data-mp="close" aria-label="Close">${ic("x")}</button>
    <span class="tag">${label(l.kind)}</span><h2>${esc(info.name)}</h2>
    ${info.summary ? `<p>${esc(info.summary)}</p>` : ""}${info.ruler ? `<p class="mp-ruler"><span class="label">Ruled by</span>${esc(info.ruler)}</p>` : ""}${info.notes ? `<p>${esc(info.notes)}</p>` : ""}
    ${subs.length ? `<span class="label">Places inside</span><div class="tags">${subs.map((s) => `<span class="tag">${esc(s.name)}</span>`).join("")}</div>` : ""}
    <span class="label">${folks.length ? "People here" : "No one is known to live here yet"}</span>
    <div class="mp-folks">${folks.map(({ c, at }) => open(c.slug, `${dot(c)}<span class="n">${esc(c.name)}</span><span class="r">${esc(at.role || c.role || c.class || "")}</span>`, "mp-folk")).join("")}</div>
    ${vers.length ? `<span class="label">How it changes</span><div class="mp-vers">${vers.map((v) => `<div class="mp-ver"><span class="tag">${v.from_chapter_id ? esc(epLabel(v.from_chapter_id).split(" · ")[0]) : "Start"}</span><p>${esc([v.name, v.summary, v.ruler && `Ruled by ${v.ruler}`].filter(Boolean).join(" · "))}</p>${isAdmin ? `<button class="cv-btn" type="button" data-mp="lverEdit" data-id="${v.id}" aria-label="Edit">${ic("pencil")}</button>` : ""}</div>`).join("")}</div>` : ""}
    ${isAdmin ? `<div class="sb-act"><button class="cv-btn wide" type="button" data-mp="ledit">${ic("pencil")} Edit</button><button class="cv-btn wide" type="button" data-mp="lver">${ic("history")} Change from this episode</button><button class="cv-btn wide" type="button" data-mp="cplace">${ic("user-plus")} Add a person</button><button class="cv-btn wide danger" type="button" data-mp="unpin">${ic("map-pin-off")} Take off map</button></div>` : ""}`;
  panel.hidden = false;
  panel.scrollTop = 0;
  requestAnimationFrame(() => panel.classList.add("on"));
}

window.PAGE_HOOKS = window.PAGE_HOOKS || {};
window.PAGE_HOOKS.map = { page: mapPage, mount: mpMount, unmount: mpUnmount, canvas: true, refresh: () => false };
