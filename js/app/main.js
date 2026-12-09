/* App shell: file loading (worker), the app facade the UI modules of js/c4/ui expect (they come from the 2D viewer this
 * project started from, with its parser and analysis), the 2D/3D toggle, the docked layout (the icon rail and the sidebar
 * of options, the kill feed column, the status line), the match-details overlay and keyboard shortcuts. One Replay
 * (shared state) per demo. */
import { Match } from './match.js';
import { Replay } from './replay.js';
import { View2D } from '../view2d/view2d.js';
import { InfoHint } from './infoHint.js';
import { explainImportError, resolveSpecifier } from './moduleCheck.js';
import { armAudio } from './audioUnlock.js';
import { ScoresOverlay } from './scoresOverlay.js';
import { migrateSettings } from './settings.js';
import { demoLinkParams, checkDemoUrl, demoName, downloadDemo } from './demoUrl.js';
import { VIEWER_KEYS, viewerSwitch } from './defaults.js';
import { LoadTrack } from './loadSteps.js';
import { buildDamage, needsWeapons } from './damage.js';
import '../c4/ui/killfeed.js';           // C4.killfeed: the game's kill feed of the 3D view and of both video exports

const C4 = window.C4;
const { el, clear, coloured, teamClass, icon } = C4.ui;
const $ = id => document.getElementById(id);
// the view (2D / 3D): stored only when the viewer switches it (the toggle, V) - not by the start, a deep link or the
// fallback to 2D after a 3D error; a demo opens in 3D otherwise (settings.js: the old key, written at every start, is
// dropped once)
const VIEW_KEY = 'cod4demo.view2';
migrateSettings();
const DRAWER_KEY = 'cod4demo.drawer';      // the kill feed column 'open' / 'closed'; '.teams': the Players section ('closed': folded)
const SIDEBAR_KEY = 'cod4demo.sidebar';    // the sidebar 'open' / 'closed'

// source: the demo link the shown demo came from ({url, name, autoplay}; demoUrl.js), null for a file; download: the
// AbortController of a link's download in progress
const state = { data: null, fileInfo: null, worker: null, loadId: 0, replay: null, view: '3d', rendered: new Set(), detailsTab: 'scoreboard',
  source: null, download: null,
  parked: null };                    // (the demo open while another one loads: load, show, unparkReplay)
try { const v = localStorage.getItem(VIEW_KEY); if (v === '2d' || v === '3d') state.view = v; } catch (err) { /* storage blocked */ }

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/* the FPS counter (Layers popover, Viewer: replay.js; ported from the CoD2 viewer): off by default, remembered (defaults.js,
 * cleared by Reset to defaults); its module (fps.js) is loaded only once it shows - not part of the page's start */
const fps = {
  on: viewerSwitch('fps'),
  shown: false, meter: null, loading: null, box: null,
  /** user: the viewer's own switch (remembered); otherwise (Reset to defaults) only applied */
  set(on, user = false) {
    this.on = !!on;
    if (user) try { localStorage.setItem(VIEWER_KEYS.fps, this.on ? 'on' : 'off'); } catch (err) { /* this visit only */ }
    if (this.box && this.box.checked !== this.on) this.box.checked = this.on;
    this.sync();
  },
  /** the Layers popover's checkbox of the demo shown (replay.js) */
  bind(box) { this.box = box; box.checked = this.on; },
  /** a demo shown (or gone) */
  show(shown) { this.shown = !!shown; this.sync(); },
  sync() {
    if (this.meter) { this.meter.set(this.on && this.shown); return; }
    if (this.on && this.shown && !this.loading) {
      this.loading = import('./fps.js').then(m => {
        this.meter = new m.FpsMeter($('viewport'), () => (state.replay ? state.replay.readFrames() : { frames: 0, max: 0 }));
        this.sync();
      }, err => { this.loading = null; console.warn('The FPS counter could not be loaded:', err.message); });
    }
  }
};

/* ---- app facade (used by the UI modules of js/c4/ui: scoreboard, rounds, chat, events, popups) ---- */
const app = {
  // the player bar's toggles for this visit (replay.js: HUD, Chat, Damage) - kept over another demo, not over a reload
  session: {},
  get data() { return state.data; },
  playerNode(cl, opts = {}) {
    const d = state.data;
    if (cl == null) return C4.ui.na('unknown player');
    if (cl === 1022) return el('span', { class: 'player dim', title: 'the world (map, falling, trigger)' }, 'World');
    if (cl >= 64) return el('span', { class: 'player dim', title: 'a non-player entity (e.g. an exploding car)' }, 'Entity ' + cl);
    const p = d.players.find(x => x.client === cl);
    if (!p) return el('span', { class: 'player dim' }, 'Client ' + cl);
    const node = coloured(p.name, 'player ' + teamClass(opts.team || p.team));
    if (opts.plain) node.querySelectorAll('span').forEach(s => { s.className = ''; });
    return node;
  },
  playerLabel(cl) {
    if (cl === 1022) return 'World';
    const p = state.data.players.find(x => x.client === cl);
    return p ? p.cleanName : (cl >= 64 ? 'Entity ' + cl : 'Client ' + cl);
  },
  team(key) { return state.data.teams.find(t => t.key === key); },
  teamName(key) {
    if (key === 'spectator') return 'Spectators';
    const t = app.team(key);
    return t ? t.name : key;
  },
  get fileBase() { return ((state.fileInfo && state.fileInfo.name) || 'demo').replace(/\.dm_1$/i, ''); },
  download(fileName, text, type = 'application/json') {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: fileName });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
  teamColor(key) {
    if (key !== 'A' && key !== 'B') return cssVar('--spec');
    return cssVar(key === state.blueTeam ? '--team-blue' : '--team-red');
  },
  get blueTeam() { return state.blueTeam; },
  fps,
  /** the team's shape next to its colour (colour-blind safe): ▲ the blue team, ◆ the red one (css: .tmark) */
  teamMark(key) {
    if (key !== 'A' && key !== 'B') return null;
    return el('i', { class: 'tmark ' + (key === state.blueTeam ? 'blue' : 'red'), 'aria-hidden': 'true' });
  },
  /** rebuild the 3D view (Graphics popover: the settings apply when the map loads); reopen: the popover to show again */
  async reload3d(reopen) {
    const R = state.replay;
    if (!R || !R.views['3d']) return;
    R.removeView('3d');
    if (state.view === '3d') await setView('3d');
    // (its section unfolded again - not the rail's button, which would also open a hidden sidebar)
    const sec = reopen && document.querySelector('#side-panels .pop-' + reopen);
    if (sec) { setSection(sec, true, false); if (!$('sidebar').hidden) sec.scrollIntoView({ block: 'start' }); }
  },
  /** the player seen at t: the selected one, else the demo's own */
  povAt(t) { const R = state.replay; return R ? R.povAt(t) : null; },
  /** from the details tabs: close the overlay and jump to JUMP_BEFORE_MS (2 s) before t */
  gotoMap(t, roundIndex) {
    showDetails(false);
    if (state.replay) state.replay.gotoEvent(Math.max(0, t - C4.mapConfig.JUMP_BEFORE_MS), roundIndex);
  }
};
C4.app = app;

/** the POV's team is blue, the other red (spectator POV: the team shown first) */
function applyTeamColors(data) {
  const pov = data.players.find(p => p.isPov);
  const shown = data.teams.filter(t => data.players.some(p => p.team === t.key));
  const blue = pov && (pov.team === 'A' || pov.team === 'B') ? pov.team : ((shown[0] || data.teams[0] || {}).key || 'B');
  state.blueTeam = blue;
  const root = document.documentElement.style;
  for (const key of ['A', 'B']) {
    const c = key === blue ? 'blue' : 'red', k = key.toLowerCase();
    root.setProperty('--team-' + k, 'var(--team-' + c + ')');
  }
}

/* ---- a demo's load, step by step (loadSteps.js, ported from the CoD2 viewer): the steps its start will take - a link's
 * download, the file, the parse, the analysis, then the view it opens in (3D: its code, the map geometry, the lighting, the
 * map models, the textures, the shaders, the first frame; 2D: the map image). In the progress area until the viewer is up,
 * then over the view (show); the views report through replay.loadTrack. The weights: the steps' shares of the time a 3D start
 * took, measured in Chrome and Firefox (2026-12-01: demos of 15 and 56 MB, mp_backlot_x / mp_crash): the textures most of it
 * (they come in beside the other steps, from the map's geometry to after the first frame), then the parse, the shaders and the
 * first frame (in Firefox the shaders are compiled inside it); the map's files mostly arrive while the demo is still parsed ---- */
const STEPS_3D = [['code3d', '3D code', 'Loading the 3D code (three.js)', 2], ['world', 'Map geometry', 'Loading the map geometry', 6],
  ['light', 'Lighting', 'Loading the lighting', 1], ['props', 'Map models', 'Building the map models', 3],
  ['textures', 'Textures', 'Loading the textures', 36], ['shaders', 'Shaders', 'Compiling the shaders', 6], ['frame', 'First frame', 'Drawing the first frame', 6]];
const STEPS_3D_KEYS = STEPS_3D.map(s => s[0]);
/** a new load's steps (the previous load's display goes); download: the download's head line (a link, ?demo=), else none */
function newTrack(download = null) {
  if (state.track) state.track.dispose();
  const T = state.track = new LoadTrack();
  if (download) T.add('download', 'Download', download, 20);
  T.add('read', 'Reading the file', 'Reading the file', 1).add('parse', 'Parsing', 'Parsing the messages', 14).add('analyse', 'Match analysis', 'Analysing the match', 3);
  if (wants3d()) {
    for (const [k, label, doing, w] of STEPS_3D) T.add(k, label, doing, w);
    // the 3D code: asked for when the page was loaded (preload3d) - there by now, or on its way
    if (preloaded) T.end('code3d', 'ready');
    else { T.start('code3d'); preload3d().then(m => { if (m) T.end('code3d'); }); }
  } else T.add('image', 'Map image', 'Loading the map image', 3);
  // (the map's files are watched from now: asked for while the demo is parsed - "cache" on the Map geometry step)
  if (wants3d()) T.watch('world', n => /\/maps3d\/[^/]+\/world\.(json|bin)/.test(n));
  T.attach({ now: $('progress-label'), total: $('progress-total'), fill: $('progress-fill'), steps: $('progress-steps') });
  T.onFinish = () => {
    refreshInfo();
    if (state.data) fillStatus(state.data);
    console.info('Demo loaded in ' + (T.total / 1000).toFixed(2) + ' s: ' + T.summary());
  };
  return T;
}
/** the current load's steps, while they run (the views report through replay.loadTrack) */
const track = () => (state.track && !state.track.finished ? state.track : null);
/** a RegExp for exactly this address (Resource Timing: LoadTrack.watch) */
const exactly = href => new RegExp('^' + href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');

/* ---- loading ---- */
/** source: the demo link the file was downloaded from (loadFromLink), else null; T: the steps its download began (a link,
 *  ?demo=) */
async function load(file, source = null, T = null) {
  if (state.download) { state.download.abort(); state.download = null; }       // (a file opened while a link downloads)
  if (state.worker) { state.worker.terminate(); state.worker = null; }         // (a file opened while another one is parsed)
  // the demo open now is kept - paused, hidden - until the new one shows (show), so that Cancel or a file that does not
  // load brings it back (fail -> unparkReplay); a link's or a file's state of before goes with it
  if (state.replay && !state.parked) {
    const R = state.replay;
    if (R.pb.playing) R.pb.toggle();
    if (R.view && R.view.hide) R.view.hide();
    state.parked = { name: $('file-name').textContent, source: state.source, fileInfo: state.fileInfo };
  }
  state.source = source;
  $('copy-link-btn').hidden = true;
  $('error').hidden = true;
  $('viewer').hidden = true;
  for (const id of SHOWN_WITH_DEMO) $(id).hidden = true;
  document.body.classList.remove('loaded');
  fps.show(false);
  $('dropzone').hidden = true;
  $('progress').hidden = false;
  if (!T || T.finished) T = newTrack();
  progressMode(true);                                 // (Cancel: while the file is read and parsed)
  T.start('read');
  $('file-name').textContent = file.name;
  if (!/\.dm_1$/i.test(file.name)) console.warn('File does not end in .dm_1 - trying anyway.');
  state.fileInfo = { name: file.name, size: file.size, lastModified: file.lastModified };
  const loadId = ++state.loadId;
  let buffer;
  try { buffer = await file.arrayBuffer(); }
  catch (err) { return loadId === state.loadId ? fail('The file could not be read: ' + err.message) : undefined; }
  // (a viewer script the browser did not load: loaded again first - the worker is built from the loaded modules)
  try { await C4.scriptsReady(); }
  catch (err) { return loadId === state.loadId ? fail('The demo could not be analysed: ' + err.message + '.') : undefined; }
  // (another file was opened, or Cancel pressed, while this one was read)
  if (loadId !== state.loadId) return;
  T.end('read');
  T.progress('parse', 0, (file.size / 1e6).toFixed(1) + ' MB');
  if (state.worker) { state.worker.terminate(); state.worker = null; }
  const worker = C4.createParserWorker();
  if (!worker) return parseMainThread(buffer, loadId);
  state.worker = worker;
  worker.onmessage = ev => {
    const m = ev.data;
    if (state.worker !== worker) return;               // (cancelled, or another demo opened)
    if (m.type === 'progress') parsed(T, m.value);
    else if (m.type === 'map') { if (loadId === state.loadId) prefetch3d(m.map); }
    else if (m.type === 'done') { worker.terminate(); state.worker = null; finish(m.data, loadId); }
    else if (m.type === 'error') { worker.terminate(); state.worker = null; failDemo(m.message, m.invalid, m.stack); }
  };
  worker.onerror = e => {
    e.preventDefault();
    worker.terminate();
    if (state.worker !== worker) return;
    state.worker = null;
    console.warn('Worker failed, parsing on the main thread instead.', e.message);
    parseMainThread(buffer, loadId);
  };
  worker.postMessage({ buffer, fileInfo: state.fileInfo }, [buffer]);
}

/** the parse's progress (the bytes read: 0..1); at 1 the parse is done and the analysis begins (build.js) */
function parsed(T, f) {
  if (!T) return;
  if (f < 1) T.progress('parse', f, Math.round(f * 100) + ' %');
  else { T.end('parse'); T.start('analyse'); }
}

function parseMainThread(buffer, loadId) {
  if (loadId !== state.loadId) return;
  const T = track();
  if (T) T.progress('parse', 0, 'on the main thread - the page may freeze briefly');
  progressMode(false);                                // (nothing to cancel: the page itself parses)
  setTimeout(() => {
    if (loadId !== state.loadId) return;
    let data;
    try { data = C4.analyzeDemo(new Uint8Array(buffer), state.fileInfo, f => parsed(T, f)); }
    catch (err) { return failDemo(err.message, err instanceof C4.demo.DemoError, err.stack); }
    finish(data, loadId);
  }, 30);
}

async function finish(data, loadId) {
  if (loadId !== state.loadId) return;
  const T = track();
  if (T) { T.end('parse'); T.end('analyse'); }
  // "unseen" of the own-kill metrics (ownKills.js) is the view cones' verdict: the 2D viewer's sight test through the
  // map geometry is not part of this viewer - the summary says so
  if (data.ownKills) data.ownKills.sight = { method: 'cone', map: data.meta.map || null, reason: 'sight lines are not tested in this viewer' };
  if (!data.positions || !Object.keys(data.positions).length) {
    return fail('The demo was read, but it contains no player positions - nothing to replay. ' +
      'The demo may be damaged or recorded with an unsupported protocol (' + (data.meta.protocolLabel || 'unknown') + ').');
  }
  // the damage (damage.js: every hit's full and effective damage, DMG, ADR - once, before anything shows it); a server
  // that records the damage before the hit location's multiplier needs the weapon files first
  let table = null;
  if (needsWeapons(data) && C4.loadWeaponData) {
    try { table = await C4.loadWeaponData(); } catch (err) { table = null; }
    if (loadId !== state.loadId) return;
  }
  try { buildDamage(data, table); } catch (err) { console.error(err); }
  show(data);
}

function errorText(message, invalid) {
  return invalid ? 'Unsupported or invalid demo: ' + message : 'The demo could not be analysed: ' + message;
}
/** a demo that did not load: an invalid file is a warning without a stack, anything else an error */
function failDemo(message, invalid, stack) {
  if (invalid) console.warn('Not loaded: ' + message);
  fail(errorText(message, invalid), invalid ? null : stack);
}

/** hint: a line with what to do; openButton: "Open demo" in the box (the fallback of a demo link); title: the bold start */
function fail(message, stack, { hint = null, openButton = false, title = 'Error: ' } = {}) {
  if (stack) console.error(stack);
  if (state.track) { state.track.dispose(); state.track = null; }
  progressMode(false);
  $('progress').hidden = true;
  // a demo was open before this load: it comes back, the message as a note over it
  if (state.parked && state.replay) return unparkReplay(title + message);
  $('dropzone').hidden = false;
  const box = $('error');
  // (all text nodes: a demo link's address and name are never read as HTML)
  clear(box).append(el('strong', null, title), message);
  if (hint) box.append(el('p', { class: 'error-hint' }, hint));
  if (openButton) box.append(el('p', { class: 'error-actions' }, el('button', { class: 'tb pri', type: 'button', onclick: () => $('file-input').click() }, 'Open demo')));
  box.classList.toggle('banner-note', title !== 'Error: ');
  box.hidden = false;
}

/** the demo kept while another one loaded (load) shown again - after a Cancel or a failed load - with the message as a
 *  dismissible note over the view */
function unparkReplay(message) {
  const R = state.replay, p = state.parked;
  state.parked = null;
  state.source = p.source;
  state.fileInfo = p.fileInfo;
  $('file-name').textContent = p.name;
  $('error').hidden = true;
  $('dropzone').hidden = false;
  $('viewer').hidden = false;
  for (const id of SHOWN_WITH_DEMO) $(id).hidden = false;
  $('copy-link-btn').hidden = !state.source;
  document.body.classList.add('loaded');
  fps.show(true);
  if (R.view && R.view.show) R.view.show();
  R.pb.invalidate();
  const toast = el('div', { class: 'toast banner-warn', role: 'status' }, el('span', null, message.trim()));
  toast.append(el('button', { class: 'ib x-btn', title: 'Dismiss', 'aria-label': 'Dismiss', onclick: () => toast.remove() }, icon('x', 's')));
  $('warnings').prepend(toast);
}

/** the progress section's Cancel button: while a demo downloads, is read or parsed */
function progressMode(cancel) { $('progress-cancel').hidden = !cancel; }
/** Cancel: the download stops (the link's own message: cancelled), or the file's reading and parsing (the worker ends) */
function cancelLoad() {
  if (state.download) { state.download.abort(); return; }
  if ($('progress').hidden) return;
  if (state.worker) { state.worker.terminate(); state.worker = null; }
  ++state.loadId;
  fail('Loading ' + ($('file-name').textContent || 'the demo') + ' was cancelled.', null, { title: '' });
}

/* ---- a demo link: ?demoUrl=<https URL>[&name=][&autoplay=1], also after # (demoUrl.js) ---- */
async function loadFromLink(p) {
  let url;
  try { url = checkDemoUrl(p.demoUrl); }
  catch (err) { return failLink(err); }
  const name = demoName(p.name, url);
  $('error').hidden = true;
  $('dropzone').hidden = true;
  $('progress').hidden = false;
  $('file-name').textContent = name;
  if (state.worker) { state.worker.terminate(); state.worker = null; }
  ++state.loadId;
  const T = newTrack('Downloading ' + name + ' from ' + url.hostname);
  T.start('download');
  T.watch('download', exactly(url.href));
  progressMode(true);
  const ctrl = new AbortController();
  state.download = ctrl;
  let file;
  try {
    file = await downloadDemo(url, name, {
      signal: ctrl.signal,
      // (no length: the bytes so far, the bar does not move - no made-up share)
      onProgress: (f, n) => { if (state.download === ctrl) T.progress('download', f != null ? f : 0, mb(n) + (f != null ? ' · ' + Math.round(f * 100) + ' %' : '')); }
    });
  } catch (err) {
    if (state.download !== ctrl) return;               // (replaced: a file was opened meanwhile)
    state.download = null;
    return failLink(err);
  }
  if (state.download !== ctrl) return;
  state.download = null;
  T.end('download');
  load(file, { url: url.href, name, autoplay: p.autoplay }, T);
}

const mb = n => (n / 1e6).toFixed(1) + ' MB';
/** a demo of this site (?demo=): fetched with its progress (the bytes of its length) -> a File */
async function fetchSiteDemo(url, T) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const fileName = decodeURIComponent(url.pathname.split('/').pop()) || 'demo.dm_1';
  const size = Number(r.headers.get('content-length')) || 0, enc = r.headers.get('content-encoding');
  const total = enc && enc !== 'identity' ? 0 : size;        // (a compressed answer's length is not the file's)
  if (!r.body || !r.body.getReader) return new File([await r.blob()], fileName, { lastModified: Date.now() });
  const reader = r.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    T.progress('download', total ? n / total : 0, mb(n) + (total ? ' of ' + mb(total) : ''));
  }
  return new File(parts, fileName, { lastModified: Date.now() });
}

/** a demo link that did not load: the message, the hint and "Open demo"; a cancel is a note, not an error */
function failLink(err) {
  if (!err.hint) console.error(err);
  fail(err.message, null, { hint: err.hint || 'Open a demo file instead.', openButton: true, title: err.kind === 'cancelled' ? '' : 'Error: ' });
}

/** "Copy link": the viewer's address as it is (with the demo link's parameters) to the clipboard */
async function copyLink() {
  const btn = $('copy-link-btn'), text = location.href;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (err) {
    // (no clipboard API: an http page, an old browser) - a selected field and the copy command
    const f = el('textarea', { readonly: true, style: { position: 'fixed', opacity: '0' } });
    f.value = text; document.body.append(f); f.select();
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    f.remove();
  }
  btn.textContent = ok ? 'Copied' : 'Copy failed';
  clearTimeout(copyLink.timer);
  copyLink.timer = setTimeout(() => { btn.textContent = 'Copy link'; }, 1600);
}

/* ---- showing a demo ---- */
function show(data) {
  // (the demo shown before goes now - load kept it for a Cancel or a failed load)
  if (state.replay) { state.replay.destroy(); state.replay = null; }
  state.parked = null;
  clear($('warnings'));
  clear($('overview'));
  state.data = data;
  applyTeamColors(data);
  $('progress').hidden = true;
  $('dropzone').hidden = false;
  document.body.classList.add('loaded');
  // the warnings as toasts under the score pill, each one dismissible
  const warn = $('warnings');
  for (const w of data.warnings) {
    const toast = el('div', { class: 'toast banner-warn', role: 'status' }, el('span', null, w));
    toast.append(el('button', { class: 'ib x-btn', title: 'Dismiss', 'aria-label': 'Dismiss', onclick: () => toast.remove() }, icon('x', 's')));
    warn.append(toast);
  }
  state.info = el('div', { class: 'ov-info' });
  C4.tabs.overview.render($('overview'), app, state.info);
  fillStatus(data);
  $('viewer').hidden = false;
  for (const id of SHOWN_WITH_DEMO) $(id).hidden = false;
  state.rendered.clear();
  for (const id of ['tab-scoreboard', 'tab-rounds', 'tab-chat', 'tab-events']) clear($(id));
  showDetails(false);

  const match = new Match(data, app);
  const replay = new Replay(match, app, { viewport: $('viewport'), controls: $('controls'), teams: $('teams'), feed: $('feed'), head: $('drawer-head'), filters: $('feed-filters'), count: $('feed-count') });
  state.replay = replay;
  if (state.scores) state.scores.destroy();
  state.scores = new ScoresOverlay($('viewport'), replay);   // the scoreboard while Tab is held
  window.cod4 = { replay, match, data };            // debugging handle
  const T = track();
  if (T) { replay.loadTrack = T; T.detach(); T.panelIn($('viewport')); }
  replay.addView(new View2D(replay, $('viewport')));
  fps.show(true);
  // deep link: ?view=2d|3d&t=<match time in seconds>&focus=<player name>
  const q = new URLSearchParams(location.search);
  // (only a number: ?t=abc or ?t= leaves the playback at the start)
  const linkT = q.get('t') != null && q.get('t').trim() !== '' ? Number(q.get('t')) : NaN;
  if (Number.isFinite(linkT)) replay.seek(linkT * 1000);
  if (q.get('focus')) { const p = data.players.find(x => x.cleanName.toLowerCase().includes(q.get('focus').toLowerCase())); if (p) replay.setFocus(p.client); }
  const viewSet = setView(q.get('view') === '3d' || q.get('view') === '2d' ? q.get('view') : state.view);
  // a demo link: "Copy link", and with autoplay=1 the playback starts once the view is there
  $('copy-link-btn').hidden = !state.source;
  if (state.source && state.source.autoplay) {
    viewSet.then(() => { if (state.replay === replay && !replay.pb.playing) replay.pb.toggle(); });
  }
}

/* ---- 2D / 3D toggle (the 3D module and three.js load on first use - or ahead of it: preload3d) ---- */
let view3dModule = null;
/** will the next demo open in 3D? (the deep link's ?view=, else the viewer's last choice; 3D by default) */
function wants3d() {
  const v = new URLSearchParams(location.search).get('view');
  return v === '3d' || (v !== '2d' && state.view === '3d');
}
/** The 3D view's code (three.js and the view's modules, about 50 files) asked for ahead of its first use, when the next demo
 *  will open in 3D: once the page itself is loaded, while the viewer picks a file or a demo link downloads - instead of
 *  after the demo's analysis, module level by module level. Only a head start: load3d imports the same modules (from the
 *  browser's module map by then) and reports what fails. -> the view's module, or null */
let preloading = null, preloaded = false;
function preload3d() {
  if (!preloading) {
    preloading = Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')])
      .then(() => import('../view3d/view3d.js'))
      .then(m => { m.warm3d(); preloaded = true; return m; })
      .catch(() => null);
  }
  return preloading;
}
/** the demo's map is known (the parser worker, a moment into the analysis): the 3D map's files are asked for now, not
 *  after the analysis (view3d.js prefetch3d) */
function prefetch3d(map) {
  if (wants3d()) preload3d().then(m => { if (m) m.prefetch3d(map); }).catch(() => null);
}
/** where the import map loads 'three' from (vendor/three, or a CDN if the page was changed to one) */
function threeSource() {
  try { return JSON.parse(document.querySelector('script[type=importmap]').textContent).imports.three; } catch (err) { return 'three'; }
}
/** the 3D view's start, in three steps that fail for different reasons: the libraries (three.js and
 *  its addon), the view's own modules, and creating the view. A failed import is explained by
 *  moduleCheck.js: the file of the chain that is missing / not served as JavaScript / unreachable, or
 *  (every file downloads) the browser's own message. The full error goes to the console. -> error text or null */
async function load3d(R) {
  if (!view3dModule) {
    try {
      await Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')]);
    } catch (err) {
      console.error('three.js could not be loaded from ' + threeSource() + ':', err);
      const why = await explainImportError(resolveSpecifier('three/addons/controls/OrbitControls.js', document.baseURI) || threeSource(), err);
      return 'The 3D view needs three.js, which could not be loaded from ' + threeSource() + ': ' + why + ' ' +
        (/^https?:/.test(threeSource()) ? 'Check the network connection to the CDN.' : 'Check that the vendor/ folder is served with the page.');
    }
    try {
      view3dModule = await import('../view3d/view3d.js');
    } catch (err) {
      console.error('3D view modules:', err);
      const why = await explainImportError(new URL('../view3d/view3d.js', import.meta.url).href, err);
      console.error('3D view modules - the reason: ' + why);
      return 'The 3D view failed to load its code: ' + why;
    }
  }
  if (state.replay !== R) return null;
  try {
    R.addView(new view3dModule.View3D(R, $('viewport')));
  } catch (err) {
    console.error('3D view:', err);
    for (const s of $('viewport').querySelectorAll('.view3d')) s.remove();   // what the failed start left
    return 'The 3D view failed to start: ' + err.message;
  }
  return null;
}
/** user: the viewer's own switch (remembered) */
async function setView(key, user = false) {
  const R = state.replay;
  if (!R) return;
  if (user) { try { localStorage.setItem(VIEW_KEY, key); } catch (err) { /* not stored */ } }
  $('view-error').hidden = true;
  if (key === '3d' && !R.views['3d']) {
    // (one load per replay: the 2D / 3D switch can be pressed while the start's load is running)
    const error = await (R.loading3d || (R.loading3d = load3d(R).finally(() => { R.loading3d = null; })));
    if (state.replay !== R) return;
    if (error) {
      showViewError(error.replace(/([^.])$/, '$1.') + ' Details are in the browser console; the 2D view is shown instead.');
      key = '2d';
    }
  }
  state.view = key;
  // (the load expected 3D and the demo shows 2D - the viewer's choice, or 3D failed: its steps will not come, or not now -
  // a 3D view that is hidden draws no first frame)
  const T = R.loadTrack && !R.loadTrack.finished ? R.loadTrack : null;
  if (T && key === '2d') T.skip(STEPS_3D_KEYS, 'not shown');
  for (const b of $('view-toggle').querySelectorAll('button')) b.classList.toggle('active', b.dataset.view === key);
  document.body.dataset.view = key;
  R.setView(key);
  renderRail();
}

function showViewError(text) {
  const box = $('view-error');
  box.textContent = text;
  box.hidden = false;
}

/* ---- the rail and the sidebar: the view options as sections of the sidebar, the rail's icon buttons jump to them ----
 * panels: {key, title, hint, icon, node} - the Layers panel of the replay (both views) and the active view's own (2D: the
 * heatmap, whose panel heatPanel.js builds: custom; 3D: Camera, Display, Graphics); the info section (match facts, map
 * details, shortcuts) at the end. The Players section (the team cards, replay.js) is part of the page. A section's class
 * pop-<key> names it (the tests, app.reload3d). A section's folding is kept while the page is open (the Players section's
 * is remembered: DRAWER_KEY.teams). */
const SHOWN_WITH_DEMO = ['export-btn', 'details-btn', 'view-toggle', 'sidebar-btn', 'drawer-open'];
const rail = { info: null, folded: new Map() };   // (an option section's folding for this visit; at the start only Layers is open)
function renderRail() {
  const R = state.replay, box = $('rail'), side = $('side-panels');
  clear(box);
  // (the sections of the view shown before go; their panels stay with their view - the 2D heatmap's is docked again when 2D shows)
  side.replaceChildren();
  rail.info = null;
  addRailItem({ key: 'teams', title: 'Players', icon: 'users' }, $('sec-teams'));
  const panels = [R.layersPanel, ...((R.view && R.view.panels) || [])];
  for (const p of panels) addRailItem(p, addSection(p));
  const info = { key: 'info', title: 'Match info', hint: 'and shortcuts', icon: 'info', node: el('div', { class: 'pop-body' }), fill: fillInfo };
  rail.info = { p: info, sec: addSection(info) };
  box.append(el('hr'));
  addRailItem(info, rail.info.sec);
  box.append(el('span', { class: 'grow' }),
    el('button', { class: 'ib', title: 'Sidebar (S)', 'aria-label': 'Toggle the sidebar', onclick: () => setSidebar($('sidebar').hidden) }, icon('sidebar')));
  refreshInfo();
  R.exportBtn.hidden = !(R.view && R.view.exportVideo);
}

/** a panel as a section of the sidebar: a header that folds it, the panel's own controls below */
function addSection(p) {
  let node = p.node;
  if (p.custom) {                                      // (the heatmap: heatPanel.js builds a popover - docked here instead)
    node = p.custom.panel;
    node.classList.remove('pop', 'glass');
    node.hidden = false;
  }
  const h = el('button', { class: 'sec-h', type: 'button', 'aria-expanded': 'true' }, p.title, p.hint ? el('small', null, p.hint) : null, el('span', { class: 'grow' }), icon('chev', 's'));
  const sec = el('div', { class: 'sec side-sec pop-' + p.key, role: 'region', 'aria-label': p.title }, h, el('div', { class: 'sec-body' }, node));
  h.addEventListener('click', () => {
    const open = sec.classList.contains('closed');
    setSection(sec, open);
    if (open) sec.scrollIntoView({ block: 'start' });
  });
  if (rail.folded.has(p.key) ? rail.folded.get(p.key) : p.key !== 'layers') setSection(sec, false, false);
  $('side-panels').append(sec);
  return sec;
}

/** a rail button: opens the sidebar and the section, and brings it into view; on an open section (sidebar shown) a
 *  second click folds it. Its aria-expanded says whether its section is open and shown (syncRail) */
function addRailItem(p, sec) {
  if (!sec.id) sec.id = 'sec-' + p.key;
  const b = el('button', { class: 'ib', title: p.title, 'aria-label': p.title, 'aria-controls': sec.id, 'aria-expanded': 'false', onclick: () => {
    if (!$('sidebar').hidden && !sec.classList.contains('closed')) { setSection(sec, false); return; }
    if ($('sidebar').hidden) setSidebar(true);
    setSection(sec, true);
    if (p.fill) p.fill(p.node);
    sec.scrollIntoView({ block: 'start' });
  } }, icon(p.icon));
  b.railSec = sec;
  $('rail').append(b);
  syncRail();
}
/** the rail buttons' state: expanded while their section is open in a shown sidebar */
function syncRail() {
  const shown = !$('sidebar').hidden;
  for (const b of $('rail').querySelectorAll('button')) if (b.railSec) b.setAttribute('aria-expanded', String(shown && !b.railSec.classList.contains('closed')));
}

/** the info section follows the map details while it is open (loading progress, warnings) */
function refreshInfo() {
  const o = rail.info;
  if (o && !o.sec.classList.contains('closed')) fillInfo(o.p.node);
}
InfoHint.onChange = refreshInfo;

/** the info popover: the match facts (overview.js), the active view's map details, the shortcuts */
function fillInfo(node) {
  const R = state.replay, v = R && R.view;
  const keys = [['Space', 'Play / pause'], ['← / →', '5 s back / forward'], ['Shift + ← / →', 'Previous / next round'], ['− / +', 'Slower / faster'], ['M', 'Mute (3D)'], ['H', 'HUD on / off'], ['T', 'Chat on / off'], ['G', 'Damage (hits) on / off'], ['Tab', 'Hold for the scoreboard'], ['V', 'Switch 2D / 3D'], ['S / K', 'Sidebar / kill feed'], ['I / O', 'Export range start / end'], ['F', 'Fullscreen (not in the free camera)'], ['Esc', 'Close a dialog']];
  if (v && v.key === '2d') keys.push(['Q / E', 'Rotate the map'], ['Wheel / drag', 'Zoom / pan, double-click: reset']);
  if (v && v.key === '3d') keys.push(['C', 'Cycle the camera'], ['X', 'X-ray: off / players / players + names'], ['W A S D, R / F', 'Free camera: move, up / down (Shift: fast)']);
  const text = v && v.info ? v.info.text : '';
  const L = state.track && state.track.finished && state.track.total != null && R && R.loadTrack === state.track ? state.track : null;
  node.replaceChildren(state.info,
    L ? el('div', { class: 'grp' }, el('h4', null, 'Loaded in ' + (L.total < 1000 ? Math.round(L.total) + ' ms' : (L.total / 1000).toFixed(1) + ' s')), el('p', { class: 'info-text' }, L.summary())) : '',
    text ? el('div', { class: 'grp' }, el('h4', null, v.key === '2d' ? 'Map image' : 'Map data'), el('p', { class: 'info-text' + (v.info.warn ? ' warn' : '') }, text)) : '',
    el('div', { class: 'grp' }, el('h4', null, 'Shortcuts'),
      el('dl', { class: 'keys' }, keys.map(([k, what]) => [el('dt', null, el('kbd', null, k)), el('dd', null, what)]))));
}

/** the status line under the player bar: what the demo is, in numbers */
function fillStatus(d) {
  const m = d.meta, played = d.rounds.filter(r => r.kind === 'round').length, kills = d.kills.length;
  const hs = kills ? Math.round(100 * d.kills.filter(k => k.headshot).length / kills) + ' %' : '-';
  // (the players of the two teams; without teams - free-for-all - every player with positions)
  const inTeams = d.players.filter(p => p.team === 'A' || p.team === 'B').length;
  const players = inTeams || d.players.filter(p => d.positions && d.positions[p.client]).length;
  const L = state.track && state.track.finished && state.track.total != null ? state.track : null;
  const item = (v, label) => el('span', null, el('b', null, String(v)), ' ' + label);
  $('status').replaceChildren(
    el('span', { class: 'ok' }, '● parsed'),
    item(played, played === 1 ? 'round' : 'rounds'), item(kills, kills === 1 ? 'kill' : 'kills'), el('span', null, 'HS ', el('b', null, hs)), item(players, 'players'),
    el('span', { class: 'grow' }),
    el('span', null, (m.mapDisplay || m.map || '?') + ' · ' + (m.gametypeDisplay || m.gametype || '?')),
    m.protocolLabel ? el('span', null, m.protocolLabel) : '',
    L ? el('span', null, 'loaded in ' + (L.total < 1000 ? Math.round(L.total) + ' ms' : (L.total / 1000).toFixed(1) + ' s')) : '');
}

/* ---- the sidebar and the kill feed column: shown / hidden, remembered; the sections folded ---- */
const storeKey = (key, v) => { try { localStorage.setItem(key, v); } catch (err) { /* not stored */ } };
const storedKey = key => { try { return localStorage.getItem(key); } catch (err) { return null; } };
/* A narrow window (css: under 1100 px the sidebar and the kill feed open over the view, not beside it): both start closed
 * there, one at a time opens (its button, S / K, a rail button) and a tap on the view closes it. Their remembered states
 * are the wide window's - a narrow window neither reads nor changes them; back to a wide window they are as remembered. */
const NARROW = window.matchMedia ? window.matchMedia('(max-width: 1099px)') : null;
const narrow = () => !!(NARROW && NARROW.matches);
/** store: remember the choice (the default on a wide window) */
function setDrawer(open, store = !narrow()) {
  if (open && narrow() && !$('sidebar').hidden) setSidebar(false);
  $('viewer').classList.toggle('kf-off', !open);
  $('drawer').hidden = !open;
  $('drawer-open').classList.toggle('on', open);
  $('drawer-open').setAttribute('aria-pressed', String(open));
  if (store) storeKey(DRAWER_KEY, open ? 'open' : 'closed');
}
function setSidebar(open, store = !narrow()) {
  if (open && narrow() && !$('drawer').hidden) setDrawer(false);
  $('viewer').classList.toggle('sb-off', !open);
  $('sidebar').hidden = !open;
  $('sidebar-btn').classList.toggle('on', open);
  $('sidebar-btn').setAttribute('aria-pressed', String(open));
  syncRail();
  if (store) storeKey(SIDEBAR_KEY, open ? 'open' : 'closed');
}
/** the panels for the window's width now: closed on a narrow window, as remembered on a wide one */
function panelsForWidth() {
  if (narrow()) { setSidebar(false, false); setDrawer(false, false); }
  else { setSidebar(storedKey(SIDEBAR_KEY) !== 'closed', false); setDrawer(storedKey(DRAWER_KEY) !== 'closed', false); }
}
/** store: by the viewer (a click); the Players section's state is remembered, the others' for this visit. The option
 *  sections are an accordion: one open at a time (the Players section, the live team list, is not one of them) */
function setSection(sec, open, store = true) {
  if (open && sec.id !== 'sec-teams') for (const o of $('side-panels').children) if (o !== sec && !o.classList.contains('closed')) setSection(o, false, store);
  sec.classList.toggle('closed', !open);
  sec.querySelector('.sec-h').setAttribute('aria-expanded', String(open));
  syncRail();
  if (sec.id === 'sec-teams') { if (store) storeKey(DRAWER_KEY + '.teams', open ? 'open' : 'closed'); }
  else {
    const key = [...sec.classList].find(c => c.startsWith('pop-'));
    if (key && store) rail.folded.set(key.slice(4), !open);
    if (open && rail.info && sec === rail.info.sec) fillInfo(rail.info.p.node);
  }
}

/* ---- match details overlay (the tabs of js/c4/ui) ---- */
function showDetails(open) {
  $('details').hidden = !open;
  $('details-btn').classList.toggle('active', open);
  if (open) showTab(state.detailsTab);
}
function showTab(key) {
  state.detailsTab = key;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b.dataset.tab === key);
  for (const p of document.querySelectorAll('.details .tab-panel')) p.classList.toggle('active', p.id === 'tab-' + key);
  if (!state.data || state.rendered.has(key)) return;
  const panel = $('tab-' + key);
  clear(panel);
  try { C4.tabs[key].render(panel, app); }
  catch (err) { console.error(err); panel.append(el('div', { class: 'banner banner-error' }, 'This tab could not be rendered: ' + err.message)); }
  state.rendered.add(key);
}

/* ---- export ---- */
function exportJson() {
  const d = state.data;
  if (!d) return;
  const out = Object.assign({}, d, { positions: '(omitted)' });
  app.download(app.fileBase + '.json', JSON.stringify(out, null, 1));
}

/* ---- wiring ---- */
function init() {
  // the game sounds' AudioContext, made in the first click / key (audioUnlock.js: the browsers' autoplay rules)
  armAudio();
  // the icons of the static markup
  $('details-btn').append(icon('chart'));
  $('export-btn').append(icon('json'));
  $('details-close').append(icon('x'));
  $('drawer-open').append(icon('panel'));
  $('sidebar-btn').append(icon('sidebar'));
  setupFullscreen();
  $('drawer-open').addEventListener('click', () => setDrawer($('drawer').hidden));
  $('sidebar-btn').addEventListener('click', () => setSidebar($('sidebar').hidden));
  // the kill feed column's own close button
  document.querySelector('#drawer .feed-head').append(el('button', { class: 'ib', type: 'button', title: 'Hide the kill feed (K)', 'aria-label': 'Hide panel', onclick: () => setDrawer(false) }, icon('x', 's')));
  const stored = key => { try { return localStorage.getItem(key); } catch (err) { return null; } };
  if (narrow()) panelsForWidth();
  else { setDrawer(stored(DRAWER_KEY) !== 'closed'); setSidebar(stored(SIDEBAR_KEY) !== 'closed'); }
  if (NARROW) NARROW.addEventListener('change', panelsForWidth);
  // (a narrow window: a tap on the view closes the panel open over it)
  $('viewport').addEventListener('pointerdown', () => { if (narrow()) { if (!$('sidebar').hidden) setSidebar(false); if (!$('drawer').hidden) setDrawer(false); } });
  const teams = $('sec-teams');
  teams.querySelector('.sec-h').append(icon('chev', 's'));
  teams.querySelector('.sec-h').addEventListener('click', () => setSection(teams, teams.classList.contains('closed')));
  if (stored(DRAWER_KEY + '.teams') === 'closed') setSection(teams, false, false);
  const onFiles = files => { if (files && files[0]) load(files[0]); };
  $('file-input').addEventListener('change', e => { onFiles(e.target.files); e.target.value = ''; });
  $('file-input-2').addEventListener('change', e => { onFiles(e.target.files); e.target.value = ''; });
  $('export-btn').addEventListener('click', exportJson);
  $('copy-link-btn').addEventListener('click', copyLink);
  $('progress-cancel').addEventListener('click', cancelLoad);
  $('details-btn').addEventListener('click', () => showDetails($('details').hidden));
  $('details-close').addEventListener('click', () => showDetails(false));
  for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => showTab(b.dataset.tab));
  for (const b of $('view-toggle').querySelectorAll('button')) b.addEventListener('click', () => setView(b.dataset.view, true));
  let depth = 0;
  const isFile = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragenter', e => { if (!isFile(e)) return; e.preventDefault(); depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragover', e => { if (isFile(e)) e.preventDefault(); });
  window.addEventListener('dragleave', e => { if (!isFile(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
  window.addEventListener('drop', e => {
    if (!isFile(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    onFiles(e.dataTransfer.files);
  });
  // Tab (held): the scoreboard - the viewer's key unless the focus is in a form field or dropdown, a popover or a
  // dialog is open (there Tab moves the focus as usual)
  const tabFree = () => {
    const ae = document.activeElement, tag = (ae && ae.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (ae && ae.isContentEditable)) return false;
    if (!$('details').hidden || document.querySelector('dialog[open], .modal:not([hidden])')) return false;
    return true;
  };
  window.addEventListener('keyup', e => { if (e.code === 'Tab' && state.scores) state.scores.show(false); });
  window.addEventListener('blur', () => { if (state.scores) state.scores.show(false); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.scores) state.scores.show(false); });
  window.addEventListener('keydown', e => {
    const R = state.replay;
    if (!R) return;
    if (e.code === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && state.scores && !$('viewer').hidden && tabFree()) {
      e.preventDefault();
      state.scores.show(true);
      return;
    }
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' && document.activeElement.type !== 'checkbox' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.code === 'Escape' && !$('details').hidden) { showDetails(false); return; }
    if (!$('details').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (R.view && R.view.capturesKeys && R.view.capturesKeys(e)) return;
    // Space on a focused button / link / row presses that control, it does not also play
    const ae = document.activeElement;
    if (e.code === 'Space' && ae && (tag === 'BUTTON' || tag === 'A' || ae.getAttribute('role') === 'button')) return;
    if (e.code === 'Space') { e.preventDefault(); R.pb.toggle(); }
    else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && e.shiftKey) { e.preventDefault(); R.stepRound(e.code === 'ArrowLeft' ? -1 : 1); fsFlash(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); R.pb.seek(R.pb.t - C4.mapConfig.SEEK_STEP_MS, -1); fsFlash(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); R.pb.seek(R.pb.t + C4.mapConfig.SEEK_STEP_MS, 1); fsFlash(); }
    else if (e.code === 'KeyV') { e.preventDefault(); setView(state.view === '2d' ? '3d' : '2d', true); }
    // (S in the free camera flies back: cameras.js takes it first)
    else if (e.code === 'KeyS' && !e.shiftKey) { e.preventDefault(); setSidebar($('sidebar').hidden); }
    else if (e.code === 'KeyK' && !e.shiftKey) { e.preventDefault(); setDrawer($('drawer').hidden); }
    else if (e.code === 'KeyM' && !e.shiftKey) { e.preventDefault(); R.toggleMute(); }
    else if (e.code === 'KeyH' && !e.shiftKey) { e.preventDefault(); R.setHudHidden(!R.hudHidden); fsFlash(); }
    else if (e.code === 'KeyT' && !e.shiftKey) { e.preventDefault(); R.setChat(!R.chatOn); fsFlash(); }
    else if (e.code === 'KeyG' && !e.shiftKey) { e.preventDefault(); R.setDamage(!R.damageOn); fsFlash(); }
    // (− / +: by the character, the keyboard layouts put + on different keys)
    else if (e.key === '-' || e.key === '+' || e.key === '=') { e.preventDefault(); R.stepSpeed(e.key === '-' ? -1 : 1); fsFlash(); }
    else if (e.code === 'KeyI') { e.preventDefault(); R.setMark('a'); }
    else if (e.code === 'KeyO') { e.preventDefault(); R.setMark('b'); }
    // (F in the free camera flies down: cameras.js takes it first)
    else if (e.code === 'KeyF' && !e.shiftKey) { e.preventDefault(); toggleFullscreen(); }
  });
  // optional: index.html?demo=<path of a .dm_1 file on this site> (served over http). Only the site's own files - a demo
  // of another site comes with ?demoUrl= (below), with its checks
  // debug view, off by default: index.html?debug=models - every character combination and weapon model on a turntable with its
  // model and material names (view3d/turntable.js; with ?demo= also the demo's combinations, once it is loaded)
  if (new URLSearchParams(location.search).get('debug') === 'models') {
    import('../view3d/turntable.js').then(m => m.openTurntable()).catch(err => { console.error(err); fail('The model debug view did not start: ' + err.message); });
  }
  // a demo link from another site: ?demoUrl=<https URL of a .dm_1>[&name=][&autoplay=1], or the same after # (demoUrl.js;
  // README "Opening a demo from a link") - without it the start is as before
  // the 3D view's code ahead of its first use (preload3d), once the page's own files are in
  if (wants3d() && new URLSearchParams(location.search).get('debug') !== 'models') {
    if (document.readyState === 'complete') preload3d(); else window.addEventListener('load', () => preload3d(), { once: true });
  }
  // a file picked or dropped while the page was loading (index.html's boot script kept it): opened now
  const boot = window.C4boot;
  const pending = boot && boot.pending;
  const link = demoLinkParams();
  const demoUrl = link ? null : new URLSearchParams(location.search).get('demo');
  if (pending) onFiles([pending]);
  else if (link) loadFromLink(link);
  else if (demoUrl) {
    let url = null;
    try { url = new URL(demoUrl, location.href); } catch (err) { /* not a URL */ }
    if (!url || url.origin !== location.origin) fail('?demo= opens only a demo file on this site (a path such as demos/my.dm_1).');
    else {
      const fileName = decodeURIComponent(url.pathname.split('/').pop()) || 'demo.dm_1';
      $('dropzone').hidden = true;
      $('progress').hidden = false;
      $('file-name').textContent = fileName;
      const T = newTrack('Loading ' + fileName);
      T.start('download');
      T.watch('download', exactly(url.href));
      const loadId = state.loadId;
      fetchSiteDemo(url, T)
        .then(file => { if (loadId === state.loadId && !T.finished) { T.end('download'); load(file, null, T); } })
        .catch(err => { if (loadId === state.loadId) fail('Could not load ' + demoUrl + ': ' + err.message); });
    }
  }
  // the app is up: the page's loading indicator records the time and fades out (index.html)
  if (boot && boot.done) boot.done();
}
/* Fullscreen: the viewer (the view with its HUD, the player bar, the kill feed) as the browser's fullscreen element - the
 * rail, the sidebar and the status line hidden (css .viewer.fs), the view fills the screen. The player bar is over the view
 * when it shows (the view and the HUD do not move): it slides in while the mouse is at the bottom of the screen, on a touch
 * and on a seek by the keys, and out FS_HIDE_MS after that - not while the mouse is at the bottom or on it, the playhead is
 * dragged or a dropdown is open. The kill feed (if shown) stays over the view's right side while the mouse moves; it, the
 * cursor and the exit button go after FS_IDLE_MS without a move, unless the mouse is on the bar or the feed. The browser's
 * own exit (Esc) restores the layout through fullscreenchange, like the button and F. */
const FS_HIDE_MS = 2000, FS_IDLE_MS = 2000;
const FS_ZONE_PX = 24;                // the bottom area: the bar's place and this much above it
let fsFlash = () => {};               // shows the player bar for FS_HIDE_MS (setupFullscreen)
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
function toggleFullscreen() {
  const vw = $('viewer');
  if (!vw || vw.hidden) return;
  const fn = fsElement() ? (document.exitFullscreen || document.webkitExitFullscreen) : (vw.requestFullscreen || vw.webkitRequestFullscreen);
  if (!fn) return;
  const p = fn.call(fsElement() ? document : vw);
  if (p && p.catch) p.catch(err => console.warn('fullscreen refused:', err.message));
}
function setupFullscreen() {
  const btn = $('fs-btn'), vw = $('viewer'), bar = $('controls'), feed = $('drawer');
  const supported = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  btn.hidden = !supported;
  if (!supported) return;
  btn.append(icon('expand'));
  btn.addEventListener('click', () => { toggleFullscreen(); btn.blur(); });
  // (the bar's own height for the kill feed and the hints over the view in fullscreen: it wraps on a narrow screen)
  if (window.ResizeObserver) new ResizeObserver(() => vw.style.setProperty('--bar-real', bar.offsetHeight + 'px')).observe(bar);
  let hideTimer = 0, idleTimer = 0, inZone = false, overBar = false, overFeed = false, pressed = false, listOpen = false, lastX = -1, lastY = -1;
  const isFs = () => vw.classList.contains('fs');
  const held = () => inZone || overBar || pressed || listOpen;
  // (the bar's controls keep the keyboard no longer than the bar shows: a dropdown with the focus takes the shortcuts)
  const hide = () => {
    hideTimer = 0;
    vw.classList.remove('fs-ui');
    if (bar.contains(document.activeElement)) document.activeElement.blur();
  };
  const update = () => {
    if (!isFs()) return;
    if (held()) { vw.classList.add('fs-ui'); clearTimeout(hideTimer); hideTimer = 0; }
    else if (vw.classList.contains('fs-ui') && !hideTimer) hideTimer = setTimeout(hide, FS_HIDE_MS);
  };
  const awake = () => {
    vw.classList.remove('fs-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!overBar && !overFeed && !pressed && !listOpen) vw.classList.add('fs-idle'); }, FS_IDLE_MS);
  };
  fsFlash = () => {
    if (!isFs()) return;
    vw.classList.add('fs-ui');
    clearTimeout(hideTimer); hideTimer = 0;
    update();
  };
  // (the bar's and the feed's places from their layout boxes: the bar slides in under a resting mouse, a drag captures the
  // pointer - by the place, not the event's target)
  const inside = (e, n) => !n.hidden && e.clientY >= n.offsetTop && e.clientY < n.offsetTop + n.offsetHeight && e.clientX >= n.offsetLeft && e.clientX < n.offsetLeft + n.offsetWidth;
  vw.addEventListener('pointermove', e => {
    // (not a move: a browser's event after the layout changed under the resting mouse)
    if (!isFs() || (e.clientX === lastX && e.clientY === lastY)) return;
    lastX = e.clientX; lastY = e.clientY;
    awake();
    if (e.pointerType === 'touch') return;
    overBar = inside(e, bar);
    overFeed = inside(e, feed);
    inZone = e.clientY >= bar.offsetTop - FS_ZONE_PX;
    // (a page event: the dropdown's list, which takes the mouse while open, is closed)
    if (listOpen && !e.target.closest('select')) listOpen = false;
    update();
  });
  vw.addEventListener('pointerleave', () => { inZone = overBar = overFeed = false; update(); });
  vw.addEventListener('pointerdown', e => {
    if (!isFs()) return;
    awake();
    if (e.target.closest('#controls')) {
      pressed = true;
      if (e.target.closest('select')) listOpen = !listOpen;
      update();
    }
    if (e.pointerType === 'touch') fsFlash();
  });
  const released = () => { pressed = false; update(); };
  window.addEventListener('pointerup', released);
  window.addEventListener('pointercancel', released);
  window.addEventListener('blur', released);
  bar.addEventListener('change', e => { if (isFs() && e.target.tagName === 'SELECT') { listOpen = false; e.target.blur(); update(); } });
  bar.addEventListener('focusout', () => { listOpen = false; update(); });
  const sync = () => {
    const on = fsElement() === vw;
    vw.classList.toggle('fs', on);
    vw.classList.remove('fs-ui', 'fs-idle');
    clearTimeout(hideTimer); clearTimeout(idleTimer); hideTimer = 0;
    inZone = overBar = overFeed = pressed = listOpen = false; lastX = lastY = -1;
    if (on) { awake(); showDetails(false); }
    btn.replaceChildren(icon(on ? 'shrink' : 'expand'));
    btn.title = on ? 'Exit fullscreen (F / Esc)' : 'Fullscreen (F)';
    btn.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
}
init();
