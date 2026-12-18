/* Player HP over the view (Display: "Player HP", off by default; its style Bar + number / Bar / Number): the real health of
 * the player the demo's player state belongs to - the recording player, or the teammate he follows while dead or spectating
 * (the server copies that player's whole player state: SpectatorClientEndFrame). Exact, from the demo: stats[0] per snapshot
 * (DemoData.psHud health, with the movement type and otherFlags: collect.js). Bottom centre of the view, in 2D and 3D and
 * fullscreen (styles.css .plhp: in 3D in the game HUD's free band between its centre obituary and FPS Promod's health bar);
 * hidden with the HUD button (H) and while the scoreboard (Tab) shows.
 *
 * Built once per demo: the change points of (whose state, HP) over the snapshots - at most one per snapshot, usually far fewer
 * -, so a frame costs one binary search and touches the page only when what it shows changes. What it shows:
 *   alive (pm_type 0 / 1)     the HP, 0 - 100, a whole number; the bar's colour from red (0) over yellow to green (100),
 *                             softened - in full only at LOW (25) or less, the number then in it too (styles.css .plhp.low)
 *   dead (pm_type 7 / 8)      0 and an empty bar, for as long as the state stays on him (about 1 s; 4.5 s at a round's end)
 *   hidden                    a free spectator (4), the intermission (5), a kill cam (otherFlags 2 without 8), no client,
 *                             no snapshot for more than GAP_MS; in 3D also the free camera and a camera on another player
 *                             (the HP of a player whose state the demo does not hold is not in it), and Promod's ready-up /
 *                             timeout panel (the server's self_ready dvar, as hud.js drawReadyUp): the server's own HUD then
 *                             stacks "Hold V for Immunity" and the timeout's "Time Remaining" at the bottom centre
 * A teammate's HP is labelled with his name. The health just lost shows as a pale segment fading over TRAIL_MS of demo time
 * after the drop - from the playback time, not an animation: a paused, stepped or slowed frame shows the same as when played.
 */
import { upperBound } from './match.js';
import { DEFAULTS, DISPLAY_KEYS, displaySwitch } from './defaults.js';

const C4 = window.C4;
const { el } = C4.ui;

export const HP_STYLES = [['both', 'Bar + number'], ['bar', 'Bar'], ['number', 'Number']];
const MAX = 100;
const GAP_MS = 1000;          // a snapshot older than this: nothing shown (as the game HUD's hudRow)
const TRAIL_MS = 600;         // the health just lost, fading
const ALPHA_STEPS = 20;       // (the trail's fade in steps: the page touched at most 20 times a drop)
const LOW = 25;               // at or under it: the colour in full (styles.css .plhp.low)

const readStyle = () => {
  let v = null;
  try { v = localStorage.getItem(DISPLAY_KEYS.playerHpStyle); } catch (err) { /* default */ }
  return HP_STYLES.some(s => s[0] === v) ? v : DEFAULTS.display.playerHpStyle;
};
const save = (key, v) => { try { localStorage.setItem(key, v); } catch (err) { /* not stored */ } };

/** the change points of the player state's (client, HP) -> { t: Int32Array, cl: Int16Array (-1: nothing to show),
 *  hp: Int8Array, top: Int8Array (the HP before the drop that led here, -1: none), drop: Int32Array (its time) } */
export function hpChanges(H) {
  const n = H && H.t ? H.t.length : 0;
  const t = [], cl = [], hp = [], top = [], drop = [];
  const push = (time, c, v) => {
    const k = cl.length - 1;
    if (k >= 0 && cl[k] === c && hp[k] === v) return;
    // (a drop: from the last point's HP, or from the top of the drop just before when it came within TRAIL_MS)
    let tp = -1, dt = 0;
    if (k >= 0 && c >= 0 && cl[k] === c && hp[k] > v) {
      const chained = top[k] >= 0 && time - drop[k] < TRAIL_MS;
      tp = chained ? top[k] : hp[k]; dt = time;
    }
    t.push(time); cl.push(c); hp.push(v); top.push(tp); drop.push(dt);
  };
  for (let i = 0; i < n; i++) {
    const c = H.client[i], of = H.otherFlags ? H.otherFlags[i] : 4;
    // (a data set without the columns: alive while it has health)
    const pm = H.pmType ? H.pmType[i] : (H.health[i] > 0 ? 0 : 7);
    let v = -1;
    if (c < 64 && !((of & 2) && !(of & 8))) {
      if (pm <= 1) v = Math.max(0, Math.min(MAX, H.health[i]));
      else if (pm === 7 || pm === 8) v = 0;
    }
    push(H.t[i], v < 0 ? -1 : c, v);
    const next = i + 1 < n ? H.t[i + 1] : Infinity;
    if (next - H.t[i] > GAP_MS) push(H.t[i] + GAP_MS, -1, -1);
  }
  return { t: Int32Array.from(t), cl: Int16Array.from(cl), hp: Int8Array.from(hp), top: Int8Array.from(top), drop: Int32Array.from(drop) };
}

/** Promod's ready-up / timeout panel over time (the recorder's self_ready dvar set, match_cancelled not 1 - hud.js
 *  drawReadyUp) -> { t: [], on: [] } change points */
export function readyUpChanges(H) {
  const dv = H && H.dvars, ev = [];
  if (!dv) return { t: [], on: [] };
  for (const [t, v] of dv.self_ready || []) ev.push([t, 0, v]);
  for (const [t, v] of dv.match_cancelled || []) ev.push([t, 1, v]);
  ev.sort((a, b) => a[0] - b[0]);
  const out = { t: [], on: [] };
  let ready = null, cancelled = 0;
  for (const [t, k, v] of ev) {
    if (k === 0) ready = v; else cancelled = parseInt(v, 10) || 0;
    const on = ready != null && ready !== '' && cancelled !== 1;
    if (!out.on.length || out.on[out.on.length - 1] !== on) { out.t.push(t); out.on.push(on); }
  }
  return out;
}

export class HpOverlay {
  /** replay: the Replay; stage: the element over the view (#viewport) */
  constructor(replay, stage) {
    this.R = replay;
    this.pov = replay.d.meta.povClient;
    this.c = hpChanges(replay.d.psHud);
    this.ready = readyUpChanges(replay.d.psHud);
    this.on = displaySwitch('playerHp');
    this.style = readStyle();
    this.name = el('div', { class: 'plhp-name' });
    this.fill = el('i', { class: 'plhp-fill' });
    this.lost = el('i', { class: 'plhp-lost' });
    this.num = el('b', { class: 'plhp-num' });
    this.box = el('div', { class: 'plhp', 'aria-hidden': 'true', 'data-style': this.style },
      this.name, el('div', { class: 'plhp-row' }, el('div', { class: 'plhp-bar' }, this.lost, this.fill), this.num));
    this.box.hidden = true;
    stage.append(this.box);
    this.shown = null;            // what the page shows: {cl, hp, top, a} - null: hidden
  }

  /** on / off; user: the viewer's choice (remembered) */
  setOn(on, user = false) {
    this.on = !!on;
    if (user) save(DISPLAY_KEYS.playerHp, this.on ? 'on' : 'off');
    this.R.invalidate();
  }
  /** 'both' / 'bar' / 'number'; user: the viewer's choice (remembered) */
  setStyle(style, user = false) {
    this.style = HP_STYLES.some(s => s[0] === style) ? style : DEFAULTS.display.playerHpStyle;
    this.box.dataset.style = this.style;
    if (user) save(DISPLAY_KEYS.playerHpStyle, this.style);
    this.R.invalidate();
  }

  /** the HP to show at demo time t -> {cl, hp, top, a} or null (also the tests' value: window.cod4.replay.hp.at(t)) */
  at(t) {
    const R = this.R, C = this.c;
    if (!this.on || R.hudHidden || !C.t.length) return null;
    const k = upperBound(C.t, t) - 1;
    if (k < 0 || C.cl[k] < 0) return null;
    const cl = C.cl[k];
    // 3D: only while the camera shows that player (POV or Follow on him)
    if (R.view && R.view.key === '3d') {
      if (R.camMode === 'free' || R.povAt(t) !== cl) return null;
      // (Promod's ready-up / timeout panel: the server's HUD in the box's place)
      const r = upperBound(this.ready.t, t) - 1;
      if (r >= 0 && this.ready.on[r]) return null;
    }
    const hp = C.hp[k];
    let top = -1, a = 0;
    if (C.top[k] > hp && t - C.drop[k] < TRAIL_MS) {
      top = C.top[k];
      a = Math.ceil((1 - (t - C.drop[k]) / TRAIL_MS) * ALPHA_STEPS) / ALPHA_STEPS;
    }
    return { cl, hp, top, a };
  }

  /** the display at demo time t (Replay.frame: every frame drawn, playing or not) */
  update(t) {
    const s = this.at(t), p = this.shown;
    if (!s) { if (p) { this.box.hidden = true; this.shown = null; } return; }
    if (!p) this.box.hidden = false;
    // (its place: 3D in the game HUD's band, 2D above the map's hint - styles.css)
    const view = this.R.view ? this.R.view.key : '';
    if (this.box.dataset.view !== view) this.box.dataset.view = view;
    if (!p || p.cl !== s.cl) {
      const other = s.cl !== this.pov;
      this.name.textContent = other ? this.R.match.name(s.cl) : '';
      this.name.hidden = !other;
    }
    if (!p || p.hp !== s.hp) {
      this.num.textContent = String(s.hp);
      this.fill.style.transform = 'scaleX(' + s.hp / MAX + ')';
      // red (0) - yellow - green (100): in full (--hp-c) and softened (--hp-soft, the bar while not low)
      const hue = Math.round(s.hp * 1.2);
      this.box.style.setProperty('--hp-c', 'hsl(' + hue + ' 80% 52%)');
      this.box.style.setProperty('--hp-soft', 'hsl(' + hue + ' 42% 56%)');
      this.box.classList.toggle('dead', s.hp <= 0);
      this.box.classList.toggle('low', s.hp > 0 && s.hp <= LOW);
    }
    if (!p || p.top !== s.top || p.a !== s.a) {
      this.lost.style.transform = 'scaleX(' + Math.max(0, s.top) / MAX + ')';
      this.lost.style.opacity = s.top > s.hp ? String(s.a) : '0';
    }
    this.shown = s;
  }

  destroy() { this.box.remove(); }
}
