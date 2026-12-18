/* Replay controller: the ONE playback state both views share - time (C4.Playback), range
 * (whole match / one round), player visibility, the selected player, hover and the display
 * options. It owns the controls bar, the timeline, the team panel and the kill & bomb feed,
 * and draws the active view (2D or 3D) on every frame. Switching views keeps all of it. */
import { upperBound } from './match.js';
import { ChatOverlay, CHAT_MODES } from './chatOverlay.js';
import { DamageTicker } from './damageTicker.js';
import { HpOverlay } from './hpOverlay.js';
import { damageModel } from './damage.js';
import { DEFAULTS, CAMERA_KEY, CAMERA_MODES } from './defaults.js';

const C4 = window.C4;
const { el, clear, fmtTime, icon, jumpText } = C4.ui;
const CFG = C4.mapConfig;
const PF = C4.collect.PF;
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
// the compact player bar (styles.css: 1100 - 1679 px)
const COMPACT = window.matchMedia('(min-width: 1100px) and (max-width: 1679px)');

/** the FPS counter's checkbox (main.js fps: it follows Reset to defaults) */
function fpsBox(fps) {
  const box = el('input', { type: 'checkbox', onchange: e => fps.set(e.target.checked, true) });
  fps.bind(box);
  return box;
}

export class Replay {
  /** dom: {viewport, controls, teams, feed, head (the drawer's header: round and status)} */
  constructor(match, app, dom) {
    this.match = match;
    this.d = match.d;
    this.app = app;
    this.dom = dom;
    this.views = {};
    this.view = null;
    const d = this.d;
    // display state shared by both views
    this.selected = new Set(d.players.filter(p => p.team === 'A' || p.team === 'B').map(p => p.client));
    if (!this.selected.size) for (const p of d.players) this.selected.add(p.client);
    this.focus = null;               // the selected player: highlighted in both views, followed by the 3D camera
    this.selection = { a: null, b: null };   // the export range markers on the timeline (I / O)
    this.hover = null;               // player under the mouse in the team panel
    // (trails off by default - as the other Layers options, not remembered)
    this.opts = { labels: true, lastKnown: false, trails: false, killLines: true, items: false, mapCams: false, hurt: false, grenadeKinds: new Set(['smoke', 'frag', 'flash', 'concussion', 'other']) };
    this.scope = -1;
    this.base = 0;
    // the bar's toggles - HUD (H), Chat (T), Damage (G: Off / On / List) - for this visit: kept over a 2D / 3D switch, a round and another demo
    // (app.session, main.js), off again after a reload. The HUD button hides the view's HUD, its kill feed and the players'
    // names - a clean view over the Display and Layers switches, which keep their (remembered) values
    this.session = app.session || (app.session = {});
    this.hudHidden = !!this.session.hudHidden;
    this.chatMode = 'off';           // Chat (T): 'off' / 'original' (CoD4's look - the default) / 'custom' (chatOverlay.js)
    // the camera (the Cam button, C): 'fp' (POV) / 'follow' / 'free' - both views (3D: cameras.js; 2D: view2d.js centres the map);
    // the viewer's choice is remembered (defaults.js CAMERA_KEY), else POV - a demo without a POV (no player state) starts free
    this.camMode = this.startCam();
    // Damage (G): the POV player's hits listed at the view's right (damageTicker.js, the hits of damage.js); a demo without
    // hits: off, the button disabled
    this.damageOn = false;
    this.hasHits = damageModel(d).hits.length > 0;
    this.listeners = new Set();
    this.pb = new C4.Playback(t => this.frame(t));
    this.pb.active = true;
    // the frames the active view drew (the FPS counter, fps.js): countFrame / readFrames
    this.frames = 0;
    this.frameMax = 0;
    this.lastFrame = null;
    this.buildControls();
    this.buildTeamPanel();
    this.chat = new ChatOverlay(this, dom.viewport);
    this.ticker = new DamageTicker(this, dom.viewport);
    // Player HP (Display; hpOverlay.js): its switch and style remembered (defaults.js), the same in 2D and 3D
    this.hp = new HpOverlay(this, dom.viewport);
    this.setChat(CHAT_MODES.includes(this.session.chat) ? this.session.chat : 'original', false);
    this.setDamage(this.session.damage === true, false);
    this.setScope(-1);
  }

  /* ---------- views ---------- */
  addView(view) {
    this.views[view.key] = view;
    // (the bar's sound controls follow the 3D view's Display controls - also while the playback stands - and come on when its
    // sounds have loaded)
    if (view.soundVol && view.soundBtn) {
      const sync = () => this.syncSound();
      view.soundVol.addEventListener('input', sync);
      view.soundBtn.addEventListener('change', sync);
      if (view.xraySel) view.xraySel.addEventListener('change', () => this.syncToggles());
      const wait = setInterval(() => { sync(); if (view.sound || this.views[view.key] !== view) clearInterval(wait); }, 400);
    }
  }
  /** drop a view (destroyed); the active one leaves nothing shown until the next setView */
  removeView(key) {
    const v = this.views[key];
    if (!v) return;
    if (this.view === v) this.view = null;
    delete this.views[key];
    if (v.destroy) v.destroy();
  }
  setView(key) {
    const v = this.views[key];
    if (!v || v === this.view) return;
    if (this.view) this.view.hide();
    this.view = v;
    v.show();
    this.emit('view');
    this.pb.invalidate();
  }

  /** change notifications for views and panels: 'focus' | 'selection' | 'options' | 'scope' | 'view' */
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  setFocus(cl) {
    this.focus = this.focus === cl ? null : cl;
    if (this.focus != null) this.selected.add(this.focus);
    this.emit('focus');
    this.pb.invalidate();
  }
  setHover(cl) { if (this.hover !== cl) { this.hover = cl; this.pb.invalidate(); } }
  setOption(key, value) { this.opts[key] = value; this.emit('options'); this.pb.invalidate(); }
  invalidate() { this.pb.invalidate(); }

  /** the players drawn: the visible ones plus the hovered and the selected player */
  shownPlayers() {
    const s = new Set(this.selected);
    if (this.hover != null) s.add(this.hover);
    if (this.focus != null) s.add(this.focus);
    return s;
  }

  /** seek to t (ms); switches to the whole match if t is outside the current round */
  seek(t, dir) { this.pb.seek(t, dir); }
  gotoEvent(t, roundIndex) {
    const d = this.d;
    const ri = roundIndex != null && roundIndex >= 0 ? roundIndex : C4.events.roundAt(d.rounds, t);
    if (this.scope >= 0 && this.scope !== ri) this.setScope(ri >= 0 ? ri : -1);
    this.pb.seek(Math.max(this.pb.range[0], t));
    this.pb.invalidate();
  }

  /* ---------- controls + timeline ---------- */
  buildControls() {
    const d = this.d, M = this.match;
    const scopeSel = el('select', { class: 'scope', title: 'Replay range', onchange: e => this.setScope(Number(e.target.value)) }, el('option', { value: '-1' }, 'Whole match'));
    d.rounds.forEach((r, i) => scopeSel.append(el('option', { value: String(i) },
      (r.kind === 'knife' ? 'Knife round' : r.kind === 'prematch' ? 'Pre-match round' : r.kind === 'aftermatch' ? 'Aftermatch' : 'Round ' + r.label) + '  (' + fmtTime(M.live[i]) + ')')));
    this.scopeSel = scopeSel;
    const playBtn = el('button', { class: 'big', title: 'Play / pause (Space)', 'aria-label': 'Play / pause', onclick: () => this.pb.toggle() }, icon('play'));
    this.playBtn = playBtn;
    // the speed: a button with the speed now and a menu of all (0.1× - 4×; keys − / +); its state follows pb.speed (frame)
    this.speedBtns = CFG.SPEEDS.map(s => el('button', { type: 'button', role: 'menuitemradio', 'data-speed': String(s), 'aria-checked': 'false',
      onclick: () => { this.setSpeed(s); this.speedMenu(false); } }, s + '×'));
    this.speedVal = el('span', { class: 'speed-val' }, '1×');
    this.speedBtn = el('button', { type: 'button', class: 'pill speed-btn', title: 'Playback speed (− / +)', 'aria-label': 'Playback speed', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      onclick: () => this.speedMenu() }, this.speedVal, icon('chev', 's'));
    this.speedPop = el('div', { class: 'speed-menu', role: 'menu', 'aria-label': 'Playback speed' }, this.speedBtns);
    this.speedPop.hidden = true;
    this.shownSpeed = null;
    // X-ray (the 3D view's X-Ray: off / players / players + names - "XRay", "XRay 1", "XRay 2" - key X) and the HUD (key H):
    // the state is the colour (lit = on, syncToggles), the tooltip says it in words
    // Cam (C): POV (lit) / Follow / Free - the label names the mode
    this.camBtn = el('button', { type: 'button', class: 'pill tog cam-btn', 'aria-pressed': 'false', onclick: () => this.cycleCam() },
      el('span', { class: 'tog-l' }, 'POV'), el('kbd', null, 'C'));
    this.xrayBtn = el('button', { type: 'button', class: 'pill tog xray-btn', 'aria-pressed': 'false', onclick: () => this.cycleXray() },
      el('span', { class: 'tog-l' }, 'XRay'), el('kbd', null, 'X'));
    this.hudBtn = el('button', { type: 'button', class: 'pill tog hud-btn active', 'aria-pressed': 'true', title: 'HUD: on - H turns it off', onclick: () => this.setHudHidden(!this.hudHidden) },
      el('span', { class: 'tog-l' }, 'HUD'), el('kbd', null, 'H'));
    // Chat (T): the in-game chat over the view (chatOverlay.js) - off / CoD4 original (lit) / custom (lit in the lighter shade);
    // Damage (G): the damage list (damageTicker.js)
    this.chatBtn = el('button', { type: 'button', class: 'pill tog chat-btn', 'aria-pressed': 'false', onclick: () => this.cycleChat() },
      el('span', { class: 'tog-l' }, 'Chat'), el('kbd', null, 'T'));
    this.dmgBtn = el('button', { type: 'button', class: 'pill tog dmg-btn', 'aria-pressed': 'false', onclick: () => this.setDamage(!this.damageOn) },
      el('span', { class: 'tog-l' }, 'Damage'), el('kbd', null, 'G'));
    this.togKey = null;
    this.timeNow = el('span', { class: 'clock-now' });
    this.timeTotal = el('small');
    this.clockSub = el('span', { class: 'clock-sub' });
    // the round at the playback time ("Round 17 / 24 · 2nd half") or, where they all fit, the rounds as buttons in its place
    this.roundInfo = el('span', { class: 'rinfo' });
    this.roundBtns = el('div', { class: 'round-btns', role: 'group', 'aria-label': 'Rounds' });
    this.roundBtnsKey = null;
    const tlBox = el('div', { class: 'timeline' });
    this.timeline = new C4.Timeline(tlBox, (t, dir) => this.pb.seek(t, dir));
    // (the label a span: the compact bar - 1100 to 1679 px wide - shows the icon only)
    this.exportBtn = el('button', { class: 'pill acc', title: 'Export the current view as MP4 or GIF', 'aria-label': 'Export video', onclick: () => this.view && this.view.exportVideo && this.view.exportVideo() }, icon('download', 's'), el('span', { class: 'lbl' }, 'Export'));
    // start / end markers of the export range (keys I / O; clicking a set marker's button again clears it)
    const mark = (which, label, title) => el('button', { class: 'pill mark', title, 'aria-label': title, 'aria-pressed': 'false', onclick: () => this.setMark(which) }, label);
    this.markBtns = { a: mark('a', '[', 'Export range: start at the current time (I) - again to clear'), b: mark('b', ']', 'Export range: end at the current time (O) - again to clear') };
    // the sound: mute and the volume of the 3D view's game sounds (its Display section's Game sounds and Volume, which
    // keep them: these drive those controls - syncSound)
    this.snd = {
      mute: el('button', { class: 'ib snd-mute', type: 'button', title: 'Mute (M)', 'aria-label': 'Mute', 'aria-pressed': 'false', onclick: () => this.toggleMute() }, icon('sound')),
      vol: el('input', { type: 'range', class: 'snd-vol', min: '0', max: '1', step: '0.05', value: '0.3', 'aria-label': 'Volume', oninput: e => this.setVolume(Number(e.target.value)) }),
      val: el('span', { class: 'snd-val' }), key: null };
    // (the round buttons fit or not as the bar's width changes)
    if (window.ResizeObserver) { this.barObserver = new ResizeObserver(() => this.fitRoundBtns()); this.barObserver.observe(this.dom.controls); }
    // (the round text's long or short form follows the window: written anew)
    this.onCompact = () => { this.roundBtnsKey = null; this.pb.invalidate(); };
    COMPACT.addEventListener('change', this.onCompact);
    clear(this.dom.controls).append(
      tlBox,
      el('div', { class: 'ctl' },
        el('div', { class: 'play' },
          el('button', { class: 'ib', title: 'Previous round (Shift + ←)', 'aria-label': 'Previous round', onclick: () => this.stepRound(-1) }, icon('prev')),
          el('button', { class: 'ib', title: '−5 s (←) · one snapshot: , · 0.5 s: Shift + ,', 'aria-label': 'Back 5 seconds', onclick: () => this.pb.seek(this.pb.t - CFG.SEEK_STEP_MS, -1) }, icon('back')),
          playBtn,
          el('button', { class: 'ib', title: '+5 s (→) · one snapshot: . · 0.5 s: Shift + .', 'aria-label': 'Forward 5 seconds', onclick: () => this.pb.seek(this.pb.t + CFG.SEEK_STEP_MS, 1) }, icon('fwd')),
          el('button', { class: 'ib', title: 'Next round (Shift + →)', 'aria-label': 'Next round', onclick: () => this.stepRound(1) }, icon('next'))),
        el('div', { class: 'clock', 'aria-live': 'off' }, this.timeNow, ' ', this.timeTotal, this.clockSub),
        this.roundInfo, this.roundBtns,
        el('span', { class: 'grow' }),
        el('div', { class: 'view-togs' }, this.camBtn, this.xrayBtn, this.hudBtn, this.chatBtn, this.dmgBtn),
        el('div', { class: 'speed-seg' }, this.speedBtn, this.speedPop),
        el('div', { class: 'snd' }, this.snd.mute, this.snd.vol, this.snd.val),
        el('div', { class: 'bar-r' },
          el('label', { class: 'pill range-pill', title: 'Replay range: the whole match or one round' }, scopeSel),
          el('span', { class: 'marks' }, this.markBtns.a, this.markBtns.b), this.exportBtn)));

    // shared display options (both views): the Layers popover of the rail (main.js)
    const sw = (label, key, title, small) => C4.ui.switchRow(label,
      el('input', { type: 'checkbox', checked: this.opts[key] || null, onchange: e => this.setOption(key, e.target.checked) }), { title, small });
    const nades = el('div', { class: 'grp', title: 'The thrower of a grenade is not in the demo, so grenades are shown for all players. Smoke size and duration are display constants.' },
      el('h4', null, 'Grenades'));
    for (const kind of ['smoke', 'frag', 'flash']) {
      const c = CFG.GRENADE[kind];
      nades.append(C4.ui.switchRow(c.label, el('input', { type: 'checkbox', checked: true, onchange: e => {
        if (e.target.checked) this.opts.grenadeKinds.add(kind); else this.opts.grenadeKinds.delete(kind);
        this.emit('options'); this.pb.invalidate();
      } }), { dot: c.color }));
    }
    this.layersPanel = { key: 'layers', title: 'Layers', hint: '2D and 3D', icon: 'layers',
      node: el('div', { class: 'pop-body' },
        el('div', { class: 'grp' },
          sw('Names', 'labels'), sw('Trails', 'trails', 'Last ' + CFG.TRAIL_MS / 1000 + ' s of movement', 'last ' + CFG.TRAIL_MS / 1000 + ' s'),
          sw('Kill lines', 'killLines', 'Line from killer to victim for 5 s after a kill'),
          sw('Last known position', 'lastKnown', 'Players the server stopped sending are drawn hollow at their last known position (same life only)'),
          this.d.items && this.d.items.length ? sw('Dropped weapons', 'items', "2D map: the weapons on the ground as the game's weapon icon, turned as they lie (where the demo has them)") : null,
          sw('Intermission camera', 'mapCams', "The map's intermission camera (mp_global_intermission): where the game puts the view between rounds and after the match"),
          sw('Hurt triggers', 'hurt', "The map's hurt triggers (trigger_hurt: kill planes under the map, edges): their boxes and damage")),
        nades,
        // the viewer's own (main.js, fps.js): not a layer of the map, but the one popover of both views
        this.app.fps ? el('div', { class: 'grp' }, el('h4', null, 'Viewer'),
          C4.ui.switchRow('FPS counter', fpsBox(this.app.fps),
            { title: 'The frames per second the view draws, the mean time between them and the longest gap between two frames, top right (a paused view draws none: idle). Remembered; off after Reset to defaults' })) : null) };
  }

  setScope(i) {
    const d = this.d, M = this.match;
    this.scope = i;
    this.scopeSel.value = String(i);
    const mw = d.meta.mapWindow || { start: 0, end: d.meta.durationMs };
    const range = i < 0 ? [mw.start, mw.end] : [M.live[i], Math.min(d.rounds[i].segEnd, mw.end)];
    this.base = i < 0 ? 0 : M.live[i];
    this.pb.skips = i < 0 ? M.countdowns : [];
    this.pb.setRange(range[0], range[1]);
    if (i >= 0 || this.pb.t < range[0] || this.pb.t > range[1]) this.pb.seek(range[0]);
    // timeline: the rounds as segments (underlined in the winner's colour once over), kills as ticks
    // (the blue team's above the bar, the red team's below), bomb plants / defuses, halftimes, Promod timeouts
    const markers = [], app = this.app;
    d.rounds.forEach((r, k) => {
      if (i >= 0 && k !== i) return;
      markers.push({ kind: 'seg', t: M.live[k], t1: Math.min(r.segEnd, mw.end), end: r.end != null ? r.end : r.segEnd,
        color: r.winnerTeam === 'A' || r.winnerTeam === 'B' ? app.teamColor(r.winnerTeam) : null });
    });
    for (const k of d.kills) markers.push({ t: k.t, kind: 'kill', up: k.attackerTeam === app.blueTeam, color: k.world || k.suicide ? app.teamColor('spectator') : app.teamColor(k.attackerTeam) });
    for (const e of d.events) {
      if (e.type === 'bomb_planted') markers.push({ t: e.t, kind: 'bomb' });
      if (e.type === 'bomb_defused') markers.push({ t: e.t, kind: 'defuse' });
      if (e.type === 'timeout') markers.push({ t: e.t, kind: 'timeout' });
    }
    if (i < 0) for (const t of d.halftimes || []) markers.push({ t: t.t != null ? t.t : t, kind: 'half' });
    this.timeline.set(range, markers, { skips: this.pb.skips, base: this.base, marks: this.timelineMarks(range) });
    this.buildRoundBtns();
    this.buildFeed(range);
    this.emit('scope');
    this.pb.invalidate();
  }

  /** set the export range's start ('a') or end ('b') to the current time; the same time again clears it */
  setMark(which, t = this.pb.t) {
    const s = this.selection;
    s[which] = s[which] === t ? null : t;
    if (s.a != null && s.b != null && s.b < s.a) { const x = s.a; s.a = s.b; s.b = x; }
    for (const k of ['a', 'b']) { this.markBtns[k].classList.toggle('active', s[k] != null); this.markBtns[k].setAttribute('aria-pressed', String(s[k] != null)); }
    this.timeline.setSelection(s);
    this.emit('selection-range');
  }

  /** no player is in a team (free-for-all): the 'spectator' side holds the players */
  noTeams() { return !this.d.players.some(p => p.team === 'A' || p.team === 'B'); }

  /* ---------- the player bar: rounds, speed, sound ---------- */
  /** the numbered rounds of the demo (the ones the scoreboard counts, an interrupted one too), as the timeline labels them */
  numberedRounds() {
    const out = [];
    this.d.rounds.forEach((r, k) => { if (r.kind === 'round' || r.kind === 'interrupted') out.push({ r, k, n: parseInt(r.label, 10), jump: Math.max(this.match.live[k], k ? this.d.rounds[k - 1].segEnd + 1 : 0) }); });
    return out;
  }

  /** a button per numbered round (shown on wide windows, css): a click jumps to its start; the current one is lit, the
   *  ones played are underlined in the winner's colour (frame) */
  buildRoundBtns() {
    const box = this.roundBtns, rs = this.numberedRounds(), halves = new Set();
    clear(box);
    this.roundBtnList = [];
    let lastHalf = null;
    for (const x of rs) {
      if (lastHalf != null && x.r.half !== lastHalf) box.append(el('span', { class: 'rb-gap', 'aria-hidden': 'true' }));
      lastHalf = x.r.half;
      halves.add(x.r.half);
      const win = x.r.winnerTeam === 'A' || x.r.winnerTeam === 'B' ? x.r.winnerTeam : null;
      const b = el('button', { type: 'button', class: 'rb', title: 'Round ' + x.r.label.replace('*', '') + (win ? ' – won by ' + this.app.teamName(win) : ''),
        style: win ? { '--wc': this.app.teamColor(win) } : null, onclick: () => this.gotoRound(x.k) }, String(x.n));
      box.append(b);
      this.roundBtnList.push({ b, x, end: x.r.end != null ? x.r.end : x.r.segEnd });
    }
    this.roundBtnsKey = null;
    this.fitRoundBtns();
  }
  /** the round buttons in the round text's place where all of them fit in the bar's row (the window's width, the number
   *  of rounds); else the text ("Round 17 / 24 · 2nd half") as before. The test is made with the text out of the row:
   *  the buttons get its room */
  fitRoundBtns() {
    const box = this.roundBtns, info = this.roundInfo;
    info.classList.add('off');
    box.classList.remove('nofit');
    const fit = (this.roundBtnList || []).length > 0 && box.scrollWidth <= box.clientWidth + 1;
    box.classList.toggle('nofit', !fit);
    info.classList.toggle('off', fit);
  }

  /** to round k's start (the whole match: a seek; a one-round range: that round's range) */
  gotoRound(k) {
    const x = this.numberedRounds().find(y => y.k === k);
    if (!x) return;
    if (this.scope >= 0 && this.scope !== k) this.setScope(k);
    this.pb.seek(Math.max(this.pb.range[0], x.jump));
    this.pb.invalidate();
  }

  /** the previous / next numbered round: back goes to the current round's start first (after its first 3 s) */
  stepRound(dir) {
    const rs = this.numberedRounds(), t = this.pb.t;
    if (!rs.length) return;
    let cur = -1;
    for (let i = 0; i < rs.length; i++) if (rs[i].jump <= t + 1) cur = i;
    let to;
    if (dir < 0) to = cur >= 0 && t - rs[cur].jump > 3000 ? cur : cur - 1;
    else to = cur + 1;
    if (to < 0 || to >= rs.length) return;
    this.gotoRound(rs[to].k);
  }

  /** the playback speed - one of the list (CFG.SPEEDS); any other (one not offered, e.g. faster than the fastest) becomes the nearest of it */
  setSpeed(s) {
    const L = CFG.SPEEDS;
    if (!L.includes(s)) s = L.reduce((a, b) => (Math.abs(Math.log(b / s)) < Math.abs(Math.log(a / s)) ? b : a), 1);
    if (!Number.isFinite(s) || s <= 0) s = 1;
    this.pb.speed = s; this.pb.invalidate();
  }
  /** the speed menu open / closed (open: toggled); it closes on a choice, a click elsewhere, Escape */
  speedMenu(open = this.speedPop.hidden) {
    if (open === !this.speedPop.hidden) return;
    this.speedPop.hidden = !open;
    this.speedBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      const close = e => {
        if (e.type === 'keydown' ? e.key !== 'Escape' : this.speedPop.contains(e.target) || this.speedBtn.contains(e.target)) return;
        if (e.type === 'keydown') { e.stopPropagation(); this.speedBtn.focus(); }
        this.speedMenu(false);
      };
      this.speedClose = close;
      document.addEventListener('pointerdown', close, true);
      document.addEventListener('keydown', close, true);
      const cur = this.speedBtns.find(b => Number(b.dataset.speed) === this.pb.speed);
      if (cur) cur.focus();
    } else if (this.speedClose) {
      document.removeEventListener('pointerdown', this.speedClose, true);
      document.removeEventListener('keydown', this.speedClose, true);
      this.speedClose = null;
    }
  }
  /** frame stepping (keys , / . and Shift + , / .): the playback pauses; one snapshot back / forward (the demo's own
   *  times, 8 - 50 ms apart), or STEP_BIG_MS on to a snapshot - never out of the current round (it stops at the round's
   *  first and last snapshot: Shift + ← / → change rounds) nor out of the replay range -> true when the time moved */
  stepFrame(dir, big = false) {
    if (this.pb.playing) this.pb.toggle();
    const M = this.match, t = this.pb.t;
    let to;
    if (big) {
      const want = t + dir * CFG.STEP_BIG_MS;
      to = dir > 0 ? M.snapAfter(want - 0.001) : M.snapBefore(want + 0.001);
    } else to = dir > 0 ? M.snapAfter(t) : M.snapBefore(t);
    if (to == null) return false;
    const [lo, hi] = this.stepBounds(t);
    to = Math.min(hi, Math.max(lo, to));
    if (!(dir > 0 ? to > t : to < t)) return false;
    this.pb.seek(to, dir);
    this.pb.invalidate();
    return true;
  }
  /** the first and last snapshot a step may reach from t: the round t is in (events.roundAt: its stretch from just after the
   *  round before to its end) within the replay range, without the skipped countdowns (its own at its start; the next
   *  round's starts at this round's last ms) */
  stepBounds(t) {
    const M = this.match, rounds = this.d.rounds, k = C4.events.roundAt(rounds, t);
    let lo = this.pb.range[0], hi = this.pb.range[1];
    if (k >= 0) { lo = Math.max(lo, rounds[k].segStart + (k ? 1 : 0)); hi = Math.min(hi, rounds[k].segEnd); }
    for (const s of this.pb.skips) { if (lo >= s[0] && lo < s[1]) lo = s[1]; if (hi >= s[0] && hi < s[1]) hi = s[0] - 0.001; }
    const a = M.snapAfter(lo - 0.001), b = M.snapBefore(hi + 0.001);
    return [a != null && a <= hi ? a : lo, b != null && b >= lo ? b : hi];
  }
  /** the next slower / faster speed of the list (keys − / +) */
  stepSpeed(dir) {
    const L = CFG.SPEEDS, i = L.indexOf(this.pb.speed);
    const j = i < 0 ? L.indexOf(1) : Math.max(0, Math.min(L.length - 1, i + dir));
    this.setSpeed(L[j]);
  }

  /** X-ray: the next of off / players / players + names - the 3D view's own setting (Display: X-Ray, key X; remembered) */
  cycleXray() {
    const v = this.views['3d'];
    if (!v || this.view !== v || !v.setXray) return;
    const modes = ['off', 'players', 'names'], i = modes.indexOf(v.xrayMode);
    v.setXray(modes[(i + 1) % modes.length], true);
    this.syncToggles();
  }
  /** the HUD over the view on / off (H): the game's HUD and kill feed in 3D, the players' names in 2D and 3D */
  setHudHidden(on) {
    this.hudHidden = !!on;
    this.session.hudHidden = this.hudHidden;
    const v = this.views['3d'];
    if (v) v.needsRender = true;
    this.emit('options');
    this.pb.invalidate();
    this.syncToggles();
  }
  /** the chat over the view: 'off' / 'original' / 'custom' (a boolean: original / off); remember: the choice of the user, kept
   *  for the visit (another demo starts with it) */
  setChat(mode, remember = true) {
    if (typeof mode === 'boolean') mode = mode ? 'original' : 'off';
    this.chatMode = CHAT_MODES.includes(mode) ? mode : 'off';
    if (remember) this.session.chat = this.chatMode;
    this.chat.setMode(this.chatMode, remember);
    this.pb.invalidate();
    this.syncToggles();
  }
  /** the camera to start in: the remembered choice, else POV; POV only where the demo has someone to look through */
  startCam() {
    let mode = DEFAULTS.camera.mode;
    try {
      const v = localStorage.getItem(CAMERA_KEY);
      if (CAMERA_MODES.some(m => m[0] === v)) mode = v;
      else if (v === 'orbit') localStorage.removeItem(CAMERA_KEY);     // (the Orbit camera is gone: POV, the default)
    } catch (err) { /* the default */ }
    return mode === 'fp' && !this.hasPov() ? DEFAULTS.camera.fallback : mode;
  }
  /** the demo has a POV: a position sample from the recorder's player state (collect.js PF.FROM_PS) */
  hasPov() {
    if (this.povKnown === undefined) this.povKnown = Object.values(this.d.positions || {}).some(P => P && P.flags && P.flags.some(f => f & PF.FROM_PS));
    return this.povKnown;
  }
  /** the camera of both views: 'fp' / 'follow' / 'free'; user: the viewer's choice (remembered) */
  setCamMode(mode, user = false) {
    if (!CAMERA_MODES.some(m => m[0] === mode)) return;
    this.camMode = mode;
    if (user) { try { localStorage.setItem(CAMERA_KEY, mode); } catch (err) { /* not stored */ } }
    const v3 = this.views['3d'];
    if (v3 && v3.cams && v3.cams.mode !== mode) v3.setMode(mode);
    this.invalidate();
    this.syncToggles();
  }
  /** the Cam button and C: POV -> Follow -> Free -> POV */
  cycleCam() {
    const i = CAMERA_MODES.findIndex(m => m[0] === this.camMode);
    this.setCamMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length][0], true);
  }
  /** the Chat button and T: off -> CoD4 original -> custom -> off */
  cycleChat() { this.setChat(CHAT_MODES[(CHAT_MODES.indexOf(this.chatMode) + 1) % CHAT_MODES.length]); }
  get chatOn() { return this.chatMode !== 'off'; }
  /** Damage on / off (G): the POV player's hits listed at the view's right (damageTicker.js) - only where the demo has hits
   *  (else the button is disabled); the choice is kept for the visit (a demo with hits after one without starts with it) */
  setDamage(on, remember = true) {
    if (remember && this.hasHits) this.session.damage = !!on;
    this.damageOn = !!on && this.hasHits;
    this.ticker.setOn(this.damageOn);
    this.pb.invalidate();
    this.syncToggles();
  }
  /** the player seen at t: the selected one, else the one the demo shows (the recording player or whom they spectate) - the
   *  kill feed's POV and the Damage display's player */
  povAt(t) { return this.focus != null ? this.focus : this.match.followedAt(t); }
  /** the X-ray, HUD, Chat and Damage buttons follow the state (also the Display section's X-Ray and key X) */
  syncToggles() {
    const v = this.views['3d'], on3d = !!(v && this.view === v), mode = v ? v.xrayMode : 'off';
    const key = on3d + '|' + mode + '|' + this.hudHidden + '|' + this.chatMode + '|' + this.damageOn + '|' + this.camMode;
    if (key === this.togKey) return;
    this.togKey = key;
    const K = this.camBtn, cam = this.camMode, camName = (CAMERA_MODES.find(m => m[0] === cam) || CAMERA_MODES[0])[1];
    K.firstChild.textContent = camName;
    K.classList.toggle('active', cam === 'fp');
    K.setAttribute('aria-pressed', String(cam === 'fp'));
    K.title = { fp: 'Camera: POV - the eyes of the demo\'s player (2D: the map follows them)', follow: 'Camera: Follow - travels with the selected player (2D: the map follows them)',
      free: 'Camera: Free - 3D: fly with W A S D, drag to look; 2D: drag and zoom the map' }[cam] + ' - C: ' +
      CAMERA_MODES[(CAMERA_MODES.findIndex(m => m[0] === cam) + 1) % CAMERA_MODES.length][1];
    const X = this.xrayBtn, text = { off: 'XRay', players: 'XRay 1', names: 'XRay 2' }[mode] || 'XRay';
    X.firstChild.textContent = text;
    X.disabled = !on3d;
    X.classList.toggle('active', on3d && mode !== 'off');
    X.setAttribute('aria-pressed', String(on3d && mode !== 'off'));
    X.title = !on3d ? 'X-ray works in the 3D view'
      : { off: 'X-ray: off', players: 'X-ray 1: the players through walls', names: 'X-ray 2: the players and their names through walls' }[mode] +
        ' - X cycles off / X-ray 1 / X-ray 2';
    const H = this.hudBtn;
    H.classList.toggle('active', !this.hudHidden);
    H.setAttribute('aria-pressed', String(!this.hudHidden));
    H.title = this.hudHidden ? 'HUD: off - H turns it on' : 'HUD: on - H turns it off';
    const C = this.chatBtn, cm = this.chatMode;
    C.classList.toggle('active', cm !== 'off');
    C.classList.toggle('alt', cm === 'custom');
    C.setAttribute('aria-pressed', String(cm !== 'off'));
    C.title = { off: 'Chat: off - T: the CoD4 original chat', original: 'Chat: CoD4 original - T: the custom chat', custom: 'Chat: custom - T: off' }[cm] +
      (this.chat && this.chat.empty ? ' (no chat in this demo)' : '');
    const D = this.dmgBtn, amounts = this.hasHits && damageModel(this.d).amounts;
    D.disabled = !this.hasHits;
    D.classList.toggle('active', this.damageOn);
    D.setAttribute('aria-pressed', String(this.damageOn));
    D.title = !this.hasHits ? 'No damage data in this demo'
      : 'Damage: ' + (this.damageOn ? 'on' : 'off') + ' - G toggles. The damage the POV player deals, listed at the right: ' + (amounts ? 'per hit the damage done and the hit location'
        : 'per hit the hit location, estimated from the impact - this demo has no damage amounts');
  }

  /** the 3D view's sound, when it can play: the view shown and its sounds loaded */
  soundView() { const v = this.views['3d']; return v && this.view === v && v.sound ? v : null; }
  toggleMute() {
    const v = this.soundView();
    if (!v) return;
    v.soundBtn.checked = !v.soundWanted;
    v.soundBtn.dispatchEvent(new Event('change'));
    this.syncSound();
  }
  setVolume(x) {
    const v = this.soundView();
    if (!v) return;
    v.soundVol.value = String(x);
    v.soundVol.dispatchEvent(new Event('input'));
    // (moving the volume up from silence also turns the sound on, as a player's volume does)
    if (x > 0 && !v.soundWanted) this.toggleMute();
    this.syncSound();
  }
  /** the bar's sound controls follow the 3D view's (also when its Display section, Reset or a reload changed them) */
  syncSound() {
    const v = this.views['3d'], on = this.soundView();
    const vol = v ? v.soundVolume : null, wanted = v ? v.soundWanted : null;
    const key = (on ? 1 : 0) + '|' + vol + '|' + wanted + '|' + (this.view && this.view.key);
    if (key === this.snd.key) return;
    this.snd.key = key;
    const S = this.snd, muted = !on || !wanted || vol === 0;
    S.mute.disabled = S.vol.disabled = !on;
    S.mute.classList.toggle('muted', muted);
    S.mute.replaceChildren(icon(muted ? 'mute' : 'sound'));
    S.mute.setAttribute('aria-pressed', String(!!on && !wanted));
    S.mute.title = !on ? (this.view && this.view.key === '3d' ? 'The sounds are loading (or switched off by the link)' : 'Sound plays in the 3D view') : wanted ? 'Mute (M)' : 'Unmute (M)';
    S.vol.title = S.mute.title === 'Mute (M)' || S.mute.title === 'Unmute (M)' ? 'Volume' : S.mute.title;
    if (vol != null) S.vol.value = String(vol);
    S.vol.style.setProperty('--val', (100 * Number(S.vol.value)) + '%');
    S.val.textContent = on ? (wanted ? Math.round(100 * vol) + ' %' : 'Muted') : '';
  }

  /* ---------- kill & bomb feed (side panel) ---------- */
  /** the range's separators in time order, for the feed and the timeline's labels: each round (from the rounds the
   *  timeline and the score pill use: knife / warm-up / after-match rounds by their kind), a warm-up phase outside
   *  every round, each halftime (the rounds' side swaps) */
  separators(range) {
    const d = this.d, seps = [];
    d.rounds.forEach((r, k) => {
      if (r.segEnd < range[0] || r.segStart > range[1]) return;
      const label = r.kind === 'knife' ? 'Knife round' : r.kind === 'prematch' ? 'Warmup' : r.kind === 'aftermatch' ? 'After the match' : 'R' + r.label;
      // (the jump: past the end of the round before - a round holds its last ms, and an interrupted one's successor starts there)
      seps.push({ t: Math.max(r.segStart, range[0]), label, round: k, jump: Math.max(this.match.live[k], k ? d.rounds[k - 1].segEnd + 1 : 0) });
    });
    for (const p of d.phases || []) {
      if (p.phase !== 'warmup' || p.start < range[0] || p.start > range[1] || C4.events.roundAt(d.rounds, p.start) >= 0) continue;
      seps.push({ t: p.start, label: 'Warmup' });
    }
    for (const h of d.halftimes || []) if (h >= range[0] && h <= range[1]) seps.push({ t: h, label: 'Half-time – sides switched', half: true });
    return seps.sort((a, b) => a.t - b.t);
  }

  /** the labels under the timeline (Timeline.layoutMarks): the separators with their text, short text, round number
   *  (the thinning out) and tooltip; at the round's live start, where its segment on the bar starts */
  timelineMarks(range) {
    const at0 = s => (s.jump != null ? s.jump : s.t);
    return this.separators(range).filter(s => at0(s) < range[1]).map(s => {
      const r = s.round != null ? this.d.rounds[s.round] : null, at = at0(s);
      const numbered = !!r && (r.kind === 'round' || r.kind === 'interrupted');
      const score = this.scoreAt(at), when = fmtTime(at - this.base), scored = ', score ' + score.A + ':' + score.B;
      const text = s.half ? 'HT' : numbered ? s.label : r && r.kind === 'knife' ? 'Knife' : r && r.kind === 'aftermatch' ? 'End' : 'Warmup';
      return { t: Math.min(range[1], Math.max(range[0], at)), jump: at, round: s.round, half: !!s.half, text,
        short: numbered ? s.label.slice(1) : s.half ? 'HT' : text[0], n: numbered ? parseInt(r.label, 10) : null,
        title: s.half ? s.label + ', ' + when + scored : (numbered ? 'Round ' + r.label.replace('*', '') + (r.kind === 'interrupted' ? ' (interrupted)' : '') : s.label) + ' – ' + when + (numbered ? scored : '') };
    });
  }

  /** the score at t: after the last round that ended by then */
  scoreAt(t) {
    let score = this.d.initialScore || { A: 0, B: 0 };
    for (const x of this.d.rounds) if (x.kind === 'round' && x.end != null && x.end <= t && x.scoreAfter) score = x.scoreAfter;
    return score;
  }

  /** the kills and bomb events of the range in time order, with separators: each round (the rounds the timeline and
   *  the score pill use: knife / warm-up / after-match rounds by their kind), a warm-up phase outside every round,
   *  each halftime (the side swaps). The separators are not entries (evItems holds only the entries); a round's
   *  separator jumps to its live start */
  buildFeed(range) {
    const d = this.d, box = this.dom.feed;
    clear(box);
    this.evItems = [];
    this.evCurrent = -1;
    this.feedTarget = null;
    this.feedSeps = new Map();          // round index -> separator node
    this.feedSepCurrent = -1;
    this.feedSepList = [];              // every separator: {node, round, items (its entries)}
    const items = [];
    for (const k of d.kills) if (k.t >= range[0] && k.t <= range[1]) items.push({ t: k.t, kill: k });
    for (const e of d.events) if ((e.type === 'bomb_planted' || e.type === 'bomb_defused') && e.t >= range[0] && e.t <= range[1]) items.push({ t: e.t, ev: e });
    items.sort((a, b) => a.t - b.t);
    const seps = this.separators(range);
    let si = 0, cur = null;
    const addSep = sp => {
      const node = el('div', { class: 'feed-sep' + (sp.half ? ' half' : ''), title: sp.round != null ? 'Jump to the start of the round' : null,
        onclick: sp.round != null ? () => this.pb.seek(sp.jump) : null }, el('span', null, sp.label));
      if (sp.round != null) { node.dataset.round = String(sp.round); node.dataset.t = String(sp.jump); this.feedSeps.set(sp.round, node); }
      box.append(node);
      this.feedSepList.push(cur = { node, round: sp.round != null ? sp.round : null, items: [] });
    };
    for (const it of items) {
      while (si < seps.length && seps[si].t <= it.t) addSep(seps[si++]);
      const i = this.evItems.length, ri = C4.events.roundAt(d.rounds, it.t);
      // the click: JUMP_BEFORE_MS (2 s) before the entry, and this entry the highlighted one until the playback passes it
      // (the highlight is otherwise the latest entry at or before the time - 2 s before, the one above it)
      const go = () => { this.feedTarget = i; this.pb.seek(it.t - CFG.JUMP_BEFORE_MS); };
      const node = it.kill ? this.feedRow(it, ri, go) : el('div', { class: 'map-ev kf-bomb future', title: 'Jump to ' + jumpText(), onclick: go },
        el('span', { class: 'time' }, fmtTime(it.t - this.base)), el('span', { class: 'kf-what' }, it.ev.text));
      node.dataset.t = String(it.t);
      box.append(node);
      const entry = { t: it.t, node, kill: it.kill || null, round: ri };
      this.evItems.push(entry);
      if (cur) cur.items.push(entry);
    }
    while (si < seps.length) addSep(seps[si++]);
    this.feedEmpty = el('div', { class: 'empty', hidden: !!items.length }, items.length ? 'No kill matches the filters.' : 'No kills or bomb events in this range.');
    box.append(this.feedEmpty);
    this.buildFeedFilters();
    this.applyFeedFilter();
  }

  /** a kill as a row of the table: time, attacker, weapon (with the headshot icon), victim - the round is the separator above
   *  (and the time's tooltip) */
  feedRow(it, ri, go) {
    const k = it.kill, parts = C4.ui.killNodes(this.app, k).filter(Boolean);
    // (killNodes: [attacker, weapon, victim, badges] - or without the attacker: a suicide, the world, an entity)
    const byPlayer = !(parts[0].classList && parts[0].classList.contains('kf-weapon'));
    const att = byPlayer ? parts.shift() : el('span', { class: 'dim' }, k.suicide ? 'suicide' : k.world ? 'world' : 'entity');
    const slot = parts.shift(), victim = parts.shift(), extra = parts.filter(n => !(n.classList && n.classList.contains('kf-note')));
    const phase = C4.rounds.phaseAt(this.d.phases, it.t);
    const r = ri >= 0 ? this.d.rounds[ri] : null;
    if (phase && phase !== 'live' && r && (r.kind === 'round' || r.kind === 'interrupted')) extra.push(C4.ui.phaseBadge(phase));
    return el('div', { class: 'map-ev kf-row future' + (k.headshot ? ' hs' : ''), title: 'Jump to ' + jumpText(), onclick: go },
      el('span', { class: 'time', title: r ? this.roundName(r) : null }, fmtTime(it.t - this.base)),
      el('span', { class: 'kf-att' }, att), el('span', { class: 'kf-w' }, slot), el('span', { class: 'kf-vic' }, victim, ...extra));
  }
  roundName(r) { return r.kind === 'knife' ? 'Knife round' : r.kind === 'prematch' ? 'Warm-up round' : r.kind === 'aftermatch' ? 'After the match' : 'Round ' + r.label.replace('*', ''); }

  /** the feed's filters: the round, a player (attacker or victim), only headshots; kept over a new range where they still
   *  apply. Not remembered (they belong to the demo) */
  buildFeedFilters() {
    const F = this.dom.filters;
    if (!F) return;
    const d = this.d, prev = this.feedFilter || { round: -1, player: null, hs: false };
    const rounds = this.feedSepList.filter(s => s.round != null).map(s => s.round);
    this.feedFilter = { round: rounds.includes(prev.round) ? prev.round : -1, player: prev.player, hs: prev.hs };
    const roundSel = el('select', { class: 'ff-round', 'aria-label': 'Filter the kill feed by round', onchange: e => { this.feedFilter.round = Number(e.target.value); this.applyFeedFilter(); } },
      el('option', { value: '-1' }, 'All rounds'), rounds.map(k => el('option', { value: String(k) }, this.roundName(d.rounds[k]))));
    const playerSel = el('select', { class: 'ff-player', 'aria-label': 'Filter the kill feed by player', onchange: e => { this.feedFilter.player = e.target.value === '' ? null : Number(e.target.value); this.applyFeedFilter(); } },
      el('option', { value: '' }, 'All players'),
      d.teams.filter(t => t.key === 'A' || t.key === 'B').map(t => el('optgroup', { label: this.app.teamName(t.key) },
        d.players.filter(p => p.team === t.key).map(p => el('option', { value: String(p.client) }, p.cleanName)))),
      // the players without a team who are in the feed: every player in free-for-all (no group), else under "Others"
      (() => {
        const inFeed = new Set(); for (const k of d.kills) { inFeed.add(k.attacker); inFeed.add(k.victim); }
        const rest = d.players.filter(p => p.team !== 'A' && p.team !== 'B' && inFeed.has(p.client)).map(p => el('option', { value: String(p.client) }, p.cleanName));
        return !rest.length ? null : this.noTeams() ? rest : el('optgroup', { label: 'Others' }, rest);
      })());
    const hsBtn = el('button', { type: 'button', class: 'chip-btn ff-hs', title: 'Only headshots', 'aria-pressed': 'false', onclick: () => { this.feedFilter.hs = !this.feedFilter.hs; this.applyFeedFilter(); } }, 'HS');
    const reset = el('button', { type: 'button', class: 'ib x-btn ff-reset', title: 'Clear the filters', 'aria-label': 'Clear the filters',
      onclick: () => { this.feedFilter = { round: -1, player: null, hs: false }; this.applyFeedFilter(); } }, icon('x', 's'));
    roundSel.value = String(this.feedFilter.round);
    playerSel.value = this.feedFilter.player == null ? '' : String(this.feedFilter.player);
    this.ff = { roundSel, playerSel, hsBtn, reset };
    F.replaceChildren(el('div', { class: 'ff-row' }, roundSel, playerSel, hsBtn, reset),
      el('div', { class: 'kf-cols', 'aria-hidden': 'true' }, el('span', null, 'Time'), el('span', null, 'Attacker'), el('span', { class: 'c' }, 'Weapon'), el('span', null, 'Victim')));
  }

  /** the entries the filters let through (a bomb event only without a player or headshot filter), the separators of the
   *  rounds that keep an entry, the count */
  applyFeedFilter() {
    const f = this.feedFilter || { round: -1, player: null, hs: false }, on = f.round >= 0 || f.player != null || f.hs;
    let n = 0, all = 0, shown = 0;
    for (const it of this.evItems || []) {
      let ok = f.round < 0 || it.round === f.round;
      if (ok && (f.player != null || f.hs)) ok = !!it.kill && (f.player == null || it.kill.attacker === f.player || it.kill.victim === f.player) && (!f.hs || !!it.kill.headshot);
      it.node.hidden = !ok;
      if (it.kill) { all++; if (ok) n++; }
      if (ok) shown++;
    }
    for (const s of this.feedSepList || []) s.node.hidden = on && !(f.round >= 0 ? s.round === f.round : s.items.some(x => !x.node.hidden));
    if (this.feedEmpty && this.evItems.length) this.feedEmpty.hidden = shown > 0;
    if (this.dom.count) setText(this.dom.count, on ? n + ' of ' + all + ' kills' : all + (all === 1 ? ' kill' : ' kills'));
    if (this.ff) {
      this.ff.roundSel.value = String(f.round);
      this.ff.playerSel.value = f.player == null ? '' : String(f.player);
      this.ff.hsBtn.setAttribute('aria-pressed', String(!!f.hs));
      this.ff.hsBtn.classList.toggle('on', !!f.hs);
      this.ff.reset.classList.toggle('off', !on);
      this.ff.reset.disabled = !on;
    }
    const c = this.evCurrent >= 0 && this.evItems[this.evCurrent];
    if (c && !c.node.hidden) this.scrollFeedTo(c.node);
  }


  /* ---------- team panel: players of the round at the playback time ---------- */
  buildTeamPanel() {
    const d = this.d, app = this.app, box = this.dom.teams, head = this.dom.head;
    clear(box);
    clear(head);
    const withPos = p => !!d.positions[p.client];
    const title = el('b', { class: 'rp-title' }), status = el('span', { class: 'rp-status' });
    const all = d.players.filter(withPos).map(p => p.client);
    const setAll = (cls, on) => { for (const cl of cls) { if (on) this.selected.add(cl); else this.selected.delete(cl); } this.emit('selection'); this.pb.invalidate(); };
    this.statsCtx = { app, data: d, time: () => this.pb.t, roundAt: t => this.match.roundAtOrBefore(t), onChange: () => this.pb.invalidate() };
    // (how to use it: the header's tooltip, not a permanent line)
    head.append(el('div', { class: 'rp-head-text', title: 'Click a player to select them (highlighted in 2D and 3D; the 3D follow camera uses the selection). The eye shows or hides a player.' }, title, status),
      el('div', { class: 'rp-tools' },
        el('button', { class: 'chip-btn', title: 'Show every player', onclick: () => setAll(all, true) }, 'All'),
        el('button', { class: 'chip-btn', title: 'Hide every player', onclick: () => setAll(all, false) }, 'None')));
    this.rp = { title, status, cards: [], rows: new Map() };
    const addCard = (key, name, ps, color) => {
      const score = el('span', { class: 'rp-score', title: 'rounds won' }), side = el('small', { class: 'rp-side' }), alive = el('span', { class: 'rp-alive' });
      const rows = el('div', { class: 'rp-rows' }), flag = el('span', { class: 'faction-slot' });
      const card = el('div', { class: 'rp-card', style: { '--tc': color } },
        el('div', { class: 'th' },
          key ? app.teamMark(key) : null,
          flag,
          el('span', { class: 'rp-team-name', role: 'button', tabindex: '0', title: name + ' - click: show / hide the whole team',
            onclick: () => setAll(ps.map(p => p.client), !ps.every(p => this.selected.has(p.client))),
            onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); } } }, name),
          side, key ? score : null, alive),
        el('div', { class: 'rp-row rp-cols', 'aria-hidden': 'true' }, el('span'), el('span'), el('span', null, 'In hand'), el('span', { class: 'num' }, 'K'), el('span', { class: 'num' }, 'D'), el('span')),
        rows);
      for (const p of ps) this.rp.rows.set(p.client, this.playerRow(p, rows));
      box.append(card);
      if (key) this.rp.cards.push({ key, score, side, alive, ps, flag, aliveKey: null });
    };
    for (const t of d.teams) {
      const ps = d.players.filter(p => p.team === t.key && withPos(p));
      if (ps.length) addCard(t.key, t.name, ps, app.teamColor(t.key));
    }
    // (no teams - free-for-all: every player is on the 'spectator' side, and they are the players, not spectators)
    const specs = d.players.filter(p => p.team !== 'A' && p.team !== 'B' && withPos(p));
    if (specs.length) addCard(null, this.noTeams() ? 'Players' : 'Spectators', specs, app.teamColor('spectator'));
  }

  playerRow(p, rows) {
    const w = el('span', { class: 'rp-w' }), k = el('span', { class: 'num' }), dd = el('span', { class: 'num dd' });
    const eye = el('button', { class: 'rp-eye', title: 'Show / hide ' + p.cleanName, 'aria-label': 'Show or hide ' + p.cleanName,
      onclick: e => { e.stopPropagation(); if (this.selected.has(p.client)) this.selected.delete(p.client); else this.selected.add(p.client); this.emit('selection'); this.pb.invalidate(); } }, icon('eye', 's'));
    const stats = el('button', { class: 'rp-stats', title: 'Player stats', 'aria-label': 'Player stats: ' + p.cleanName,
      onclick: e => { e.stopPropagation(); C4.mapStats.open(stats, p.client, this.statsCtx); } }, icon('chart', 's'));
    const tr = el('div', { class: 'rp-row' + (p.isPov ? ' pov' : ''), title: p.cleanName + ' - click: select', tabindex: '0', role: 'button', onclick: () => this.setFocus(p.client),
      onkeydown: e => { if (e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.setFocus(p.client); } },
      onmouseenter: () => this.setHover(p.client), onmouseleave: () => this.setHover(null) },
      eye,
      el('span', { class: 'rp-name' }, el('span', { class: 'rp-pname' }, p.cleanName),
        p.isPov ? el('span', { class: 'pov-tag', title: 'Recording player' }, 'POV') : null),
      w, k, dd, stats);
    rows.append(tr);
    return { p, tr, w, k, d: dd };
  }

  updateTeamPanel(t) {
    const d = this.d, M = this.match;
    const r = M.roundAtOrBefore(t);
    const phase = C4.rounds.phaseAt(d.phases, t);
    // (a demo without any round - free-for-all, a recording without round logic: "Match", not "Before the first round")
    setText(this.rp.title, r ? (r.kind === 'round' ? 'Round ' + r.label : r.kind === 'knife' ? 'Knife round' : r.kind === 'prematch' ? 'Pre-match round' : 'Aftermatch') : d.rounds.length ? 'Before the first round' : 'Match');
    let st;
    if (phase === 'halftime') st = 'Halftime';
    else if (phase === 'timeout') st = 'Timeout';
    else if (phase === 'warmup') st = 'Warm-up';
    else if (!r) st = '-';
    else if (r.end != null && t >= r.end) st = 'Won by ' + (r.winnerTeam ? this.app.teamName(r.winnerTeam) : 'unknown team') + (r.reason ? ' (' + r.reason + ')' : '');
    else if (r.start != null && t < r.start) st = 'Strat time';
    else if (t >= r.segEnd) st = 'Round over';
    else st = 'In progress';
    setText(this.rp.status, st);
    const kd = new Map(), dead = new Set();
    for (const k of d.kills) {
      if (k.t > t) break;
      if (r && k.t >= r.segStart) dead.add(k.victim);
      if (k.phase !== 'live') continue;
      const { credit, death } = C4.build.kdRule(k);
      if (credit) { const o = kd.get(k.attacker) || { k: 0, d: 0 }; o.k++; kd.set(k.attacker, o); }
      if (death) { const o = kd.get(k.victim) || { k: 0, d: 0 }; o.d++; kd.set(k.victim, o); }
    }
    const score = this.scoreNow = this.scoreAt(t);
    for (const c of this.rp.cards) {
      setText(c.score, String(score[c.key] != null ? score[c.key] : 0));
      const fa = this.match.factionAt(c.key, t) || '';
      if (c.flag.dataset.f !== fa) { c.flag.dataset.f = fa; c.flag.replaceChildren(C4.ui.factionIcon(fa, 14) || ''); }
      const sd = r && r.sides ? r.sides[c.key] : null;
      setText(c.side, sd === 'attack' ? 'Attack' : sd === 'defence' ? 'Defence' : '');
      const inRound = r ? c.ps.filter(p => { const P = d.positions[p.client]; const i = upperBound(P.t, r.segEnd) - 1; return i >= 0 && P.t[i] >= r.segStart; }) : [];
      // the players alive as bars (one per player of the round, dimmed when dead)
      const nAlive = inRound.filter(p => !dead.has(p.client)).length, aliveKey = r ? nAlive + '/' + inRound.length : '';
      if (c.aliveKey !== aliveKey) {
        c.aliveKey = aliveKey;
        clear(c.alive);
        for (let i = 0; r && i < inRound.length; i++) c.alive.append(el('i', { class: i < nAlive ? null : 'off' }));
        c.alive.title = r ? aliveKey + ' alive' : '';
        c.alive.setAttribute('aria-label', c.alive.title);
      }
    }
    for (const [cl, row] of this.rp.rows) {
      const o = kd.get(cl) || { k: 0, d: 0 };
      setText(row.k, String(o.k));
      setText(row.d, String(o.d));
      const isDead = dead.has(cl);
      // the weapon in hand: its killfeed icon (the name as tooltip), else the name
      let w = isDead ? '✕' : '-', name = null;
      if (!isDead && r) {
        const P = d.positions[cl], i = upperBound(P.t, t) - 1;
        if (i >= 0 && P.t[i] >= r.segStart && !(P.flags[i] & PF.DEAD)) { w = M.weaponLabel(P.weapon[i], P.t[i]); name = M.weaponName(P.weapon[i], P.t[i]); }
      }
      if (row.wKey !== w) {
        row.wKey = w;
        const ic = name ? C4.weapons.weaponIcon(name) : null;
        row.w.replaceChildren(ic ? C4.ui.iconNode(ic, w) : w);
        row.w.title = w === '✕' ? 'dead' : w;
      }
      row.tr.classList.toggle('dead', isDead);
      row.tr.classList.toggle('off', !this.selected.has(cl));
      row.tr.classList.toggle('hover', this.hover === cl);
      row.tr.classList.toggle('focus', this.focus === cl);
    }
  }

  /* ---------- the frames drawn (the FPS counter: fps.js) ---------- */
  /** a view drew a frame (view2d.js draw, the 3D view's loop - not the exports' frames): now, the animation frame's time;
   *  tick: the number of that animation frame in its loop, src: the loop - two frames of one loop in a row give the gap
   *  between them (the longest one of a window is the counter's "max"; frames not drawn in a row - the view had nothing to
   *  draw in between - give none) */
  countFrame(now, tick, src) {
    this.frames++;
    const L = this.lastFrame;
    if (L && L.src === src && tick === L.tick + 1 && now - L.now > this.frameMax) this.frameMax = now - L.now;
    if (L) { L.now = now; L.tick = tick; L.src = src; } else this.lastFrame = { now, tick, src };
  }
  /** -> {frames: drawn so far, max: the longest gap since the last read (ms)}; the max starts again */
  readFrames() {
    const r = { frames: this.frames, max: this.frameMax };
    this.frameMax = 0;
    return r;
  }

  /** the bar's speed, round and sound state (each written only when it changed) */
  updateBar(t, ri) {
    if (this.shownSpeed !== this.pb.speed) {
      this.shownSpeed = this.pb.speed;
      this.speedVal.textContent = this.pb.speed + '×';
      this.speedBtn.classList.toggle('active', this.pb.speed !== 1);
      for (const b of this.speedBtns) { const on = Number(b.dataset.speed) === this.pb.speed; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
    }
    const r = ri >= 0 ? this.d.rounds[ri] : null, list = this.roundBtnList || [];
    let played = 0;
    for (const x of list) if (x.end <= t) played++;
    const key = ri + '|' + played;
    if (key !== this.roundBtnsKey) {
      this.roundBtnsKey = key;
      for (const x of list) { x.b.classList.toggle('cur', x.x.k === ri); x.b.classList.toggle('done', x.end <= t); }
      const last = list.length ? list[list.length - 1].x : null, hi = this.d.halfInfo || {};
      const numbered = r && (r.kind === 'round' || r.kind === 'interrupted');
      const ord = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
      // (r.half counts from 1: build.js, with the halves played before the recording)
      const half = numbered && !hi.unknown && r.half >= 1 ? ' · ' + ord(r.half) + ' half' : '';
      // (the compact bar - 1100 to 1679 px - has less room: "17 / 24", the whole text as its tooltip; the timeline shows
      // the halftime)
      const full = numbered ? 'Round ' + r.label.replace('*', '') + (last ? ' / ' + last.n : '') + half : r ? this.rp.title.textContent : '';
      setText(this.roundInfo, COMPACT.matches && numbered ? r.label.replace('*', '') + (last ? ' / ' + last.n : '') : full);
      if (this.roundInfo.title !== full) this.roundInfo.title = full;
    }
    this.syncSound();
    this.syncToggles();
  }

  /* ---------- one frame ---------- */
  frame(t) {
    const r = C4.events.roundAt(this.d.rounds, t);
    const rl = r >= 0 ? C4.ui.fmtRoundTime(this.d, r, t) : '';
    // the clock: the time in the range / its length, under it the round time (round range: also the match time)
    setText(this.timeNow, fmtTime(t - this.base));
    setText(this.timeTotal, '/ ' + fmtTime(this.pb.range[1] - this.base));
    setText(this.clockSub, this.scope >= 0 ? (rl ? rl + ' · ' : '') + 'match ' + fmtTime(t) : (rl || 'match ' + fmtTime(t)));
    if (this.playing !== this.pb.playing) {
      this.playing = this.pb.playing;
      this.playBtn.replaceChildren(icon(this.playing ? 'pause' : 'play'));
    }
    this.timeline.setCurrent(r);
    this.timeline.setTime(t, this.pb.playing);
    this.updateTeamPanel(t);
    this.updateBar(t, r);
    // the score pill: the rounds won up to now (the final score only on request: overview.js)
    C4.tabs.overview.update(this.scoreNow, this.rp.title.textContent, rl ? rl.split(' · ')[1] || '' : '', this.match.bombTimer(t),
      { A: this.match.factionAt('A', t), B: this.match.factionAt('B', t) });
    if (this.view) this.view.draw(t);
    this.chat.update(t);
    this.ticker.update(t);
    this.hp.update(t);
    C4.mapStats.refresh();
    // feed: the latest entry highlighted and kept in view, the ones after the playback time dimmed - a clicked entry
    // (feedTarget) is the highlighted one from the JUMP_BEFORE_MS before it until the playback passes it
    if (this.evItems && this.evItems.length) {
      let cur = -1;
      for (let i = 0; i < this.evItems.length; i++) if (this.evItems[i].t <= t) cur = i; else break;
      const tg = this.feedTarget != null ? this.evItems[this.feedTarget] : null;
      if (tg && t >= tg.t - CFG.JUMP_BEFORE_MS - 1 && t < tg.t) cur = this.feedTarget;
      else this.feedTarget = null;
      if (cur !== this.evCurrent) {
        const prev = this.evCurrent;
        if (prev >= 0 && this.evItems[prev]) this.evItems[prev].node.classList.remove('current');
        for (let i = Math.min(prev, cur) + 1; i <= Math.max(prev, cur); i++) this.evItems[i].node.classList.toggle('future', i > cur);
        if (cur >= 0) {
          this.evItems[cur].node.classList.add('current');
          this.scrollFeedTo(this.evItems[cur].node);
        }
        this.evCurrent = cur;
      }
    }
    // the separator of the round at the playback time
    if (this.feedSeps && this.feedSeps.size) {
      const ri = C4.events.roundAt(this.d.rounds, t);
      if (ri !== this.feedSepCurrent) {
        const prev = this.feedSeps.get(this.feedSepCurrent), next = this.feedSeps.get(ri);
        if (prev) prev.classList.remove('current');
        if (next) next.classList.add('current');
        this.feedSepCurrent = ri;
      }
    }
  }

  /** keep a feed entry in view (centred when it left the box); positions relative to the box itself -
   *  offsetTop counts from the nearest positioned ancestor, which is not the feed */
  scrollFeedTo(n) {
    if (n.hidden) return;                              // (left out by the filters)
    const box = this.dom.feed, b = box.getBoundingClientRect(), r = n.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += (r.top - b.top) - (box.clientHeight - r.height) / 2;
  }

  /** kills shown as kill lines / markers at t (the last KILL_LINE_MS, same round) */
  recentKills(t, ms = 5000) {
    const out = [], ep = this.match.epochStart(t);
    for (const k of this.d.kills) {
      if (k.t > t) break;
      if (t - k.t <= ms && k.t >= ep) out.push(k);
    }
    return out;
  }

  destroy() {
    if (this.barObserver) this.barObserver.disconnect();
    this.speedMenu(false);
    if (this.chat) this.chat.destroy();
    if (this.ticker) this.ticker.destroy();
    if (this.hp) this.hp.destroy();
    COMPACT.removeEventListener('change', this.onCompact);
    this.pb.stop();
    this.pb.onFrame = () => {};
    C4.mapStats.close();
    for (const v of Object.values(this.views)) if (v.destroy) v.destroy();
    if (this.timeline && this.timeline.dispose) this.timeline.dispose();
  }
}
