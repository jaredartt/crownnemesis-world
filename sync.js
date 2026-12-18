/* Live sync: phone and PC stay in step without reloading.
   Supabase Realtime (WebSocket) tells every open page when a table changes; the page then re-reads the data and redraws
   in place, but only when it is safe: never while Jared is typing, dragging, in a pop-up, or while one of this page's own
   writes is still running. If the WebSocket is unavailable it falls back to checking every 30 s, and every page also
   re-checks whenever it comes back to the foreground. Remove: delete this file and its <script> in index.html. */
const SYNC = { ws: null, ref: 0, hb: null, retry: 0, ok: false, dirty: false, timer: null, shown: "", tok: null, down: false, running: false };
const SYNC_TABLES = ["chapter_characters", "chapters", "character_places", "characters", "crowns", "fragments", "gods", "images", "location_versions", "locations", "map_pins", "map_versions", "notes", "production_steps", "relationships", "script_frames", "site_settings", "story_versions", "timeline_event_characters", "timeline_events"];
const SYNC_TOPIC = "realtime:site";

const syncSig = () => JSON.stringify([D.characters, D.locations, D.gods, D.crowns, D.relationships, D.chapters, D.events, D.notes, D.images, D.cc, D.versions, D.fragments, D.steps, D.ecc, D.maps, D.pins, D.lvers, D.cplaces, D.frames, D.set]);
window.syncShown = () => { SYNC.shown = syncSig(); };
window.syncClean = () => SYNC.shown === syncSig();

// Safe moment to redraw? (finger/mouse down, typing, pop-ups, selections, drags and our own unfinished writes all say "wait")
function syncBusy() {
  if (SYNC.down || WRITES.n > 0 || Date.now() - WRITES.last < 1500) return true;
  if (editor.open || document.querySelector("dialog[open]:not(#sheet)")) return true;
  if (document.querySelector(".s-edit, .s-frame.sel")) return true;
  const a = document.activeElement;
  if (a && a !== document.body && a.matches?.("input,textarea,select,[contenteditable]")) return true;
  if (typeof TL !== "undefined" && (TL.press || TL.drag || TL.marq || TL.hdr)) return true;
  if (typeof TLH !== "undefined" && TLH.busy) return true;
  if (typeof MP !== "undefined" && (MP.press || MP.placing)) return true;
  if (typeof frameDrag !== "undefined" && frameDrag.on) return true;
  return false;
}

function syncApply() {
  const x = scrollX, y = scrollY;
  view.classList.add("no-anim");
  if (cur === "map" && typeof MP !== "undefined" && MP.vp) MP.keep = { x: MP.vp.x, y: MP.vp.y, k: MP.vp.k };
  if (typeof tlhLoad === "function") { try { tlhLoad(); } catch { /* ignore */ } }
  if (!(mounted && mounted.refresh && mounted.refresh())) renderSection();
  if (typeof tlhUI === "function") tlhUI();
  const slug = decodeURIComponent(location.hash.slice(1)).split("/")[1];
  if (sheet.open) {
    const c = slug && D.slug[slug];
    if (c) $("#sheet-body").innerHTML = sheetHtml(c); else sheet.close();
  }
  scrollTo(x, y);
  SYNC.shown = syncSig();
}

async function syncRun() {
  clearTimeout(SYNC.timer);
  if (SYNC.running || !D.characters || (!SYNC.dirty && SYNC.shown === syncSig())) return;
  if (document.hidden) return; // runs again when the page is visible
  SYNC.running = true;
  try {
    if (SYNC.dirty) { SYNC.dirty = false; await load(); }
    if (SYNC.shown !== syncSig()) {
      if (syncBusy()) SYNC.timer = setTimeout(syncRun, 1200);
      else syncApply();
    }
  } catch (e) { SYNC.dirty = true; SYNC.timer = setTimeout(syncRun, 5000); console.warn("sync", e); }
  finally { SYNC.running = false; }
}
function syncPing() { SYNC.dirty = true; clearTimeout(SYNC.timer); SYNC.timer = setTimeout(syncRun, 500); }

/* ---- Realtime (Phoenix protocol over WebSocket, no library) ---- */
function syncSend(topic, event, payload) { if (SYNC.ws && SYNC.ws.readyState === 1) SYNC.ws.send(JSON.stringify({ topic, event, payload, ref: String(++SYNC.ref) })); }
async function syncConnect() {
  if (SYNC.ws || !("WebSocket" in window)) return;
  let ws;
  try { ws = new WebSocket(`${SUPABASE_URL.replace("https", "wss")}/realtime/v1/websocket?apikey=${SUPABASE_KEY}&vsn=1.0.0`); } catch { return; }
  SYNC.ws = ws;
  ws.onopen = async () => {
    const tok = await accessToken();
    SYNC.tok = tok;
    const payload = { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: SYNC_TABLES.map((table) => ({ event: "*", schema: "public", table })) } };
    if (tok) payload.access_token = tok;
    syncSend(SYNC_TOPIC, "phx_join", payload);
    clearInterval(SYNC.hb);
    SYNC.hb = setInterval(async () => {
      syncSend("phoenix", "heartbeat", {});
      const t = await accessToken(); // keep the admin token fresh so Realtime doesn't drop us
      if (t && t !== SYNC.tok) { SYNC.tok = t; syncSend(SYNC_TOPIC, "access_token", { access_token: t }); }
    }, 25000);
  };
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.topic !== SYNC_TOPIC) return;
    if (m.event === "postgres_changes") syncPing();
    else if (m.event === "phx_reply") {
      if (m.payload?.status === "ok") { SYNC.ok = true; SYNC.retry = 0; syncPing(); } // joined: also catch up on anything missed
      else { SYNC.ok = false; console.warn("realtime join refused", m.payload); }
    } else if (m.event === "phx_error" || m.event === "phx_close") ws.close();
  };
  ws.onclose = () => {
    clearInterval(SYNC.hb); SYNC.ws = null; SYNC.ok = false;
    setTimeout(syncConnect, Math.min(30000, 1000 * 2 ** SYNC.retry++));
  };
  ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
}

addEventListener("pointerdown", () => { SYNC.down = true; }, true);
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { SYNC.down = false; }, true);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { syncPing(); if (!SYNC.ws) syncConnect(); } });
for (const t of ["focus", "online", "pageshow"]) addEventListener(t, syncPing);
setInterval(() => { if (!document.hidden && (!SYNC.ok || Date.now() % 300000 < 30000)) syncPing(); }, 30000); // safety net

const syncBoot = setInterval(() => { if (D.characters) { clearInterval(syncBoot); syncConnect(); } }, 200);
