// Timeline: an infinite canvas of events. Events hang off a line, can be dragged anywhere (neighbours slide out of the way),
// grouped into episodes (black frames), collapsed, resized and recoloured. Built from Jared's Figma frame "this one".
// Desktop: the line runs left to right. Phone: it runs top to bottom.
const TL = { vp: null, orient: "h", sel: new Set(), tool: "select", press: null, drag: null, hdr: null, marq: null, L: null, meas: new Map(), nodes: new Map(), frames: new Map(), booted: false, hold: 0, xt: {} };
TL.collapsed = new Set(JSON.parse(localStorage.getItem("cn_collapsed") || "[]"));
const COLORS = { blue: "Calm", red: "Tension", yellow: "Uncertainty" };

const tlV = () => TL.orient === "v";
const TL_GAP = 20;      // empty space between the end of a stem and its diamond (about one diamond)
const TL_COL = 56;      // phone: distance from the line to the labels
const TL_MIN = 60;      // desktop: closest a label may sit to the line (beak + gap + diamond)
// stem length for a label whose near edge is `d` from the line: it stops TL_GAP short of the diamond
const tlArm = (d) => Math.max(0, Math.round(d - (tlV() ? 8 : 12) - TL_GAP));
const TL_BANDGAP = 20; // phone: clear space between the episode band and the diamonds on the line
const TL_BAND = 46;     // phone: width of the episode band on the left of the line
const tlBlockC = (a) => (tlV() ? { x: 22 + 75, y: a } : tlXY(a, 0)); // where a collapsed episode sits
const tlXY = (a, c) => (tlV() ? { x: -c, y: a } : { x: a, y: -c });
const tlAC = (x, y) => (tlV() ? { a: y, c: -x } : { a: x, c: -y });
const tlOrdered = () => D.events.slice().sort((p, q) => Number(p.sort_order) - Number(q.sort_order) || p.id - q.id);

// Episode number = position of its first event on the line (so juggling events renumbers episodes by itself).
function episodeRanks() {
  const r = new Map(); let n = 0;
  for (const e of tlOrdered()) if (e.chapter_id && D.chap[e.chapter_id] && !r.has(e.chapter_id)) r.set(e.chapter_id, ++n);
  // episodes whose events were taken off the timeline keep existing in Episodes: they simply count after the ones on the line
  for (const c of D.chapters.filter((c) => !r.has(c.id)).sort((p, q) => p.number - q.number || p.id - q.id)) r.set(c.id, ++n);
  return r;
}
const episodeRank = (id) => episodeRanks().get(id) ?? D.chap[id]?.number ?? "?";
const epLabel = (id) => {
  const c = D.chap[id], n = episodeRank(id);
  const custom = c && !/^Episode \d+$/i.test(c.title || "") ? ` · ${c.title}` : "";
  return `Ep. ${n}${custom}`;
};

/* ---------- page ---------- */
function timelinePage() {
  return `<section class="cv" id="cv" aria-label="Timeline">
    <div class="cv-grid" id="cv-grid"></div><div class="cv-rail" id="cv-rail"></div>
    <div class="cv-world" id="cv-world"></div>
    <div class="cv-marq" id="cv-marq" hidden></div>
    <div class="cv-empty" id="cv-empty" hidden>${isAdmin ? "Right-click (or press and hold) to create your first event." : "No events yet."}</div>
    <div class="cv-menu cv-ui" id="cv-menu" hidden></div>
    <div class="cv-sel cv-ui" id="cv-sel" hidden></div>
    <div class="cv-tools cv-ui" id="cv-tools">${cvBtn("zoom-out", "Zoom out", 'data-z="-1"')}${cvBtn("zoom-in", "Zoom in", 'data-z="1"')}${cvBtn("focus-2", "Show everything", "data-fit")}${isAdmin ? `<i class="sep"></i>${cvBtn("plus", "New event", "data-add")}` : ""}</div>
  </section>`;
}

function tlMount() {
  TL.orient = innerWidth < 760 ? "v" : "h";
  TL.sel.clear(); TL.nodes.clear(); TL.frames.clear(); TL.meas.clear(); TL.drag = TL.press = TL.hdr = TL.marq = null; TL.booted = false;
  tlhLoad(); tlhButtons();
  const el = $("#cv");
  el.classList.toggle("v", tlV());
  TL.vp = new Viewport(el, $("#cv-world"), { min: 0.3, max: 2.2, bounds: () => TL.bounds, onChange: tlOnView, onPinch: () => { TL.press = TL.hdr = TL.marq = null; if (TL.drag) { TL.drag = null; tlRender(); } } });
  el.addEventListener("pointerdown", tlDown);
  el.addEventListener("contextmenu", tlContext);
  el.addEventListener("dblclick", tlDbl);
  el.addEventListener("click", tlClick);
  window.addEventListener("pointermove", tlMove);
  window.addEventListener("pointerup", tlUp);
  window.addEventListener("pointercancel", tlUp);
  window.addEventListener("keydown", tlKey);
  window.addEventListener("resize", tlResize);
  // browser zoom, late fonts or a text edit change a label's real size: measure again and re-lay out, or neighbours end up overlapping
  TL.ro = new ResizeObserver(() => { cancelAnimationFrame(TL.roRaf); TL.roRaf = requestAnimationFrame(() => { let dirty = false; for (const [id, n] of TL.nodes) { const m = TL.meas.get(id); if (m && (m.w !== n.lab.offsetWidth || m.h !== n.lab.offsetHeight)) { m.w = n.lab.offsetWidth; m.h = n.lab.offsetHeight; dirty = true; } } if (dirty && $("#cv")) tlRender(); }); });
  (document.fonts?.ready || Promise.resolve()).then(() => {
    if (!$("#cv")) return;
    tlRender(true);
    tlInitialView();
    TL.booted = true;
  });
}
function tlUnmount() {
  const tt = $("#top-tools"); if (tt) tt.innerHTML = "";
  TL.vp?.destroy(); TL.vp = null; TL.ro?.disconnect(); TL.ro = null; cancelAnimationFrame(TL.roRaf);
  window.removeEventListener("pointermove", tlMove); window.removeEventListener("pointerup", tlUp); window.removeEventListener("pointercancel", tlUp);
  window.removeEventListener("keydown", tlKey); window.removeEventListener("resize", tlResize);
}
function tlResize() {
  const o = innerWidth < 760 ? "v" : "h";
  if (o !== TL.orient) { tlUnmount(); renderSection(); return; }
  // zoom or window resize: text can reflow, so measure every label again
  cancelAnimationFrame(TL.rzRaf);
  TL.rzRaf = requestAnimationFrame(() => { if (!$("#cv")) return; TL.meas.clear(); tlRender(); });
}
function tlOnView(vp) {
  const g = $("#cv-grid"), r = $("#cv-rail");
  if (!g) return;
  const s = 36 * vp.k;
  g.style.backgroundSize = `${s}px ${s}px`; g.style.backgroundPosition = `${vp.x}px ${vp.y}px`;
  if (tlV()) r.style.transform = `translateX(${vp.x - 2 * vp.k}px) scaleX(${vp.k})`;
  else r.style.transform = `translateY(${vp.y - 2 * vp.k}px) scaleY(${vp.k})`;
}
function tlInitialView() {
  const L = TL.L, vp = TL.vp, r = vp.rect();
  const first = L && L.items.length ? L.items[0].a - L.items[0].len / 2 - (L.frames[0]?.pad || 0) : 0;
  const k = tlV() ? 1.05 : 1, lx = 12 + (TL_BAND + TL_BANDGAP) * k;
  if (tlV()) vp.set(lx, 120 - first * k + 40, k);
  else vp.set(-40 - first, r.height * 0.58, k);
  if (tlV()) vp.animateTo(lx, 110 - first * k, k, 900);
  else vp.animateTo(110 - first, r.height * 0.56, k, 900);
}
function tlFit() {
  const L = TL.L, vp = TL.vp; if (!L || !L.items.length) return;
  const r = vp.rect(), a0 = L.extent[0] - 120, a1 = L.extent[1] + 120;
  if (tlV()) { const k = clamp(r.height / (a1 - a0), vp.min, 1); vp.animateTo(12 + (TL_BAND + TL_BANDGAP) * k, -a0 * k + 20, k, 900); }
  else { const k = clamp(r.width / (a1 - a0), vp.min, 1); vp.animateTo(-a0 * k, r.height * 0.56, k, 900); }
}

/* ---------- model + layout ---------- */
function tlItems(over) {
  let list = tlOrdered();
  if (over) {
    const ids = over.ids || [over.id];
    const moved = ids.map((id) => list.find((e) => e.id === id)).filter(Boolean);
    list = list.filter((e) => !ids.includes(e.id));
    list.splice(over.idx, 0, ...moved.map((ev) => ({ ...ev, chapter_id: over.group, lift: over.lifts ? over.lifts[ev.id] : over.side * over.abs })));
  }
  const items = [];
  const V = tlV();
  for (const ev of list) {
    const g = ev.chapter_id && D.chap[ev.chapter_id] ? ev.chapter_id : null;
    const m = TL.meas.get(ev.id) || { w: 160, h: 48 };
    const lift = Number(ev.lift) || 110;
    let side = lift < 0 ? -1 : 1;
    let abs = Math.max(TL_MIN, Math.abs(lift));
    if (V) { side = -1; abs = TL_COL; } // phone: the line is on the left and every event hangs on its right
    const len = V ? m.h : m.w, thick = V ? 156 : 57;
    if (g && TL.collapsed.has(g)) {
      const last = items[items.length - 1];
      if (last && last.kind === "blk" && last.group === g) { last.evs.push(ev); continue; }
      items.push({ kind: "blk", group: g, evs: [ev], len: V ? 150 : 168, thick: V ? 44 : 57, padB: 0, padA: 0, bands: [{ s: 1, c0: 0, c1: (V ? 44 : 57) / 2 }, { s: -1, c0: 0, c1: (V ? 44 : 57) / 2 }] });
      continue;
    }
    items.push({ kind: "ev", ev, group: g, len, thick, side, abs, padB: g ? (V ? 22 : 56) : 0, padA: g ? (V ? 22 : 56) : 0, bands: [{ s: side, c0: abs, c1: abs + thick }] });
  }
  return items;
}

const bandsHit = (p, q, g) => p.bands.some((x) => q.bands.some((y) => x.s === y.s && x.c0 < y.c1 + g && y.c0 < x.c1 + g));
function tlLayout(items) {
  const V = tlV(), GAP = V ? 16 : 22, MIN = V ? 38 : 44, HDR = 57;
  const done = [];
  for (const it of items) {
    let a = done.length ? done[done.length - 1].a + MIN : 0;
    for (const p of done) {
      let need = (p.len + it.len) / 2;
      if (p.group !== it.group) need += GAP + p.padA + it.padB;
      else if (p.kind === "blk" || it.kind === "blk" || bandsHit(p, it, GAP)) need += GAP; // events at a similar height keep a gap; one clearly above another may stack
      else need = MIN;
      a = Math.max(a, p.a + need);
    }
    it.a = a; done.push(it);
  }
  // frames: runs of items that belong to the same expanded episode
  const frames = []; let run = null;
  for (const it of done) {
    if (it.kind === "blk") { frames.push({ ep: it.group, collapsed: true, a: it.a, items: [it] }); run = null; continue; }
    if (it.group) {
      if (run && run.ep === it.group) run.items.push(it);
      else { run = { ep: it.group, collapsed: false, items: [it] }; frames.push(run); }
    } else run = null;
  }
  // one element per episode (its first run): folding and unfolding morphs the same frame instead of swapping two
  const seen = {};
  for (const f of frames) { const n = seen[f.ep] || 0; seen[f.ep] = n + 1; f.key = `e${f.ep}:${n}`; }
  for (const f of frames) {
    if (f.collapsed) continue;
    f.aMin = Math.min(...f.items.map((i) => i.a - i.len / 2 - i.padB));
    f.aMax = Math.max(...f.items.map((i) => i.a + i.len / 2 + i.padA));
    f.pad = f.items[0].padB;
    const need = Math.max(0, ...f.items.filter((i) => i.side > 0).map((i) => i.abs + i.thick)) + (V ? 28 : HDR + 28);
    const stored = Number(D.chap[f.ep]?.frame_h) || 0;
    f.need = V ? TL_BAND : Math.max(need, HDR + 150);
    f.H = V ? TL_BAND : Math.max(stored, f.need);
    const below = Math.max(0, ...f.items.filter((i) => i.side < 0).map((i) => i.abs + i.thick));
    f.B = below ? below + 28 : 0; // the frame also reaches under the line when some of its events sit there
  }
  const pos = new Map();
  for (const it of done) {
    if (it.kind === "blk") for (const e of it.evs) pos.set(e.id, { ...it, hidden: true, ev: e });
    else pos.set(it.ev.id, it);
  }
  const extent = done.length ? [Math.min(...done.map((i) => i.a - i.len / 2)), Math.max(...done.map((i) => i.a + i.len / 2))] : [0, 0];
  return { items: done, frames, pos, extent };
}

// The canvas only reaches a little past what exists: about one screen beyond the first/last event and the highest/lowest label.
// Add or move events outward and it grows with them.
function tlBounds(L) {
  const V = tlV(), r = TL.vp?.rect(); if (!r) return;
  let a0 = 0, a1 = 0, up = 120, dn = 120;
  if (L.items.length) { a0 = L.extent[0]; a1 = L.extent[1]; }
  for (const it of L.items) {
    if (it.kind === "blk") continue;
    if (it.side > 0) up = Math.max(up, it.abs + it.thick); else dn = Math.max(dn, it.abs + it.thick);
  }
  for (const f of L.frames) if (!f.collapsed) { up = Math.max(up, f.H); dn = Math.max(dn, f.B || 0); }
  const ma = (V ? r.height : r.width) * 0.6 + 100, mc = (V ? r.width : r.height) * 0.7 + 60;
  const mUp = V ? 20 : mc, mDn = V ? r.width * 0.25 : mc;
  const p = tlXY(a0 - ma, up + mUp), q = tlXY(a1 + ma, -(dn + mDn));
  TL.bounds = { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) };
}

/* ---------- DOM ---------- */
function tlSync(world) {
  const ids = new Set(D.events.map((e) => e.id));
  for (const [id, n] of TL.nodes) if (!ids.has(id)) { n.g.remove(); TL.nodes.delete(id); TL.meas.delete(id); TL.sel.delete(id); }
  for (const ev of D.events) {
    let n = TL.nodes.get(ev.id);
    if (!n) {
      const g = document.createElement("div");
      g.className = "evg fresh";
      g.innerHTML = `<div class="ev-arm"></div><div class="ev-mk" data-hit data-ev="${ev.id}"></div><div class="ev-lab" data-hit data-ev="${ev.id}"></div>`;
      world.appendChild(g);
      n = { g, arm: g.children[0], mk: g.children[1], lab: g.children[2], title: null };
      TL.nodes.set(ev.id, n); TL.ro?.observe(n.lab);
      requestAnimationFrame(() => requestAnimationFrame(() => g.classList.remove("fresh")));
    }
    n.g.dataset.c = ev.color || "blue";
    const sig = `${ev.title}|${ev.icon || ""}`;
    if (n.title !== sig) {
      const icon = ev.icon && /^[a-z0-9-]+$/.test(ev.icon) ? ic(ev.icon, "outline", "ev-ic") : "";
      n.lab.innerHTML = `${icon}<span class="ev-t">${esc(ev.title)}</span>`; n.title = sig; TL.meas.delete(ev.id); n.lab.title = ev.title;
    }
    const key = sig + "|" + TL.orient;
    const m = TL.meas.get(ev.id);
    if (!m || m.key !== key) TL.meas.set(ev.id, { key, w: n.lab.offsetWidth, h: n.lab.offsetHeight });
  }
}

function tlRender() {
  const world = $("#cv-world"); if (!world) return;
  tlSync(world);
  const L = tlLayout(tlItems(TL.drag?.over));
  TL.L = L;
  const V = tlV();
  const held = TL.drag ? new Set(TL.drag.ids) : null;
  const seq = new Map(), cnt = new Map(); // position inside its episode: staggers the fold / unfold
  for (const ev of tlOrdered()) if (ev.chapter_id) { const i = cnt.get(ev.chapter_id) || 0; seq.set(ev.id, Math.min(i, 7)); cnt.set(ev.chapter_id, i + 1); }
  for (const [id, n] of TL.nodes) {
    const p = L.pos.get(id);
    if (!p) continue;
    n.g.style.setProperty("--i", seq.get(id) || 0);
    const m = TL.meas.get(id) || { w: 160, h: 48 };
    const lw = V ? 156 : m.w, lh = V ? m.h : 57;
    n.g.classList.toggle("hid", !!p.hidden);
    if (p.hidden && n.g.classList.contains("fresh")) n.g.classList.add("nop"); // born folded away: never play the entrance animation
    n.g.classList.toggle("sel", TL.sel.has(id));
    n.g.classList.toggle("dragging", !!held?.has(id));
    if (p.hidden) {
      // folded away: the label sits inside its episode block, its stem has no length and its diamond rests on the line.
      // The stem keeps the rotation it will have when unfolded, so it grows out of the block instead of spinning in.
      const c = tlBlockC(p.a), l0 = tlXY(p.a, 0), hs = V ? -1 : (Number(p.ev.lift) < 0 ? -1 : 1);
      const hrot = V ? (hs > 0 ? -90 : 90) : (hs > 0 ? 0 : 180);
      n.lab.style.transform = `translate(${c.x - lw / 2}px,${c.y - lh / 2}px) scale(.4)`;
      n.arm.style.transform = `translate(${Math.round(c.x - 20)}px,${Math.round(c.y)}px) rotate(${hrot}deg)`; n.arm.style.height = "0px";
      n.mk.style.transform = `translate(${l0.x - 8}px,${l0.y - 12}px) scale(.4)`;
      continue;
    }
    const side = p.side, abs = p.abs;
    if (!held?.has(id)) {
      const mid = tlXY(p.a, side * (abs + p.thick / 2));
      n.lab.style.transform = `translate(${Math.round(mid.x - lw / 2)}px,${Math.round(mid.y - lh / 2)}px)`;
    }
    const edge = tlXY(p.a, side * abs);
    const rot = V ? (side > 0 ? -90 : 90) : (side > 0 ? 0 : 180);
    n.arm.style.transform = `translate(${Math.round(edge.x - 20)}px,${Math.round(edge.y)}px) rotate(${rot}deg)`; n.arm.style.height = `${tlArm(abs)}px`;
    const mk = tlXY(p.a, 0);
    n.mk.style.transform = `translate(${Math.round(mk.x - 8)}px,${Math.round(mk.y - 12)}px)`;
  }
  tlFrames(L);
  tlBounds(L);
  const empty = $("#cv-empty"); if (empty) empty.hidden = D.events.length > 0;
  tlSelUI();
}

function tlFrames(L) {
  const world = $("#cv-world"), V = tlV();
  const keep = new Set();
  for (const f of L.frames) {
    keep.add(f.key);
    let n = TL.frames.get(f.key);
    if (!n) {
      const el = document.createElement("div");
      el.className = "fr fresh";
      el.innerHTML = `<div class="fr-b"></div><div class="fr-u"></div><div class="fr-h" data-hit data-fr="${f.ep}"><button class="fr-tog" type="button" data-tog="${f.ep}" aria-label="Collapse or expand"></button><span class="fr-tv"></span><span class="fr-t"></span></div>`;
      el.querySelector(".fr-tog").innerHTML = ic("chevron-down");
      world.insertBefore(el, world.firstChild);
      n = { el, t: el.querySelector(".fr-t"), tv: el.querySelector(".fr-tv") };
      TL.frames.set(f.key, n);
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("fresh")));
    }
    const txt = epLabel(f.ep);
    if (n.t.textContent !== txt) { n.t.textContent = txt; n.tv.textContent = txt; }
    n.el.classList.toggle("collapsed", f.collapsed);
    n.el.classList.toggle("v", V);
    n.el.classList.toggle("has-u", !f.collapsed && f.B > 0);
    n.el.style.setProperty("--bb", `${f.collapsed ? 0 : f.B + 2}px`);
    n.el.dataset.fr = f.ep;
    n.el.setAttribute("aria-expanded", String(!f.collapsed));
    if (f.collapsed) {
      const w = V ? 150 : 168, h = V ? 44 : 57, c = tlBlockC(f.a);
      n.el.style.transform = `translate(${c.x - w / 2}px,${c.y - h / 2}px)`; n.el.style.width = `${w}px`; n.el.style.height = `${h}px`;
    } else if (V) {
      n.el.style.transform = `translate(${-f.H - TL_BANDGAP}px,${f.aMin}px)`; n.el.style.width = `${f.H + TL_BANDGAP - 2 + (f.B ? f.B + 4 : 0)}px`; n.el.style.height = `${f.aMax - f.aMin}px`;
    } else {
      n.el.style.transform = `translate(${f.aMin}px,${-f.H - 2}px)`; n.el.style.width = `${f.aMax - f.aMin}px`; n.el.style.height = `${f.H + (f.B ? f.B + 4 : 0)}px`;
    }
  }
  for (const [k, n] of TL.frames) if (!keep.has(k)) {
    // an episode that was folded away or emptied: shrink out
    n.el.classList.add("gone");
    TL.frames.delete(k);
    setTimeout(() => n.el.remove(), 450);
  }
}

/* ---------- selection ui ---------- */
const tlSelected = () => [...TL.sel].map((id) => D.events.find((e) => e.id === id)).filter(Boolean);
function tlCanMakeEpisode() {
  const s = tlSelected(); if (!s.length || s.some((e) => e.chapter_id)) return false;
  const order = tlOrdered().map((e) => e.id), idx = s.map((e) => order.indexOf(e.id)).sort((a, b) => a - b);
  return idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
}
// a colour swatch shows as chosen when every selected event has that colour
const tlColorOn = (c) => { const s = tlSelected(); return s.length > 0 && s.every((e) => e.color === c); };
// Only rebuild the selection bar when its content really changed, so picking a colour doesn't reload the photos or drop the hover.
function tlBarHTML(bar, html) {
  if (bar._html !== html) { bar._html = html; bar.innerHTML = html; }
  bar.querySelectorAll(".sw").forEach((b) => b.classList.toggle("on", tlColorOn(b.dataset.color)));
}
function tlSelUI() {
  const bar = $("#cv-sel"); if (!bar) return;
  const s = tlSelected();
  if (!s.length) { TL.sbOpen = false; bar.classList.remove("on"); setTimeout(() => { if (!TL.sel.size) bar.hidden = true; }, 350); return; }
  const one = s.length === 1 ? s[0] : null, touch = matchMedia("(pointer:coarse)").matches;
  const chars = one ? D.ecc.filter((x) => x.event_id === one.id).map((x) => D.char[x.character_id]).filter(Boolean) : [];
  const where = one?.location_id ? D.loc[one.location_id] : null;
  const dots = isAdmin ? ["blue", "red", "yellow"].map((c) => `<button class="sw sw-${c}" type="button" data-color="${c}" aria-label="${COLORS[c]}" title="${COLORS[c]}"></button>`).join("") : "";
  const info = one
    ? `<div class="sb-info"><h3>${esc(one.title)}</h3>${one.description ? `<p>${esc(one.description)}</p>` : ""}${where || chars.length ? `<div class="people">${where ? `<button class="tag tag-link" type="button" data-goto-map="${where.id}" data-ep="${one.chapter_id || ""}" title="Show on the map">${ic("map-pin")}${esc(where.name)}</button>` : ""}${chars.map((c) => open(c.slug, `${dot(c)}<span>${esc(c.name)}</span>`, "person")).join("")}</div>` : ""}${touch && !tlV() ? `<p class="sb-hint">Tap another event to select several.</p>` : ""}</div>`
    : `<div class="sb-info"><h3>${s.length} events selected</h3>${touch && !tlV() ? `<p>Tap an event to add it or remove it.</p>` : ""}</div>`;
  const acts = isAdmin ? `<div class="sb-act">${dots}${one ? `<button class="cv-btn" type="button" data-sb="edit" aria-label="Edit" title="Edit">${ic("pencil")}</button>` : ""}${tlCanMakeEpisode() ? `<button class="cv-btn wide" type="button" data-sb="episode">${ic("folder-plus")} Create episode</button>` : ""}<button class="cv-btn danger" type="button" data-sb="delete" aria-label="Delete" title="Delete">${ic("trash")}</button></div>` : "";
  if (tlV()) {
    // phone: a slim bar so the events underneath stay tappable; tap the title or the arrow for details and colours
    const hint = one ? "Tap another event to select several" : "Tap an event to add or remove it";
    const quick = isAdmin ? `${tlCanMakeEpisode() ? `<button class="cv-btn" type="button" data-sb="episode" aria-label="Create episode" title="Create episode">${ic("folder-plus")}</button>` : ""}<button class="cv-btn" type="button" data-sb="delete" aria-label="Delete" title="Delete">${ic("trash")}</button>` : "";
    bar.classList.add("slim"); bar.classList.toggle("open", !!TL.sbOpen);
    tlBarHTML(bar, `<div class="sb-row"><button class="sb-t" type="button" data-sb="more"><b>${one ? esc(one.title) : `${s.length} events selected`}</b><small>${hint}</small></button>${quick}${isAdmin && one ? `<button class="cv-btn" type="button" data-sb="edit" aria-label="Edit" title="Edit">${ic("pencil")}</button>` : ""}<button class="cv-btn close" type="button" data-sb="clear" aria-label="Clear selection">${ic("x")}</button></div>${TL.sbOpen ? `<div class="sb-full">${info}${acts}</div>` : ""}`);
  } else {
    bar.classList.remove("slim");
    tlBarHTML(bar, `${info}${acts}<button class="cv-btn close" type="button" data-sb="clear" aria-label="Clear selection">${ic("x")}</button>`);
  }
  bar.hidden = false;
  requestAnimationFrame(() => bar.classList.add("on"));
}

/* ---------- pointer ---------- */
const tlPointerWorld = (e) => TL.vp.toWorld(e.clientX, e.clientY);
function tlDown(e) {
  if (e.target.closest(".cv-ui")) return;
  const vp = TL.vp;
  hideMenu();
  const frh = e.target.closest("[data-fr]");
  const hit = e.target.closest("[data-ev]");
  if (vp.pinching) return; // two fingers: pinch
  if (hit) {
    const id = Number(hit.dataset.ev);
    TL.press = { kind: "ev", id, sx: e.clientX, sy: e.clientY, pid: e.pointerId, moved: false, multi: e.shiftKey || e.ctrlKey || e.metaKey || (e.pointerType !== "mouse" && TL.sel.size > 0), pointer: e.pointerType };
    return;
  }
  if (frh && !tlV() && !e.target.closest("[data-tog]")) {
    const ep = Number(frh.dataset.fr), f = TL.L?.frames.find((x) => x.ep === ep && !x.collapsed);
    if (!f) return;
    TL.press = { kind: "hdr", ep, sx: e.clientX, sy: e.clientY, pid: e.pointerId, moved: false, H0: f ? f.H : 0, need: f ? f.need : 0 };
    return;
  }
  if (e.target.closest("[data-tog]")) return;
  if (e.button === 2) return;
  const panning = e.button === 1 || TL.space || e.pointerType !== "mouse";
  if (panning) {
    vp.beginPan(e);
    TL.press = { kind: "bg", sx: e.clientX, sy: e.clientY, moved: false, pid: e.pointerId, pointer: e.pointerType };
    if (e.pointerType !== "mouse") TL.hold = setTimeout(() => { if (TL.press && !TL.press.moved && TL.press.kind === "bg" && isAdmin) { vp.pan = null; vp.el.classList.remove("panning"); TL.press = null; showMenu(e.clientX, e.clientY, "bg"); navigator.vibrate?.(8); } }, 520);
    return;
  }
  if (e.button === 0) {
    TL.marq = { x0: e.clientX, y0: e.clientY, add: e.shiftKey || e.ctrlKey || e.metaKey, base: new Set(TL.sel), moved: false };
    TL.press = { kind: "marq", pid: e.pointerId };
    $("#cv").setPointerCapture?.(e.pointerId);
  }
}
function tlMove(e) {
  const p = TL.press; if (!p || p.pid !== e.pointerId || TL.vp.pinching) return;
  const dx = e.clientX - p.sx, dy = e.clientY - p.sy;
  if (p.kind === "bg") { if (Math.hypot(dx, dy) > 6) { p.moved = true; clearTimeout(TL.hold); } return; }
  if (p.kind === "marq") return tlMarquee(e);
  if (!p.moved && Math.hypot(dx, dy) < (p.pointer === "touch" ? 9 : 5)) return;
  if (!isAdmin) { if (!p.moved) toast(session ? "This account can't edit yet." : "Sign in (top-right) to move events.", true); p.moved = true; return; }
  p.moved = true;
  if (p.kind === "hdr") return tlHdrMove(e);
  if (p.kind === "ev") tlEvMove(e);
}
function tlUp(e) {
  clearTimeout(TL.hold);
  const p = TL.press;
  if (TL.marq && p?.kind === "marq") { tlMarqueeEnd(); TL.press = null; return; }
  if (!p || p.pid !== e.pointerId) return;
  TL.press = null;
  if (p.kind === "ev") {
    if (p.moved && TL.drag) return tlDrop();
    if (!p.moved) {
      if (p.multi) TL.sel.has(p.id) ? TL.sel.delete(p.id) : TL.sel.add(p.id);
      else if (TL.sel.size === 1 && TL.sel.has(p.id)) TL.sel.clear();
      else { TL.sel.clear(); TL.sel.add(p.id); }
      tlRender();
    }
  } else if (p.kind === "hdr") {
    if (p.moved && TL.hdr) return tlHdrDrop();
  } else if (p.kind === "bg" && !p.moved && TL.sel.size) { TL.sel.clear(); tlRender(); }
}
function tlClick(e) {
  const tog = e.target.closest("[data-tog]");
  if (tog) { tlToggle(Number(tog.dataset.tog)); return; }
  const gm = e.target.closest("[data-goto-map]");
  if (gm) { goToPlace(Number(gm.dataset.gotoMap), Number(gm.dataset.ep) || null); return; }
  const z = e.target.closest("[data-z]");
  if (z) { const r = TL.vp.rect(); TL.vp.stop(); const k = TL.vp.k * (Number(z.dataset.z) > 0 ? 1.25 : 0.8); TL.vp.zoomAt(r.left + r.width / 2, r.top + r.height / 2, clamp(k, TL.vp.min, TL.vp.max) / TL.vp.k); return; }
  if (e.target.closest("[data-fit]")) { tlFit(); return; }
  if (e.target.closest("[data-add]")) { const r = TL.vp.rect(); tlCreateAt(r.left + r.width / 2, r.top + r.height * 0.42); return; }
  const c = e.target.closest("[data-color]");
  if (c) { tlRecolor(c.dataset.color); return; }
  const sb = e.target.closest("[data-sb]");
  if (sb) { tlSbAction(sb); return; }
  const mi = e.target.closest("[data-mi]");
  if (mi) { tlMenuAction(mi); return; }
}
function tlDbl(e) {
  const hit = e.target.closest("[data-ev]");
  if (hit && isAdmin) { const ev = D.events.find((x) => x.id === Number(hit.dataset.ev)); if (ev) openEditor("timeline_events", ev); return; }
  const fr = e.target.closest("[data-fr]");
  if (fr && !e.target.closest("[data-tog]") && isAdmin) { const ch = D.chap[Number(fr.dataset.fr)]; if (ch) openEditor("chapters", ch); }
}
function tlKey(e) {
  if (!$("#cv") || editor.open || sheet.open) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.key === " ") { TL.space = e.type === "keydown"; e.preventDefault(); }
  if (e.key === "Escape") { TL.sel.clear(); hideMenu(); tlRender(); }
  if (e.key === "0") tlFit();
  if (e.type === "keydown" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); tlhStep(e.shiftKey ? "redo" : "undo"); }
  if (e.type === "keydown" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); tlhStep("redo"); }
}
window.addEventListener("keyup", (e) => { if (e.key === " ") TL.space = false; });

/* ---- dragging an event ---- */
function tlEvMove(e) {
  const p = TL.press;
  const ev = D.events.find((x) => x.id === p.id);
  const n = TL.nodes.get(p.id);
  const V = tlV(), thick = V ? 156 : 57;
  if (!TL.drag) {
    const r = n.lab.getBoundingClientRect(), k = TL.vp.k;
    // dragging one of several selected events moves them all, keeping their distances
    const picked = TL.sel.has(p.id) ? [...TL.sel] : [p.id];
    const ids = tlOrdered().map((x) => x.id).filter((id) => picked.includes(id) && TL.L.pos.get(id) && !TL.L.pos.get(id).hidden && TL.nodes.has(id));
    if (!ids.includes(p.id)) ids.push(p.id);
    const ctr = (id) => { const q = TL.L.pos.get(id); return { a: q.a, c: q.side * (q.abs + q.thick / 2) }; };
    const lead = ctr(p.id), offs = new Map(ids.map((id) => { const q = ctr(id); return [id, { da: q.a - lead.a, dc: q.c - lead.c }]; }));
    TL.drag = { id: p.id, ids, offs, gx: (e.clientX - (r.left + r.width / 2)) / k, gy: (e.clientY - (r.top + r.height / 2)) / k, over: null, ev };
    if (!TL.sel.has(p.id)) { TL.sel.clear(); TL.sel.add(p.id); }
    TL.vp.stop();
  }
  const w = tlPointerWorld(e), d = TL.drag;
  const cx = w.x - d.gx, cy = w.y - d.gy;               // label centre, world
  const { a, c } = tlAC(cx, cy);
  const meanDa = d.ids.reduce((t, id) => t + d.offs.get(id).da, 0) / d.ids.length;
  const cand = tlCandidate(a + meanDa, d.ids);
  const lifts = {};
  for (const id of d.ids) {
    const o = d.offs.get(id), mc = c + o.dc, x = D.events.find((q) => q.id === id);
    lifts[id] = V ? Number(x.lift) : Math.round((mc >= 0 ? 1 : -1) * clamp(Math.abs(mc) - thick / 2, TL_MIN, 1200));
  }
  d.over = { id: p.id, ids: d.ids, idx: cand.idx, group: cand.group, lifts };
  d.cx = cx; d.cy = cy;
  tlRender();
  // held labels follow the pointer exactly; their stems and diamonds follow too (no easing), so the shape never detaches
  for (const id of d.ids) { const o = d.offs.get(id); tlPlaceHeld(id, a + o.da, c + o.dc); }
  // edge scroll: keep the canvas moving when the pointer nears the borders
  const r = TL.vp.rect(), edge = 60;
  let sx = 0, sy = 0;
  if (e.clientX < r.left + edge) sx = 14; else if (e.clientX > r.right - edge) sx = -14;
  if (e.clientY < r.top + edge + 60) sy = 14; else if (e.clientY > r.bottom - edge - 40) sy = -14;
  if (sx || sy) TL.vp.nudge(sx, sy);
}
function tlPlaceHeld(id, a, c) {
  const n = TL.nodes.get(id); if (!n) return;
  const V = tlV(), thick = V ? 156 : 57, m = TL.meas.get(id) || { w: 160, h: 48 };
  const ctr = tlXY(a, c), lw = V ? 156 : m.w, lh = V ? m.h : 57;
  n.lab.style.transform = `translate(${ctr.x - lw / 2}px,${ctr.y - lh / 2}px)`;
  const side = c >= 0 ? 1 : -1, near = Math.max(0, Math.abs(c) - thick / 2);
  const rot = V ? (side > 0 ? -90 : 90) : (side > 0 ? 0 : 180);
  const armEdge = tlXY(a, side * near), mk = tlXY(a, 0);
  n.arm.style.transform = `translate(${Math.round(armEdge.x - 20)}px,${Math.round(armEdge.y)}px) rotate(${rot}deg)`;
  n.arm.style.height = `${tlArm(near)}px`;
  n.mk.style.transform = `translate(${Math.round(mk.x - 8)}px,${Math.round(mk.y - 12)}px)`;
}
// where would an event dropped at along-axis position `a` land?
function tlCandidate(a, selfIds) {
  const L = TL.L, skip = [].concat(selfIds);
  const others = tlOrdered().filter((x) => !skip.includes(x.id));
  const A = (x) => L.pos.get(x.id)?.a ?? 0;
  let idx = others.filter((x) => A(x) < a).length;
  // never split a collapsed episode
  const same = (i, j) => others[i] && others[j] && others[i].chapter_id && others[i].chapter_id === others[j].chapter_id && TL.collapsed.has(others[i].chapter_id);
  while (idx > 0 && idx < others.length && same(idx - 1, idx)) idx += a < A(others[idx]) ? -1 : 1;
  const f = L.frames.find((fr) => !fr.collapsed && a >= fr.aMin && a <= fr.aMax);
  let group = f ? f.ep : null;
  if (group) {
    // must agree with the neighbours: both sides of the slot are inside that episode or on its border
    const prev = others[idx - 1], next = others[idx];
    const inRange = (prev && prev.chapter_id === group) || (next && next.chapter_id === group);
    if (!inRange) group = null;
  }
  return { idx, group };
}
function tlSortBetween(list, idx) {
  const prev = list[idx - 1], next = list[idx];
  const p = prev ? Number(prev.sort_order) : null, n = next ? Number(next.sort_order) : null;
  if (p === null && n === null) return 10;
  if (p === null) return n - 10;
  if (n === null) return p + 10;
  return (p + n) / 2;
}
async function tlDrop() {
  const before = tlSnap();
  const d = TL.drag; TL.drag = null;
  const o = d.over;
  if (!o) { tlRender(); return; }
  const ids = d.ids, k = ids.length;
  const others = tlOrdered().filter((x) => !ids.includes(x.id));
  const prev = others[o.idx - 1], next = others[o.idx];
  const p0 = prev ? Number(prev.sort_order) : null, n0 = next ? Number(next.sort_order) : null;
  const order = (i) => (p0 !== null && n0 !== null ? p0 + ((n0 - p0) * (i + 1)) / (k + 1) : p0 !== null ? p0 + 10 * (i + 1) : n0 !== null ? n0 - 10 * (k - i) : 10 * (i + 1));
  const moves = ids.map((id, i) => ({ ev: D.events.find((x) => x.id === id), patch: { sort_order: order(i), chapter_id: o.group, lift: o.lifts[id] } }));
  for (const m of moves) Object.assign(m.ev, m.patch);
  tlRender();
  try {
    for (const m of moves) await db.update("timeline_events", m.ev.id, m.patch);
    await tlTidyEpisodes();
    await tlCommit(k > 1 ? "Move events" : "Move event", before);
  } catch (err) { toast(err.message, true); await refresh(); }
}

/* ---- dragging an episode header (height) ---- */
function tlHdrMove(e) {
  const p = TL.press, w = tlPointerWorld(e), w0 = TL.vp.toWorld(p.sx, p.sy);
  const dCross = tlV() ? -(w.x - w0.x) : -(w.y - w0.y);
  const H = clamp(p.H0 + dCross, p.need, 1600);
  TL.hdr = { ep: p.ep, H, snap: TL.hdr?.snap || tlSnap() };
  D.chap[p.ep].frame_h = H;
  tlRender();
}
async function tlHdrDrop() {
  const h = TL.hdr; TL.hdr = null;
  try { await db.update("chapters", h.ep, { frame_h: Math.round(h.H) }); await tlCommit("Resize episode", h.snap); } catch (err) { toast(err.message, true); }
}

/* ---- marquee ---- */
function tlMarquee(e) {
  const m = TL.marq, cv = $("#cv").getBoundingClientRect();
  if (!m.moved && Math.hypot(e.clientX - m.x0, e.clientY - m.y0) < 5) return;
  m.moved = true;
  const x = Math.min(e.clientX, m.x0), y = Math.min(e.clientY, m.y0), w = Math.abs(e.clientX - m.x0), h = Math.abs(e.clientY - m.y0);
  const box = $("#cv-marq");
  box.hidden = false; box.style.cssText = `left:${x - cv.left}px;top:${y - cv.top}px;width:${w}px;height:${h}px`;
  const sel = new Set(m.add ? m.base : []);
  for (const [id, n] of TL.nodes) {
    if (n.g.classList.contains("hid")) continue;
    const r = n.lab.getBoundingClientRect();
    if (r.left < x + w && r.right > x && r.top < y + h && r.bottom > y) sel.add(id);
  }
  TL.sel = sel; tlRenderSel();
}
function tlRenderSel() {
  for (const [id, n] of TL.nodes) n.g.classList.toggle("sel", TL.sel.has(id));
  tlSelUI();
}
function tlMarqueeEnd() {
  const m = TL.marq; TL.marq = null;
  $("#cv-marq").hidden = true;
  if (!m.moved && !m.add) { TL.sel.clear(); tlRenderSel(); }
}

/* ---- menus ---- */
function tlContext(e) {
  e.preventDefault();
  if (!isAdmin) return;
  const hit = e.target.closest("[data-ev]"), fr = e.target.closest("[data-fr]");
  if (hit) {
    const id = Number(hit.dataset.ev);
    if (!TL.sel.has(id)) { TL.sel.clear(); TL.sel.add(id); tlRender(); }
    showMenu(e.clientX, e.clientY, "ev");
  } else if (fr) showMenu(e.clientX, e.clientY, "fr", Number(fr.dataset.fr));
  else showMenu(e.clientX, e.clientY, "bg");
}
function hideMenu() { const m = $("#cv-menu"); if (m) { m.classList.remove("on"); m.hidden = true; } }
function showMenu(x, y, kind, ep) {
  const m = $("#cv-menu"); if (!m) return;
  const row = (id, icon, text, danger = "") => `<button type="button" data-mi="${id}" class="${danger}">${ic(icon)}<span>${text}</span></button>`;
  let html = "";
  if (kind === "bg") html = row("new", "plus", "Create event here");
  if (kind === "ev") {
    const one = TL.sel.size === 1;
    html = `${one ? row("edit", "pencil", "Edit event") : ""}${tlCanMakeEpisode() ? row("episode", "folder-plus", "Create episode") : ""}<div class="mi-colors">${["blue", "red", "yellow"].map((c) => `<button class="sw sw-${c}${tlColorOn(c) ? " on" : ""}" type="button" data-color="${c}" aria-label="${COLORS[c]}" title="${COLORS[c]}"></button>`).join("")}</div>${row("delete", "trash", `Delete ${TL.sel.size > 1 ? TL.sel.size + " events" : "event"}`, "danger")}`;
  }
  if (kind === "fr") {
    TL.menuEp = ep;
    html = `${row("fedit", "pencil", "Edit episode")}${row("ftoggle", "chevron-down", TL.collapsed.has(ep) ? "Expand" : "Collapse")}${row("fdelete", "folder-minus", "Delete episode (events stay)", "danger")}`;
  }
  TL.menuAt = { x, y };
  m.innerHTML = html; m.hidden = false;
  const r = $("#cv").getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${clamp(x - r.left, 8, r.width - w - 8)}px`; m.style.top = `${clamp(y - r.top, 8, r.height - h - 8)}px`;
  requestAnimationFrame(() => m.classList.add("on"));
}
function tlMenuAction(b) {
  const a = b.dataset.mi;
  if (a === "new") { const at = TL.menuAt; hideMenu(); tlCreateAt(at.x, at.y); return; }
  if (a === "edit") { hideMenu(); tlSbAction({ dataset: { sb: "edit" } }); return; }
  if (a === "episode") { hideMenu(); tlMakeEpisode(); return; }
  if (a === "ftoggle") { hideMenu(); tlToggle(TL.menuEp); return; }
  if (a === "fedit") { hideMenu(); const ch = D.chap[TL.menuEp]; if (ch) openEditor("chapters", ch); return; }
  if (a === "delete" || a === "fdelete") {
    hideMenu();
    if (a === "delete") tlDeleteSelected(); else tlDeleteEpisode(TL.menuEp);
  }
}
function tlSbAction(b) {
  const a = b.dataset.sb;
  if (a === "clear") { TL.sel.clear(); tlRender(); return; }
  if (a === "more") { TL.sbOpen = !TL.sbOpen; tlSelUI(); return; }
  if (a === "edit") { const ev = tlSelected()[0]; if (ev) openEditor("timeline_events", ev); return; }
  if (a === "episode") return tlMakeEpisode();
  if (a === "delete") tlDeleteSelected();
}

/* ---- actions ---- */
function tlCreateAt(sx, sy) {
  if (!isAdmin) return;
  const w = TL.vp.toWorld(sx, sy), { a, c } = tlAC(w.x, w.y);
  const cand = tlCandidate(a, -1);
  const list = tlOrdered();
  const thick = tlV() ? 156 : 57;
  const abs = clamp(Math.abs(c) - thick / 2, TL_MIN, 600);
  const side = c >= 0 ? 1 : -1;
  const lift = tlV() ? 110 : Math.round(side * Math.max(70, abs));
  openEditor("timeline_events", null, { sort_order: tlSortBetween(list, cand.idx), chapter_id: cand.group, lift, color: "blue" });
}
async function tlRecolor(color) {
  const s = tlSelected(); if (!s.length) return;
  const before = tlSnap();
  s.forEach((e) => (e.color = color));
  tlRender(); hideMenu();
  try { await api(`/rest/v1/timeline_events?id=in.(${s.map((e) => e.id).join(",")})`, { method: "PATCH", body: { color } }); await tlCommit("Change category", before); } catch (err) { toast(err.message, true); await refresh(); }
}
async function tlDeleteSelected() {
  const s = tlSelected(); if (!s.length) return;
  if (!(await askConfirm({ title: s.length > 1 ? `Delete ${s.length} events?` : `Delete "${s[0].title}"?`, text: "You can bring it back with Undo (top right)." }))) return;
  const before = tlSnap();
  const ids = s.map((e) => e.id);
  D.events = D.events.filter((e) => !ids.includes(e.id)); TL.sel.clear();
  tlRender();
  try { await api(`/rest/v1/timeline_events?id=in.(${ids.join(",")})`, { method: "DELETE" }); await tlTidyEpisodes(); await tlCommit(ids.length > 1 ? "Delete events" : "Delete event", before); toast(ids.length > 1 ? "Events deleted" : "Event deleted"); } catch (err) { toast(err.message, true); await refresh(); }
}
function tlToggle(ep) {
  // tag everything that belongs to this episode so only it gets the staged fold / unfold timing
  const dir = TL.collapsed.has(ep) ? "x-in" : "x-out", mine = [];
  for (const e of D.events) if (e.chapter_id === ep) { const n = TL.nodes.get(e.id); if (n) mine.push(n.g); }
  for (const [k, n] of TL.frames) if (k.startsWith(`e${ep}:`)) mine.push(n.el);
  for (const el of mine) { el.classList.remove("x-in", "x-out"); void el.offsetWidth; el.classList.add(dir); }
  clearTimeout(TL.xt[ep]); TL.xt[ep] = setTimeout(() => { for (const el of mine) el.classList.remove("x-in", "x-out"); }, 1700);
  TL.collapsed.has(ep) ? TL.collapsed.delete(ep) : TL.collapsed.add(ep);
  localStorage.setItem("cn_collapsed", JSON.stringify([...TL.collapsed]));
  TL.sel = new Set([...TL.sel].filter((id) => D.events.find((e) => e.id === id)?.chapter_id !== ep));
  tlRender();
}
async function tlMakeEpisode() {
  if (!tlCanMakeEpisode()) { toast("Pick events that sit next to each other and are not in an episode yet.", true); return; }
  const s = tlSelected().sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  const before = tlSnap();
  try {
    // episodes that are not on the timeline (any more) can be linked again instead of making a new one
    const free = D.chapters.filter((c) => !D.events.some((e) => e.chapter_id === c.id)).sort((p, q) => epRank(p.id) - epRank(q.id));
    let ch = null;
    if (free.length) {
      const pick = await askChoice({ title: "Create episode", text: "Link these events to an episode that already exists, or make a new one.", options: [...free.map((c) => ({ value: c.id, label: epLabel(c.id) })), { value: "new", label: "New episode", icon: "plus" }] });
      if (pick == null) return;
      if (pick !== "new") ch = D.chap[pick];
    }
    if (!ch) {
      const n = D.chapters.reduce((m, c) => (c.season === 1 ? Math.max(m, c.number) : m), 0) + 1;
      ch = await db.insert("chapters", { season: 1, number: n + 1000, title: `Episode ${n}`, status: "planned" });
      D.chapters.push(ch); D.chap[ch.id] = ch;
    }
    await api(`/rest/v1/timeline_events?id=in.(${s.map((e) => e.id).join(",")})`, { method: "PATCH", body: { chapter_id: ch.id } });
    s.forEach((e) => (e.chapter_id = ch.id));
    TL.sel.clear(); tlRender();
    await tlTidyEpisodes();
    await tlCommit("Create episode", before);
    toast(ch.status === "planned" && !D.frames?.some((f) => f.chapter_id === ch.id) ? "Episode created" : "Events linked to the episode");
  } catch (err) { toast(err.message, true); await refresh(); }
}
async function tlDeleteEpisode(ep) {
  const name = epLabel(ep).split(" · ")[0];
  if (!(await askConfirm({ title: `Remove ${name} from the timeline?`, text: `Its events stay on the timeline, and ${name} with its script stays in Episodes. Only the link between them is removed. You can undo it (top right).`, ok: "Remove", icon: "unlink" }))) return;
  const before = tlSnap();
  const ids = D.events.filter((e) => e.chapter_id === ep).map((e) => e.id);
  D.events.forEach((e) => { if (e.chapter_id === ep) e.chapter_id = null; });
  TL.collapsed.delete(ep);
  tlRender();
  try {
    if (ids.length) await api(`/rest/v1/timeline_events?id=in.(${ids.join(",")})`, { method: "PATCH", body: { chapter_id: null } });
    await tlTidyEpisodes(); await tlCommit("Remove episode from timeline", before); toast(`${name} removed from the timeline. Its script is still in Episodes.`);
  } catch (err) { toast(err.message, true); await refresh(); }
}
// Keeps episode numbers equal to their place on the line, and drops episodes that ended up empty and unwritten.
let tidying = false;
async function tlTidyEpisodes() {
  if (tidying || !isAdmin) return; tidying = true;
  try {
    const used = new Set(D.events.map((e) => e.chapter_id).filter(Boolean));
    for (const c of D.chapters.slice()) {
      if (!used.has(c.id) && !D.frames?.some((f) => f.chapter_id === c.id) && !c.summary && !c.notes && c.status === "planned" && /^Episode \d+$/i.test(c.title || "")) {
        await db.remove("chapters", c.id);
        D.chapters = D.chapters.filter((x) => x.id !== c.id); delete D.chap[c.id];
      }
    }
    const ranks = episodeRanks();
    const todo = D.chapters.filter((c) => ranks.has(c.id) && (c.season !== 1 || c.number !== ranks.get(c.id)));
    for (const c of todo) await db.update("chapters", c.id, { season: 1, number: 100000 + c.id });
    for (const c of todo) {
      const n = ranks.get(c.id), title = /^Episode \d+$/i.test(c.title || "") ? `Episode ${n}` : c.title;
      const row = await db.update("chapters", c.id, { season: 1, number: n, title });
      Object.assign(c, row);
    }
    tlRender();
  } catch (err) { console.warn(err); } finally { tidying = false; }
}


/* ---------- undo / redo ----------
   Up to 20 steps, kept in site_settings.timeline_history so they survive a reload, signing out/in and other devices.
   A step lists exactly which rows changed (before / after) in the timeline tables, so undo and redo just write those rows back. */
const TLH_T = { timeline_events: { d: "events", pk: ["id"] }, chapters: { d: "chapters", pk: ["id"] }, script_frames: { d: "frames", pk: ["id"] }, timeline_event_characters: { d: "ecc", pk: ["event_id", "character_id"] }, chapter_characters: { d: "cc", pk: ["chapter_id", "character_id"] } };
const TLH = { undo: [], redo: [], busy: false, saving: null };
const tlhKey = (t, r) => TLH_T[t].pk.map((k) => r[k]).join(":");
function tlSnap() {
  const o = {};
  for (const [t, m] of Object.entries(TLH_T)) { o[t] = new Map(); for (const r of D[m.d] || []) o[t].set(tlhKey(t, r), JSON.parse(JSON.stringify(r))); }
  return o;
}
function tlDiff(a, b) {
  const out = [];
  for (const t of Object.keys(TLH_T)) {
    const keys = new Set([...a[t].keys(), ...b[t].keys()]);
    for (const k of keys) {
      const x = a[t].get(k), y = b[t].get(k);
      if (!x && y) out.push({ t, b: null, a: y });
      else if (x && !y) out.push({ t, b: x, a: null });
      else if (JSON.stringify(x) !== JSON.stringify(y)) {
        const pk = Object.fromEntries(TLH_T[t].pk.map((p) => [p, x[p]])), bb = { ...pk }, aa = { ...pk };
        for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[f]) !== JSON.stringify(y[f])) { bb[f] = x[f]; aa[f] = y[f]; }
        out.push({ t, b: bb, a: aa, u: 1 });
      }
    }
  }
  return out;
}
async function tlReloadScope() {
  const [events, chapters, frames, ecc, cc] = await Promise.all([
    get("timeline_events", "select=*&order=sort_order"), get("chapters", "select=*&order=season,number"), get("script_frames", "select=*&order=sort_order,id"),
    get("timeline_event_characters", "select=*"), get("chapter_characters", "select=*"),
  ]);
  Object.assign(D, { events, chapters, frames, ecc, cc });
  D.chap = Object.fromEntries(chapters.map((c) => [c.id, c]));
}
function tlhLoad() {
  if (TLH.saving) return;
  TLH.loaded = true;
  try { const j = JSON.parse(D.set?.timeline_history || "{}"); TLH.undo = Array.isArray(j.u) ? j.u : []; TLH.redo = Array.isArray(j.r) ? j.r : []; } catch { TLH.undo = []; TLH.redo = []; }
}
function tlhSave() {
  const body = JSON.stringify({ u: TLH.undo, r: TLH.redo });
  D.set = D.set || {}; D.set.timeline_history = body;
  const p = db.setting("timeline_history", body).catch((e) => console.warn("history not saved", e)).finally(() => { if (TLH.saving === p) TLH.saving = null; });
  TLH.saving = p;
}
// Call after a change has been written to the database. `before` comes from tlSnap() taken before the change.
async function tlCommit(label, before) {
  if (!isAdmin || !before) return;
  if (!TLH.loaded) tlhLoad(); // the history may not have been read yet (e.g. a frame saved on the Episodes page)
  try {
    await tlReloadScope();
    const ch = tlDiff(before, tlSnap());
    if (ch.length) { TLH.undo.push({ l: label, c: ch }); TLH.undo = TLH.undo.slice(-20); TLH.redo = []; tlhSave(); }
    tlRender();
  } catch (e) { console.warn(e); }
  tlhUI();
}
function tlhUI() {
  const u = $("#tl-undo"), r = $("#tl-redo"); if (!u || !r) return;
  u.disabled = !TLH.undo.length || TLH.busy; r.disabled = !TLH.redo.length || TLH.busy;
  u.title = TLH.undo.length ? `Undo: ${TLH.undo[TLH.undo.length - 1].l}` : "Undo";
  r.title = TLH.redo.length ? `Redo: ${TLH.redo[TLH.redo.length - 1].l}` : "Redo";
}
function tlhButtons() {
  const t = $("#top-tools"); if (!t) return;
  t.innerHTML = `<button class="dia-out" id="tl-undo" type="button" aria-label="Undo" title="Undo" disabled>${ic("arrow-back-up")}</button><button class="dia-out" id="tl-redo" type="button" aria-label="Redo" title="Redo" disabled>${ic("arrow-forward-up")}</button>`;
  $("#tl-undo").addEventListener("click", () => tlhStep("undo"));
  $("#tl-redo").addEventListener("click", () => tlhStep("redo"));
  tlhUI();
}
async function tlhStep(dir) {
  if (TLH.busy) return;
  if (!isAdmin) { toast(session ? "This account can't edit yet." : "Sign in (top-right) to undo or redo.", true); return; }
  if (!TLH.loaded) tlhLoad();
  const from = dir === "undo" ? TLH.undo : TLH.redo;
  const step = from[from.length - 1]; if (!step) return;
  TLH.busy = true; tlhUI(); TL.sel.clear(); hideMenu();
  const tgt = dir === "undo" ? "b" : "a", cur = dir === "undo" ? "a" : "b";
  const filt = (t, r) => TLH_T[t].pk.map((k) => `${k}=eq.${r[k]}`).join("&");
  const base = (t) => `/rest/v1/${t}`;
  const ch = step.c, ops = (f) => ch.filter(f);
  try {
    const ins = (t) => ops((c) => c.t === t && c[tgt] && !c[cur]);
    const upd = (t) => ops((c) => c.t === t && c[tgt] && c[cur]);
    const del = (t) => ops((c) => c.t === t && !c[tgt] && c[cur]);
    const fix = [];
    for (const c of ins("chapters")) { fix.push([c[tgt].id, c[tgt].number]); await api(base("chapters"), { method: "POST", body: { ...c[tgt], number: 300000 + c[tgt].id } }); }
    for (const t of ["timeline_events", "script_frames"]) for (const c of ins(t)) await api(base(t), { method: "POST", body: c[tgt] });
    for (const c of upd("chapters")) if ("number" in c[tgt]) { fix.push([c[tgt].id, c[tgt].number]); await api(`${base("chapters")}?id=eq.${c[tgt].id}`, { method: "PATCH", body: { number: 100000 + c[tgt].id } }); }
    for (const t of ["chapters", "timeline_events", "script_frames"]) for (const c of upd(t)) {
      const { id, number, ...rest } = c[tgt];
      if (Object.keys(rest).length) await api(`${base(t)}?id=eq.${id}`, { method: "PATCH", body: rest });
    }
    for (const t of ["timeline_event_characters", "chapter_characters"]) {
      for (const c of ins(t)) await api(base(t), { method: "POST", body: c[tgt] });
      for (const c of del(t)) await api(`${base(t)}?${filt(t, c[cur])}`, { method: "DELETE" });
    }
    for (const t of ["script_frames", "timeline_events", "chapters"]) for (const c of del(t)) await api(`${base(t)}?${filt(t, c[cur])}`, { method: "DELETE" });
    for (const [id, number] of fix) await api(`${base("chapters")}?id=eq.${id}`, { method: "PATCH", body: { number } });
    from.pop(); (dir === "undo" ? TLH.redo : TLH.undo).push(step);
    tlhSave();
    toast(`${dir === "undo" ? "Undone" : "Redone"}: ${step.l}`);
  } catch (err) { toast(err.message, true); }
  try { await tlReloadScope(); } catch {}
  TLH.busy = false; tlRender(); tlhUI();
}

/* ---- hooks used by app.js ---- */
window.PAGE_HOOKS = window.PAGE_HOOKS || {};
window.PAGE_HOOKS.timeline = { page: timelinePage, mount: tlMount, unmount: tlUnmount, refresh: () => { if ($("#cv")) { tlRender(); return true; } return false; }, canvas: true };
