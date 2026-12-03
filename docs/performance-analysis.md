# Performance analysis (Phase 1 baseline, Phase 2 proposals)

> **Note (2026-11-17).** A record of its date: the project folder holds no git repository today, so the branch, tags and commits named here cannot be looked up there.
> The numbers were measured with Edge; the tools now drive Chrome, so new runs are not comparable with them. The small
> test demo `Match_mp_strike_nxzWi1lO.dm_1` is no longer in `demos/` (`tools/bench/README.md` names today's).

2026-11-09, branch `perf-optimisation`, three.js r187. Machine: the development PC (NVIDIA T400, Edge 157 headless with
the real GPU). Tools: `tools/bench/` (README there): `bench.py` (all numbers below), `quality.py` (the reference
pictures and data), `profile.py` (CPU profiles), `report.py` (tables). Full tables: `tools/bench/out/baseline/bench.md`.

## Baseline in short

| area | measured | verdict |
|---|---|---|
| Page load | 55 requests, 316 KB gzipped (755 KB decoded), usable after 115 ms (local) / 1.7 s (50 Mbit/s, 20 ms, HTTP/1.1 test server; Pages uses HTTP/2), no long tasks | small already |
| Demo analysis | 1.6 MB demo 0.14 s, 19.1 MB demo 1.4 s in the worker (73-92 ms/MB). Of the main-thread run of the large demo: bare decoding (Huffman, deltas) 0.32 s, the collector (collect.js) 1.46 s, the analysis (build.js and the rest) 0.43 s; result clone 0.18 s | collector dominates |
| Demo load, 2D | shown and drawn after 0.19 s (small) / 1.28 s (large); one 85 ms long task | fine |
| Demo load, 3D | first 3D frame 6.8-8.3 s after the file (local), 13.3-14.9 s (cable); **one main-thread task of 4.3-5.9 s** (warm browser caches: 2.0-3.1 s); 1,245-1,337 requests, 36-38.5 MB transferred | **the biggest problem** |
| 2D view | frame 1 ms p50, JS 0.4 ms; with trails + grenades + heatmap 1.6 ms p50, 19 ms p95 (heatmap repaints); scrubbing 3.8 ms (default), 19 ms (heatmap) | fine, heatmap spikes |
| 3D view | first person 1x: 54-65 fps uncapped, frame 15.4-17.9 ms p50 and **33-35 ms p95** (JS 13.5-16 ms + GPU 10-12 ms); 435-628 draw calls, 0.4-0.7 M triangles; first 8 s after the first frame: 10-15 frames > 50 ms, the longest 1.1-5.1 s; scrub 40-55 ms p50 | JS-bound, misses 60 Hz |
| 3D paused | first person (the default camera): **998 ms of main-thread work per second, ~340 renders/s** - it renders continuously while nothing changes; free camera 12 ms/s; 2D 11 ms/s | waste |
| Memory | JS heap 1.6 MB empty, 253-340 MB with a 3D demo; textures ~370-390 MB GPU; renderer process 0.7-0.8 GB, GPU process 1.1-1.3 GB. No growth from demo to demo (strike 253 -> 256 MB, crash 277 -> 278 MB); +39 MB after 5 min playback (caches, returns on the next demo) | no leak |
| CPU 4x slower | 3D: first frame after 15.2 s, one 7.7 s task; first person 29 fps (JS 27 ms). 2D: 4-6 ms frames | 3D suffers |

Quality reference (`quality.py capture baseline`): JSON exports of the 6 test demos + SHA-256 of every typed array and
of the derived data, 225 2D pictures (6 demos x 4-6 times x 6 layer settings, + DPR 2), panel text at each time, and
44 3D pictures (4 maps x 11 cameras, each rendered 5 times). Two captures of the same code: JSON, digests, text and
all 2D pictures identical; 3D pictures differ by the GPU's own render-to-render variation (alpha-tested foliage edges,
mostly by 1 level, up to ~180 pixels of 1.44 M) - the 3D check counts a pixel as different only when it matches none
of the base's 5 renders of the same state. With that, two captures of the same code differ by at most 158 pixels per
3D picture (0.012 %, PSNR >= 77 dB; by 1-2 levels, a few isolated foliage pixels by up to 27): this is the noise floor
a change has to stay within (and the differences have to look like it: foliage edges, nothing else).

Measurement notes: the test server speaks HTTP/1.1 (6 connections), GitHub Pages HTTP/2 (checked: all requests
`h2`), so the "cable" numbers overstate the cost of the 3D view's ~1,300 requests. Frame times are measured with the
frame rate uncapped (`--disable-frame-rate-limit`), so they show the work, not the display's 60 Hz. DevTools' CPU
throttling slows the page's main thread. The 3D view's frame times follow the GPU's load: runs are compared back to
back on the same machine.

## Where the time goes

**3D start (one 4.3-5.9 s task).** CPU profile of opening the strike demo in 3D (`profile.py load3d`): three.js
`onFirstUse` 5.2 s (the first frame waits for ~77 shader programs to compile and link: ANGLE turns them into D3D11
shaders), `texSubImage2D` 1.7 s (the first frame uploads ~440 textures, decoding the WebP images on the main thread
as it goes), the trace BVH 0.48 s (trace.js), controllers 0.5 s. The programs are genuine variants (per material:
normal / specular / detail map, primary light, alpha mode, side). Experiment: `compileAsync` (parallel compile) before
the first frame: the frame still blocked 1.7 s instead of 2.9 s (39 programs, caches off) - ANGLE finishes part of
the work at the first draw. A returning visitor (the browser's shader and HTTP cache warm): 2.0-3.1 s.

**3D frame (JS 13.5-16 ms).** Per first-person frame: 4 render passes (2 shadow, main, first-person weapon); the main
pass 8 ms for ~400 draws; 2,908 scene objects (2,076 bones), 2,836 with automatic matrices, recomputed in **every**
pass (three.js updates the scene graph in each `render()`): `updateMatrixWorld` + `multiplyMatrices` + `traverse` ~11 %
of the frame's samples. Per frame ~1,600 `bindTexture`, 30 `texSubImage2D` (bone textures, once per pass), 1.2 MB of
buffer uploads - of which ~560 KB are the 3D overlay lines' full 20,000-vertex buffers (effects.js) while a few
lines are drawn. Experiment (scratch, in the page): one scene-graph update per frame: JS -1.4 ms (14.2 -> 12.8,
13.2 -> 11.8 ms p50); one bone upload per frame: no measurable gain. The JS (~14 ms) plus the browser's own work
nearly fills a 60 Hz frame, so frames miss vsync: p95 ~2 x p50.

**3D paused.** cameras.js `tick()` returns "changed" for the follow and first-person cameras on every call
(cameras.js:161, :167), so the view renders every animation frame while paused.

**Analysis.** collect.js per snapshot: script entities (`onScriptEntity` + `scriptState`: a 24-field array built for
every script entity in every snapshot, then compared), `doEntities` (a Set and a Map per snapshot, a regular expression
on the model name of every entity), `push`, `R()` rounding. WebAssembly would only touch the bare decoding (16 %).

**2D.** Already redraws only on change and draws ~1 ms. The heatmap: a backward seek accumulates again from the range
start (16 ms per seek with "up to now"), and its blur is recomputed when points are added (12 ms spikes).

## Proposals

Expected gains are estimates from the measurements above; each step is measured again after it is built (bench.py)
and checked against the quality reference (quality.py), and reverted if it gains nothing or changes anything.

| # | proposal | area | bottleneck it addresses | expected gain | quality impact | risk | effort |
|---|---|---|---|---|---|---|---|
| 1 | **Render only when something changes while paused**: the follow / first-person cameras report a change only when their pose changed; the per-frame preparation (camera target, first-person weapon) skipped when time and camera did not change; frames still render while anything moves or fades (shadow fades, X-Ray badges) | 3D | paused first person: 998 ms/s main thread, ~340 renders/s, GPU busy | idle ~1000 -> ~15 ms/s; GPU idle; laptop power | none (same frames) | low | low |
| 2 | **One scene-graph update per frame** instead of one per render pass (shadow, main, X-Ray, weapon), and static objects (props, script models at rest, effect groups) without automatic matrices | 3D | `updateMatrixWorld` ~11 % of frame samples | JS -1.4 ms/frame measured (~10 %), more with static matrices | none (same matrices) | low | low |
| 3 | **Upload only the used part of dynamic buffers** (overlay lines: 20,000-vertex buffers, 560 KB/frame; tracers; effect sprites) | 3D | 1.2 MB buffer uploads per frame | JS -0.3 to -0.6 ms/frame (estimate) | none | low | low |
| 4 | **Shader warm-up before the first 3D frame**: compile all programs in parallel (`compileAsync`) as soon as the map's materials exist, then draw the remaining variants in small slices over several frames (no task over ~100 ms) while the loading hint shows "preparing shaders"; also for players, effects, the first-person weapon when they load (today warmShaders runs only 300 ms after they are drawn). Firefox (no parallel compile): as now | 3D load | the 4.3-5.9 s task (5.2 s shader compile); first-view hitches (10-15 frames > 50 ms) | longest task 5 s -> < 0.2 s; first 3D frame about 1-2 s earlier; few hitches in the first seconds | none (same shaders; pictures checked) | medium | medium |
| 5 | **Textures uploaded while the map downloads** instead of in the first frame: `renderer.initTexture` as each image arrives, decoded off the main thread (`createImageBitmap` without premultiplication and colour conversion, as today's upload) | 3D load | `texSubImage2D` 1.7 s in the first frame | -1 to -1.5 s main-thread blocking; first frame earlier | needs proof (the decode path changes: pixel comparison) | medium | medium |
| 6 | **Trace BVH after the first frame** (in idle slices or a worker) | 3D load | trace.js build 0.48 s on the main thread | -0.5 s blocking at the start | none (same BVH) | low (idle) / medium (worker) | low / medium |
| 7 | **Start three.js and the 3D modules while the demo is parsed** (the import starts when a file is chosen, not after the analysis) | 3D load | 3D view made 0.25-0.5 s after the analysis | first 3D frame -0.25 s (local) to -0.5 s (cable) | none | low | low |
| 8 | **Fetch the map's 3D data while the demo is parsed**: the worker reports the map as soon as it has read the game state (the first kilobytes), the page starts the world, props and texture downloads in parallel with the rest of the analysis | 3D load | the 36 MB map download starts only after the analysis (0.5-1.4 s) | first 3D frame earlier by up to the analysis time (large demos ~1.3 s) | none | medium (a file opened during the load: cancel) | medium |
| 9 | **Collector without per-snapshot allocations**: script-entity states built only when a field changed, model names / bomb test cached per model index, no Set / Map per snapshot, cheaper change keys for hit markers / objectives | demo load | collector 1.46 s of the 19 MB demo's 2.1 s | analysis -25 to -40 % (large demo ~-0.4 to -0.6 s) | none (JSON export and digests identical: checked) | medium | medium |
| 10 | **Heatmap: checkpoints and painting only on change**: the accumulated counts kept at intervals so a backward seek continues from the nearest checkpoint; the blur only when the drawn counts change | 2D | scrub with heatmap 19 ms/seek; 12 ms repaint spikes | scrub ~19 -> ~5 ms; fewer spikes | none (same counts: pictures checked) | low | low-medium |
| 11 | **Minimap images as lossless WebP** (assets/maps/*.png -> .webp, identical pixels: checked for all 25) | load | 0.2-1.4 MB PNG per map (2D background, 3D HUD minimap) | repository 20.1 -> 11.8 MB (-41 %); ~0.5 MB less per demo load | none (pixel-identical, checked) | low | low |
| 12 | **Stop the playback clock of a closed demo** (each Playback keeps its animation-frame loop forever) | general | one rAF loop per demo opened before | tiny CPU per earlier demo | none | low | low |
| 13 | (optional) **Cache the analysis in the browser (IndexedDB)**, keyed by the file's SHA-256 + a hash of the parser's code: reopening the same demo skips the analysis. Stores ~3-40 MB per demo in the browser's site storage (a "clear" button in Match info) | demo load | 1.4 s analysis of a large demo on every open | reopen: analysis 1.4 s -> ~0.3 s | none (same data; checked) | medium | medium |
| 14 | (optional) **Release the images' CPU copies after their GPU upload** | memory | renderer process 0.7-0.8 GB | -200 to -300 MB RAM (estimate) | none | medium-high (re-uploads after context loss, a texture changed later) | medium |

Found on the way (a behaviour fix, not performance - for your decision): **requests cancelled by the browser.** In
headless Edge the browser cancels a batch of the 3D view's requests now and then (`net::ERR_ABORTED`, `canceled`,
also with DevTools' network tracking off: 1 of 4 loads of the citystreets demo). Textures recover (loadTexture tries
again), but `maps3d/_hud/hud.json` has no retry: the first-person HUD then draws without its images (minimap frame,
player arrow, objective markers, crosshair images) for the rest of the session, silently. Proposal 15: one shared
fetch with retries (as loadTexture) for the one-shot data files (hud.json, manifest.json, viewmodels.json, the effects
and sound lists) and a console warning when one is given up. Low risk, low effort. The cause of the cancellations
themselves (a browser decision, in batches) is not known yet.

Not proposed, no or too little gain (no quality cost): WebAssembly for the parser (the bare decoding is 16 % of the
analysis); one bone-texture upload per frame (measured: no gain); transferring the analysis result as typed arrays
(its clone is 0.18 s of a large demo; the export's data shapes would change); a service worker (Pages' 10-minute cache
with revalidation works; the map data already has content-hash URLs; a worker adds stale-code risk); fewer requests by
packing textures (Pages serves HTTP/2); layered 2D canvases / OffscreenCanvas for 2D (2D draws in ~1 ms); 3D rendering
in a worker with OffscreenCanvas (no quality cost and would free the main thread, but very high effort and risk: the
view's labels, HUD and input are DOM).

Larger idea for later, measure first: **world culling by the map's cells** (the world is one mesh; three.js cannot
cull its parts, so everything behind the camera is drawn: 0.4-0.7 M triangles, GPU 10-12 ms). Culling by the exported
DPVS cells / portals would draw only what can be seen - no quality cost when it culls only hidden parts, but high
effort and risk (more draw calls if the chunks are small; exactness of the visibility).

## Not recommended (would cost quality)

| idea | gain | why not |
|---|---|---|
| GPU-compressed textures (BC7 / ETC2 / Basis via KTX2) | GPU texture memory ~390 -> ~100-130 MB, faster uploads, smaller downloads | lossy; lightmaps (the primary one must be lossless), normal maps and the game's alpha cut-outs would change visibly |
| Pixel ratio cap / dynamic resolution | GPU -30 to -60 % on HiDPI screens | lower resolution |
| Lower shadow-map resolution or updating the moving casters' shadows less often | GPU -1 to -2 ms | softer / lagging shadows |
| Fewer shader variants by branching on uniforms | compile time maybe halved | the shaders' code changes (and ANGLE's divergent-branch issue with texture reads) - risk of visible differences |
| Animating distant or off-screen players at a lower rate | JS -0.5 to -1 ms | coarser motion when they come into view |
| MSAA off | GPU -10 to -20 % | jagged edges |
| Fewer effects / sprites per frame | GPU and JS in smoke and explosions | fewer effects |
