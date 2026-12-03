# Pre-launch review (2026-10-28)

> **Note (2026-11-17).** A record of the review before the site went live; it is not updated. It describes the project of
> that day: 69 demos in two folders, Edge as the test browser, and a `_review/` folder with the test scripts that is not in
> the repository.

Phases 1-3: tests and review only - no project file was changed (this report is the only new file;
the test scripts and their outputs are in `_review/`, not part of the site). Phase 4 (fixes) waits for
the confirmed IDs, Phase 5 (unused code and data) follows after it.

## 1. Recommendation: **No-go - two blockers, both small to fix**

| Blocker | Why |
|---|---|
| **D1** The site is not deployed | GitHub Pages still serves the version of 2026-10-22: no redesign, no X-Ray, no custom maps, no Graphics popover, no module diagnosis. 1,737 files differ (`check_deploy.py check`); `check_imports.py --url` finds 8 files missing. |
| **M1 / M2** Memory leaks | Every 3D view and every demo stays in memory: after 6 demos and 13 graphics rebuilds the tab holds 20 3D views and 6 replays, **774 MB of JS heap** (115 MB for one demo), and the old demos' playback loops keep running (CPU). A user who opens several demos in one tab will slow down and eventually run out of memory. |

Recommended before launch as well (each S): **D2** (what to publish, `_review/` out), **M3** (effect model
textures), **S1** (`?demo=` only from the site), **S2** (Content-Security-Policy), **U1** (Open demo by
keyboard), **U4** (file:// message). Everything else can follow the launch.

Works well (no finding): all 69 demos in 2D and 3D, every option, the exports, invalid files, the fuzzing,
the XSS review, Firefox - see section 3.

## 2. Findings

Severity: critical / high / medium / low. Effort: S (hours), M (a day), L (more).

| ID | Category | Severity | Description | Steps to reproduce | Affected files | Proposed fix | Effort |
|---|---|---|---|---|---|---|---|
| D1 | deployment | **critical** | The live site runs the code of 2026-10-22; nothing since is pushed (redesign, X-Ray, Graphics, custom maps mp_coastal / mp_manorhouse / mp_marketcenter, the car-colour materials, the module diagnosis, the fonts). The old version itself works on Pages (2 demos, 2D and 3D, clean console). | `py tools/check_deploy.py check --url https://tipsyspit.github.io/cod4-demo/` -> 1,737 mismatches (1,196 `_textures`, 306 `_characters`, the 3 new maps, 22 code files, fonts); `py tools/check_imports.py --url ...` -> 404 for `js/app/infoHint.js`, `js/app/moduleCheck.js`, `js/view3d/graphics.js`, `assets/maps/usermaps.js`, the 4 fonts | the whole site | push the complete folder (after D2), then both checks | S |
| D2 | deployment | high | Publication scope not decided: `_review/` (test scripts, outputs, ~30 MB) is not in `.gitignore`; `design-proposals/` (18 MB), `docs/screenshots/` (13 MB) and `tools/` (1.7 MB, incl. the test pages `tools/validate/*.html`) would be published. The site is 928 MB - the Pages limit is 1 GB. | `du -sh --exclude=demos --exclude=_review .` = 928 MB | `.gitignore` | `/_review/` into `.gitignore`; decide whether `design-proposals/` and `tools/validate/` belong on the site (a `.gitignore` or a Pages workflow that copies only the site) | S |
| D3 | deployment | low | Pages caches 10 minutes and the scripts are not versioned: right after a push a browser can combine an old and a new module (seen locally: "C4.ui.segmented is not a function" - an old `dom.js` with the new `view3d.js`) until the copies expire. | update the site, reload within 10 minutes of a previous visit | `index.html`, module imports | a version query on the `<script>` / `<link>` URLs of `index.html` and on the dynamic imports (`view3d.js`, `exportVideo3d.js`) | M |
| D4 | deployment | low | A data file request that fails once is not retried (`data.js` - `characters.js` retries): seen once in 69 local runs (`maps3d/mp_backlot_x/cells.bin`: "Failed to fetch") - that map load then had no reflection probes. | load all 69 demos from a busy local server (sweep) | `js/view3d/data.js` | retry `fetchData` on a network error (2 x, 300 ms back-off) | S |
| D5 | deployment | low | `check_deploy.py check` reports `index.html` as "the site serves an HTML page instead of the file" - a false positive (it is an HTML page). | the check above | `tools/check_deploy.py` | skip the HTML-page test for `.html` files | S |
| M1 | memory leak | **high** | A 3D view is never released after a Graphics change or a new demo: its scene's geometry arrays, the renderer object, DOM label layer stay in memory (the WebGL context itself is lost, GPU memory freed). +37 MB JS heap per Graphics change; 20 `View3D` / `WebGLRenderer` instances alive at the end of the test (one shown). Causes: the `ResizeObserver` of the stage is never disconnected; the free camera's `keyup` / `blur` listeners on `window` are never removed (`Cameras.dispose` only disposes the OrbitControls). | open a demo in 3D, change a Graphics option 5 x (or open 5 demos) -> heap +37 MB each, `Runtime.queryObjects(View3D.prototype)` grows by one each time | `js/view3d/view3d.js:122`, `js/view3d/cameras.js:99-100, 154` | keep the observer and disconnect it in `destroy()`; remove the window listeners in `Cameras.dispose()` | S |
| M2 | memory leak | **high** | A demo is never released when the next one is opened: its `Replay`, `View2D`, `MapRenderer`, `Timeline` (with all positions, ~50-70 MB per demo) stay in memory, and its playback loop keeps requesting animation frames for ever (+145 callbacks / s per opened demo, measured 289 -> 1,012 after 5 demos). Causes: `Playback` has no stop (destroy sets `active = false`, the loop goes on); the 2D renderer's `mousemove` / `mouseup` listeners on `window` and its `ResizeObserver`; the timeline's and the details lists' `ResizeObserver`s. | open 5 demos one after another -> 6 `Replay`s alive, heap +60 MB per demo, rAF callbacks / s grow | `js/c4/ui/map/playback.js` (loop, `:104`), `js/c4/ui/map/renderer.js:35, 122, 128`, `js/c4/ui/dom.js:203`, `js/app/replay.js destroy()` | a `stop()` in `Playback` (flag + `cancelAnimationFrame`), `dispose()` for the renderer, the timeline and the virtual list (listeners off, observers disconnected), called from `Replay.destroy()` / `View2D.destroy()` | M |
| M3 | memory leak | medium | Effect models (shell casings, debris) are pooled, but every new pool entry gets its own light-grid texture (4 x 4 x 4) and cloned materials, and the textures are never disposed (not even in `destroy()`). The pool grows to the busiest moment seen: GPU textures 713 -> 3,592 in 2.5 min of random seeking (+1.8 per seek; 269 of 280 new textures are these), JS heap +16 MB. | 3D, Players: Models, seek to random times for a few minutes -> `renderer.info.memory.textures` keeps rising | `js/view3d/fx.js:1401, 1659` | dispose `userData.lg.uLgVolume.value` with the pooled meshes (and on destroy); cap the pool per model, or one lighting per model instead of per instance | S |
| P1 | performance | low | The default preset needs 15.5 ms GPU time per frame on an entry-level card (NVIDIA T400, 1920 x 1080, full lobby, p90 27.5 ms) - 45-60 fps; *Lighting: Simple* halves it (6.8 ms). No setting is chosen automatically. | section 4 | - | optional: a hint in the Graphics popover when frames are slow, or start with *Simple* on slow GPUs | M |
| S1 | security | medium | `index.html?demo=<url>` fetches any URL (cross-origin when the other server allows CORS): a link can make a visitor's browser download and parse a file chosen by someone else, shown under the site's name. cod2-demo accepts only a file on its own site. | `index.html?demo=https://example.org/x.dm_1` | `js/app/main.js:448-453` | accept only same-origin paths (as cod2-demo) | S |
| S2 | security | medium | No Content-Security-Policy. A strict one fits (no inline scripts except the import map, no inline styles or handlers): `default-src 'self'; script-src 'self' 'sha256-Mne3CI18ZSns61UE2acmcxBJb8wPiixDKJMLGynStww='; worker-src 'self' blob:; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'` (the hash is the import map's - recompute when it changes; the CDN alternative would need its host in `script-src`). GitHub Pages sends no CSP header, a `<meta http-equiv>` works. | - | `index.html` | add the meta tag; check the 69 demos, exports and workers with it | S |
| S3 | security | low | The CDN alternative in `index.html` (a comment) has no Subresource Integrity - only relevant if someone switches to it. The shipped `vendor/three` files are the unmodified npm builds (SHA-256 equal to npm / jsDelivr three@0.170.0, MIT licence included). | - | `index.html` (comment) | if the CDN is ever used: the import map's `integrity` entries | S |
| S4 | security | low | Dead code builds a `<script src>` from a demo's map name (`C4.sight.load`, from cod4-demo) - not called anywhere, so not reachable today. | `grep -rn "sight.load" js` | `js/c4/analysis/sight.js:81-99` | remove in Phase 5 | S |
| S5 | security | low | Local development paths in published docs and tool defaults (`C:\Claude\...`, `C:/Games/...` in `docs/findings.md`, `docs/validation.md`, `README.md`, `tools/export/*.py`, `tools/validate/validate.js`) - no user name, no secrets. Player nicknames from the demos appear in `docs/` and `design-proposals/` (public in-game names). | `grep` (section 3) | docs, tools | optional: neutral placeholders (`<game>`, `<demos>`) | S |
| U1 | UX / accessibility | medium | "Open demo" (top bar) and "choose a file" (drop zone) cannot be reached with the keyboard: a `<label>` around a hidden file input is not focusable - a keyboard-only user cannot open a demo. | Tab through the page: the 69 stops skip both | `index.html`, `css/styles.css` | `tabindex="0"` + `role="button"` and Enter / Space opening the input (or a real `<button>`) | S |
| U2 | accessibility | low | The *Range* and *Speed* selects of the player bar show no focus ring: `select:focus { outline: none }` overrides the global `:focus-visible` ring. | Tab to the player bar | `css/styles.css:184` | `select:focus-visible` keeps the outline | S |
| U3 | accessibility | low | The kill feed rows are clickable (jump) but not focusable. | Tab | `js/app/replay.js` (feed rows) | `tabindex="0"`, `role="button"`, Enter | S |
| U4 | UX | medium | Opened from disk (`file://`), the page shows the drop zone, but nothing works and nothing says why (the modules are blocked; only the console says so). | open `index.html` by double-click, drop a demo: nothing happens | `index.html` | a small classic script (CSP-compatible, own file): on `file:` show a banner "serve the folder: py -m http.server" (README) | S |
| U5 | UX | low | 3D name labels and X-Ray badges near the top edge slide under the score pill and the 3D kill feed (glass: visible through it). | 3D, follow camera on mp_strike 10:05 with X-Ray "Players + names" (Edge and Firefox) | `js/view3d/actors.js` / `css/styles.css` | keep labels below the pill's area, or fade them where a panel covers them | S |
| U6 | logging | low | An invalid file (the user's mistake, handled with a clear message) is logged with `console.error` and its stack; cod2-demo logs it as a warning. | open a PNG renamed to .dm_1 | `js/app/main.js` (`fail`) | `console.warn` for rejected files | S |

## 3. Test coverage

**Where:** locally (`py -m http.server`, the project and the 69 demos of `C:\Claude\cod4-demo\demos` served from
`C:\Claude`) and https://tipsyspit.github.io/cod4-demo/ (the deployed 2026-10-22 version). Driven from Python
over the DevTools protocol (`_review/cdp.py`; headless Edge 155 with the GPU, NVIDIA T400) and WebDriver BiDi
(`_review/ff.py`; Firefox 159). Every run records the console, exceptions and failed requests.

| Area | Tested | Result |
|---|---|---|
| All demos | the 69 demos (35 + `infes/` 34; mp_strike 23, mp_backlot_x 17, mp_crash 11, mp_cluster 8, mp_crossfire 5, mp_citystreets 5 - the six maps with demos, incl. the usermaps mp_backlot_x and mp_cluster): parse + validate (`validate.html`), 2D with every layer + heatmap + playback, 3D with models, X-Ray *Players + names*, follow camera, playback (`_review/sweep.py`), 3D start (`start3d.html`) | 69 / 69 ok; console clean except one transient request (D4); 3D start 0.5-7 s (median 2.7); longest demo 72 min (`20260924_inf_vs_bravo_strike`), full lobby 12 players (`Match_mp_crossfire_Q4yUjGvh`) |
| Maps without demos | the 20 other stock maps and mp_coastal / mp_manorhouse / mp_marketcenter: data checks only (`check_imports`, manifest, mapcheck earlier) - no players to show | not testable with players |
| Open / load | empty state, *Open demo* (a real file via the input), drag & drop, the drop zone's input, a second and third demo over the first (2D and 3D) | ok - old WebGL context lost, worker terminated, blob URLs revoked; but see M1 / M2 |
| Invalid files | empty, 64 KB random, text, PNG renamed, cut to 2 KB, cut to 30 %, 4 KB flipped | clear message for the 5 unreadable ones within 1 s; the cut / damaged demo loads what is readable; the page stays responsive (timer latency ≤ 12 ms); console.error (U6) |
| Match info / details / JSON | score pill, info popover, final score toggle, 4 tabs (rows), sorting, event click (jump), Esc; Export JSON parsed: 6.7 MB, 34 keys, 10 players, 119 kills, positions omitted, no local path | ok |
| 2D | every layer (names, trails, kill lines, last known, smoke, frag, flash), heatmap (6 categories, team / side filters, off), zoom / pan / rotate / double-click reset, select / eye / team / All / None, drawer hide / fold, stats popup | ok |
| 3D | 4 cameras, key C, reset view, players Simple / Models, props Models / Low / Boxes / Off (1.26 M -> 0.34 M triangles), X-Ray 3 modes + key X, kill feed + kill icons, sound on / off, the Display popover | ok |
| Timeline | play / pause (2.0 s in 2 s), speeds 0.5 / 1 / 2 / 4 (exact), scrubbing (monotonic), 17 ranges, marks I / O, feed sync (current row = last event), feed click | ok |
| Graphics | every value of Lighting / Sun shadows / Reflections / Effects (each a rebuild: one stage, shadows as set), stored, URL override (earlier) | ok (each rebuild leaks the old view: M1) |
| Video export | the 9 cases of `export3d.html` (MP4 / GIF / WebM fallback / cancel; decoded frame by frame: 0 flicker, 0 black frames, 22-50 ms per frame), 2D MP4 + GIF, 3D MP4 with X-Ray *Players + names*, 2 exports + 2 cancels in the memory run | ok |
| 2D ↔ 3D | 10 x while playing, 20 x in the memory run | ok, one 3D stage |
| Storage blocked | `localStorage` / `sessionStorage` throwing (private / blocked): load, 2D, 3D, X-Ray, drawer | ok, no error |
| Error handling | map data blocked (fallback: the minimap as ground, message), three.js blocked (message names the file), a module blocked (message names it), `file://` (U4), CDN blocked / offline (earlier today: vendor works offline; the CDN map names the CDN file) | ok except U4 |
| Fuzzing | 69 mutated demos through the parser worker (truncations, random bytes, bit flips, record lengths 2^31-1 / -8 / 2^30, 0xFFFFFFFF words; 3 base demos) | 63 parse what is readable, 6 rejected with a message; 0 hangs, 0 crashes, slowest 2.2 s |
| XSS | every DOM write searched: no `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write` / `eval` / `new Function` in the app; names, clan tags, server names, map names, chat with colour codes go through `textContent` (`C4.ui.coloured` builds spans); map names reach URLs only through the `maps3d/index.json` allow-list (`resolveMap`) or fixed registries; file names of exports sanitised (`exportName.js`) | no issue |
| Third-party code | `vendor/three` SHA-256 against npm / jsDelivr, licences (three MIT, fonts OFL) | ok |
| Repository | secrets, tokens, user names, e-mails, local paths, `.gitignore` / `.gitattributes` | no secrets / personal data; S5, D2 |
| Browsers | Edge 155 (all of the above); Firefox 159 (load, 2D, 3D, X-Ray badges, playback, WebCodecs present; clean console; earlier today Firefox 158 passed the exports) | ok |
| Not testable | **Safari** (no macOS); mobile devices (only the narrow layouts in Edge); real user interaction with the system file dialog (DevTools sets the input like it); sound output itself (no audio device in headless: the context starts suspended) | - |
| Sizes | 1920 x 1080, 1440 x 900, 1366 x 768, 125 % zoom (1536 x 864 at DPR 1.25), plus 1024 / 390 px earlier (`_review/out/sizes`) | ok |
| Accessibility | names of every control (none missing), Tab order (69 stops), focus rings, popovers by keyboard (Esc returns the focus), `lang="en"`, contrast (earlier: text 16.3, muted 5.5, dim 4.6 : 1) | U1-U3 |
| Console | Edge itself logs `[FrameManager] Failed to get frame manager configuration` and an `edge://theme` request in headless mode - not the site's | clean otherwise |

## 4. Performance and memory

**Load times** (local server, Edge): parse 0.14-1.9 s per demo (0.68 s average, 69 demos); first 3D start
0.5-7 s (median 2.7 s; mp_crash and mp_citystreets the longest); live site: page 0.6 s, a demo 0.8-1.1 s,
3D 5.7-6.9 s.

**Frame cost** (mp_strike 10:00, all players, 1920 x 1080, NVIDIA T400; GPU time by WebGL timer query, frame
time while playing - the headless display runs at 144 Hz):

| Preset | GPU ms (median / p90) | Draw calls | Triangles | Frame ms (median) |
|---|---|---|---|---|
| Default (game lighting, sun shadows, reflections, all effects) | 15.5 / 27.5 | 2,115 | 1.53 M | 13.9-20.7 |
| Lighting: Simple | 6.8 / 15.5 | 971 | 1.26 M | 6.9 |
| Sun shadows off | 12.9 / 20.4 | 971 | 1.26 M | 13.9 |
| Reflections off | 14.5 / 24.7 | 2,115 | 1.53 M | 13.9 |
| Effects off | 15.1 / 45.5 | 2,113 | 1.53 M | 14.0 |
| All low | 8.5 / 14.4 | 969 | 1.26 M | 6.9 |
| Players: Simple | 14.2 / 38.4 | 2,301 | 1.33 M | 13.9 |
| X-Ray: Players | 15.7 / 27.3 | 2,175 | 1.69 M | 14.0 |
| X-Ray: Players + names | 16.1 / 43.4 | 2,175 | 1.69 M | 14.0 |
| 2D, playing, every layer | - | - | - | 6.9 |

Per demo (sweep, orbit overview): 0.94-1.37 M triangles, 467-1,684 draw calls.

**Memory** (one tab, JS heap after a forced GC; instance counts by `Runtime.queryObjects`):

| After | JS heap | 3D views alive | Replays alive | DOM nodes | Listeners | rAF callbacks / s | GPU textures (current view) |
|---|---|---|---|---|---|---|---|
| one demo in 3D | 115 MB | 1 | 1 | 3,728 | 452 | 289 | 748 |
| 9 Graphics rebuilds | 411 MB | 11 | 1 | 14,589 | 729 | 288 | 838 |
| + 5 demos (one after another) | 588 MB | 16 | 6 | 33,408 | 3,186 | 1,012 | 713 |
| + 2D ↔ 3D x 20 | 594 MB | 16 | 6 | 33,408 | 3,186 | 1,008 | 760 |
| + Simple / Models x 10, X-Ray x 12 | 594 MB | 16 | 6 | 33,408 | 3,186 | 977 | 761 |
| + 4 Graphics rebuilds | 742 MB | 20 | 6 | 37,726 | 3,290 | 1,008 | 713 |
| + 2 exports, 2 cancelled | 748 MB | 20 | 6 | 37,755 | 3,342 | 1,008 | 817 |
| + 3 min scrubbing and playing at 4 x | 777 MB | 20 | 6 | 37,778 | 3,351 | - | 2,240 |

Released correctly: the WebGL contexts (19 of 20 lost), the parser and GIF workers (7 / 7 terminated), the blob
URLs (0 left), no intervals left; 2D ↔ 3D, the player modes, X-Ray and the exports add nothing. Leaking: M1
(3D views), M2 (demos and their playback loops), M3 (effect model textures: +1.8 per seek, 713 -> 3,592 in 2.5 min).

## 5. Status

| ID | Status |
|---|---|
| all | reported - waiting for the IDs to fix |
