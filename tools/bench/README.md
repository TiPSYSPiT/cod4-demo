# Benchmark and quality checks

Python 3 (stdlib; Pillow for the image comparison) and Chrome (the usual install path, or the environment variable
`CHROME`; the tools drive the browser over the DevTools protocol, so they cannot use Firefox). Nothing to install,
nothing is uploaded. The browser runs headless with the real graphics card, its own temporary profile and its own
debugging port (only that instance is started and stopped). Results go to `tools/bench/out/<tag>/` (not part of the
site, ignored by git).

The site is served by `tools/bench/server.py`, which answers like GitHub Pages (measured on the live site): gzip for
everything except images and audio, `Cache-Control: max-age=600`, weak ETag / Last-Modified with 304, and the site
under a sub path (`/cod4-demo/`). The demos come from `demos/` (the local test demos, not published).

## Steps

```
py tools/bench/bench.py run <tag>                  # all scenarios (about 25 minutes; --quick: shorter runs)
py tools/bench/bench.py run <tag> --only 3d,2d     # some of them: pageload, parse, demoload, 2d, 3d, memory, throttle
py tools/bench/quality.py capture <tag>            # the quality reference: JSON exports, 2D / 3D pictures, panel text
py tools/bench/quality.py compare <base> <tag>     # the check after a change (exit code 1 on any difference)
py tools/bench/report.py <tag> [<base>]            # the numbers as tables (bench.md), with the base side by side
```

Run the benchmark with nothing else using the graphics card or the CPU (other browsers, games, video): the frame times
of the 3D view follow the GPU's load. Compare runs made back to back on the same machine; repeat a run when a number
moves by less than the run-to-run noise shown in the report.

## The other tools

```
py tools/bench/check.py <tag> [--bench 3d,2d] [--base baseline]   # bench + quality capture + both comparisons with the base tag
py tools/bench/profile.py parse|3d|2d|load3d [demo or map]         # CPU profiles of the hot paths (out/profiles/)
py tools/bench/corpus.py --a <folder of another version>           # the parser over every local demo, both versions compared
py tools/bench/ab.py <name> --a <folder of another version>        # A/B of the benchmark numbers, measured alternately
py tools/bench/abframes.py <name> --a <folder of another version>  # paired A/B of the 3D frame times
```

`check.py` needs the results of the base tag (`bench.py run baseline`, `quality.py capture baseline`); its noise floor for
the 3D pictures comes from captures of the base's code under tags that start with `recheck`. The A/B tools serve the
other version from its own folder (a copy of the project, e.g. a git worktree of an earlier commit).

## Test demos

| use | demo | size |
|---|---|---|
| parser, small | `20260914_inf_vs_warz_backlot.dm_1` | 4.3 MB |
| parser, large; 2D | `Match_mp_strike_JsjiwJTx.dm_1` | 19.1 MB |
| 3D, small map | `20260928_inf_vs_deox_crash.dm_1` (mp_crash) | 17.6 MB |
| 3D, medium map | `FPS_324092_mp_strike_pdy1.dm_1` (mp_strike) | 8.1 MB |
| 3D | `FPS_324087_mp_backlot_x_BDaN.dm_1` (mp_backlot_x) | 6.9 MB |
| 3D, large map | `dmglive_Match_mp_citystreets_EMrLg06G.dm_1` (mp_citystreets) | 12.7 MB |

## What is measured

**pageload** - `index.html` cold (empty cache) and warm (second visit), on localhost as it is and with DevTools'
network emulation `cable` (50 Mbit/s, 20 ms): requests, bytes on the wire and decoded, first contentful paint, the
moment the page is usable (main.js has wired the controls), the load event, long tasks (> 50 ms), script time.

**parse** - the demo analysis alone, in the page: the parser worker as the app runs it (three runs; post the file ->
result back), the worker's start-up, the cost of the result's structured clone (the positions are transferred, not
cloned), and on the main thread the split: bare decoding (the parser with an empty visitor), the collector
(collect.js), the analysis (build.js and the rest of analyzeDemo).

**demoload** - the user's path: a file chosen in the file input. Marks relative to that moment: the analysis shown
(`shown`), the 2D view drawn, the 3D view made, the map geometry in (`world`), the first 3D frame after it
(`first3d`), props, effects, animations, kill feed assets, sky. Long tasks and the longest frame interval while
loading, the JS heap after GC and its peak, the browser processes' memory (renderer, GPU: private bytes and peak
working set), the requests and bytes of the 3D data per file type, the 3D view's GPU resources.

**2d** - the large demo in 2D, frame recorder over 8 s (rAF not capped: the interval is the frame's real cost): the
frame time p50 / p95 / p99, the JS per frame (Replay.frame: panels + the view's draw), at 1x and 4x, with the
default layers and with trails + grenades + heatmap (positions, up to now). Scrubbing: 80 random seeks, each drawn at
once (total and the view's draw). The details tabs: the first render (click -> laid out -> painted) and a re-open.
Idle: the main thread's task time per second while paused.

**3d** - per map: the first view (the demo plays from the start; frame intervals > 50 / 100 ms and long tasks in the
first 8 s after the first 3D frame: shader compiles), first person at 1x and 4x, follow camera, a free camera turning
(paused, every frame renders): frame time p50 / p95 / p99, JS per frame (Replay.frame + renderFrame), GPU time per
frame (`EXT_disjoint_timer_query_webgl2` around renderFrame), draw calls and triangles per frame (all passes:
shadow maps, main, X-Ray, the first-person weapon). Idle while paused, the 2D <-> 3D switch (click -> the other view
drawn), scrubbing (seek + frame + render finished on the GPU), texture and geometry memory, programs, JS heap.

**memory** - JS heap (after GC), DOM nodes, listeners, the 3D view's GPU resources and the processes' memory: on the
empty page, after loading a demo in 3D, after 5 minutes of playback (`--quick`: 1 minute), after loading a second
demo, the first one again and the second one again (a leak shows as growth from one load of the same demo to the next).

**throttle** - DevTools' CPU throttling 4x (a weaker PC): the large demo's load in 2D, the strike demo's in 3D, the
2D and the 3D (strike) frame recorders.

## Quality reference

`quality.py capture` writes, per test demo: the JSON export (byte for byte what the Export button downloads) and the
SHA-256 of every typed array of the parsed data (the positions and the other columns, which the export omits), and of
the derived data (heatmap points of every category, samples and trails of every player at 41 times, the grenades);
the 2D map canvas at 4 to 6 times chosen from the demo (rounds, a kill, a smoke, a frag) with 6 layer settings
(default, trails, heatmap positions, heatmap kills up to now, last known positions, rotated), also at device pixel
ratio 2; the panels' text at those times; and per 3D map the 3D canvas with the HUD at 11 cameras (first person
before and after a kill, follow, orbit, a grenade, the sky, X-Ray with names, spawns and bomb sites) plus the 3D
labels' text and places. The 3D canvas is taken as the scene's passes leave it: the blurred backdrop of the page's
glass panels, which the view can draw into the canvas under them (`js/view3d/panelBlur.js`: Firefox, or
`?panelblur=frame`), is switched off for these pictures - it belongs to the page's look, which a page screenshot shows. `compare` reports per picture the pixels that differ (any channel by 1 or more), the
largest channel difference and the PSNR; a change passes only with identical JSON, equal digests, equal text and
pixel-identical pictures (or a difference explained and accepted).
