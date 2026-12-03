// The remembered settings' keys (js/app/settings.js): the one-time move from the old prefix `cod4demo3d.` to `cod4demo.`,
// and the settings' round trip through a page load. Every "page load" here is the viewer loaded anew in an iframe of
// this page (the same origin, so the same storage): its start runs the migration as any visitor's would.
//   1. old keys in, page load: new keys out with the same values, the old ones gone, the version carried (no step run again)
//   2. a second load changes nothing (no storage event at all)
//   3. a key present under both names keeps the new value
//   4. the version steps still work through the move (version 1 -> 2, and no version at all)
//   5. a storage that throws: a full quota (the real one) and a blocked storage (the window's storage getters throw, set
//      before the page's first script) - the page starts, a demo opens, nothing is logged
//   6. the round trip: every option of the Display and Graphics popovers, the camera, the drawer, the final score and the
//      2D / 3D choice changed through their controls, the page loaded anew - all kept; then the same choices stored under
//      the old names - all kept again, and only new keys left
const out = { problems: [], steps: {} }, bad = s => { if (out.problems.length < 12) out.problems.push(s); };
const OLD = 'cod4demo3d.', NEW = 'cod4demo.';
// every key the viewer remembers a setting under, without its prefix (the two keys of the 2D map - heatmap and
// mapRotation.<map> - have always had the new prefix: they must come through untouched)
const NAMES = ['players', 'props', 'xray', 'viewLines', 'rings', 'enemyNames', 'killfeed', 'hud', 'items', 'casings', 'tracers', 'hitDamage', 'sound', 'sound.volume',
  'graphics', 'camera2', 'view2', 'drawer', 'drawer.teams', 'drawer.feed', 'showFinalScore', 'settingsVersion'];
const VALUES = { players: 'simple', props: 'low', xray: 'names', viewLines: 'on', rings: 'on', enemyNames: 'off', killfeed: 'off', hud: 'off', items: 'off',
  casings: 'off', tracers: 'on', hitDamage: 'off', sound: 'off', 'sound.volume': '0.6', graphics: JSON.stringify({ fx: 'all', crosshair: 'off', specular: 'on' }), camera2: 'orbit',
  view2: '2d', drawer: 'closed', 'drawer.teams': 'open', 'drawer.feed': 'closed', showFinalScore: 'on', settingsVersion: '2' };
const UNTOUCHED = { 'cod4demo.heatmap': JSON.stringify({ cat: 'kills' }), 'cod4demo.mapRotation.mp_strike': '90', 'another.site': 'x' };
const snap = (S = localStorage) => { const o = {}; for (const k of Object.keys(S).sort()) o[k] = S.getItem(k); return o; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = o => { const r = {}; for (const k of Object.keys(o).sort()) r[k] = o[k]; return r; };
const seed = o => { localStorage.clear(); sessionStorage.clear(); for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); };
const withPrefix = (p, o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [p + k, v]));
// what the other documents of the origin change in the storage arrives here as storage events (this page's own writes do not)
let events = [];
window.addEventListener('storage', e => events.push((e.storageArea === sessionStorage ? 'session ' : '') + e.key + ': ' + e.oldValue + ' -> ' + e.newValue));

/** the viewer loaded anew in an iframe -> {f, w, errors, early, calls}; blocked: its window's localStorage and
 *  sessionStorage throw (a browser that blocks the site's storage), set before the page's first script runs */
async function loadPage({ query = '?view=2d', blocked = false } = {}) {
  const f = document.createElement('iframe'), P = { f, w: null, errors: [], early: null, calls: 0 };
  f.width = 1100; f.height = 720;
  f.style.position = 'fixed'; f.style.left = '0'; f.style.top = '0'; f.style.zIndex = '99999'; f.style.border = '0';
  f.src = 'index.html' + query;
  document.body.append(f);
  const t0 = performance.now();
  // The frame has its window from this moment: the window of its initial about:blank document. A browser keeps that window
  // for the first page of the same origin that loads into the frame (HTML, "navigate": the initial about:blank's window is
  // reused), so what is set on it now is there before the page's first script, whenever that runs. (Looking for the page's
  // document after the navigation was a race: with its files in the cache a page can run its first script in the task that
  // creates the document, before a timer of this page.) The mark proves below that the page ran in this window.
  const w = P.w = f.contentWindow, mark = 'frame ' + Math.random();
  const initial = !w.C4 && (w.location.href === 'about:blank' || w.location.href === '');
  w.__taken = mark;
  w.addEventListener('error', e => P.errors.push('error: ' + (e.message || (e.target && e.target.src) || e.type)), true);
  w.addEventListener('unhandledrejection', e => P.errors.push('rejection: ' + (e.reason && e.reason.message || e.reason)));
  if (blocked) {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(w, name, { configurable: true, get() { P.calls++; throw new w.DOMException('The operation is insecure.', 'SecurityError'); } });
    }
  }
  // started: main.js ran to the end of init() (the icons it puts into the static buttons)
  const started = () => { try { return !!(P.w.C4 && P.w.C4.app && P.w.document.getElementById('details-btn').childElementCount && P.w.document.getElementById('drawer-open').childElementCount); } catch (err) { return false; } };
  while (!started() && performance.now() - t0 < 30000) await S(50);
  P.started = started();
  // (the hooks were set before any script of the page, and the page ran with them: its window still carries the mark)
  try { P.early = initial && f.contentWindow === w && w.__taken === mark && /index\.html/.test(w.location.href); } catch (err) { P.early = false; }
  await S(300);                                        // (the storage events of its start)
  return P;
}
const closePage = async P => { P.f.remove(); await S(100); };
/** a demo opened in a frame's page through its file input -> ok */
async function openIn(P, name, bytes) {
  const w = P.w, D = w.document, inp = D.getElementById('file-input'), dt = new w.DataTransfer();
  dt.items.add(new w.File([bytes], name)); inp.files = dt.files;
  inp.dispatchEvent(new w.Event('change', { bubbles: true }));
  const t0 = performance.now();
  while (!(w.cod4 && D.getElementById('file-name').textContent === name && (D.body.classList.contains('loaded') || !D.getElementById('error').hidden)) && performance.now() - t0 < 60000) await S(300);
  await S(800);
  return D.getElementById('error').hidden && !!w.cod4;
}
/** the frame's 3D view, its map loaded; not: a view to wait past (the one a Graphics change replaces) */
async function view3dIn(P, not = null) {
  const w = P.w, t0 = performance.now();
  if (w.document.body.dataset.view !== '3d') w.document.querySelector('#view-toggle [data-view="3d"]').click();
  let v = null;
  while (performance.now() - t0 < 180000) {
    v = w.cod4.replay.views['3d'];
    if (v && v !== not && v.world) break;
    await S(200);
  }
  await S(2500);
  return v;
}
/** the Match info popover of a frame's page (the final score and its switch live in it), opened or closed */
const infoPopover = P => P.w.document.querySelector('#rail button[title="Match info"]').click();
/** the settings as a page shows them: the 3D view's state, its controls, the page's panels */
function shown(P) {
  const w = P.w, D = w.document, V = w.cod4.replay.views['3d'], A = V.actors;
  infoPopover(P);
  const halves = D.querySelector('.score-halves'), finalScore = !halves ? 'none' : halves.hidden ? 'hidden' : 'shown';
  infoPopover(P);
  return { players: A.mode + '/' + V.playersSel.value, props: V.world.props.mode + '/' + V.propsSel.value, xray: V.xrayMode + '/' + V.xraySel.value,
    viewLines: A.viewLines + '/' + V.switchBoxes.viewLines.checked, rings: A.rings + '/' + V.switchBoxes.rings.checked, enemyNames: A.enemyNames + '/' + V.switchBoxes.enemyNames.checked,
    killfeed: V.killfeedOn + '/' + V.killfeedBox.checked, hud: V.hud.enabled + '/' + V.hudBox.checked, items: V.itemsOn + '/' + V.itemsBox.checked,
    casings: V.casingsOn + '/' + V.casingsBox.checked, tracers: V.tracers.enabled + '/' + V.tracersBox.checked, hitDamage: V.actors.hitDamage + '/' + V.hitDamageBox.checked, sound: String(V.soundWanted),
    volume: V.soundVolume + '/' + V.soundVol.value, camera: V.cams.mode + '/' + V.modeSel.value,
    graphics: Object.keys(V.gSelects).map(k => k + '=' + V.gSelects[k].value).join(' '),
    // (the 3D picture itself: multisampled or not / its pixels per page pixel)
    picture: V.renderer.getContext().getContextAttributes().antialias + '/' + V.renderer.getPixelRatio() / Math.min(2, w.devicePixelRatio || 1),
    drawer: D.getElementById('drawer').hidden ? 'hidden' : 'shown', teams: D.getElementById('sec-teams').classList.contains('closed') ? 'folded' : 'open',
    feed: D.getElementById('sec-feed').classList.contains('closed') ? 'folded' : 'open', finalScore };
}
const DEFAULTS = { players: 'models/models', props: 'high/high', xray: 'off/off', viewLines: 'false/false', rings: 'false/false', enemyNames: 'true/true', killfeed: 'true/true',
  hud: 'true/true', items: 'true/true', casings: 'true/true', tracers: 'false/false', hitDamage: 'true/true', sound: 'true', volume: '0.3/0.3', camera: 'fp/fp',
  graphics: 'lighting=game shadows=on specular=off fx=demo viewmodel=on crosshair=on decals=off marks=on antialias=on scale=100 promod=on', picture: 'true/1',
  drawer: 'shown', teams: 'open', feed: 'open', finalScore: 'hidden' };
const CHOSEN = { players: 'simple/simple', props: 'low/low', xray: 'names/names', viewLines: 'true/true', rings: 'true/true', enemyNames: 'false/false', killfeed: 'false/false',
  hud: 'false/false', items: 'false/false', casings: 'false/false', tracers: 'true/true', hitDamage: 'false/false', sound: 'false', volume: '0.6/0.6', camera: 'orbit/orbit',
  graphics: 'lighting=scene shadows=off specular=on fx=all viewmodel=off crosshair=off decals=on marks=off antialias=off scale=75 promod=off', picture: 'false/0.75',
  drawer: 'hidden', teams: 'open', feed: 'folded', finalScore: 'shown' };
const differ = (got, want) => Object.keys(want).filter(k => got[k] !== want[k]).map(k => k + ' ' + got[k] + ' (expected ' + want[k] + ')');
const startedClean = (P, what) => { if (!P.started) bad(what + ': the page did not start'); if (P.errors.length) bad(what + ': ' + P.errors.slice(0, 2).join('; ')); };

// ---- 1. old keys in, a page load, new keys out ----
const oldState = Object.assign(withPrefix(OLD, VALUES), UNTOUCHED);
seed(oldState);
sessionStorage.setItem(OLD + 'settingsVersion', '2');             // (earlier versions wrote their version there too)
if (Object.keys(withPrefix(OLD, VALUES)).length !== 22) bad('the list of keys');
events = [];
let P = await loadPage();
startedClean(P, 'old keys');
const expected = sorted(Object.assign(withPrefix(NEW, VALUES), UNTOUCHED));
if (!same(snap(), expected)) bad('after the move: ' + JSON.stringify(snap()).slice(0, 400));
if (Object.keys(sessionStorage).length) bad('sessionStorage keeps ' + Object.keys(sessionStorage).join(' '));
out.steps.move = { keysMoved: Object.keys(snap()).filter(k => k.startsWith(NEW) && !(k in UNTOUCHED)).length, oldLeft: Object.keys(snap()).filter(k => k.startsWith(OLD)).length,
  version: localStorage.getItem(NEW + 'settingsVersion'), camera: localStorage.getItem(NEW + 'camera2'), storageEvents: events.length };
// (22 keys set under the new name + 22 removed + the old version key out of sessionStorage)
if (events.length !== 45) bad('the move: ' + events.length + ' storage events, 45 expected: ' + events.slice(0, 3).join(' | '));
await closePage(P);

// ---- 2. a second load changes nothing ----
events = [];
P = await loadPage();
startedClean(P, 'second load');
if (!same(snap(), expected)) bad('the second load changed the storage');
if (events.length) bad('the second load wrote: ' + events.slice(0, 3).join(' | '));
out.steps.secondLoad = { storageEvents: events.length };
await closePage(P);
// a page that finds only new keys (a visitor of the new version): nothing either
seed(Object.assign(withPrefix(NEW, VALUES), UNTOUCHED));
events = [];
P = await loadPage();
startedClean(P, 'only new keys');
if (!same(snap(), expected) || events.length) bad('only new keys: the page wrote ' + events.slice(0, 3).join(' | '));
out.steps.onlyNew = { storageEvents: events.length };
await closePage(P);

// ---- 3. both present: the new value stays, the old key goes ----
seed({ [OLD + 'xray']: 'players', [NEW + 'xray']: 'names', [OLD + 'graphics']: JSON.stringify({ fx: 'off' }), [NEW + 'graphics']: JSON.stringify({ fx: 'all' }),
  [OLD + 'settingsVersion']: '1', [NEW + 'settingsVersion']: '2', [OLD + 'camera2']: 'free', [NEW + 'camera2']: 'orbit', [OLD + 'rings']: 'on' });
P = await loadPage();
startedClean(P, 'both present');
const both = snap();
if (both[NEW + 'xray'] !== 'names' || both[NEW + 'graphics'] !== JSON.stringify({ fx: 'all' }) || both[NEW + 'camera2'] !== 'orbit' || both[NEW + 'settingsVersion'] !== '2' || both[NEW + 'rings'] !== 'on') bad('both present: ' + JSON.stringify(both));
if (Object.keys(both).some(k => k.startsWith(OLD))) bad('both present: an old key is left');
out.steps.both = { xray: both[NEW + 'xray'], camera: both[NEW + 'camera2'], version: both[NEW + 'settingsVersion'] };
await closePage(P);

// ---- 4. the version steps through the move ----
// version 1 under the old name: step 2 runs once, on the new names (the camera and the specular choice dropped, the rest kept)
seed({ [OLD + 'settingsVersion']: '1', [OLD + 'camera2']: 'orbit', [OLD + 'graphics']: JSON.stringify({ specular: 'on', reflections: 'on', fx: 'all' }), [OLD + 'xray']: 'names' });
P = await loadPage();
startedClean(P, 'version 1');
let s = snap();
if (s[NEW + 'settingsVersion'] !== '2' || (NEW + 'camera2') in s || s[NEW + 'graphics'] !== JSON.stringify({ fx: 'all' }) || s[NEW + 'xray'] !== 'names' || Object.keys(s).some(k => k.startsWith(OLD))) bad('version 1: ' + JSON.stringify(s));
out.steps.version1 = { version: s[NEW + 'settingsVersion'], cameraDropped: !((NEW + 'camera2') in s), graphics: s[NEW + 'graphics'] };
await closePage(P);
// no version at all (the oldest state): steps 1 and 2
seed({ [OLD + 'view']: '2d', [OLD + 'camera']: 'orbit', [OLD + 'killIcons']: 'on', [OLD + 'camera2']: 'free', [OLD + 'players']: 'simple' });
P = await loadPage();
startedClean(P, 'no version');
s = snap();
if (!same(s, sorted({ [NEW + 'players']: 'simple', [NEW + 'settingsVersion']: '2', [NEW + 'drawer']: 'open' }))) bad('no version: ' + JSON.stringify(s));
out.steps.version0 = Object.keys(s).join(' ');
await closePage(P);
// version 2 under the old name only: no step (the camera stays) - what step 1 above already showed with all keys
// an empty storage (a first visit): the version and the drawer's state, nothing else
seed({});
P = await loadPage();
startedClean(P, 'first visit');
if (!same(snap(), sorted({ [NEW + 'settingsVersion']: '2', [NEW + 'drawer']: 'open' }))) bad('first visit: ' + JSON.stringify(snap()));
out.steps.firstVisit = Object.keys(snap()).join(' ');
await closePage(P);

// ---- 5a. a storage that throws on writing: the quota is full ----
seed(withPrefix(OLD, VALUES));
let chunk = 1 << 20, fill = 0, filled = 0;
while (chunk >= 1) { try { localStorage.setItem('zz.fill.' + fill, 'x'.repeat(chunk)); fill++; filled += chunk; } catch (err) { chunk >>= 1; } }
let full = false;
try { localStorage.setItem(NEW + 'xray', 'names'); } catch (err) { full = true; }
if (!full) { bad('the quota could not be filled'); localStorage.removeItem(NEW + 'xray'); }
const before = Object.keys(localStorage).filter(k => k.startsWith(OLD)).length;
P = await loadPage();
startedClean(P, 'full quota');
const kept = Object.keys(localStorage).filter(k => k.startsWith(OLD)).length, moved = Object.keys(localStorage).filter(k => k.startsWith(NEW)).length;
// (a key is lost in no case: each one is under its old name or under its new one, with its value)
for (const [k, val] of Object.entries(VALUES)) { const a = localStorage.getItem(OLD + k), b = localStorage.getItem(NEW + k); if ((a == null) === (b == null) || (a != null ? a : b) !== val) bad('full quota: ' + k + ' = ' + a + ' / ' + b); }
out.steps.fullQuota = { filledChars: filled, oldKeysBefore: before, oldKeysAfter: kept, newKeys: moved, started: P.started };
await closePage(P);
for (let i = 0; i < fill; i++) localStorage.removeItem('zz.fill.' + i);
// the next start, with room again: the move is finished
P = await loadPage();
startedClean(P, 'after the full quota');
if (!same(snap(), sorted(withPrefix(NEW, VALUES)))) bad('after the full quota: ' + JSON.stringify(snap()).slice(0, 300));
await closePage(P);

// ---- 5b. a blocked storage: reading it throws ----
const name = ARGS.demos[0], bytes = await demoBytes(name);
seed(withPrefix(NEW, VALUES));                                       // (choices the blocked page must not see: it shows the defaults)
events = [];
P = await loadPage({ query: '', blocked: true });
startedClean(P, 'blocked storage');
if (!P.early) bad('blocked storage: the page did not run in the window the getters were set on - the check proves nothing');
const callsAtStart = P.calls;
if (!callsAtStart) bad('blocked storage: the page did not touch the storage at its start');
if (!(await openIn(P, name, bytes))) bad('blocked storage: the demo did not open');
else {
  await view3dIn(P);
  const d0 = differ(shown(P), DEFAULTS);
  if (d0.length) bad('blocked storage: not the defaults: ' + d0.slice(0, 4).join(', '));
  // a choice applies (it cannot be remembered), nothing breaks
  const V = P.w.cod4.replay.views['3d'];
  V.xraySel.value = 'players'; V.xraySel.dispatchEvent(new P.w.Event('change'));
  P.w.document.querySelector('#sec-feed .sec-h').click();
  await S(300);
  if (V.xrayMode !== 'players' || !P.w.document.getElementById('sec-feed').classList.contains('closed')) bad('blocked storage: a choice did not apply');
}
if (P.errors.length) bad('blocked storage: ' + P.errors.slice(0, 2).join('; '));
if (events.length || !same(snap(), sorted(withPrefix(NEW, VALUES)))) bad('blocked storage: the storage changed');
out.steps.blocked = { hookBeforeAnyScript: P.early, storageAccessesAtStart: callsAtStart, storageAccesses: P.calls, storageEvents: events.length };
await closePage(P);

// ---- 6. the round trip ----
seed({});
P = await loadPage({ query: '' });
startedClean(P, 'round trip');
if (!(await openIn(P, name, bytes))) bad('round trip: the demo did not open');
let v = await view3dIn(P);
const d1 = differ(shown(P), DEFAULTS);
if (d1.length) bad('round trip: the start is not the defaults: ' + d1.slice(0, 4).join(', '));
{
  const w = P.w, D = w.document, ev = t => new w.Event(t);
  const pick = (sel, value) => { sel.value = value; sel.dispatchEvent(ev('change')); };
  const tick = (box, on) => { box.checked = on; box.dispatchEvent(ev('change')); };
  // Display, sound, camera
  pick(v.playersSel, 'simple'); pick(v.propsSel, 'low'); pick(v.xraySel, 'names');
  tick(v.switchBoxes.viewLines, true); tick(v.switchBoxes.rings, true); tick(v.switchBoxes.enemyNames, false);
  tick(v.killfeedBox, false); tick(v.hudBox, false); tick(v.itemsBox, false); tick(v.casingsBox, false); tick(v.tracersBox, true); tick(v.hitDamageBox, false); tick(v.soundBtn, false);
  v.soundVol.value = '0.6'; v.soundVol.dispatchEvent(ev('input'));
  v.modeSel.querySelector('button[data-v="orbit"]').click();
  // the page's panels: the final score shown, the kill feed section folded, the teams section folded and unfolded, the drawer hidden
  infoPopover(P); D.querySelector('.score-final-toggle').click(); infoPopover(P);
  D.querySelector('#sec-feed .sec-h').click();
  D.querySelector('#sec-teams .sec-h').click(); D.querySelector('#sec-teams .sec-h').click();
  D.querySelector('#drawer-head button[aria-label="Hide panel"]').click();
  // Graphics: the six that switch at once, then the five that load the map again - one after the other, each on the
  // view the one before left (a viewer cannot change two in the same instant)
  pick(v.gSelects.specular, 'on'); pick(v.gSelects.viewmodel, 'off'); pick(v.gSelects.crosshair, 'off'); pick(v.gSelects.decals, 'on'); pick(v.gSelects.marks, 'off'); pick(v.gSelects.scale, '75');
  for (const [k, value] of [['lighting', 'scene'], ['shadows', 'off'], ['fx', 'all'], ['antialias', 'off'], ['promod', 'off']]) { const old = v; pick(v.gSelects[k], value); v = await view3dIn(P, old); }
  const d2 = differ(shown(P), CHOSEN);
  if (d2.length) bad('round trip: the choices did not apply: ' + d2.slice(0, 4).join(', '));
  // the 2D / 3D choice last
  D.querySelector('#view-toggle [data-view="2d"]').click();
  await S(500);
}
const stored = snap();
const missing = NAMES.filter(k => !((NEW + k) in stored));
if (missing.length) bad('round trip: not stored: ' + missing.join(' '));
if (Object.keys(stored).some(k => k.startsWith(OLD))) bad('round trip: a key with the old prefix was written');
out.steps.roundTrip = { keysStored: Object.keys(stored).length };
await closePage(P);
// the page loaded anew: everything as chosen
const reload = async what => {
  const Q = await loadPage({ query: '' });
  startedClean(Q, what);
  if (!(await openIn(Q, name, bytes))) { bad(what + ': the demo did not open'); return Q; }
  await S(500);
  if (Q.w.document.body.dataset.view !== '2d') bad(what + ': the demo did not open in 2D (the stored choice)');
  await view3dIn(Q);                                               // (the 3D button: stores the choice '3d')
  const diff = differ(shown(Q), CHOSEN);
  if (diff.length) bad(what + ': not kept: ' + diff.slice(0, 5).join(', '));
  if (Q.errors.length) bad(what + ': ' + Q.errors.slice(0, 2).join('; '));
  return Q;
};
P = await reload('after a reload');
await closePage(P);
// the same choices as an earlier version stored them: under the old names
const chosen = snap();
if (chosen[NEW + 'view2'] !== '3d') bad('the 3D button did not store the view');
chosen[NEW + 'view2'] = '2d';
localStorage.clear();
for (const [k, val] of Object.entries(chosen)) localStorage.setItem(k.startsWith(NEW) ? OLD + k.slice(NEW.length) : k, val);
const oldCount = Object.keys(localStorage).filter(k => k.startsWith(OLD)).length;
if (oldCount !== NAMES.length || Object.keys(localStorage).some(k => k.startsWith(NEW))) bad('seeding the old names: ' + Object.keys(localStorage).join(' '));
P = await reload('old keys, after a reload');
const end = snap();
if (Object.keys(end).some(k => k.startsWith(OLD))) bad('old keys, after a reload: an old key is left');
chosen[NEW + 'view2'] = '3d';
if (!same(end, sorted(chosen))) bad('old keys, after a reload: the storage differs from the choices: ' + Object.keys(end).filter(k => end[k] !== chosen[k]).join(' '));
out.steps.roundTripOld = { oldKeysSeeded: oldCount, oldKeysLeft: Object.keys(end).filter(k => k.startsWith(OLD)).length, newKeys: Object.keys(end).length };
await closePage(P);
localStorage.clear(); sessionStorage.clear();

out.ok = !out.problems.length;
out.summary = out.problems.length ? out.problems.slice(0, 5).join('; ')
  : `${out.steps.move.keysMoved} keys moved (${out.steps.move.storageEvents} storage events, version ${out.steps.move.version}, camera ${out.steps.move.camera}), second load ${out.steps.secondLoad.storageEvents} events, ` +
    `both present keeps ${out.steps.both.xray}, full quota ${out.steps.fullQuota.oldKeysAfter} old keys kept and the page started, blocked storage ${out.steps.blocked.storageAccessesAtStart} throwing accesses at the start and the demo opened, ` +
    `round trip ${out.steps.roundTrip.keysStored} keys kept over a reload and from the old names`;
return JSON.stringify(out);
