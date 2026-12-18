# Crown Nemesis World Bible: instructions for Claude

This repo is the public website of **Jared**'s webcomic *Crown Nemesis* (Instagram: JAREDARTT).
Jared works **only from his phone, mostly by voice dictation**. He never touches GitHub or Supabase:
Claude does all of that. Fix typos quietly. He is a native Spanish speaker: **reply in the language he writes in.**

## First thing in every chat: read the database (it is the project's memory)
Supabase project `nzqkcnatjucamtpkrjml` ("crownnemesis", eu-central-1). Do not touch his other projects
(`muna`, PokeQuest) or his old game repo `jaredartt/crownnemesis` / `crownnemesis.com`.
Run with the Supabase `execute_sql` tool, at least:
```sql
select category, title, status, body from notes order by category, id;   -- decisions, mysteries, to-dos, meta
select slug, name, kind, role, status from characters order by sort_order;
```
Read `notes` where `category='meta'` too (how Jared likes to work). Then answer from what is there.

## Where things live
- **Content = Supabase tables** (public read-only via RLS; only Claude writes, using the Supabase tools):
  `characters`, `gods`, `crowns`, `relationships` (directional from_id → to_id), `locations` (parent_id tree),
  `chapters` (season+number), `chapter_characters`, `timeline_events` (+`timeline_event_characters`),
  `images`, `notes` (category: decision|rule|mystery|todo|idea|season_plan|meta; status: open|resolved|dropped),
  `site_settings` (key/value texts on the home page: `tagline`, `premise`; edit these with `update`, no code needed).
  **`notes.is_public`** controls what the website may show: RLS only exposes rows with `is_public = true`
  (rules, mysteries and the season plan). Decisions, to-dos, ideas and `meta` stay private, so keep it that way unless
  Jared asks to publish a note. Write public-facing text (characters, crowns, places, timeline) as clean story text:
  no "working idea", "TBD" or "name may change" remarks. Put those in private `notes` instead.
  Use `apply_migration` for schema changes (keep RLS on, SELECT-only policy for anon, no write policies).
- **Jared edits from the site itself.** The site is his personal workspace (not for readers): `#setup` creates his account,
  the "Sign in" button (top-right, hidden once signed in; there is no Sign out) signs in, then pencil/add/delete controls appear on every page and in character sheets;
  images upload from the browser to the public Storage bucket `story-images`. Write access = RLS policies that check
  `exists(select 1 from public.admins where user_id = (select auth.uid()))`. After Jared creates his account at `#setup`
  and says "done": confirm the email in `auth.users` if needed and insert his `user_id` into `public.admins`.
  Claude still writes lore when asked in chat (same tables). `site_settings` now only uses `premise` (no tagline).
- **Gallery page** (`#gallery`) shows every row of `images` (art from the old Notion "Chronemesis" game page was imported
  there: unit art + character art, titled by name; King Stelaris' art is the portrait of `stellaris`). Jared can add/edit/delete
  images from the site (upload goes to Storage). Optional `character_id` links an image to a character sheet.
- **Drafts page** (`#drafts`): tables `story_versions` (status current|draft|earlier|idea) and `fragments` (version_id, kind scene|idea|world|outline,
  take, body, source_date). Holds alternate takes and loose ideas imported from Jared's Notion ("Crown Nemesis > Chapters"). These are NOT lore;
  only one version will become canon. Dialogue lines written as `Name — text` render with the speaker highlighted. Editable from the site.
- **Production page** (`#production`): table `production_steps` (plan, step, hours, notes, sort_order) = time budget per episode for the webtoon
  (Jared wants max 20 h per chapter). Assumptions text is `site_settings.production_assumptions`. Editable from the site.
- **Updates page** (`#updates`): reads the repo's commit history from the public GitHub API and lists every change by day
  (tag Site = design/code, Content = hourly snapshot). It is NOT stored in Supabase. Content history works through
  `scripts/snapshot.sh` + `.github/workflows/snapshot.yml` (hourly): they export the public tables to `data/*.json` and commit
  only when something changed ("Content snapshot ..."). Private notes (decisions, to-dos, ideas, meta) are not exported
  because the public key cannot read them. After big content changes, run `./scripts/snapshot.sh` and commit `data/` yourself.
  To restore an older version: read `data/<table>.json` at that commit (`git show <sha>:data/characters.json`) and write the rows back
  with SQL (ask Jared which version). When signed in, the header lock is hidden and "Sign out" lives in the menu.
- **Instagram**: instagram.com is not reachable from the sandbox and needs login. Jared must attach photos in chat
  (or upload from the site); process with `scripts/add_image.py`.
- **Icons: only the Tabler set in `icons/outline` and `icons/filled`** (MIT, full set). Never draw custom icons or SVGs;
  use `ic('name')` / `ic('name','filled')` in `app.js`, rendered as CSS masks (`.ti`).
- **Site = this repo**, static files (`index.html`, `style.css`, `app.js`), served by GitHub Pages from `main` (root):
  https://jaredartt.github.io/crownnemesis-world/ . Pushing to `main` redeploys in about a minute.
  Commit and push straight to `main`. No PR needed (personal site). The site only needs a code change when the
  *design or structure* changes; adding lore is database-only.
- The key in `app.js` is the Supabase **publishable** key: public by design. Never put a secret/service key in this repo.

## Design (Jared's Figma, file `Ep5Mk1trEgBVAiElwmJLGZ`, frame "this one", node 1:65; keep it when editing the site)
Heavenly, professional fantasy. White background, **Cinzel Medium (500) for titles/labels, Lexend Regular (400) for everything else**, self-hosted in `fonts/`.
Palette comes from the Figma: rail `#F2EFF7`; blue event `#383764` (marker `#B5A7FF`), red `#5E2424` (`#FF6F72`), yellow/olive `#645D37` (`#F6C172`); black frames. Tokens at the top of `style.css`.
Everything animates with ease-out (`--ease` / `--e` = cubic-bezier(.16,1,.3,1)), CSS only, respecting `prefers-reduced-motion`.
Icons: only Tabler (`ic()`), diamonds/beaks are CSS (clip-path, radial gradients) because the Figma draws them.
No credits, "made by" lines or developer notes on the site.
**Structure**: landing (empty URL) = `#home` (the main menu); the Map is `#map`. Every page has the top-left diamond "Main menu" button (`#home` = menu with tiles).
Canvas pages (infinite, pan/zoom, `canvas.js` Viewport engine): **Timeline** (`timeline.js`, `canvas.css`) and **Map** (`map.js`).
They register in `window.PAGE_HOOKS` (`page, mount, unmount, refresh, canvas`) and `app.js` renders them. Script order: canvas.js, timeline.js, map.js, app.js.
Timeline: events (`timeline_events`: sort_order = place on the line, lift = signed px above(+)/below(-) the line, color blue|red|yellow, chapter_id = episode).
Each event can have an `icon` (any Tabler outline icon name, shown inside its label; picked with the searchable picker in the event editor, list in `icons/index.json`).
Episodes = `chapters` rows (frame_h = frame height); episode number = rank on the line, synced automatically (two-phase update because of UNIQUE(season,number)).
Collapsed episodes are remembered in localStorage `cn_collapsed`. Phone (<760px) turns the timeline vertical.
Map: `map_versions` (image + "as of episode"), `map_pins` (x,y in % of image), `location_versions` (a place's name/ruler/summary from an episode on),
`character_places` (where a character lives from an episode on). Characters page has search + class/place filters (`characters.class`).
Editing is admin-only and happens on the site (right-click / long-press on the timeline; pencil buttons elsewhere).
**Front end only shows Map, Timeline, Episodes, Characters** (Jared asked to hide gods, crowns, places, drafts, gallery, lore, production, updates and the open-questions list; their code/tables stay for reference, `SECTIONS` in app.js controls what is reachable).
Script colours: description and dialogue text black, character names inside dialogue light blue (`--blue-d`), (tone) grey (not italic), dialogue has a light-blue bar; description<->dialogue gets more spacing than same-type lines. Menu tiles use blue/red/green/yellow (green `#2E5442`/`#7FD3A0`). Keep the home premise under 40 words.
**Episodes page** (`#episodes`, `#episodes/ep-<chapter id>`): the script. Each episode shows its timeline events as colour tags and its frames (`script_frames`: chapter_id, body, sort_order).
Frame text format: a line that starts with `Name:` = dialogue (the old `- Name: text` still works; the editor saves dialogue as `- Name: text`; `speakerOf()` in app.js decides: 1-2 capitalised words or any known character, optional (tone), then `:`; commas/digits/long phrases never count; a leading `\` forces description; Backspace at the start of a dialogue line turns it into description and saves it with that `\`) (names as grey chips), `(…)` = tone (grey, not italic, `--grey`), anything else = description (black); character names become links to their sheet.
**Back button**: `navStack` in app.js; top-left Back goes to the previous place (the character sheet has no Back, only the pencil and X outlined squares).
The old Chapters page is gone (episodes live on the timeline).

## When Jared tells you lore
Write it to the database right away (insert/update), tell him in one or two lines what you saved, and
record decisions/open questions in `notes`. Don't invent facts he hasn't given; mark ideas as ideas
(`status='open'`, "working idea"). Check the new entry exists with a `select` after writing.

## Images (he attaches them from his phone)
Attached images appear on disk (the chat tells the path, usually `/tmp/.../images/N.jpg`).
1. `python3 scripts/add_image.py <source> characters/<slug>` (folders: `characters`, `places`, `chapters`, `gallery`;
   it fixes rotation, keeps transparency, shrinks and converts to WebP, and prints the path).
2. Store the printed relative path in the database, e.g.
   `update characters set portrait_url='img/characters/nemesis.webp' where slug='nemesis';`
   (extra art: `insert into images (url, kind, character_id, caption) ...`).
3. Commit the new file(s) under `img/` and push to `main`.
4. Confirm it shows (see below) and tell Jared.

## Verifying the live site
Use the environment **crownnemesis-world** (allows `jaredartt.github.io` and the Supabase host). Test with Playwright:
load the live URL at a phone viewport, check the cards/tabs, console errors and failed requests, and look at a screenshot.
Don't ask Jared to check things you can check yourself.

## Open design questions Jared still has to decide (see `notes`)
Rename Teneo or Vaneo (names too alike), the crowns' cost/counter, and the timeline gap (Teneo says 2 years of oppression
but Miah just died). Offer help structuring the lore: his is thin, so propose structure, don't dump content.

## Privacy: Jared does not care (Dec 2026)
The site is only for Jared and he does not mind if anyone sees it. Everything is shown: set `is_public = true` on every new note
(decisions, spoilers, to-dos, meta). No need to hide spoilers such as Roy's role. Also keep replies SHORT (about half a phone screen, no long bullet lists).

## Dark mode and timeline tools
- Dark mode follows the device (`prefers-color-scheme`). All colours go through CSS variables in `style.css` (`--bg`, `--ink`, `--soft`, `--line`, `--glass`, `--dot`…); the dark values are in the `@media (prefers-color-scheme:dark)` block at the end of `style.css`. Never hard-code `#fff`/`#000` for surfaces or text (only white text on coloured labels, and `#000` inside CSS masks).
- The timeline has no select/hand tool buttons any more: it is always in select mode. Mouse: drag on empty space = marquee, wheel/space+drag/middle-drag = pan. Touch: one finger pans, pinch zooms, tapping events adds to the selection once one is selected.
- Top-left: a dark-red rhombus with a Tabler crown (`#mm`, goes to the main menu, hidden on the menu) then the Back button. On the timeline the top bar also shows two white/black-outline rhombuses for undo/redo (`#top-tools`).
- Undo/redo (timeline.js, `TLH`): max 20 steps, stored as JSON in `site_settings.timeline_history` (so they survive reloads, sign-out and other devices). A step = rows that changed (before/after) in timeline_events, chapters, script_frames, timeline_event_characters, chapter_characters. Wrap any new timeline write with `const before = tlSnap(); … await tlCommit("Label", before)`. `timeline_events.id` and `chapters.id` are "generated by default" so undo can re-insert deleted rows with their old id.
- The timeline canvas is bounded (`tlBounds`, `Viewport.o.bounds`): about 0.6 screen beyond the first/last event and the highest/lowest label; it grows as events move outward.
- Phone timeline: the line is on the left and every event hangs on its right in one column (side/lift are only used on desktop; dragging on the phone only reorders and keeps `lift`). An expanded episode is an outline with a black vertical band on the left of the line holding its name and the collapse arrow. The selection bar is slim on phone (tap the title/arrow for details) so events stay tappable; once something is selected, tapping other events adds/removes them.
- A place chip in an event (`data-goto-map`) calls `goToPlace()` in map.js, which opens the map version that has that pin and centres on it. Character names in dialogue are grey `.who-link` chips without icon.
- Dragging one of several selected events moves them all together (same offsets while held; on drop they land next to each other in their old order, each keeping its offset from the dragged one). See `tlEvMove` / `tlPlaceHeld` / `tlDrop`.
- Favicon = red rhombus with the Tabler crown (`favicon.svg`, `favicon-32.png`, `favicon-192.png`, `apple-touch-icon.png`); the same logo (`.logo`) sits next to the title on the main menu. Undo/redo rhombuses must not change size on hover/press.
- Relationships: "Since" is now `relationships.since_chapter_id` (an episode picked from a list, shown as "Since Ep. N" on the character sheet); the old text column `since` is unused.
- Fold / unfold of an episode (`tlToggle`): the frame is ONE element per episode (`TL.frames` key `e<ep>:<run>`), so it morphs between the expanded frame and the folded block (phone: the black band widens into the block; the vertical title `.fr-tv` crossfades with the horizontal `.fr-t`). The toggled episode's frame and events get `x-in` / `x-out` for ~1.7 s, which enables the staged timings in `canvas.css` (events slide out of / into the block staggered by `--i`; stems grow from the label; diamonds last). Hidden (folded) events keep the stem's final rotation so it never spins. Phone band keeps `TL_BANDGAP` clear of the diamonds.

- **Shot references (experimental, Dec 2026)**: `shots.js` draws simple line-art camera-shot diagrams (one figure cropped: extreme close-up … long shot; side-view camera angles; over the shoulder; side view) under a frame whose description mentions the shot ("close up", "medium shot", "high-angle"…; dialogue lines are never searched). This is the one place where custom line-art SVG is allowed (Jared asked for it). To remove: delete `shots.js`, its `<script>` in `index.html`, the `shotRefs` call in `frameCard` (app.js) and the `.shots` rules at the end of `canvas.css`. (The Settings "Shot drawings" Show/Hide toggle was deleted in Dec 2026: the drawings always show.)

- **Live sync across devices (Dec 2026)**: `sync.js` (loaded after app.js) subscribes to Supabase Realtime over a raw WebSocket (topic `realtime:site`, Phoenix protocol v1) for every content table (all added to the `supabase_realtime` publication by migration `realtime_live_sync`; add any NEW table to that publication too). On any change the page re-reads the data (`load()`) and redraws in place (`syncApply`, `no-anim`, scroll kept, map pan/zoom kept via `MP.keep`) only if the data really differs (`syncSig`) and nothing is in progress (`syncBusy`: finger/mouse down, typing in a field, pop-ups, selected/edited frame, timeline/map/frame drags, this page's own writes counted in `WRITES` inside `api()`); otherwise it waits and retries. It also re-checks when the tab comes back to the foreground, on reconnect, and every 30 s if the WebSocket is down. Remove: delete `sync.js`, its `<script>`, the `WRITES` counter in `api()` and the `MP.keep` line in `mpReady`.

- **Frame editors are independent (Dec 2026)**: several editors can be open at once (Edit, Insert above/below, Add frame). Each ✓ / X / trash only touches its own frame: `frameSaved`, `frameClose`, `frameRenum` and `localChange` in app.js patch `D.frames` and the DOM in place (no `refresh()`/`renderSection()`), so other open editors keep their unsaved text. Never call `refresh()` from a frame action.
- Script editor spacing: typing the ":" that ends a speaker's name inserts the space after it immediately (`spaceAfterName` in `initScriptEd`); typing your own space right after doesn't double it; Backspace can still remove it. Only reacts to typed input (`ev.data`), so loading/editing existing text never adds spaces.
- **Highlight names (Settings, Dec 2026)**: Settings > "Highlight names" On/Off (`localStorage.cn_names`, `html[data-names]`, default On). Names MENTIONED in a frame (description, spoken words, inside `(tone)`) are `.men` (button with `data-open` in view, span in the editor) and turn `--blue-d` (palette light blue) unless `data-names="off"`; the speaker's own name at the start of a dialogue stays the grey `.who-link` chip. Built in `scriptInline` (`names(t, men)`).
- **Undo / redo (Dec 2026)**: (1) Inside a frame editor, Cmd/Ctrl+Z, Cmd+Shift+Z and Cmd/Ctrl+Y use the editor's own history (`edPush`/`edHistory` in app.js: snapshots of lines+caret, a burst of typing = one step, Enter / a line turning into dialogue = its own step; also answers `historyUndo`/`historyRedo` beforeinput from menus and phone keyboards). The browser's native undo can't be used because the editor redraws its HTML. (2) On the Timeline the same keys use the timeline history (`tlKey` -> `tlhStep`). (3) On the Episodes page (no editor open or focused) the same keys call `tlhStep` too and redraw: saving, adding, deleting and moving a frame are recorded in that history (`tlSnap` before, `tlCommit` after). `tlhLoad()` must have run before anything is pushed to `TLH` (`TLH.loaded`), or the stored history would be overwritten.


- **Story-part rhombus on frames (Dec 2026)**: every frame has `script_frames.chunk` (integer >= 1, migration `script_frames_chunk`). A rhombus left of "Frame N" shows it (`.s-ck`, Lexend 400 number, same grey as the label): outline with white inside, and each time the number changes along the episode it flips outline <-> solid (`chunkRuns`: run parity, so 1,1,2,2,3 = outline, outline, solid, solid, outline). Tap it (admin; a plain span otherwise) to open `#ck-menu`: buttons 1 ... highest+1 (the last one starts a new part); `chunkSet` saves it, repaints with `chunkPaint` (no refresh) and records "Change story part" in the undo history. A NEW frame takes the part of the frame it is inserted next to (`chunkFor`: above/below that frame, or the last frame for Add frame). A DRAGGED frame takes the part of the frame that now follows it (the one before it if it lands last). Episode 1 was set to 1 courtroom/Elevatia, 2 meeting Mako, 3 Mako tells the story, 4 resolution.

- **Columns by topic (Dec 2026)**: on an episode's page a button left of Settings (`#col-tgl`, Tabler `layout-kanban`, inside `#top-cols`, shown only on an episode with frames) switches `ui.cols` (saved in `localStorage.cn_cols`) between the single list and one column per topic number (`script_frames.chunk`): `colsHtml`/`colHtml`/`framesByChunk` in app.js, CSS at the end of `canvas.css`. The columns sit on the page like a big image: the WHOLE page scrolls up/down and left/right (no inner scrollers; `html:has(body.cols-mode)` re-enables horizontal scroll, `body.cols-mode .top` becomes fixed, `.cols-on.wrap` is `width:max-content`). Each `.s-col` is `clamp(280px,32vw,440px)` wide; the topic rhombus is only in the column header (the per-card rhombus is hidden in this mode). Phone (<760px): only the `.cur` column is shown (`colsGo`), two arrow buttons (`#col-prev`/`#col-next`, hidden on desktop) sit left of the button and the new column slides in (`col-in-next/prev`); the Sign in button is hidden in this mode at <=520px so everything fits. Same cards, thinner; the "From the timeline" tags are not shown in this mode. No drag-reorder in columns (the drag code skips `#s-cols`): frame menu "Move up / Move down" (`frameMove`, within the topic) and "Topic" (opens `#ck-menu`) instead; `colPlace` moves a card to its column in place (open editors survive) and `colsTidy` (called from `frameRenum`) refreshes counts / removes empty columns. Each column has an "Add frame" button (the insert-below flow, so the new frame joins that topic). The toggle refuses to switch while a frame editor is open (it would lose the text).
- **Everything that moves glides (`flipRun(fn)` in app.js)**: it measures all `.s-frame, .s-col, .col-add, #s-add` before and after running `fn` (the DOM change) and animates only those that ended up somewhere else (translate, .45 s, `cubic-bezier(.16,1,.3,1)`, columns first and cards relative to their column). Used for opening / closing / saving / deleting a frame editor, inserting, moving, changing topic (single list and columns). Wrap any new frame DOM change in it. Drag-reorder in the single list has its own glide.
- **CSS gotcha**: `--e` is only defined inside `.cv` (canvas pages). On the other pages use `var(--ease)` (defined on `:root`); a `var(--e)` there silently drops the whole `animation` / `transition` declaration.
