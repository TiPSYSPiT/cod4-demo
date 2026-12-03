// The viewer's browser checks: headless Chrome (DevTools protocol) and Firefox (WebDriver BiDi) run the scenarios
// in scenarios/ against the dev server and report each one in a line; the details go to
// tools/audit/out/browser/<suite>-<browser>.json. Exit code 1 when a check fails or the page logged an error, a warning, an
// exception or a failed request. The demos are the local ones in demos/ (not part of the site).
//
//   py tools/serve.py                                                 (the dev server, in another terminal)
//   node tools/audit/browser/run.mjs                                  the default suites
//   node tools/audit/browser/run.mjs hud scores --browsers chrome,firefox --demos a.dm_1,b.dm_1
//
// Suites: smoke (2D, 3D, the cameras, playback), badfiles (files that are no demos), hud (server HUD, objectives), scores
// (the Tab scoreboard), killfeed (the defaults of every Display and Graphics option, Reset to defaults on the same view and on a rebuilt one, the game's kill feed, the Scoreboard tab), storagekeys (the settings' keys: the move from the old prefix, the version, a full and a blocked storage, every setting kept over a page load), pov (first-person fov, sights), timebar (round labels, fullscreen by real input), notes (first-person reload sounds), steps (stair
// smoothing), track (the recorder's 125 Hz track, the export's hash), vmanim (the first-person weapon as a function of the time), deaths (the corpse's blend out of the living pose), touch (2D and free camera gestures, Chrome), export (a first-person MP4), extras (2D dropped weapons, rules, ping, factions, switches, obituaries), codtv (CODTV bullet damage: the damage events, a click on one, the 3D
// hit overlay against the event list after seeks and at 4x, the option off / on / kept / reset, no CODTV data in the stock demos;
// --args '{"codtv":"damage/demo0014.dm_1"}'), loadinfo (the page's loading indicator and a demo's load steps: small and
// large demos, 2D, a switch to 2D while loading, another demo while parsing, a broken file, Cancel, ?demo= and its cached
// reload - against a caching server: --base of tools/bench/server.py; --args '{"large":"<demo>"}'), fpscounter (the FPS
// counter: off by default, the Layers checkbox, its readings against the page's own frame count in 3D and 2D, idle, a hidden
// page, the export's frames, kept, Reset to defaults), damage (the Scoreboard's DMG and ADR: a CODTV demo against its damage
// events, n/a without damage data, synthetic values for the totals and sorting, the layout at 1280 px), hits (the Hits tab: the
// groups against the hits, HEAD against the head hits, the filters and the Head / Chest toggle, 5 hits against the 3D view's
// first-person camera and animated head, n/a without hits, 1280 px), polish (cursor hints, flinch, bob, map layers, sound hint), fxhash (the effects' output as hashes: compare two runs), perf (seeks, frames,
// allocation), leak (memory on demo changes), cullcheck (the props left out of a frame are outside the camera's view: props.js
// cull; with the map's dynamic entities), dynmatrix (every dynamic entity of every map in the viewer's meshes, at the pose of
// its DynEntityDef - no demo needed), heldweapon (a player's weapon is drawn at every body LOD up to its own last LOD distance),
// droppedweapon (a weapon on the ground is drawn up to its model's last LOD distance and not beyond), proplod (every prop
// placement's LOD pick is the game's rule for a static model), promodfx (Promod's client settings in the picture: no particle
// clouds, no effect lights, no fog, no highlights of the lights - and the stock game's with the option off),
// soundload (what a demo fetches and decodes for its sounds, from the page's network log), soundmix (the MP4 export's
// offline sound mix as hashes: compare two runs), soundexact (the decoded sound files against reference samples, sample for
// sample: --args '{"list":"<url of the list>"}', see the scenario). Default: all but fxhash, cullcheck, dynmatrix, heldweapon, droppedweapon, proplod, promodfx,
// perf, leak, sound*.
// Options: --browsers chrome,firefox (the default: both) --base http://127.0.0.1:8765/ --cpu (SwiftShader instead of the GPU)
// --demos a,b --headed (Firefox in a window) --args '{json}' (more arguments for the scenario). Browsers: the usual install
// paths, or the environment variables CHROME, FIREFOX.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, OUT, profileDir, browserPath } from './common.mjs';
import { runCdp } from './cdp.mjs';
import { runBidi } from './bidi.mjs';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const flag = name => argv.includes('--' + name);
const BARE = new Set(['--cpu', '--headed']);
const suites = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && !BARE.has(argv[i - 1])));
const base = opt('base', 'http://127.0.0.1:8765/');
const want = opt('browsers', 'chrome,firefox').split(',').map(s => s.trim()).filter(Boolean);
const gpu = !flag('cpu');
const demos = opt('demos') ? opt('demos').split(',').map(s => s.trim()) : ['FPS_324092_mp_strike_pdy1.dm_1', 'demo0024.dm_1', 'Match_mp_crash_5xynbeJD.dm_1'];
const ALL = ['chrome', 'firefox'];
for (const b of want) if (!ALL.includes(b)) { console.error('unknown browser: ' + b + ' (' + ALL.join(', ') + ')'); process.exit(2); }
// suite -> the browsers it runs in, its scenario file, driver options
const SUITES = {
  smoke: { browsers: ALL, file: 'smoke.js' },
  badfiles: { browsers: ALL, file: 'badfiles.js', expectConsole: /^warn(ing)?: (Not loaded: |File does not end in .dm_1)/ },
  hud: { browsers: ALL, file: 'hud.js' },
  scores: { browsers: ALL, file: 'scores.js' },
  killfeed: { browsers: ALL, file: 'killfeed.js' },
  storagekeys: { browsers: ALL, file: 'storagekeys.js' },
  pov: { browsers: ALL, file: 'pov.js' },
  timebar: { browsers: ALL, file: 'timebar.js', driver: { input: true } },
  notes: { browsers: ['chrome'], file: 'notes.js' },
  steps: { browsers: ['chrome'], file: 'steps.js' },
  track: { browsers: ALL, file: 'track.js' },
  vmanim: { browsers: ALL, file: 'vmanim.js' },
  deaths: { browsers: ALL, file: 'deaths.js' },
  touch: { browsers: ['chrome'], file: 'touch.js', driver: { input: true } },
  export: { browsers: ['chrome'], file: 'export.js' },
  extras: { browsers: ALL, file: 'extras.js' },
  codtv: { browsers: ALL, file: 'codtv.js' },
  loadinfo: { browsers: ALL, file: 'loadinfo.js', expectConsole: /^warn(ing)?: Not loaded: / },
  fpscounter: { browsers: ALL, file: 'fpscounter.js' },
  damage: { browsers: ALL, file: 'damage.js' },
  hits: { browsers: ALL, file: 'hits.js' },
  polish: { browsers: ['chrome'], file: 'polish.js', driver: { input: true, gesture: false } },
  fxhash: { browsers: ['chrome'], file: 'fxhash.js' },
  cullcheck: { browsers: ALL, file: 'cullcheck.js' },
  dynmatrix: { browsers: ALL, file: 'dynmatrix.js' },
  heldweapon: { browsers: ALL, file: 'heldweapon.js' },
  droppedweapon: { browsers: ALL, file: 'droppedweapon.js' },
  proplod: { browsers: ALL, file: 'proplod.js' },
  promodfx: { browsers: ALL, file: 'promodfx.js' },
  soundload: { browsers: ALL, file: 'soundload.js' },
  soundmix: { browsers: ALL, file: 'soundmix.js' },
  soundexact: { browsers: ALL, file: 'soundexact.js' },
  perf: { browsers: ['chrome'], file: 'perf.js', driver: { gc: true, alloc: true } },
  leak: { browsers: ['chrome'], file: 'leak.js', driver: { gc: true, query: true } }
};
const chosen = suites.length ? suites : ['smoke', 'badfiles', 'hud', 'scores', 'killfeed', 'storagekeys', 'pov', 'timebar', 'notes', 'steps', 'track', 'vmanim', 'deaths', 'touch', 'export', 'extras', 'codtv', 'loadinfo', 'fpscounter', 'damage', 'hits', 'polish'];
for (const s of chosen) if (!SUITES[s]) { console.error('unknown suite: ' + s + ' (' + Object.keys(SUITES).join(', ') + ')'); process.exit(2); }

try { const r = await fetch(base + 'index.html'); if (!r.ok) throw new Error('HTTP ' + r.status); }
catch (err) { console.error('The dev server does not answer at ' + base + ' (' + err.message + ') - start it: py tools/serve.py'); process.exit(2); }

fs.mkdirSync(OUT, { recursive: true });
const PORTS = { chrome: 9601, firefox: 9603 };
let failures = 0;
const line = (b, name, r, expect) => {
  const res = r.result || {};
  if (expect) r.console = (r.console || []).filter(c => !expect.test(c));          // (a suite's expected messages are not noise)
  const noise = (r.console || []).length + (r.exceptions || []).length + (r.failed || []).length;
  const ok = !r.error && res && res.ok !== false && !res.error && noise === 0;
  if (!ok) failures++;
  const extra = r.instances ? ' | live objects ' + Object.entries(r.instances).map(([k, v]) => k + ' ' + v).join(', ') : '';
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${b.padEnd(7)} ${name.padEnd(10)} ${r.error || res.error || res.summary || JSON.stringify(res).slice(0, 160)}${extra}` +
    (noise ? ` | console ${r.console.length}, exceptions ${r.exceptions.length}, failed requests ${r.failed.length}: ${[...r.console, ...r.exceptions, ...r.failed].slice(0, 3).join(' ; ').slice(0, 300)}` : ''));
};
// per browser in sequence, the browsers side by side
await Promise.all(want.map(async b => {
  const exe = browserPath(b);
  const mine = chosen.filter(s => SUITES[s].browsers.includes(b));
  if (!mine.length) return;
  if (!exe) { console.log(`skip ${b}: not installed (set ${b.toUpperCase()})`); return; }
  for (const s of mine) {
    const S = SUITES[s];
    const o = { exe, profile: profileDir(b), port: PORTS[b], url: base + 'index.html', scenario: path.join(HERE, 'scenarios', S.file), args: { demos, ...(opt('args') ? JSON.parse(opt('args')) : {}) }, gpu, headed: flag('headed'), ...(S.driver || {}) };
    let r;
    try { r = b === 'firefox' ? await runBidi(o) : await runCdp(o); } catch (err) { r = { error: 'driver: ' + err.message, console: [], exceptions: [], failed: [] }; }
    fs.writeFileSync(path.join(OUT, `${s}-${b}.json`), JSON.stringify(r, null, 1));
    line(b, s, r, S.expectConsole);
  }
}));
console.log(failures ? `${failures} run(s) failed - details in tools/audit/out/browser/` : 'all runs passed');
process.exit(failures ? 1 : 0);
