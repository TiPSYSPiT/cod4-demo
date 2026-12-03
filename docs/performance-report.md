# Performance work - final report

> **Note (2026-11-17).** A record of its date: the project folder holds no git repository today, so the branch, tags and commits named here cannot be looked up there;
> the worktrees `cod4-demo-base` and `cod4-demo-prev` are gone too (the A/B tools take the other version's folder as
> `--a`), and the ZIP of section 1 unpacks under the project's name of that day, `cod4-demo3d`. The numbers were measured
> with Edge; the tools now drive Chrome.

2026-11-10. Branch `perf-optimisation` (not merged). Details: `docs/performance-analysis.md` (baseline, proposals),
`docs/changes-perf.md` (every step), `tools/bench/README.md` (the tools). Raw results: `tools/bench/out/` (not in git).

## 1. Backups and how to restore them

| backup | where | restore |
|---|---|---|
| git tag | `backup-before-perf-20261109` on commit `5c0cf0e` (branch `main`) in `C:\Claude\cod4-demo` - the project had no git repository; one was created for this work, with the project as it was as its first commit | `git checkout main` (main is unchanged), or `git reset --hard backup-before-perf-20261109` on any branch |
| ZIP | `C:\Claude\backups\cod4-demo3d_before-perf_20261109.zip` (2.8 GB; the whole folder incl. `demos/`, ignored files and `.git`; tested with 7-Zip) | unpack to `C:\Claude` (rename or remove the current folder first) |

The work is on the branch `perf-optimisation` (12 commits after the backup). Two git worktrees were made for the A/B
measurements: `C:\Claude\cod4-demo-base` (the backup tag) and `C:\Claude\cod4-demo-prev` (the step before); remove them
with `git worktree remove ../cod4-demo-base` and `git worktree remove ../cod4-demo-prev` (they hold a `demos` junction,
not copies).

## 2. Baseline vs. final

Measured on this PC (NVIDIA T400, headless Edge 157 with the GPU). The machine's own speed varied by up to 2x between runs
made minutes apart, so the comparisons are A/B runs of the baseline (worktree at the backup tag) and the final code back to
back; "single runs" are marked.

**Page load** (single runs)

| | baseline | final |
|---|---|---|
| requests / transferred (gzip) | 55 / 316 KB | 57 / 321 KB (+ retry.js, data.js: step 15) |
| usable, 50 Mbit/s cold | 1.70 s | 1.85 s (run-to-run noise of this number: about +-0.7 s locally) |
| long tasks | 0 | 0 |

**Demo analysis** (A/B, 3 rounds)

| demo | baseline | final | |
|---|---|---|---|
| 19.1 MB, in the worker | 1.18 s | 0.91 s | -23 % |
| of it: the collector (main-thread run) | 1.55 s | 0.90 s | -42 % |
| 1.6 MB, in the worker | 151 ms | 135 ms | -11 % |

**Demo load in 3D** (A/B, 2 rounds, a file chosen -> ...)

| map | first 3D frame (cold) | longest task (cold) | first 3D frame (warm caches) | longest task (warm) | every shot traced (cold) |
|---|---|---|---|---|---|
| mp_strike | 8.1 -> 5.5 s (-31 %) | 5.9 -> 2.6 s (-55 %) | 5.4 -> 4.3 s (-22 %) | 2.5 -> 1.6 s (-36 %) | 12.1 -> 8.8 s |
| mp_crash | 7.5 -> 5.1 s (-32 %) | 4.8 -> 1.8 s (-61 %) | 5.5 -> 4.6 s (-17 %) | 3.2 -> 1.2 s (-63 %) | 13.1 -> 9.6 s |
| mp_citystreets | 8.0 -> 5.3 s (-34 %) | 4.8 -> 1.8 s (-62 %) | 6.2 -> 4.9 s (-20 %) | 2.6 -> 1.4 s (-47 %) | 13.1 -> 8.6 s |

Transfer per 3D demo unchanged (36-38.5 MB, ~1,300 requests). In 2D the demo load is the analysis plus ~0.1 s.

**3D playback** (paired A/B: 6 pairs of 3-second recordings per row, median of the pairs)

| map, camera | JS per frame | frame time p50 | frame time p95 | fps (uncapped) | GPU | draw calls |
|---|---|---|---|---|---|---|
| strike, first person 1x | -6.6 % (13.6 -> 12.9 ms) | -6.4 % | -11 % (20.7 -> 16.7 ms) | +7.7 % | +0.4 % | = |
| strike, first person 4x | -7.4 % | -5.7 % | -47 % (34.3 -> 17.9 ms) | +8.8 % | +1.8 % | = |
| strike, follow | -7.6 % | -7.1 % | -8.4 % | +7.8 % | +7.0 % | = |
| strike, free camera turning | -4.8 % | -5.0 % | -5.2 % | +5.5 % | -4.7 % | = |
| crash, first person 1x | -12.9 % (13.6 -> 11.9 ms) | -10.0 % | -16 % | +12.5 % | -3.4 % | = |
| crash, first person 4x | -11.9 % | -8.5 % | -12 % | +11.3 % | -4.0 % | = |
| crash, follow | -12.4 % | -10.3 % | -35 % (24.9 -> 15.4 ms) | +12.3 % | +0.4 % | = |
| crash, free camera turning | -11.2 % | -13.4 % | -12 % | +14.8 % | -12 % | = |
| citystreets, first person 1x | -7.1 % (15.6 -> 14.4 ms) | -5.9 % | -4.6 % | +7.6 % | -0.4 % | = |
| citystreets, first person 4x | -8.1 % | -11.5 % | -1.3 % | +7.6 % | -1.1 % | = |
| citystreets, follow | -6.3 % | -5.3 % | -47 % (34.5 -> 18.1 ms) | +5.4 % | +0.1 % | = |
| citystreets, free camera turning | -5.4 % | -5.0 % | -4.9 % | +5.5 % | -5.1 % | = |

| 3D, single runs | baseline | final |
|---|---|---|
| paused in first person (the default camera): main thread | 998 ms/s, ~340 render passes/s | 41-47 ms/s, 0 render passes/s (all 4 maps) |
| first 8 s of the view: frames > 100 ms | 7-12 | 5-6 |
| programs, textures, geometry | 70-77, 369-390 MB, 28-35 MB | unchanged |

**2D** (A/B, 2 rounds): unchanged within noise (frame ~1 ms; with trails + heatmap p95 16.6 -> 14.8 ms, scrub with heatmap
22.6 -> 18.9 ms - no 2D drawing code changed; the 3D view no longer rendering in the background is the likely reason).

**Memory** (single runs): JS heap after a 3D load 253 -> 217 MB; no growth from demo to demo (strike 216.5 -> 216.6 MB when
loaded again); +40-75 MB after 5 minutes of playback (caches, given back with the next demo), as before.

**CPU 4x slower** (single runs): 3D load first frame 15.2 -> 11.6 s, longest task 7.7 -> 4.1 s; first person 29 -> 32 fps,
follow 33 -> 37 fps, free camera 34 -> 41 fps (p95 -10 .. -30 %); the large demo shown in 2D 1.67 -> 1.41 s; 2D JS per frame
-19 .. -44 %.

## 3. Implemented changes

| # | commit | change | measured gain (A/B against the step before) | quality |
|---|---|---|---|---|
| 1 | 8c67aa4 | 3D: a frame is drawn only when something changed (the follow / first-person cameras reported a change every frame) | paused first person 998 -> 24-42 ms/s, 0 renders/s | identical* |
| 2 | 9f71713 | 3D: one scene-graph update for all shadow passes; the props' matrices static | first person JS -5..-8 %, frame p95 -20..-35 % | identical* |
| 3 | a873cf6 | 3D: only the used part of the dynamic line / sprite buffers uploaded | JS -2..-4 % in playback | identical* |
| 12 | 3479816 | the playback clock of a closed demo stopped | 289 / 432 / 576 -> 289 / 288 / 288 rAF callbacks/s after 1 / 2 / 3 demos | identical* |
| 15 | 7207e50, d9f3b0c | retries for the one-shot data files and images (a fix) | HUD complete in 4 of 4 loads instead of 1 of 4; icons no longer replaced by text after a cancelled request | identical* |
| 4 | 6a30730 | 3D: the map's shaders compiled in parallel before its first frame | first 3D frame -35 %, longest task strike 6.1 -> 2.7 s, crash 4.9 -> 3.2 s | identical* |
| 6 | 000ae73 | 3D: every shot traced in slices of ~8 ms (was one task) | long tasks after the effects arrive -23..-90 % (crash 3.3 -> 0.33 s) | identical* |
| 9 | 9dfd745 | analysis: an unchanged entity's state is not rebuilt | 19 MB demo -26 %, collector -37 % | identical*, 73 / 73 demos byte-identical |

\* Proof (`tools/bench/check.py`, run after every step and on the final code): the JSON export of the 6 test demos
byte-identical, the SHA-256 of every typed array and of the derived data (heatmap points, samples, trails, grenades)
equal, all 225 2D pictures (6 demos x 4-6 times x 6 layer settings, + device pixel ratio 2) pixel-identical, the panels'
text at those times equal, and the 44 3D pictures (4 maps x 11 cameras incl. first person, follow, X-Ray, smoke) within the
GPU's own noise. Final code against the baseline: 3D most differing picture 235 px of 1.44 M, all pictures together
1,372 px, largest channel difference 11 - two captures of the unchanged baseline differ by up to 490 px in one picture and
1,565 px in all (alpha-tested foliage edges and edges behind smoke, by 1-2 levels). The parser change (9) was also checked on
all 73 local demos: export and every typed array byte-identical. The functional suite (`tools/audit/browser`: smoke,
bad files, HUD, scores, kill feed, POV, timeline incl. real fullscreen, notes, steps, touch, video export to MP4, extras,
polish) passed in Chrome and Edge.

## 4. Not implemented, and why

| proposal | result |
|---|---|
| 7 three.js loaded during the analysis | built, measured, **reverted**: no measurable gain (first 3D frame unchanged locally and at 50 Mbit/s; the 36 MB map download dominates) |
| 10 heatmap: faster blur (bit-identical) | built, **reverted**: no gain (scrub +4 %, JS p95 +33 % in the browser) - checkpoints were not useful either: painting is 8.8 ms of a 13 ms seek, accumulating 0.55 ms |
| 11 minimap images as lossless WebP | built, **reverted, your decision**: the files decode to identical pixels (checked), 19.2 -> 11.3 MB in the repository, -0.3 MB per 3D load - but the browser draws them with +-1 level differences on about a third of the pixels (PSNR 55 dB; decoding / colour path of WebP vs. the sRGB-tagged PNG). Visually indistinguishable, not pixel-identical |
| 4, variant: also drawing the scene off-screen before the first frame | measured faster (first 3D frame strike 2.8 s, longest task 1.0 s), **rejected**: 6 of 44 3D pictures differed afterwards (smoke and flames over geometry); cause not found |
| 6, variant: the trace hierarchy in a worker | **dropped**: no gain (a frame's own trace builds it first) and slower first frames in 2 of 6 A/B cases |
| 5 textures decoded / uploaded during the download, 8 map data fetched during the analysis, 13 analysis cache in IndexedDB, 14 image copies released after upload | not approved |
| WebAssembly parser, service worker, fewer requests by packing textures, OffscreenCanvas 3D in a worker, world culling by cells | not proposed / not done (too little gain or too much risk; see the analysis) |

Not recommended because they would cost quality (not built): GPU-compressed textures (GPU memory ~390 -> ~110 MB), a pixel
ratio cap or dynamic resolution (GPU -30..-60 % on HiDPI screens), smaller or slower shadow maps (-1..-2 ms GPU), merged
shader variants, a lower animation rate for distant players (-0.5..-1 ms JS), MSAA off (GPU -10..-20 %), fewer effects.

## 5. Risks, limitations and open points (your decision)

- **Merge**: `perf-optimisation` is not merged into `main`, and nothing was deployed. The local git repository is new; the
  GitHub repository (deployed by its Actions workflow) is separate - copy or push only after your OK. After a deploy:
  `py tools/check_deploy.py check --url https://tipsyspit.github.io/cod4-demo/`.
- **Minimap WebP** (item 11): keep the PNGs (as now) or accept the +-1 level drawing differences for -8 MB in the
  repository.
- **Browser-cancelled requests**: in headless Edge the browser cancels batches of requests now and then (`net::ERR_ABORTED`,
  also with DevTools' network tracking off; cause unknown, not memory: 14 GB free). Data files and images now retry; an ES
  module (three.js, the 3D view's modules) cannot be retried by the page - the browser keeps a failed import - so a 3D start
  can still fail that way (seen in the tests in both the baseline and the final code). Whether real users see this, and the
  cause, are open.
- **Step 4**: the first 3D frame waits for the parallel compile (the loading hint says "Preparing the 3D view (shaders)").
  Firefox has no parallel compile: unchanged there. The remaining long task (1.2-2.7 s) is ANGLE finishing shaders at their
  first draw and the first texture uploads (item 5, not approved).
- **Tested**: Chrome and Edge (headless, this GPU). Firefox was not run in this session. The numbers are from one PC.
- **The 3D quality check** uses a tolerance for the GPU's render-to-render variation; it would not see a difference of a
  few pixels on foliage edges. Everything else (data, 2D, text) is compared exactly.
- **Page load**: +2 small requests (retry.js, data.js; ~2.5 KB gzipped) because the kill feed now loads data.js.
- **Tools**: `tools/bench/` is new (committed); its results in `tools/bench/out/` (~4 GB of pictures) are ignored by git -
  delete when not needed.
