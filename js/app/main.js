/* App shell: file loading (worker), the app facade the UI modules of js/c4/ui expect (they come from the 2D viewer this
 * project started from, with its parser and analysis), the 2D/3D
 * toggle, the rail of view options with its popovers, the drawer, the match-details overlay and
 * keyboard shortcuts. One Replay (shared state) per demo. */
import { Match } from './match.js';
import { Replay } from './replay.js';
import { View2D } from '../view2d/view2d.js';
import { InfoHint } from './infoHint.js';
import { explainImportError, resolveSpecifier } from './moduleCheck.js';
import { armAudio } from './audioUnlock.js';
import { ScoresOverlay } from './scoresOverlay.js';
import { migrateSettings } from './settings.js';
import { demoLinkParams, checkDemoUrl, demoName, downloadDemo } from './demoUrl.js';
import '../c4/ui/killfeed.js';           // C4.killfeed: the game's kill feed of the 3D view and of both video exports

const C4 = window.C4;
const { el, clear, coloured, teamClass, icon } = C4.ui;
const $ = id => document.getElementById(id);
// the view (2D / 3D): stored only when the viewer switches it (the toggle, V) - not by the start, a deep link or the
// fallback to 2D after a 3D error; a demo opens in 3D otherwise (settings.js: the old key, written at every start, is
// dropped once)
const VIEW_KEY = 'cod4demo.view2';
migrateSettings();
const DRAWER_KEY = 'cod4demo.drawer';      // 'open' / 'closed' and '.teams' / '.feed' ('closed': section folded)

// source: the demo link the shown demo came from ({url, name, autoplay}; demoUrl.js), null for a file; download: the
// AbortController of a link's download in progress
const state = { data: null, fileInfo: null, worker: null, loadId: 0, replay: null, view: '3d', rendered: new Set(), detailsTab: 'scoreboard',
  source: null, download: null };
try { const v = localStorage.getItem(VIEW_KEY); if (v === '2d' || v === '3d') state.view = v; } catch (err) { /* storage blocked */ }

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/* ---- app facade (used by the UI modules of js/c4/ui: scoreboard, rounds, chat, events, popups) ---- */
const app = {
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
    const btn = reopen && [...$('rail').querySelectorAll('button')].find(b => b.title.toLowerCase() === reopen);
    if (btn) btn.click();
  },
  /** the player seen at t: the selected one, else the demo's own */
  povAt(t) { const R = state.replay; return !R ? null : R.focus != null ? R.focus : R.match.followedAt(t); },
  /** from the details tabs: close the overlay and jump to 2 s before t */
  gotoMap(t, roundIndex) {
    showDetails(false);
    if (state.replay) state.replay.gotoEvent(Math.max(0, t - 2000), roundIndex);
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

/* ---- loading ---- */
/** source: the demo link the file was downloaded from (loadFromLink), else null */
async function load(file, source = null) {
  if (state.download) { state.download.abort(); state.download = null; }       // (a file opened while a link downloads)
  state.source = source;
  $('copy-link-btn').hidden = true;
  progressMode(false);
  $('error').hidden = true;
  clear($('warnings'));
  closePop();
  $('viewer').hidden = true;
  for (const id of ['export-btn', 'details-btn', 'view-toggle']) $(id).hidden = true;
  document.body.classList.remove('loaded');
  if (state.replay) { state.replay.destroy(); state.replay = null; }
  $('dropzone').hidden = true;
  $('progress').hidden = false;
  $('progress-label').textContent = 'Reading ' + file.name + ' …';
  setProgress(0);
  $('file-name').textContent = file.name;
  if (!/\.dm_1$/i.test(file.name)) console.warn('File does not end in .dm_1 - trying anyway.');
  state.fileInfo = { name: file.name, size: file.size, lastModified: file.lastModified };
  const loadId = ++state.loadId;
  let buffer;
  try { buffer = await file.arrayBuffer(); }
  catch (err) { return fail('The file could not be read: ' + err.message); }
  // (a viewer script the browser did not load: loaded again first - the worker is built from the loaded modules)
  try { await C4.scriptsReady(); }
  catch (err) { return fail('The demo could not be analysed: ' + err.message + '.'); }
  if (loadId !== state.loadId) return;
  $('progress-label').textContent = 'Parsing ' + file.name + ' (' + (file.size / 1e6).toFixed(1) + ' MB) …';
  if (state.worker) { state.worker.terminate(); state.worker = null; }
  const worker = C4.createParserWorker();
  if (!worker) return parseMainThread(buffer, loadId);
  state.worker = worker;
  worker.onmessage = ev => {
    const m = ev.data;
    if (m.type === 'progress') setProgress(m.value);
    else if (m.type === 'map') { if (loadId === state.loadId) prefetch3d(m.map); }
    else if (m.type === 'done') { worker.terminate(); state.worker = null; finish(m.data, loadId); }
    else if (m.type === 'error') { worker.terminate(); state.worker = null; failDemo(m.message, m.invalid, m.stack); }
  };
  worker.onerror = e => {
    e.preventDefault();
    worker.terminate();
    state.worker = null;
    console.warn('Worker failed, parsing on the main thread instead.', e.message);
    parseMainThread(buffer, loadId);
  };
  worker.postMessage({ buffer, fileInfo: state.fileInfo }, [buffer]);
}

function parseMainThread(buffer, loadId) {
  $('progress-label').textContent += ' (main thread - the page may freeze briefly)';
  setTimeout(() => {
    let data;
    try { data = C4.analyzeDemo(new Uint8Array(buffer), state.fileInfo, setProgress); }
    catch (err) { return failDemo(err.message, err instanceof C4.demo.DemoError, err.stack); }
    finish(data, loadId);
  }, 30);
}

function finish(data, loadId) {
  if (loadId !== state.loadId) return;
  // "unseen" of the own-kill metrics (ownKills.js) is the view cones' verdict: the 2D viewer's sight test through the
  // map geometry is not part of this viewer - the summary says so
  if (data.ownKills) data.ownKills.sight = { method: 'cone', map: data.meta.map || null, reason: 'sight lines are not tested in this viewer' };
  if (!data.positions || !Object.keys(data.positions).length) {
    return fail('The demo was read, but it contains no player positions - nothing to replay. ' +
      'The demo may be damaged or recorded with an unsupported protocol (' + (data.meta.protocolLabel || 'unknown') + ').');
  }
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
  progressMode(false);
  $('progress').hidden = true;
  $('dropzone').hidden = false;
  const box = $('error');
  // (all text nodes: a demo link's address and name are never read as HTML)
  clear(box).append(el('strong', null, title), message);
  if (hint) box.append(el('p', { class: 'error-hint' }, hint));
  if (openButton) box.append(el('p', { class: 'error-actions' }, el('button', { class: 'tb pri', type: 'button', onclick: () => $('file-input').click() }, 'Open demo')));
  box.classList.toggle('banner-note', title !== 'Error: ');
  box.hidden = false;
}

function setProgress(v) { $('progress-fill').style.width = Math.round(v * 100) + '%'; }
/** the progress section while a demo link downloads: the Cancel button, the bar running without a known size */
function progressMode(download, indeterminate = false) {
  $('progress-cancel').hidden = !download;
  $('progress').classList.toggle('indeterminate', download && indeterminate);
}

/* ---- a demo link: ?demoUrl=<https URL>[&name=][&autoplay=1], also after # (demoUrl.js) ---- */
async function loadFromLink(p) {
  let url;
  try { url = checkDemoUrl(p.demoUrl); }
  catch (err) { return failLink(err); }
  const name = demoName(p.name, url);
  closePop();
  $('error').hidden = true;
  $('dropzone').hidden = true;
  $('progress').hidden = false;
  $('file-name').textContent = name;
  const label = 'Downloading ' + name + ' from ' + url.hostname + ' …';
  $('progress-label').textContent = label;
  setProgress(0);
  progressMode(true, true);
  const ctrl = new AbortController();
  state.download = ctrl;
  const mb = n => (n / 1e6).toFixed(1) + ' MB';
  let file;
  try {
    file = await downloadDemo(url, name, {
      signal: ctrl.signal,
      onProgress: (f, n) => {
        if (state.download !== ctrl) return;
        progressMode(true, f == null);
        if (f != null) setProgress(f);
        $('progress-label').textContent = label + ' ' + (f != null ? Math.round(f * 100) + ' % (' + mb(n) + ')' : mb(n));
      }
    });
  } catch (err) {
    if (state.download !== ctrl) return;               // (replaced: a file was opened meanwhile)
    state.download = null;
    return failLink(err);
  }
  if (state.download !== ctrl) return;
  state.download = null;
  load(file, { url: url.href, name, autoplay: p.autoplay });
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
  $('viewer').hidden = false;
  for (const id of ['export-btn', 'details-btn', 'view-toggle']) $(id).hidden = false;
  state.rendered.clear();
  for (const id of ['tab-scoreboard', 'tab-rounds', 'tab-chat', 'tab-events']) clear($(id));
  showDetails(false);

  const match = new Match(data, app);
  const replay = new Replay(match, app, { viewport: $('viewport'), controls: $('controls'), teams: $('teams'), feed: $('feed'), head: $('drawer-head') });
  $('drawer-head').append(el('button', { class: 'ib', title: 'Hide the panel', 'aria-label': 'Hide panel', onclick: () => setDrawer(false) }, icon('panel')));
  state.replay = replay;
  if (state.scores) state.scores.destroy();
  state.scores = new ScoresOverlay($('viewport'), replay);   // the scoreboard while Tab is held
  window.cod4 = { replay, match, data };            // debugging handle
  replay.addView(new View2D(replay, $('viewport')));
  // deep link: ?view=2d|3d&t=<match time in seconds>&focus=<player name>
  const q = new URLSearchParams(location.search);
  if (q.get('t') != null) replay.seek(Number(q.get('t')) * 1000);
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
let preloading = null;
function preload3d() {
  if (!preloading) {
    preloading = Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')])
      .then(() => import('../view3d/view3d.js'))
      .then(m => { m.warm3d(); return m; })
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

/* ---- the rail: the view options as icon buttons, each with a popover (one open at a time) ----
 * panels: {key, title, hint, icon, node} - the Layers panel of the replay (both views) and the active
 * view's own (2D: the heatmap, which brings its own button and popover: custom; 3D: Camera, Display,
 * Graphics); the info popover (match facts, map details, shortcuts) at the end. */
const rail = { open: null, pops: [] };
function renderRail() {
  const R = state.replay, box = $('rail');
  closePop();
  clear(box);
  for (const p of rail.pops) p.remove();
  rail.pops = [];
  rail.custom = null;
  const panels = [R.layersPanel, ...((R.view && R.view.panels) || [])];
  for (const p of panels) addRailItem(p);
  box.append(el('hr'));
  addRailItem({ key: 'info', title: 'Match info', hint: 'and shortcuts', icon: 'info', node: el('div', { class: 'pop-body' }), fill: fillInfo });
  R.exportBtn.hidden = !(R.view && R.view.exportVideo);
}

function addRailItem(p) {
  const box = $('rail');
  if (p.custom) {                                      // (its own button and popover: heatPanel.js)
    box.append(p.custom.button);
    rail.custom = p.custom;
    return;
  }
  const pop = el('div', { class: 'pop glass pop-' + p.key, role: 'dialog', 'aria-label': p.title, hidden: true },
    el('h4', null, p.title, p.hint ? el('span', null, p.hint) : null));
  pop.append(p.node);
  const btn = el('button', { class: 'ib', title: p.title, 'aria-label': p.title, 'aria-expanded': 'false', 'aria-haspopup': 'dialog',
    onclick: () => (rail.open && rail.open.btn === btn ? closePop() : openPop(btn, pop, p)) }, icon(p.icon));
  box.append(btn);
  $('viewport').append(pop);
  rail.pops.push(pop);
}

function openPop(btn, pop, p) {
  closePop();
  if (rail.custom && rail.custom.close) rail.custom.close();
  if (p.fill) p.fill(p.node);
  pop.hidden = false;
  btn.classList.add('on');
  btn.setAttribute('aria-expanded', 'true');
  rail.open = { btn, pop, p };
}
/** refocus: back to the rail button (Esc from the keyboard) */
function closePop(refocus = false) {
  const o = rail.open;
  if (!o) return;
  o.pop.hidden = true;
  o.btn.classList.remove('on');
  o.btn.setAttribute('aria-expanded', 'false');
  rail.open = null;
  if (refocus) o.btn.focus();
}
// a click outside the open popover (and its button) or Escape closes it
document.addEventListener('mousedown', e => { const o = rail.open; if (o && !o.pop.contains(e.target) && !o.btn.contains(e.target)) closePop(); }, true);
// the info popover follows the map details while open (loading progress, warnings)
InfoHint.onChange = () => { const o = rail.open; if (o && o.p.key === 'info') fillInfo(o.p.node); };

/** the info popover: the match facts (overview.js), the active view's map details, the shortcuts */
function fillInfo(node) {
  const R = state.replay, v = R && R.view;
  const keys = [['Space', 'Play / pause'], ['← / →', '5 s back / forward'], ['Tab', 'Hold for the scoreboard'], ['V', 'Switch 2D / 3D'], ['I / O', 'Export range start / end'], ['F', 'Fullscreen (not in the free camera)'], ['Esc', 'Close a popover or dialog']];
  if (v && v.key === '2d') keys.push(['Q / E', 'Rotate the map'], ['Wheel / drag', 'Zoom / pan, double-click: reset']);
  if (v && v.key === '3d') keys.push(['C', 'Cycle the camera'], ['X', 'X-Ray: off / players / players + names'], ['W A S D, R / F', 'Free camera: move, up / down (Shift: fast)']);
  const text = v && v.info ? v.info.text : '';
  node.replaceChildren(state.info,
    text ? el('div', { class: 'grp' }, el('h4', null, v.key === '2d' ? 'Map image' : 'Map data'), el('p', { class: 'info-text' + (v.info.warn ? ' warn' : '') }, text)) : '',
    el('div', { class: 'grp' }, el('h4', null, 'Shortcuts'),
      el('dl', { class: 'keys' }, keys.map(([k, what]) => [el('dt', null, el('kbd', null, k)), el('dd', null, what)]))));
}

/* ---- the drawer (teams, kill feed): hidden / shown, its sections folded; remembered ---- */
function setDrawer(open) {
  $('viewport').classList.toggle('drawer-off', !open);
  $('drawer').hidden = !open;
  $('drawer-open').hidden = open;
  try { localStorage.setItem(DRAWER_KEY, open ? 'open' : 'closed'); } catch (err) { /* not stored */ }
}
function setSection(sec, open) {
  sec.classList.toggle('closed', !open);
  sec.querySelector('.sec-h').setAttribute('aria-expanded', String(open));
  try { localStorage.setItem(DRAWER_KEY + '.' + sec.id.replace('sec-', ''), open ? 'open' : 'closed'); } catch (err) { /* not stored */ }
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
  setupFullscreen();
  $('drawer-open').addEventListener('click', () => setDrawer(true));
  const stored = key => { try { return localStorage.getItem(key); } catch (err) { return null; } };
  setDrawer(stored(DRAWER_KEY) !== 'closed');
  for (const sec of document.querySelectorAll('.drawer .sec')) {
    sec.querySelector('.sec-h').append(icon('chev', 's'));
    sec.querySelector('.sec-h').addEventListener('click', () => setSection(sec, sec.classList.contains('closed')));
    if (stored(DRAWER_KEY + '.' + sec.id.replace('sec-', '')) === 'closed') setSection(sec, false);
  }
  const onFiles = files => { if (files && files[0]) load(files[0]); };
  $('file-input').addEventListener('change', e => { onFiles(e.target.files); e.target.value = ''; });
  $('file-input-2').addEventListener('change', e => { onFiles(e.target.files); e.target.value = ''; });
  $('export-btn').addEventListener('click', exportJson);
  $('copy-link-btn').addEventListener('click', copyLink);
  $('progress-cancel').addEventListener('click', () => { if (state.download) state.download.abort(); });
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
    if (rail.open || !$('details').hidden || document.querySelector('dialog[open], .modal:not([hidden])')) return false;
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
    if (e.code === 'Escape' && rail.open) { closePop(true); return; }
    if (e.code === 'Escape' && !$('details').hidden) { showDetails(false); return; }
    if (!$('details').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (R.view && R.view.capturesKeys && R.view.capturesKeys(e)) return;
    // Space on a focused button / link / row presses that control, it does not also play
    const ae = document.activeElement;
    if (e.code === 'Space' && ae && (tag === 'BUTTON' || tag === 'A' || ae.getAttribute('role') === 'button')) return;
    if (e.code === 'Space') { e.preventDefault(); R.pb.toggle(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); R.pb.seek(R.pb.t - C4.mapConfig.SEEK_STEP_MS, -1); fsFlash(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); R.pb.seek(R.pb.t + C4.mapConfig.SEEK_STEP_MS, 1); fsFlash(); }
    else if (e.code === 'KeyV') { e.preventDefault(); setView(state.view === '2d' ? '3d' : '2d', true); }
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
  const link = demoLinkParams();
  const demoUrl = link ? null : new URLSearchParams(location.search).get('demo');
  if (link) loadFromLink(link);
  else if (demoUrl) {
    let url = null;
    try { url = new URL(demoUrl, location.href); } catch (err) { /* not a URL */ }
    if (!url || url.origin !== location.origin) fail('?demo= opens only a demo file on this site (a path such as demos/my.dm_1).');
    else {
      fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
        .then(b => load(new File([b], decodeURIComponent(url.pathname.split('/').pop()) || 'demo.dm_1', { lastModified: Date.now() })))
        .catch(err => fail('Could not load ' + demoUrl + ': ' + err.message));
    }
  }
}
/* Fullscreen: the stage (the view with its HUD) as the browser's fullscreen element - the top bar, score pill, rail,
 * panel and map tools hidden (css .stage.fs). The player bar is hidden too, over the view when it shows (the view and
 * the HUD do not move): it slides in while the mouse is at the bottom of the screen, on a touch and on a seek by the
 * keys, and out FS_HIDE_MS after that - not while the mouse is at the bottom or on it, the playhead is dragged or a
 * dropdown is open. The cursor and the exit button go after FS_IDLE_MS without a move, unless on the bar. The
 * browser's own exit (Esc) restores the layout through fullscreenchange, like the button and F. */
const FS_HIDE_MS = 2000, FS_IDLE_MS = 2000;
const FS_ZONE_PX = 24;                // the bottom area: the bar's place and this much above it
let fsFlash = () => {};               // shows the player bar for FS_HIDE_MS (setupFullscreen)
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
function toggleFullscreen() {
  const st = $('viewport');
  if (!st || $('viewer').hidden) return;
  const fn = fsElement() ? (document.exitFullscreen || document.webkitExitFullscreen) : (st.requestFullscreen || st.webkitRequestFullscreen);
  if (!fn) return;
  const p = fn.call(fsElement() ? document : st);
  if (p && p.catch) p.catch(err => console.warn('fullscreen refused:', err.message));
}
function setupFullscreen() {
  const btn = $('fs-btn'), st = $('viewport'), bar = $('controls');
  const supported = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  btn.hidden = !supported;
  if (!supported) return;
  btn.append(icon('expand'));
  btn.addEventListener('click', () => { toggleFullscreen(); btn.blur(); });
  let hideTimer = 0, idleTimer = 0, inZone = false, overBar = false, pressed = false, listOpen = false, lastX = -1, lastY = -1;
  const isFs = () => st.classList.contains('fs');
  const held = () => inZone || overBar || pressed || listOpen;
  // (the bar's controls keep the keyboard no longer than the bar shows: a dropdown with the focus takes the shortcuts)
  const hide = () => {
    hideTimer = 0;
    st.classList.remove('fs-ui');
    if (bar.contains(document.activeElement)) document.activeElement.blur();
  };
  const update = () => {
    if (!isFs()) return;
    if (held()) { st.classList.add('fs-ui'); clearTimeout(hideTimer); hideTimer = 0; }
    else if (st.classList.contains('fs-ui') && !hideTimer) hideTimer = setTimeout(hide, FS_HIDE_MS);
  };
  const awake = () => {
    st.classList.remove('fs-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!overBar && !pressed && !listOpen) st.classList.add('fs-idle'); }, FS_IDLE_MS);
  };
  fsFlash = () => {
    if (!isFs()) return;
    st.classList.add('fs-ui');
    clearTimeout(hideTimer); hideTimer = 0;
    update();
  };
  st.addEventListener('pointermove', e => {
    // (not a move: a browser's event after the layout changed under the resting mouse)
    if (!isFs() || (e.clientX === lastX && e.clientY === lastY)) return;
    lastX = e.clientX; lastY = e.clientY;
    awake();
    if (e.pointerType === 'touch') return;
    // (by the place, not the event's target: the bar slides in under a resting mouse, and a drag captures the pointer)
    overBar = e.clientY >= bar.offsetTop && e.clientX >= bar.offsetLeft && e.clientX < bar.offsetLeft + bar.offsetWidth;
    inZone = e.clientY >= bar.offsetTop - FS_ZONE_PX;
    // (a page event: the dropdown's list, which takes the mouse while open, is closed)
    if (listOpen && !e.target.closest('select')) listOpen = false;
    update();
  });
  st.addEventListener('pointerleave', () => { inZone = overBar = false; update(); });
  st.addEventListener('pointerdown', e => {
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
    const on = fsElement() === st;
    st.classList.toggle('fs', on);
    st.classList.remove('fs-ui', 'fs-idle');
    clearTimeout(hideTimer); clearTimeout(idleTimer); hideTimer = 0;
    inZone = overBar = pressed = listOpen = false; lastX = lastY = -1;
    if (on) awake();
    btn.replaceChildren(icon(on ? 'shrink' : 'expand'));
    btn.title = on ? 'Exit fullscreen (F / Esc)' : 'Fullscreen (F)';
    btn.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) closePop();
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
}
init();
