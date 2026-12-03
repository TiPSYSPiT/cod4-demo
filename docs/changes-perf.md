# Performance work - change log

> **Note (2026-11-17).** A record of its date: the project folder holds no git repository today, so the branch, tags and commits named here cannot be looked up there.

Branch `perf-optimisation` (git; backup tag `backup-before-perf-20261109`, ZIP `C:\Claude\backups\cod4-demo3d_before-perf_20261109.zip`).
Analysis and proposals: `docs/performance-analysis.md`. Tools: `tools/bench/` (README there).

How every step was checked:
- **Quality** (`tools/bench/check.py <tag>`): the JSON export of the 6 test demos byte-identical, the SHA-256 of every typed
  array and of the derived data equal, 225 2D pictures pixel-identical, the panels' text equal, 44 3D pictures within the GPU's
  own noise (two captures of the unchanged code differ on alpha-tested foliage edges and smoke-covered distant edges by 1-2
  levels, up to 490 px in one picture and 1,565 px over all; a step passes with <= 1.5 x that per picture and in total).
  Parser changes also over all 73 local demos (`tools/bench/corpus.py`: export SHA-256 and every typed array).
- **Performance**: A/B back to back against the previous step (git worktree `../cod4-demo-prev`): the machine changes its
  speed by up to 2x between runs made minutes apart (other programs, power states), so numbers of separate runs are not
  compared. `tools/bench/abframes.py`: paired 3-second recordings A, B, A, B ... of both versions loaded side by side, the
  median of the pairs' ratios; `tools/bench/ab.py`: whole scenarios alternated per round.
- A step without a measurable gain was reverted.

| step | commit | change | measured (A/B against the step before) | quality |
|---|---|---|---|---|
| 1 | 8c67aa4 | 3D: draw only when something changed while paused (the follow / first-person cameras reported a change every frame) | paused first person: 998 -> 24-42 ms/s main thread, ~340 -> 0 renders/s; 2D -> 3D switch and 3D scrub faster | pass |
| 2 | 9f71713 | 3D: one scene-graph update for all shadow passes; the props' matrices static | first person JS -5..-8 % (-0.6..-1.0 ms), frame p95 -20..-35 % | pass |
| 3 | a873cf6 | 3D: only the used part of the dynamic line / sprite buffers uploaded | JS -2.2..-4.0 % in playback | pass |
| 12 | (git log) | the playback clock of a closed demo stopped | rAF callbacks/s after 1 / 2 / 3 demos: 289 / 432 / 576 -> 289 / 288 / 288 | pass |
| 15 | 7207e50 | retries for the one-shot data files and images (a fix: the browser cancels requests now and then) | HUD complete in 4 of 4 loads (before 1 of 4) | pass |
| 4 | 6a30730 | 3D: the map's shaders compiled in parallel (compileAsync) before its first frame | first 3D frame -35 % (strike 8.5 -> 5.5 s, crash 7.9 -> 5.1 s), longest task strike 6.1 -> 2.7 s, crash 4.9 -> 3.2 s; warm caches -11..-14 % | pass |
| 7 | - | three.js and the 3D modules loaded while the demo is analysed | localhost: first 3D frame unchanged; 50 Mbit/s: 3D view made 100-200 ms earlier, first 3D frame unchanged (the 36 MB map download dominates) | pass - **reverted: no measurable gain** |
| 6 | 000ae73 | 3D: every shot traced in slices of ~8 ms (was one task) | long tasks after the effects arrive -23..-90 % (longest: crash 3.3 -> 0.33 s, citystreets 2.5 -> 1.7 s, warm -77..-90 %); first 3D frame unchanged | pass |
| 15b | (git log) | kill icons in the panels / tables: a failed image load tried again before the name is shown | (a fix) | pass |
| 9 | (git log) | analysis: an unchanged entity's state not rebuilt | 19 MB demo 1.32 -> 0.98 s (-26 %), collector -37 %; 1.6 MB -12 % | pass; 73 / 73 demos identical |
| 10 | - | heatmap blur restructured (bit-identical: column sums in row order, all-zero lines skipped) | scrub with heatmap +4 % p50, playback JS p95 +33 % | pass - **reverted: no gain** |
| 11 | (git log) | minimap images as lossless WebP | 19.2 -> 11.3 MB in the repository; see below | see below |

Step 6 details: the trace hierarchy (BVH) was first built in a worker as proposed - it gained nothing (a frame's own bullet
trace builds it on the page's thread first) and its CPU use slowed the first 3D frame in 2 of 6 A/B cases, so it was dropped.
The slices pause through a `MessageChannel` message: with `setTimeout(0)` between them every shot was traced after 5.1 s
(timer clamping), with the message after 2.9 s (before the change 3.1 s).

Rejected in step 4: also drawing the scene off-screen before the first frame (ANGLE completes part of its D3D shaders only
at their first draw; an off-screen draw does that ahead): first 3D frame strike 6.7 -> 2.8 s, longest task 4.2 -> 1.0 s -
but 6 of 44 3D pictures differed afterwards (smoke and flames over geometry, up to 40,000 px); in slices, in one draw, with
and without frustum culling - the effects' data were identical, the cause was not found. Not kept.

## The audit of 2026-11-11 (after the steps above)

Measured as A/B runs in turn in one headless Edge (the analysis on the main thread, 9 pairs, median of the pairs) and with
`tools/bench/profile.py load3d`; the result of the analysis compared on all 73 local demos (the SHA-256 of the JSON export and
of every typed array: 73 / 73 identical).

| change | where | measured | kept |
|---|---|---|---|
| the position columns copied with plain loops instead of `TypedArray.from(keep, i => arr[i])` (the iterator and a call per element) | `js/c4/analysis/build.js` | analysis 19.1 MB demo 1557 -> 1320 ms (-15 %), 17.6 MB 1308 -> 1026 ms (-21 %), 1.6 MB 132 -> 116 ms (-18 %) | yes |
| one buffer for the decoded bytes of every message instead of a new, zeroed array of 8 x the message's size each | `js/c4/parser/huffman.js` | on top of the row above: 19.1 MB -6 %, 17.6 MB -7.5 % (the runs do not overlap), 1.6 MB -3 % (noise) | yes |
| the bomb-model test of every entity (a map lookup and a regular expression) kept per model index | `js/c4/analysis/collect.js` | -1.5 .. -3 %, inside the runs' spread | **no - reverted** |
| the timeline's size measured once and again when its box changes (the resize observer it has) instead of a `getBoundingClientRect` in every frame, which forces a layout whenever the page changed | `js/c4/ui/map/playback.js` | `getBoundingClientRect` during a 3D load of mp_strike 263 ms -> 0 - 10 ms of the main thread (two profiles) | yes |

Fixed on the way (no performance): a timeline drag the browser cancels (`pointercancel`, a lost capture) ends like a release -
the bar had gone on seeking with every later move of the pointer over it; the 2D renderer's resize observer is disconnected
when the view is closed; `setBand` / `setSelection` of the timeline were defined twice.

The 3D playback itself: 48 % of the main thread is three.js (uniform uploads, program switches, the scene graph), 36 % the
browser's own GL calls, the viewer's code under 15 % (`profile.py 3d mp_strike fp`) - nothing found there that can be
measured over the noise without touching what is drawn.
