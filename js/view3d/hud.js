/* The game's HUD in first person (Promod's ui_mp/hud.menu over the stock client code), drawn on a 2D canvas over
 * the 3D view - and into every frame of the video export. The images are the game's (maps3d/_hud, tools/export/hud_export.py;
 * the minimap is the compass map of assets/maps), the text the game's fonts and strings (hudtext.js). Every item is placed as the
 * engine places it: its rect in the 640 x 480 virtual screen (hudConfig.js MENU) through one ScrPlace (scrPlace.js) - the
 * same at any field of view. In the engine's order (CG_Draw2D, cgame_mp/cg_draw_mp.cpp:119):
 *   names        CG_DrawFriendlyNames: the teammates' names over their heads (alive only); the crosshair names are off in Promod
 *   chat         CG_DrawChatMessages: the chat the server sent the recorder, lower left of the middle
 *   elements     the scripts' HUD elements of the player state behind the menus (CG_Draw2dHudElems; collect.js doHudState): texts,
 *                values, timers, images - the round's messages, Promod's timers, the hit marker (collect.js hitMarks) ...
 *   menus        Menu_PaintAll, hud.menu's order: the mantle, cursor and invalid command hints; the compass (the map turned with
 *                the view, the teammates, the enemies firing, the objectives, the player); Promod's round timer and the bomb's
 *                icon (scorebars); Promod's ready-up panel (fullscreenmap); the ammo, grenades and the weapon's name (weaponinfo); the alive counts (amitalking); "You
 *                killed" (centerobituary); the kill feed (gamemessages: killfeed.js, the caller's) and the bold messages
 *   elements     the scripts' foreground HUD elements over all of it
 *   overlays     the red flash of a hit, the damage direction arcs, the grenade warning (CG_DrawFlashDamage,
 *                CG_DrawDamageDirectionIndicators, CG_DrawGrenadeIndicators) - and under everything the flashbang's white screen,
 *                the low health overlay first among the menus; "Following" and the name while the recorder watches a player
 * Promod hides the stance indicator (its rect lies off the screen) - so does this HUD. Only the recorder has a player state:
 * the ammo, hit marker, hints and the server's elements are his - while he watches a teammate, that teammate's, with the
 * menus the game hides then (spectatingclient()) left out; for another player the compass and the names. */
import { isPromod } from './viewmodel.js';
import { configStrings, loadHudText } from './hudtext.js';
import { fetchJSONOnce } from './data.js';
import { loadImage } from '../app/retry.js';
import { DVARS, PING_HOLD_MS, MENU, COLORS, CLIENT, OVERHEAD, OVERLAYS, READY_UP, CHAT, FOLLOW, hudLayout } from './hudConfig.js';
import { AmmoBook } from './ammo.js';

const BASE = 'maps3d/';
const D2R = Math.PI / 180;
const WHITE = [1, 1, 1];
const NO_TEAMS = [[1, 1, 1], [1, 1, 1]];
// (a grenade's HUD icon the archives do not hold - hud_us_smokegrenade: the weapon's own picture)
const FALLBACK_ICON = { frag_grenade_mp: 'weapon_fraggrenade', flash_grenade_mp: 'weapon_flashbang', smoke_grenade_mp: 'weapon_smokegrenade',
  concussion_grenade_mp: 'weapon_concgrenade' };

const u2f = (() => { const b = new DataView(new ArrayBuffer(4)); return u => { b.setUint32(0, u >>> 0); return b.getFloat32(0); }; })();
const rgba = c => [(c & 255) / 255, ((c >>> 8) & 255) / 255, ((c >>> 16) & 255) / 255, ((c >>> 24) & 255) / 255];
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
/** HudElemTimerString / HudElemTenthsTimerString */
const timer = (ms, tenths) => {
  ms = Math.max(0, ms);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, d = Math.floor(ms / 100) % 10;
  const base = h ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
  return tenths ? base + '.' + d : base;
};
/** printf "%Ni": the number right-aligned in N characters */
const pad = (n, w) => String(n).padStart(w, ' ');
// (GetHudElemInfo: the element's font -> its base scale and the font's kind in UI_GetFontHandle)
const ELEM_FONTS = [[0.25, 0], [0.5, 4], [1 / 3, 5], [0.25, 6], [0.25, 2], [0.25, 3]];
const NO_ENTITY = 1023;
const HINT_WEAPON = 5, HINT_FADE_MS = 100;       // FIRST_WEAPON_HINT: weapon number + 4; cg_hintFadeTime
const HINT_ICONS = { 2: 'hint_usable', 3: 'hint_health' };
// cg_centertime 5 s, its last 0.1 s fading (CG_FadeColor); textscale of "centerobituary": TEXTSIZE_DEFAULT 0.4583
const CENTER_MS = 5000, CENTER_SCALE = 0.4583;
// CG_DrawPlayerWeaponName: CG_FadeColor(weaponSelectTime, 1800, 700); the low clip's flash (CG_DrawPlayerAmmoValue flashTime)
const NAME_MS = 1800, NAME_FADE_MS = 700, CLIP_FLASH_MS = 800;
// cg_invalidCmdHintDuration, cg_invalidCmdHintBlinkInterval (CG_DrawInvalidCmdHint)
const INVALID_MS = 1800, INVALID_BLINK_MS = 600;
const INVALID_TEXT = { 67: 'WEAPON_NO_FRAG_GRENADE', 68: 'WEAPON_NO_SPECIAL_GRENADE', 1: 'GAME_STAND_BLOCKED', 2: 'GAME_CROUCH_BLOCKED' };
const DROPPING = new Set([3, 4]);                // WEAPON_DROPPING, WEAPON_DROPPING_QUICK
const TEXT_TYPES = new Set([1, 2, 3, 4, 5, 7, 8, 9, 10]);

const lower = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m; } return lo - 1; };
/** the value of a [[t, value]] list at t (null: none yet) */
const valueAt = (list, t) => { let v = null; if (list) for (const [ct, cv] of list) { if (ct <= t) v = cv; else break; } return v; };

export class GameHud {
  constructor(M, table) {
    this.M = M;
    this.table = table;                  // viewmodels.json (the weapon files' numbers) or null
    this.promod = isPromod(M);           // (a Promod server: its weapon files' names and numbers, its client dvars and colours)
    this.client = CLIENT[this.promod ? 'promod' : 'stock'];
    this.colors = COLORS[this.promod ? 'promod' : 'stock'];
    this.layout = hudLayout(M.d.meta);  // (the compass and the round timer of the demo's Promod - hudConfig.js LAYOUTS)
    this.pov = M.d.meta ? M.d.meta.povClient : null;          // (the recording client: his player state is "not spectating")
    this.enabled = true;
    this.images = new Map();
    this.imgList = null;
    fetchJSONOnce(BASE + '_hud/hud.json').catch(() => null).then(h => {          // (hudtext.js reads it too: one request)
      this.imgList = (h && h.images) || {};
      for (const [k, v] of Object.entries(this.imgList)) this.image(k, BASE + v.file);
    }).catch(() => { this.imgList = {}; });
    const entry = M.mapEntry;
    if (entry && entry.image) this.image('map', 'assets/maps/' + entry.image);
    this.txt = null;                     // the game's fonts, strings, the elements' images (hudtext.js)
    this.elems = new Map();              // element number -> its fields
    this.csAt = configStrings(M.d);
    this.feed = new C4.killfeed.Feed(M.d);   // (the bold messages' window; the team colours of ^8 / ^9)
    this.bold = this.feed.bold;
    this.killT = M.d.kills.map(k => k.t);
    this.icons = null;
    this.camera = null;                  // the view's camera (view3d.js): the waypoints and the names over the heads
    this.heads = null;                   // cl -> {x, y, z} of his j_head (view3d.js), or null
    this.sees = null;                    // (cl, from, to) -> nothing in the way (view3d.js: the world and the other players)
    this.overhead = new Map();           // cl -> {last: the last time his head was seen} (the names' fade out)
    C4.killfeed.images().then(m => { this.icons = m; if (this.onChange) this.onChange(); });
    loadHudText().then(x => { this.txt = x; if (this.onChange) this.onChange(); });
    this.prepare();
  }

  image(key, src) {
    if (this.images.has(key)) return this.images.get(key);
    // (a placeholder until the image is in - tried again on a failed load: retry.js)
    const slot = { ready: false };
    this.images.set(key, slot);
    loadImage(src).then(img => { img.ready = true; this.images.set(key, img); if (this.onChange) this.onChange(); }).catch(() => { slot.failed = true; });
    return slot;
  }
  img(key) { const i = this.images.get(key); return i && i.ready ? i : null; }

  /** the hit marker's states, the enemies' shots, the recorder's lives and weapon selections */
  prepare() {
    const d = this.M.d;
    // the scripts' hit marker element per client and slot (collect.js hitMarks): its states in time order
    this.marks = new Map();
    for (const m of d.hitMarks || []) {
      let bySlot = this.marks.get(m.client);
      if (!bySlot) this.marks.set(m.client, bySlot = new Map());
      let a = bySlot.get(m.slot);
      if (!a) bySlot.set(m.slot, a = { t: [], m: [] });
      a.t.push(m.t); a.m.push(m);
    }
    // the shots seen per client (the enemies' fire pings)
    this.shots = new Map(Object.entries(d.shotsSeen || {}).map(([cl, a]) => [+cl, a]));
    // the lives of the player states' clients (psHud: alive after dead, another client, a gap of more than a second) -> per client
    // the times they began (CG_Respawn)
    const H = d.psHud;
    this.lives = new Map();
    if (H && H.t) for (let i = 0; i < H.t.length; i++) {
      if (H.health[i] <= 0) continue;
      if (i > 0 && H.client[i - 1] === H.client[i] && H.health[i - 1] > 0 && H.t[i] - H.t[i - 1] <= 1000) continue;
      let a = this.lives.get(H.client[i]);
      if (!a) this.lives.set(H.client[i], a = []);
      a.push(H.t[i]);
    }
    // the hits the player states took (CG_TransitionPlayerState: damageEvent changed with a damageCount -> CG_DamageFeedback) per
    // client: {t, yaw, pitch (degrees; null: no direction - 255 / 255), count, jitter (the slot's +-10 degrees: a fixed number per hit
    // for the engine's random())}
    this.damage = new Map();
    if (H && H.t) for (let i = 1; i < H.t.length; i++) {
      if (H.client[i] !== H.client[i - 1] || H.damageEvent[i] === H.damageEvent[i - 1] || !(H.damageCount[i] > 0)) continue;
      let a = this.damage.get(H.client[i]);
      if (!a) this.damage.set(H.client[i], a = []);
      const yb = H.damageYaw[i] & 255, pb = H.damagePitch[i] & 255, none = yb === 255 && pb === 255;
      const r = Math.abs(Math.sin(H.t[i] * 12.9898 + H.client[i] * 78.233) * 43758.5453) % 1;
      a.push({ t: H.t[i], yaw: none ? null : yb / 255 * 360, pitch: none ? null : pb / 255 * 360, count: H.damageCount[i], jitter: (r - 0.5) * OVERLAYS.damageIcon.jitter });
    }
    // the low health overlay's pulses per client (CG_PulseLowHealthOverlay, run over the player states' health in time order: at
    // every row and every pulse's end) -> [{t, duration, from, to}] in time order, and the times the health is 0 (no overlay)
    this.pulses = new Map();
    if (H && H.t) this.simulateLowHealth(H);
    // the weapon selections (cg weaponSelectTime): a respawn, the start of a weapon's drop (a switch: the weapon raised after it),
    // a weapon taken without one (a pickup) -> per client [[t, weapon number]]
    const W = d.psWeapon;
    this.selects = new Map();
    const add = (cl, t, w) => { let a = this.selects.get(cl); if (!a) this.selects.set(cl, a = []); if (!a.length || a[a.length - 1][0] !== t) a.push([t, w]); };
    if (W && W.t) {
      let lastDrop = -Infinity;
      for (let i = 0; i < W.t.length; i++) {
        const cl = W.client[i], t = W.t[i], same = i > 0 && W.client[i - 1] === cl && t - W.t[i - 1] <= 1000;
        const starts = this.lives.get(cl);
        if (starts && starts[lower(starts, t)] === t) add(cl, t, W.weapon[i]);
        if (DROPPING.has(W.state[i]) && !(same && DROPPING.has(W.state[i - 1]))) {
          let j = i;
          while (j + 1 < W.t.length && W.client[j + 1] === cl && DROPPING.has(W.state[j]) && W.t[j + 1] - t < 3000) j++;
          lastDrop = t;
          add(cl, t, W.weapon[j]);
        } else if (same && W.weapon[i] !== W.weapon[i - 1] && t - lastDrop > 1500) add(cl, t, W.weapon[i]);
      }
    }
  }

  /** CG_PulseLowHealthOverlay over the player states (prepare): per client the pulses, as the client's frames would start them */
  simulateLowHealth(H) {
    const L = OVERLAYS.lowHealth;
    let st = null, cl = -1, lastT = -Infinity, out = null;
    const fresh = () => ({ old: 1, lastHit: -Infinity, index: 0, time: 0, duration: 0, from: 0, to: 0, phase: 0, hurt: false });
    const step = (T, r) => {
      if (st.old > r && r < L.pulseStart) { st.lastHit = T; st.index = 0; }
      st.old = r;
      if (st.time + st.duration <= T && (r < L.pulseStart || st.hurt)) {
        st.hurt = true; st.time = T; st.from = st.to;
        if (st.index >= 4) { st.hurt = false; st.to = L.endAlpha; st.duration = L.end; st.phase = 0; } else if (st.phase === 0) {
          st.to = clamp01(L.mags[st.index]); st.duration = L.one; st.phase = 1;
        } else if (st.phase === 1) {
          st.to = clamp01(L.twoMul * L.mags[st.index]); st.duration = L.two; st.phase = 2;
        } else {
          st.to = clamp01(L.threeMul * L.mags[st.index]); st.duration = L.three; st.phase = 0;
          if (T >= L.regenPause + st.lastHit - 3 * (L.three + L.two + L.one)) st.index++;
        }
        out.push({ t: T, duration: st.duration, from: st.from, to: st.to });
      }
    };
    for (let i = 0; i < H.t.length; i++) {
      const T = H.t[i], c = H.client[i];
      if (c !== cl || T - lastT > 1000) {
        cl = c; st = fresh();
        if (!this.pulses.has(c)) this.pulses.set(c, []);
        out = this.pulses.get(c);
        out.push({ t: T, duration: 0, from: 0, to: 0 });            // (a new start: nothing shown until it pulses)
      }
      const r = H.maxHealth[i] > 0 && H.health[i] > 0 ? Math.min(1, H.health[i] / H.maxHealth[i]) : 0;
      // (the frames between the rows: the pulses' ends up to the next row, at the health of this one)
      const next = i + 1 < H.t.length && H.client[i + 1] === c ? H.t[i + 1] : T + 100;
      if (r > 0) { step(T, r); for (let k = 0; k < 32 && st.time + st.duration < next && (r < L.pulseStart || st.hurt); k++) step(st.time + st.duration, r); }
      lastT = T;
    }
  }
  /** the low health overlay's alpha of client cl at t (CG_FadeLowHealthOverlay) */
  lowHealthAlpha(cl, t, row) {
    const a = this.pulses.get(cl), H = this.M.d.psHud;
    if (!a || !(H.health[row] > 0)) return 0;
    const i = lower(a.map(x => x.t), t);
    if (i < 0) return 0;
    const p = a[i], e = t - p.t;
    return clamp01(p.duration <= 0 || e >= p.duration ? p.to : p.from + (p.to - p.from) * (e / p.duration));
  }

  /** the numbers of weapon n (a Promod server's: Promod's file over the stock one) or null */
  params(n) {
    const T = this.table, w = T && T.weapons[n];
    if (!w) return null;
    const pm = this.promod && T.promod && T.promod.weapons[n];
    if (!pm) return w.params;
    const P = Object.assign({}, w.params);
    for (const [k, v] of Object.entries(pm.params || {})) { if (v == null) delete P[k]; else P[k] = v; }
    return P;
  }

  /** the recorder's ammo (ammo.js), built once the weapon table is there */
  ammo() {
    if (!this.table) return null;
    if (!this.book || this.book.table !== this.table) this.book = new AmmoBook(this.M.d, this.table, this.promod);
    return this.book;
  }

  /** the recorder's HUD row at t (psHud) or -1 */
  hudRow(cl, t) {
    const H = this.M.d.psHud;
    if (!H || !H.t.length) return -1;
    const i = lower(H.t, t);
    return i >= 0 && H.client[i] === cl && t - H.t[i] < 1000 ? i : -1;
  }

  /** a menu's text (UI_DrawText): at a virtual x / y (the baseline) by the alignments, on whole device pixels -> its width (device) */
  text(S, str, x, y, ha, va, scale, color, alpha, style = 3, kind = 0, teams = NO_TEAMS) {
    const P = S.P;
    return this.txt.draw(S.g, str, Math.round(P.x(x, ha)), Math.round(P.y(y, va)), scale, P.sy, color, alpha, style, kind, scale * P.sy, teams, { xs: P.sx / P.sy });
  }
  /** UI_TextWidth: a text's width in virtual units (whole) in the font the size picks */
  textWidth(S, str, scale, kind = 0) { return Math.trunc(this.txt.width(str, scale, 1, kind, scale * S.P.sy)); }
  /** UI_DrawHandlePic: an image over a virtual rect */
  pic(S, img, x, y, w, h, ha, va, alpha) {
    if (!img || alpha <= 0) return;
    const P = S.P, g = S.g;
    g.save(); g.globalAlpha = clamp01(alpha);
    g.drawImage(img, P.x(x, ha), P.y(y, va), P.w(w, ha), P.h(h, va));
    g.restore();
  }

  /** draw the HUD of client cl at t into the 2D context g, placed by P (scrPlace.js: the whole view, the viewer's controls as the safe
   *  area); view: {yaw, pitch, flashed, scoped} (null: the player is dead); feed(): the kill feed (the game message window), drawn
   *  in its place among the menus; glowG: the context of the glow layer (hudtext.js draw: the live view's), null: the glow into g */
  draw(g, P, t, cl, view, feed = null, glowG = null) {
    if (!this.enabled || cl == null) { if (feed) feed(); return; }
    if (this.debug) this.drawn = [];
    const H = this.M.d.psHud, row = this.hudRow(cl, t), E = H && H.elems;
    const S = { g, P, t, cl, row, view, glowG, now: t + (E ? E.t0 : 0), alive: !!view, flashed: !!(view && view.flashed),
      spectating: row >= 0 && this.pov != null && H.client[row] !== this.pov };
    g.save();
    if (row >= 0) this.drawWhiteout(S);                                 // (the flashbang: in the 3D picture, under the HUD)
    if (S.alive && this.txt) this.drawNames(S);                         // CG_UpdatePlayerNames (pm_type < PM_DEAD)
    if (row >= 0 && this.txt && this.chatShown) this.drawChat(S);      // (chatShown: view3d.js drawHud - a video export with the chat on)
    if (row >= 0) { this.drawHitMarker(S); this.drawElems(S, 0); }
    // Menu_PaintAll: hud.menu's menus in their order
    if (row >= 0) { this.drawLowHealth(S); if (S.alive && !S.flashed && !S.spectating) this.drawHealthBar(S); }
    if (row >= 0 && S.alive && !S.spectating && this.txt) { this.drawMantle(S); this.drawCursorHint(S); this.drawInvalidCmd(S); }
    if (S.alive) this.drawCompass(S);
    if (row >= 0 && this.txt) this.drawReadyUp(S);
    if (this.txt) this.drawScorebars(S);
    if (S.alive && !S.flashed && !S.spectating) this.drawWeaponInfo(S);
    if (row >= 0 && this.txt) this.drawAlive(S);
    if (this.txt) this.drawCenterObituary(S);
    if (feed) feed();
    if (this.txt) this.drawBold(S);
    if (row >= 0) this.drawElems(S, 1);
    // (after the scoreboard: the hit's red flash, the damage arcs, the grenade warning)
    if (row >= 0) { this.drawFlashDamage(S); if (!S.flashed) this.drawDamageArcs(S); if (S.alive && !S.spectating) this.drawGrenades(S); }
    if (S.spectating && this.txt) this.drawFollowing(S);
    g.restore();
  }

  /** "fullscreenmap" (hud.menu 295): Promod's ready-up panel - while the server's self_ready (setClientDvar) is set: the players it
   *  waits on, the recorder's status, his kills in the ready-up (hudConfig.js READY_UP) */
  drawReadyUp(S) {
    const dv = this.M.d.psHud.dvars;
    if (!dv) return;
    const ready = valueAt(dv.self_ready, S.t);
    if (ready == null || ready === '' || (parseInt(valueAt(dv.match_cancelled, S.t), 10) || 0) === 1) return;
    const kills = valueAt(dv.self_kills, S.t), team = (this.M.player(this.pov) || {}).team;
    const v = { self_ready: parseInt(ready, 10) || 0, waiting_on: parseInt(valueAt(dv.waiting_on, S.t), 10) || 0, self_kills: parseInt(kills, 10) || 0,
      self_kills_str: kills == null ? '' : kills, inTeam: team === 'A' || team === 'B' };
    for (const [y, text, color, when] of READY_UP.items) {
      if (!when(v)) continue;
      const str = text[0] === '$' ? String(v[text.slice(1)]) : text;
      this.text(S, str, READY_UP.x + (READY_UP.w - this.textWidth(S, str, READY_UP.scale)) / 2, y, 3, 1, READY_UP.scale, color, 1);
    }
  }

  /** the chat's lines (CG_AddToTeamChat): each message localized, without the escape character 25, cut at 53 characters at the last
   *  space - a cut line goes on in the last colour -> [{t, text}] in order */
  chatLines() {
    if (this._chat) return this._chat;
    const T = this.txt, out = [];
    for (const [t, raw] of this.M.d.psHud.chat || []) {
      const str = T.translate(raw).replace(/\x19/g, '');
      let line = '', len = 0, lastColor = '7', lastSpace = -1, i = 0;
      while (i < str.length) {
        if (len > CHAT.lineChars) {
          let rest = '';
          if (lastSpace >= 0) { rest = line.slice(lastSpace + 1); line = line.slice(0, lastSpace); }
          out.push({ t, text: line });
          line = '^' + lastColor + rest; len = rest.replace(/\^[0-9]/g, '').length; lastSpace = -1;
          continue;
        }
        if (str[i] === '^' && i + 1 < str.length && str[i + 1] !== '^' && /[0-9]/.test(str[i + 1])) { lastColor = str[i + 1]; line += str.slice(i, i + 2); i += 2; continue; }
        if (str[i] === ' ') lastSpace = line.length;
        line += str[i++]; len++;
      }
      out.push({ t, text: line });
    }
    return (this._chat = out);
  }
  /** CG_DrawChatMessages: the last cg_chatHeight lines over cg_hudChatPosition, the newest lowest, each on its colour bar */
  drawChat(S) {
    const lines = this.chatLines();
    if (!lines.length) return;
    const P = S.P, g = S.g, fontHeight = P.H <= 768 ? 16 : 10, fontWidth = P.W <= 768 ? 12 : 8, scale = fontHeight / 48;
    // (^8 / ^9: the recorder's team's colour and the other's - CL_LookupColor, as the kill feed)
    const teams = this.feed.teamColors((this.M.player(this.pov) || {}).team, S.t);
    let n = lower(lines.map(l => l.t), S.t) + 1;
    if (n <= 0) return;
    const first = Math.max(0, n - CHAT.height);
    for (let i = n - 1; i >= first; i--) {
      const L = lines[i], left = CHAT.time - (S.t - L.t);
      if (left <= 0) break;
      const a = left <= CHAT.fade ? left / CHAT.fade : 1;
      const y = CHAT.y - (n - i) * fontHeight;
      // the bar: the line's first colour (a ^ code at its start), x 0.25, 0.6 alpha - on hudcolorbar's own alpha
      const m = /^\^([0-9])/.exec(L.text), base = m ? this.codeColor(m[1], teams) : [1, 1, 1];
      const w = this.textWidth(S, L.text, scale) + fontWidth * 3;
      const bx = P.x(0, 1), by = P.y(y, 1);
      g.save(); g.globalAlpha = clamp01(a * 0.6);
      g.drawImage(this.tintedBar(base.map(c => c * 0.25)), bx, by, P.w(w, 1), P.h(fontHeight, 1));
      g.restore();
      this.text(S, L.text, CHAT.x, y + fontHeight - 1, 1, 1, scale, WHITE, a, 3, 0, teams);
    }
  }
  /** a colour code's colour (CL_LookupColor: g_color_table; ^8 / ^9 the team colours) */
  codeColor(c, teams = NO_TEAMS) {
    const T = [[0, 0, 0], [1, 0.36, 0.36], [0, 1, 0], [1, 1, 0], [0, 0, 1], [0, 1, 1], [1, 0.36, 1], [1, 1, 1]];
    const n = Number(c);
    return n >= 8 ? teams[n - 8] || [1, 1, 1] : T[n] || [1, 1, 1];
  }
  /** hudcolorbar (32 x 8: white at 0.6 alpha, fading out over its last 5 columns) - drawn once */
  colorBar() {
    if (this._bar) return this._bar;
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(32, 8) : Object.assign(document.createElement('canvas'), { width: 32, height: 8 });
    const g = c.getContext('2d'), alphas = [0.6, 0.4, 0.333, 0.267, 0.133, 0.067];
    for (let x = 0; x < 32; x++) { g.fillStyle = 'rgba(255,255,255,' + (x < 27 ? 0.6 : alphas[x - 26]) + ')'; g.fillRect(x, 0, 1, 8); }
    c.hudStatic = true;
    return (this._bar = c);
  }
  /** the bar in a colour (a finished copy per colour) */
  tintedBar(color) {
    const key = color.map(v => v.toFixed(3)).join(','), m = this._bars || (this._bars = new Map());
    let c = m.get(key);
    if (!c) {
      const src = this.colorBar();
      c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(32, 8) : Object.assign(document.createElement('canvas'), { width: 32, height: 8 });
      const g = c.getContext('2d');
      g.drawImage(src, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = 'rgb(' + color.map(v => Math.round(clamp01(v) * 255)).join(',') + ')';
      g.fillRect(0, 0, 32, 8);
      c.hudStatic = true;
      m.set(key, c);
    }
    return c;
  }

  /** CG_DrawFollow: "Following" (CGAME_FOLLOWING) and the watched player's name, centred at the top */
  drawFollowing(S) {
    const T = this.txt, H = this.M.d.psHud, p = this.M.player(H.client[S.row]);
    if (!p) return;
    const head = T.localize('CGAME_FOLLOWING'), name = p.name || '?', sc = FOLLOW.scale;
    this.text(S, head, -this.textWidth(S, head, sc, 6) * 0.5, FOLLOW.y1, 7, 1, sc, WHITE, 1, 3, 6);
    this.text(S, name, -this.textWidth(S, name, sc, 6) * 0.5, FOLLOW.y2, 7, 1, sc, WHITE, 1, 3, 6);
  }

  /** an image on a quad of device points [p0, p1, p2, p3] - the texture's corners (0,0), (1,0), (1,1), (0,1): RB_DrawQuadPicCmd
   *  (the quads here are parallelograms: an affine map) */
  quad(g, img, p, alpha) {
    if (!img || alpha <= 0) return;
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.transform((p[1][0] - p[0][0]) / w, (p[1][1] - p[0][1]) / w, (p[3][0] - p[0][0]) / h, (p[3][1] - p[0][1]) / h, p[0][0], p[0][1]);
    g.drawImage(img, 0, 0);
    g.restore();
  }
  /** CG_DrawRotatedQuadPic: virtual offsets from the device point (cx, cy), turned by angle degrees in the virtual screen (where
   *  the aspect is square), then to device pixels */
  rotQuad(S, cx, cy, verts, angle) {
    const P = S.P, c = Math.cos(angle * D2R), s = Math.sin(angle * D2R);
    return verts.map(([x, y]) => [cx + P.sx * (c * x - s * y), cy + P.sy * (s * x + c * y)]);
  }

  /** the flashbang's white screen (CG_DrawShellShockSavedScreenBlendFlashed: a "flashed" shock of the player state, white fading
   *  out over its last 3.5 s, BlendSmooth) */
  drawWhiteout(S) {
    const cl = this.M.d.psHud.client[S.row];
    let left = 0;
    for (const h of this.M.d.shocks || []) if (h.client === cl && /flash/i.test(h.name) && S.t >= h.start && S.t < h.start + h.duration) left = Math.max(left, h.start + h.duration - S.t);
    if (!(left > 0)) return;
    const f = Math.min(1, left / OVERLAYS.whiteFadeMs), white = (Math.sin((f - 0.5) * Math.PI) + 1) * 0.5;
    if (white <= 0.002) return;
    const g = S.g;
    g.save(); g.globalAlpha = clamp01(white); g.fillStyle = '#fff'; g.fillRect(0, 0, S.P.W, S.P.H); g.restore();
  }
  /** "low health" (hud.menu: the first menu, 0 0 640 480 fullscreen): overlay_low_health at the pulses' alpha (CG_DrawPlayerLowHealthOverlay) */
  drawLowHealth(S) {
    const a = this.lowHealthAlpha(this.M.d.psHud.client[S.row], S.t, S.row), img = this.img('overlay_low_health');
    if (a > 0.002 && img) this.pic(S, img, 0, 0, 640, 480, 4, 4, a);
  }
  /** the health bar (FPSChallenge Promod 2.94's "low health" menu; CG_DrawPlayerBarHealth / Back, cgame_mp/cg_newDraw_mp.cpp:1344)
   *  while the player's cg_drawHealth (recorded) is on: the back, the health's share of the bar (greener under half, redder over),
   *  the health just lost in red, shrinking 0.0012 a millisecond; shown while hurt and for hud_fade_healthbar (2 s) after, the
   *  last 0.7 s fading. Its alpha is the fade's (the menu's 0.3 replaced) */
  drawHealthBar(S) {
    const H = this.M.d.psHud, dv = H.dvars, on = valueAt(dv && dv.cg_drawhealth, S.t);
    if (!(parseInt(on, 10) > 0)) return;
    const cl = H.client[S.row], ratio = i => (H.maxHealth[i] > 0 ? clamp01(H.health[i] / H.maxHealth[i]) : 0), health = ratio(S.row);
    // (the fade: the last time the player was hurt - CG_CheckHudHealthDisplay keeps it now while under full health)
    let k = S.row;
    while (k > 0 && H.client[k] === cl && ratio(k) >= 1 && S.t - H.t[k] < 2000) k--;
    const hurtAt = ratio(k) < 1 ? (k === S.row ? S.t : H.t[k + 1]) : null;
    if (hurtAt == null) return;
    const since = S.t - hurtAt, fade = since >= 2000 ? 0 : Math.min(1, (2000 - since) / 700);
    if (fade <= 0) return;
    // (the health lost: from the last drop, the bar's old end coming down 0.0012 a millisecond)
    let lost = health, j = S.row;
    while (j > 0 && H.client[j - 1] === cl && S.t - H.t[j] < 1500) {
      if (ratio(j - 1) > ratio(j)) { lost = Math.max(lost, ratio(j - 1) - 0.0012 * (S.t - H.t[j])); }
      j--;
    }
    const B = MENU.healthBar, wide = S.P.W / S.P.H > 4 / 3 + 0.01, back = wide ? B.backWide : B.back, bar = wide ? B.barWide : B.bar;
    const fill = (r, c, a) => { const P = S.P, g = S.g; g.save(); g.globalAlpha = clamp01(a); g.fillStyle = 'rgb(' + c.map(v => Math.round(clamp01(v) * 255)).join(',') + ')'; g.fillRect(P.x(r[0], r[4]), P.y(r[1], r[5]), P.w(r[2], r[4]), P.h(r[3], r[5])); g.restore(); };
    fill(back, B.backColor, fade);
    if (health > 0) {
      const c = B.barColor.slice();
      if (health <= 0.5) c[1] = (health + 0.2) * c[1] + 0.3; else { c[0] *= 2 - 2 * health; c[2] *= 2 - 2 * health; }
      fill([bar[0], bar[1], bar[2] * health, bar[3], bar[4], bar[5]], c, fade);
    }
    if (lost > health) fill([bar[0] + bar[2] * health, bar[1], bar[2] * (lost - health), bar[3], bar[4], bar[5]], [1, 0, 0], fade);
  }

  /** CG_DrawFlashDamage: the last hit's red flash over the whole screen (10 pixels past its edges), 500 ms */
  drawFlashDamage(S) {
    const F = OVERLAYS.flash, cl = this.M.d.psHud.client[S.row], hits = this.damage.get(cl);
    if (!hits) return;
    const i = lower(hits.map(h => h.t), S.t);
    if (i < 0 || S.t - hits[i].t >= F.ms) return;
    const h = hits[i], kick = Math.min(F.kickMax, Math.max(F.kickMin, h.count * F.kickScale));
    let pitch = -kick;
    if (h.yaw != null) {
      // (the hit's direction against the view's forward axis at the hit)
      const o = this.M.sampleAt(cl, h.t), vy = (o ? o.yaw : 0) * D2R, vp = (o ? o.pitch || 0 : 0) * D2R;
      const dy = h.yaw * D2R, dp = h.pitch * D2R;
      const dir = [Math.cos(dp) * Math.cos(dy), Math.cos(dp) * Math.sin(dy), -Math.sin(dp)];
      const fwd = [Math.cos(vp) * Math.cos(vy), Math.cos(vp) * Math.sin(vy), -Math.sin(vp)];
      pitch = kick * (dir[0] * fwd[0] + dir[1] * fwd[1] + dir[2] * fwd[2]);
    }
    const red = Math.min(5, Math.abs((F.ms - (S.t - h.t)) * pitch / F.ms)), a = red / 5 * F.maxAlpha;
    if (a <= 0.002) return;
    const g = S.g;
    g.save(); g.globalAlpha = a; g.fillStyle = 'rgb(' + F.color.map(c => Math.round(c * 255)).join(',') + ')'; g.fillRect(-10, -10, S.P.W + 20, S.P.H + 20); g.restore();
  }
  /** CG_DrawDamageDirectionIndicators: the hits of the last cg_hudDamageIconTime (the newest 8: the slots), hit_direction around
   *  the crosshair turned to where each came from; none in a scope */
  drawDamageArcs(S) {
    const D = OVERLAYS.damageIcon, cl = this.M.d.psHud.client[S.row], hits = this.damage.get(cl), img = this.img('hit_direction');
    if (!hits || !img || (S.view && S.view.scoped)) return;
    const o = this.M.sampleAt(cl, S.t), yaw = o ? o.yaw : 0, P = S.P, cx = P.x(0, 2), cy = P.y(0, 2);
    const hw = D.width / 2, verts = [[hw, D.height + D.offset], [-hw, D.height + D.offset], [-hw, D.offset], [hw, D.offset]];
    let n = 0;
    for (let i = lower(hits.map(h => h.t), S.t); i >= 0 && n < D.slots; i--) {
      const h = hits[i], t = S.t - h.t;
      if (h.yaw == null) continue;
      n++;
      if (!(t > 0 && t < D.time)) { if (t >= D.time) break; continue; }
      const a = Math.min(1, 2 - 2 * t / D.time);
      this.quad(S.g, img, this.rotQuad(S, cx, cy, verts, yaw - (h.yaw + h.jitter)), a);
    }
  }
  /** CG_DrawGrenadeIndicators: the frag grenades lying near the player (CG_AddHudGrenade: at rest, within the range and height),
   *  their icon (the throw back icon while his use hint names a frag grenade) and a pointer towards them, pulsing; none in a scope */
  drawGrenades(S) {
    const G = OVERLAYS.grenade, d = this.M.d, cl = d.psHud.client[S.row], me = this.M.sampleAt(cl, S.t);
    if (!me || (S.view && S.view.scoped)) return;
    const icon = this.img('grenadeicon'), back = this.img('grenadethrowback'), pointer = this.img('grenadepointer');
    const range0 = G.rangeFrag[this.promod ? 'promod' : 'stock'], P = S.P, cx = P.x(0, 2), cy = P.y(0, 2);
    const hint = d.psHud.hint[S.row], hintName = hint >= HINT_WEAPON ? this.M.weaponName(hint - HINT_WEAPON + 1, S.t) : null;
    const throwBack = !!hintName && /^frag_grenade/.test(hintName);
    const pulse = clamp01(Math.sin(G.pulseFreq * S.t * 0.006283185444772243) * (G.pulseMax - G.pulseMin) / 2 + G.pulseMin + (G.pulseMax - G.pulseMin) / 2);
    for (const gr of d.grenades || []) {
      if (gr.kind !== 'frag' || !gr.segments || !gr.segments.length) continue;
      const det = gr.detonation, start = gr.launch != null ? gr.launch : gr.first;
      if (S.t < start || S.t > (det ? det.t : gr.last + 50)) continue;
      let k = gr.segments.length - 1;
      while (k > 0 && gr.segments[k][0] > S.t) k--;
      const sg = gr.segments[k], dt = Math.max(0, (S.t - sg[0]) / 1000), moving = sg[1] === 5;
      const pos = moving ? [sg[2] + sg[5] * dt, sg[3] + sg[6] * dt, sg[4] + sg[7] * dt - 400 * dt * dt] : [sg[2], sg[3], sg[4]];
      // (at rest: the trajectory's base speed, trDelta, at most bg_maxGrenadeIndicatorSpeed)
      if (moving && sg[5] * sg[5] + sg[6] * sg[6] + sg[7] * sg[7] > G.maxSpeed * G.maxSpeed) continue;
      const off = [pos[0] - me.x, pos[1] - me.y, pos[2] - me.z], Pw = this.params(gr.weapon);
      const range = Math.max(range0, (Pw && Pw.explosionRadius) || 0);
      if (off[0] * off[0] + off[1] * off[1] + off[2] * off[2] > range * range) continue;
      const eye = (me.prone ? 11 : me.crouch ? 40 : 60);
      if (off[2] >= 0 ? off[2] > G.maxHeight + eye : off[2] < -G.maxHeight) continue;
      const yaw = (((Math.atan2(off[1], off[0]) / D2R - me.yaw) % 360) + 360) % 360, sn = Math.sin(yaw * D2R), cs = Math.cos(yaw * D2R);
      // CG_DrawGrenadePointer: the pointer's pivot cg_hudGrenadeIconOffset from the centre, turned by -yaw
      const px = cx - P.sx * G.offset * sn, py = cy - P.sy * G.offset * cs, [pvx, pvy] = G.pivot;
      this.quad(S.g, pointer, this.rotQuad(S, px, py, [[-pvx, -pvy], [G.pointerW - pvx, -pvy], [G.pointerW - pvx, G.pointerH - pvy], [-pvx, G.pointerH - pvy]], -yaw), pulse);
      // CG_DrawGrenadeIcon: the icon centred at the same distance, upright
      const ix = cx + P.sx * (-G.iconW / 2 - G.offset * sn), iy = cy + P.sy * (-G.iconH / 2 - G.offset * cs), iw = P.sx * G.iconW, ih = P.sy * G.iconH;
      const img = throwBack ? back || icon : icon;
      if (img) { S.g.save(); S.g.globalAlpha = pulse; S.g.drawImage(img, ix, iy, iw, ih); S.g.restore(); }
    }
  }

  /** the compass (the "compass_old" menu; cg_compass.cpp, cg_compassfriendlies_mp.cpp): the items' rects (hudConfig.js LAYOUTS: the demo's Promod's)
   *  aligned left / top, their width / height times compassSize (CG_CompassCalcDimensions), placed by ScrPlace. The map turned with
   *  the view (compassRotation), compassMaxRange world units across its height; the friendlies (compassping_friendly_mp, their
   *  firing ping over it), the enemies' firing pings at the place they fired from, the objectives, the player in the centre. The
   *  menu hides it while flashbanged or scoped */
  drawCompass(S) {
    const M = this.M, D = DVARS, { g, P, t, cl, view } = S, me = M.sampleAt(cl, t);
    if (!me || view.flashed || view.scoped) return;
    const sx = P.sx, sy = P.sy, R = this.layout.compass;
    // (device rect of an item: CG_CompassCalcDimensions, then ScrPlace_ApplyRect)
    const rect = r => Object.assign(P.rect([r[0], r[1], r[2] * D.compassSize, r[3] * D.compassSize, r[4], r[5]]), { vh: r[3] * D.compassSize });
    const back = rect(R.back), border = rect(R.tickerBorder), tape = rect(R.ticker), mr = rect(R.map);
    const bg = this.img('minimap_background');
    if (bg) g.drawImage(bg, back.x, back.y, back.w, back.h);
    const tb = this.img('minimap_tickertape_background');
    if (tb) g.drawImage(tb, border.x, border.y, border.w, border.h);
    this.drawTickertape(g, tape, view.yaw);
    // CG_WorldPosToCompass: pixPerInch = the map rect's height / compassMaxRange, the view's yaw vector up
    const cx = mr.x + mr.w / 2, cy = mr.y + mr.h / 2, ppi = mr.vh / D.compassMaxRange, kx = ppi * sx, ky = ppi * sy;
    const fs = Math.sin(view.yaw * D2R), fc = Math.cos(view.yaw * D2R);
    const half = [mr.w / 2, mr.h / 2];
    /** world (x, y) -> [device x, y, clipped] (clipped to the map rect's edge: CG_WorldPosToCompass outClipped) */
    const toCompass = (x, y) => {
      const dx = x - me.x, dy = y - me.y;
      let ox = kx * (fs * dx - fc * dy), oy = ky * (-fs * dy - fc * dx), clipped = false;
      if (ox > half[0] || ox < -half[0]) { const k = half[0] / Math.abs(ox); ox *= k; oy *= k; clipped = true; }
      if (oy > half[1] || oy < -half[1]) { const k = half[1] / Math.abs(oy); ox *= k; oy *= k; clipped = true; }
      return [cx + ox, cy + oy, clipped];
    };
    const map = this.img('map'), wr = M.rect;
    if (map && wr) {
      // CG_CompassDrawPlayerMap: the compass map image under the rect, turned with the view (the image's own alpha)
      const ax = (wr.maxX - wr.minX) / map.naturalWidth, ay = (wr.maxY - wr.minY) / map.naturalHeight;
      const ox = wr.minX - me.x, oy = wr.maxY - me.y;
      g.save();
      g.beginPath(); g.rect(mr.x, mr.y, mr.w, mr.h); g.clip();
      g.transform(kx * fs * ax, -ky * fc * ax, kx * fc * ay, ky * fs * ay, cx + kx * (fs * ox - fc * oy), cy - ky * (fc * ox + fs * oy));
      g.drawImage(map, 0, 0);
      g.restore();
    }
    // CG_CompassDrawPlayerPointers_MP: the objectives (icons clipped to the edge)
    this.drawObjectives(g, t, cl, sx, sy, toCompass);
    // CG_CompassDrawFriendlies: the teammates seen in the last 1500 ms, turned by the view's yaw minus theirs; a firing ping over
    // the arrow, fading out over compassSoundPingFadeTime (the arrow is left out while the ping is at full alpha)
    const fw = D.compassFriendlyWidth * D.compassSize * sx, fh = D.compassFriendlyHeight * D.compassSize * sy;
    const team = (M.player(cl) || {}).team, fade = D.compassSoundPingFadeTime * 1000;
    const arrow = this.img('compassping_green_hollow_mp') || this.img('compassping_green_mp'), firing = this.img('compassping_green_mp');
    const enemyPing = this.img('compassping_enemyfiring');
    for (const p of M.d.players) {
      if (p.client === cl || (p.team !== 'A' && p.team !== 'B')) continue;
      if (p.team === team) {
        const o = M.sampleAt(p.client, t);
        if (!o || o.age > 1500) continue;
        const [px, py, clipped] = toCompass(o.x, o.y);
        if (clipped && !D.compassClampIcons) continue;
        const shot = this.lastPing(p.client, t, fade);
        const ping = shot ? Math.min(1, 1 - (t - shot.t - PING_HOLD_MS) / fade) : 0;
        g.save(); g.translate(px, py); g.rotate((view.yaw - o.yaw) * D2R);
        if (arrow && !(shot && ping >= 1)) g.drawImage(arrow, -fw / 2, -fh / 2, fw, fh);
        if (firing && shot) { g.globalAlpha = Math.max(0, ping); g.drawImage(firing, -fw / 2, -fh / 2, fw, fh); }
        g.restore();
      } else {
        // CG_CompassDrawEnemies (g_compassShowEnemies 0): only a firing ping, at the place of the shot, friendly-sized
        const shot = this.lastPing(p.client, t, fade);
        if (!shot || !enemyPing) continue;
        const [px, py, clipped] = toCompass(shot.x, shot.y);
        if (clipped && !D.compassClampIcons) continue;
        g.globalAlpha = Math.max(0, Math.min(1, 1 - (t - shot.t - PING_HOLD_MS) / fade));
        g.drawImage(enemyPing, px - fw / 2, py - fh / 2, fw, fh);
        g.globalAlpha = 1;
      }
    }
    // CG_CompassDrawPlayer: the player in the centre (compassRotation: not turned)
    const pl = this.img('compassping_player'), pw = D.compassPlayerWidth * D.compassSize * sx, ph = D.compassPlayerHeight * D.compassSize * sy;
    if (pl) g.drawImage(pl, cx - pw / 2, cy - ph / 2, pw, ph);
  }

  /** CG_CompassDrawTickertape (CG_PLAYER_COMPASS_TICKERTAPE_NO_OBJ): the tape image of minimap_tickertape_mp over the rect, its
   *  texture from tapeCenter -/+ compassTickertapeStretch / 2 (tapeCenter = -(view yaw - north yaw) / 360; the image repeats) */
  drawTickertape(g, r, yaw) {
    const img = this.img('minimap_tickertape_256x16');
    if (!img) return;
    const D = DVARS, north = (this.M.d.meta && this.M.d.meta.northYaw) || 0;
    const center = -(yaw - north) / 360, left = center - D.compassTickertapeStretch / 2;
    const iw = img.naturalWidth, ih = img.naturalHeight, span = D.compassTickertapeStretch * iw;     // image pixels shown
    let u = (((left % 1) + 1) % 1) * iw, x = r.x, rest = span;
    // (the shown span in pieces at the image's wrap)
    while (rest > 0.01) {
      const n = Math.min(rest, iw - u), dw = n / span * r.w;
      g.drawImage(img, u, 0, n, ih, x, r.y, dw, r.h);
      x += dw; rest -= n; u = 0;
    }
  }

  /** the last firing ping of client cl before t within ms: an unsilenced shot of a weapon that is no grenade (CG_FireWeapon:
   *  CG_CompassAddWeaponPingInfo) -> {t, x, y} (where he fired) or null */
  lastPing(cl, t, ms) {
    const a = this.shots.get(cl);
    if (!a) return null;
    for (let i = lower(a, t); i >= 0 && t - a[i] <= ms + PING_HOLD_MS; i--) {
      const o = this.M.sampleAt(cl, a[i]);
      if (!o) continue;
      const name = o.weapon ? this.M.weaponName(o.weapon, a[i]) : null, n = String(name || '').toLowerCase();
      if (n.includes('silencer') || /grenade|^c4|claymore/.test(n)) continue;
      return { t: a[i], x: o.x, y: o.y };
    }
    return null;
  }

  /** the hit marker (the scripts' HUD element, _damagefeedback.gsc: damage_feedback 24 x 48 at -12 / -12 from the screen's centre,
   *  alpha 1 faded out over 1 s on every hit - CG_Draw2dHudElems): its state at t from the server's fade (colours RGBA, alpha in the
   *  high byte), size change and placement (alignScreen: horizontal << 3 | vertical; alignOrg: horizontal << 2 | vertical), placed
   *  by ScrPlace as any element */
  drawHitMarker(S) {
    const { g, P, t, cl } = S, bySlot = this.marks && this.marks.get(cl), img = this.img('damage_feedback');
    if (!bySlot || !img) return;
    for (const a of bySlot.values()) {
      const i = lower(a.t, t);
      if (i < 0 || a.m[i].gone) continue;
      const m = a.m[i];
      let alpha = (m.color >>> 24) / 255;
      if (m.fadeTime > 0 && t - m.fadeStart < m.fadeTime) {
        const f = Math.max(0, Math.min(1, (t - m.fadeStart) / m.fadeTime));
        alpha = (m.fromColor >>> 24) / 255 + (alpha - (m.fromColor >>> 24) / 255) * f;
      }
      if (alpha <= 0.004) continue;
      let ew = m.w, eh = m.h;
      if (m.scaleTime > 0 && t - m.scaleStart < m.scaleTime) {
        const f = Math.max(0, Math.min(1, (t - m.scaleStart) / m.scaleTime));
        ew = m.fromW + (ew - m.fromW) * f; eh = m.fromH + (eh - m.fromH) * f;
      }
      const hs = (m.alignScreen >> 3) & 7, vs = m.alignScreen & 7, ho = (m.alignOrg >> 2) & 3, vo = m.alignOrg & 3;
      const dw = hs === 4 ? ew * P.fx : ew * P.sx, dh = vs === 4 ? eh * P.fy : eh * P.sy;      // HudElemMaterialSpecifiedWidth / Height
      const x = Math.round(P.x(m.x, hs) - (ho === 1 ? dw / 2 : ho === 2 ? dw : 0)), y = Math.round(P.y(m.y, vs) - (vo === 1 ? dh / 2 : vo === 2 ? dh : 0));
      const c = m.fromColor && m.fadeTime > 0 && t - m.fadeStart < m.fadeTime ? m.fromColor : m.color;
      g.save();
      g.globalAlpha = Math.min(1, alpha);
      if ((c & 0xffffff) !== 0xffffff && this.txt) {
        // (a tinted marker - Promod's colours: the image multiplied by the colour, a finished copy per colour: hudtext.js)
        const k = this.txt.tinted('damage_feedback', [(c & 255) / 255, ((c >> 8) & 255) / 255, ((c >> 16) & 255) / 255]);
        g.drawImage(k || img, x, y, dw, dh);
      } else g.drawImage(img, x, y, dw, dh);
      g.restore();
    }
  }

  /** the weapon selected at t by client cl (cg weaponSelect, from his last selection) and when -> {t, weapon} or null */
  selected(cl, t) {
    const a = this.selects.get(cl);
    if (!a) return null;
    const i = lower(a.map(x => x[0]), t);
    return i >= 0 ? { t: a[i][0], weapon: a[i][1] } : null;
  }
  /** the start of client cl's life at t (CG_Respawn) or null */
  lifeStart(cl, t) {
    const a = this.lives.get(cl);
    if (!a) return null;
    const i = lower(a, t);
    return i >= 0 ? a[i] : null;
  }
  /** the weapon's name as the HUD writes it (weaponInfo translatedDisplayName: the weapon file's displayName, localized) */
  weaponLabel(name) {
    const P = this.params(name), key = P && P.displayName ? String(P.displayName).toUpperCase() : null;
    const s = key && this.txt ? this.txt.localize(key) : '';
    return s && s !== key ? s : C4.weapons.label(name);
  }

  /** "weaponinfo" (hud.menu 857): CG_DrawPlayerAmmoValue - the clip "%2i" at the rect's left, the reserve "%3i" right-aligned at its
   *  right edge, "|" between (the low reserve in the low colour; a low clip flashes: the low colour over it, its alpha 1 -> 0 every
   *  800 ms); the grenades (CG_DrawOffHandIcon / Ammo: the frag class and the special one of the player state's offhandSecondary -
   *  their HUD icons and counts, an empty one's count in the low colour); CG_DrawPlayerWeaponName - the selected weapon's name for
   *  1.8 s after a selection, its last 0.7 s fading. The ammo of the player state's slots (ammo.js AmmoBook); nothing without */
  drawWeaponInfo(S) {
    const { t, cl, row } = S, book = this.ammo(), a = book && book.at(cl, t), W = MENU.weapon, C = COLORS;
    if (!a) return;
    // (a check's record of the drawn numbers - hud.debug, off by default)
    if (this.debug) (this.drawn || (this.drawn = [])).push({ ammo: { t, cl, weapon: a.weapon, clip: a.clip, reserve: a.reserve, missing: a.missing, lowClip: a.lowClip,
      lowAmmo: a.lowAmmo, offhand: a.offhand.map(o => o.cls + ':' + o.n).join(' ') } });
    if (!this.txt) return;
    const scale = MENU.ammoScale;
    // (a number the demo does not have - an ammo slot above the 64 the snapshots send, a weapon of unknown slots: "-", not a 0)
    const miss = a.missing || {};
    if (a.weapon && !(a.P && a.P.offhandClass) && (a.clip != null || a.reserve != null || miss.clip || miss.reserve)) {
      const [rx, ry, rw, , ha, va] = W.ammo;
      const clip = a.clip != null ? pad(Math.min(999, a.clip), 2) : miss.clip ? pad('-', 2) : null;
      const res = a.reserve != null ? pad(Math.min(999, a.reserve), 3) : miss.reserve ? pad('-', 3) : null;
      const ammoColor = a.lowAmmo ? C.low : WHITE;
      const flash = a.lowClip ? 1 - (t % CLIP_FLASH_MS) / CLIP_FLASH_MS : 0;
      if (clip != null && res != null) {
        this.text(S, clip, rx, ry, ha, va, scale, WHITE, MENU.ammoAlpha);
        if (flash > 0) this.text(S, clip, rx, ry, ha, va, scale, C.low, Math.min(flash, MENU.ammoAlpha));
        this.text(S, res, rx + rw - this.textWidth(S, res, scale), ry, ha, va, scale, ammoColor, MENU.ammoAlpha);
        this.text(S, '|', (rw - this.textWidth(S, '|', scale)) * 0.5 + rx - 5, ry, ha, va, scale, ammoColor, MENU.ammoAlpha);
      } else if (clip != null) {
        const x = (rw - this.textWidth(S, clip, scale)) * 0.5 + rx;
        this.text(S, clip, x, ry, ha, va, scale, WHITE, MENU.ammoAlpha);
        if (flash > 0) this.text(S, clip, x, ry, ha, va, scale, C.low, Math.min(flash, MENU.ammoAlpha));
      } else this.text(S, res, (rw - this.textWidth(S, res, scale)) * 0.5 + rx, ry, ha, va, scale, ammoColor, MENU.ammoAlpha);
    }
    // the grenades: per slot the class (the second: flash or smoke by the player state), shown while the player has one of the class
    // - one now, or one at the start of his life (GetBestOffhand: the first with ammo, else the first he carries)
    const H = this.M.d.psHud, second = row >= 0 && H.offhandSecondary[row] ? 'Flash Grenade' : 'Smoke Grenade';
    const start = this.lifeStart(cl, t), atStart = start != null ? book.at(cl, start + 1000) : null;
    const has = cls => { const o = a.offhand.find(x => x.cls === cls); if (o && o.n) return o; const s = atStart && atStart.offhand.find(x => x.cls === cls && x.n); return s ? Object.assign({}, s, { n: 0 }) : null; };
    for (const [cls, icon, count] of [['Frag Grenade', W.fragIcon, W.fragCount], [second, W.smokeIcon, W.smokeCount]]) {
      const o = has(cls);
      if (!o) continue;
      const P = this.params(o.weapon), img = (P && P.hudIcon && this.img(P.hudIcon)) || this.img(FALLBACK_ICON[o.weapon]);
      this.pic(S, img, icon[0], icon[1], icon[2], icon[3], icon[4], icon[5], MENU.iconAlpha);
      this.text(S, String(o.n), count[0], count[1], count[4], count[5], scale, o.n ? WHITE : C.low, MENU.countAlpha);
    }
    // the weapon's name
    const sel = this.selected(cl, t);
    if (sel && t - sel.t < NAME_MS) {
      const fade = Math.min(1, (NAME_MS - (t - sel.t)) / NAME_FADE_MS), name = this.M.weaponName(sel.weapon, t);
      if (name) {
        const str = this.weaponLabel(name), [nx, ny, nw, , ha, va] = W.name;
        this.text(S, str, nx + nw - this.textWidth(S, str, scale) - 28, ny, ha, va, scale, WHITE, MENU.nameAlpha * fade);
      }
    }
  }

  /** "scorebars" (hud.menu 437, without the mini-scorebar): Promod's round timer - secondsascountdown(timeleft()) ("%2i:%02i";
   *  timeleft: the game's end time (config string 11) less the snapshot's time, in whole seconds), white from 60 s, orange from 30 s,
   *  then (or with the bomb planted: ui_bomb_timer) red with a tenth; the bomb's icon while it ticks */
  drawScorebars(S) {
    const H = this.M.d.psHud, dv = H && H.dvars, Lt = this.layout;
    if (!H || !H.elems || !Lt.timer) return;
    const end = parseInt(this.csAt(C4.constants.CS.GAMEENDTIME, S.t), 10) || 0, left = Math.trunc((end - S.now) / 1000);
    const bomb = valueAt(dv && dv.ui_bomb_timer, S.t) === '1';
    if (bomb) this.pic(S, this.img('hud_suitcase_bomb'), Lt.bombIcon[0], Lt.bombIcon[1], Lt.bombIcon[2], Lt.bombIcon[3], Lt.bombIcon[4], Lt.bombIcon[5], 0.25);
    if (!end || left < 0) return;
    const band = bomb || left < 30 ? 2 : left < 60 ? 1 : 0, c = COLORS.timer[band];
    let str = pad(Math.trunc(left / 60), 2) + ':' + String(left % 60).padStart(2, '0');
    if (band === 2) str += '.' + (9 - Math.floor(S.t / 100) % 10);      // (the menu's milliseconds(): the client's clock)
    const [x, y, , , ha, va] = Lt.timer;
    this.text(S, str, x, y, ha, va, MENU.timerScale, c.slice(0, 3), c[3], 6);
  }

  /** "amitalking" (hud.menu 969): Promod's alive counts - the dvars self_alive / opposing_alive the server sets on the recorder,
   *  centred on their rects; while the player seen is in a team */
  drawAlive(S) {
    const dv = this.M.d.psHud.dvars, team = (this.M.player(S.cl) || {}).team;
    if (!dv || (team !== 'A' && team !== 'B')) return;
    const scale = MENU.aliveScale;
    for (const [key, r, c] of [['self_alive', MENU.aliveSelf, COLORS.aliveSelf], ['opposing_alive', MENU.aliveEnemy, COLORS.aliveEnemy]]) {
      const v = valueAt(dv[key], S.t);
      if (v == null) continue;
      const str = String(parseInt(v, 10) || 0);
      this.text(S, str, r[0] + (r[2] - this.textWidth(S, str, scale)) / 2, r[1], r[4], r[5], scale, c.slice(0, 3), c[3]);
    }
  }

  /** "centerobituary" (hud.menu 1384): CG_Obituary's line for the player seen - his own kill or death, the last one (a teammate as
   *  such; not a suicide), centred at 0 180, cg_centertime 5 s, its last 0.1 s fading */
  drawCenterObituary(S) {
    const T = this.txt, t = S.t, cl = S.cl;
    for (let i = lower(this.killT, t); i >= 0 && t - this.killT[i] < CENTER_MS; i--) {
      const k = this.M.d.kills[i];
      if (k.attacker === k.victim || k.victim >= 64 || k.attacker >= 64 || (k.attacker !== cl && k.victim !== cl)) continue;
      const mine = k.attacker === cl, other = this.M.player(mine ? k.victim : k.attacker), own = this.M.player(cl);
      const mate = other && own && other.team === own.team;
      const text = T.localize((mine ? 'CGAME_YOUKILLED' : 'CGAME_YOUWEREKILLED') + '\x15' + (mate ? T.localize('CGAME_TEAMMATE') + ' ' : '') + (other ? other.name : ''));
      const r = MENU.centerObituary, left = CENTER_MS - (t - k.t);
      this.text(S, text, r[0] - this.textWidth(S, text, CENTER_SCALE) / 2, r[1], r[4], r[5], CENTER_SCALE, WHITE, Math.min(1, left / 100));
      break;
    }
  }

  /** "boldgamemessages": the server's bold messages, centred (killfeed.js MessageWindow, window 1: 0 -60 centre of the safe area) */
  drawBold(S) {
    const T = this.txt, P = S.P, B = this.bold.W, charHeight = Math.round(B.textScale * 48), scale = charHeight / 48, real = B.textScale * P.sy;
    for (const r of this.bold.rows(S.t, charHeight)) {
      const text = T.localize(r.m.text);
      const w = T.width(text, scale, P.sy, 0, real, P.sx / P.sy);
      T.draw(S.g, text, Math.round(P.x(0, 7) - w / 2), Math.round(P.y(B.y + r.y, 7)), scale, P.sy, WHITE, r.alpha, 3, 0, real, NO_TEAMS, { xs: P.sx / P.sy });
    }
  }

  /** "mantlehint" (hud.menu 80): CG_DrawMantleHint - while the player state can mantle (mantleState flag 8): PLATFORM_MANTLE with
   *  the key of +gostand, then hint_mantle 40 x 40 after it, centred 105 under the screen's centre */
  drawMantle(S) {
    const H = this.M.d.psHud, T = this.txt, r = MENU.mantle, scale = MENU.hintScale;
    if (!(H.mantle[S.row] & 8)) return;
    const str = T.localize('PLATFORM_MANTLE\x15' + T.keyName('+gostand')), len = this.textWidth(S, str, scale), ht = Math.trunc(scale * 48);
    const x = r[0] - (r[2] + len) * 0.5;
    this.text(S, str, x, ht * 0.5 + r[1], r[4], r[5], scale, WHITE, 1);
    this.pic(S, this.img('hint_mantle'), x + len, r[1] - r[3] * 0.5, r[2], r[3], r[4], r[5], 1);
  }

  /** "cursorhints" (hud.menu 102): CG_DrawCursorhint (cg_cursorHints 4: no pulse; cg_weaponHintsCoD1Style 1) - the player state's
   *  hint: a use string (a trigger's config string, the key of +activate) and its icon after it; a weapon on the ground: "Press F to
   *  swap for" + its name, its HUD icon under the line (2:1 / 4:1: twice as wide); a grenade to throw back: the key of +frag and the
   *  icon after the text. Fading out over cg_hintFadeTime once gone. The keys: the game's default binds */
  drawCursorHint(S) {
    const H = this.M.d.psHud, T = this.txt, row = S.row, t = S.t, r = MENU.cursor, scale = MENU.hintScale;
    let k = row;
    while (k > 0 && !H.hint[k] && H.client[k - 1] === H.client[row] && t - H.t[k] < HINT_FADE_MS + 60) k--;
    const hint = H.hint[k];
    if (!hint) return;
    const alpha = k === row ? 1 : Math.max(0, 1 - (t - H.t[k + 1]) / HINT_FADE_MS), hs = H.hintString[k];
    if (alpha <= 0) return;
    const useString = () => (hs >= 0 ? this.csAt(C4.constants.CS.HINT_STRINGS + hs, t) : '');
    let text = '', second = null, icon = null, widthScale = 1, heightScale = 1;
    if (hint >= HINT_WEAPON) {
      const name = this.M.weaponName(hint - HINT_WEAPON + 1, t), P = name ? this.params(name) : null;
      const img = P && P.hudIcon ? this.img(P.hudIcon) : null;
      icon = img;
      if (img) { const ratio = img.naturalWidth / Math.max(1, img.naturalHeight); if (ratio > 1.5) { widthScale = 2; heightScale = ratio > 3 ? 0.5 : 1; } }
      if (P && P.offhandClass === 'Frag Grenade') text = T.localize('PLATFORM_THROWBACKGRENADE\x15' + T.keyName('+frag'));
      else {
        text = T.localize((P && P.inventoryType && P.inventoryType !== 'primary' ? 'PLATFORM_PICKUPNEWWEAPON' : 'PLATFORM_SWAPWEAPONS') + '\x15' + T.keyName('+activate'));
        second = name ? this.weaponLabel(name) : null;
      }
    } else {
      icon = HINT_ICONS[hint] ? this.img(HINT_ICONS[hint]) : null;
      const us = useString();
      if (us) text = T.localize(us + '\x15' + T.keyName('+activate'));
      else if (hint === 3) text = T.localize('PLATFORM_PICKUPHEALTH\x15' + T.keyName('+activate'));
    }
    const len = text ? this.textWidth(S, text, scale) : 0, ht = Math.trunc(scale * 48);
    if (text && second) {
      // (CoD1 style: the text and the weapon's name on one line, the icon under them)
      const len2 = this.textWidth(S, second, scale), x = (len + len2) * -0.5, y = r[1] - r[3] * 0.5 * heightScale;
      this.text(S, text, x, ht * 0.5 + r[1], r[4], r[5], scale, WHITE, alpha);
      this.text(S, ' ' + second, x + len, ht * 0.5 + r[1], r[4], r[5], scale, WHITE, alpha);
      this.pic(S, icon, r[2] * widthScale * -0.5, ht * 1.5 + y, r[2] * widthScale, r[3] * heightScale, r[4], r[5], alpha);
    } else if (text) {
      const x = (r[2] * widthScale + len) * -0.5;
      this.text(S, text, x, ht * 0.5 + r[1], r[4], r[5], scale, WHITE, alpha);
      this.pic(S, icon, x + len, r[1] - r[3] * 0.5 * heightScale, r[2] * widthScale, r[3] * heightScale, r[4], r[5], alpha);
    } else if (icon) this.pic(S, icon, r[0] - r[2] * 0.5, r[1], r[2] * widthScale, r[3] * heightScale, r[4], r[5], alpha);
  }

  /** "invalidcmdhint" (hud.menu 124): CG_DrawInvalidCmdHint - after a player state event that tells the player he cannot (no frag /
   *  special grenade left, no room to stand / crouch), its text 150 above the centre for 1.8 s, blinking in from 0 every 600 ms */
  drawInvalidCmd(S) {
    const list = this.M.d.psHud.cmdHints, cl = this.M.d.psHud.client[S.row];
    if (!list || !list.length) return;
    let i = lower(list.map(x => x[0]), S.t);
    while (i >= 0 && list[i][1] !== cl) i--;
    if (i < 0 || S.t - list[i][0] >= INVALID_MS) return;
    const [t0, , ev, parm] = list[i], key = INVALID_TEXT[ev === 7 || ev === 8 ? parm : ev];
    if (!key) return;
    const T = this.txt, str = T.localize(key), r = MENU.invalidCmd, scale = MENU.hintScale;
    this.text(S, str, r[0] - Math.round(this.textWidth(S, str, scale) * 0.5), r[1], r[4], r[5], scale, WHITE, ((S.t - t0) % INVALID_BLINK_MS) / INVALID_BLINK_MS, 3, 1);
  }

  /** CG_DrawFriendlyNames / CG_DrawOverheadNames (cg_draw_mp.cpp:976 / 1034; hudConfig.js OVERHEAD): the teammates of the player seen
   *  whose head he sees - in front of the eye, within the distance, nothing in the way (CG_CanSeeFriendlyHead) - their names over the
   *  head in g_TeamColor_MyTeam, bigFont at cg_overheadNamesSize x the distance scale in screen pixels, centred on whole pixels; out
   *  of sight a name fades out over cg_friendlyNameFadeOut. Not while flashbanged */
  drawNames(S) {
    const M = this.M, cam = this.camera, O = OVERHEAD, { g, P, t, cl } = S;
    if (!cam || !this.client.cg_drawFriendlyNames) return;
    const me = M.player(cl), T = this.txt;
    if (!me || (me.team !== 'A' && me.team !== 'B')) return;
    const m = cam.matrixWorldInverse.elements, Pm = cam.projectionMatrix.elements, eye = cam.position;
    // (cg_friendlyNameFadeOut: promod_x's option "names never fade" (2147483647) when the demo recorded it, else 1.5 s)
    const fadeOut = parseInt(valueAt(M.d.psHud && M.d.psHud.dvars && M.d.psHud.dvars.cg_friendlynamefadeout, t), 10) || O.fadeOutMs;
    for (const p of M.d.players) {
      if (p.client === cl || p.team !== me.team) continue;
      const st = this.overhead.get(p.client) || { last: -Infinity };
      if (st.at != null && t < st.at) st.last = -Infinity;            // (seeking back: the fade starts over)
      st.at = t;
      this.overhead.set(p.client, st);
      const o = M.sampleAt(p.client, t);
      const head = o && o.age < 1000 && o.health !== 0 ? (this.heads && this.heads(p.client)) || { x: o.x, y: o.y, z: o.z + (o.prone ? 11 : o.crouch ? 40 : 60) + 4 } : null;
      let seen = false;
      if (head && !S.flashed) {
        const d = Math.hypot(head.x - eye.x, head.y - eye.y, head.z - eye.z);
        const depth = -(m[2] * head.x + m[6] * head.y + m[10] * head.z + m[14]);
        seen = depth > 0 && d <= O.maxDist && (!this.sees || this.sees(cl, eye, head, p.client));
      }
      if (seen) st.last = t;
      const alpha = seen ? 1 : 1 - (t - st.last) / fadeOut;
      if (!(alpha > 0.001) || !head) continue;
      const z = head.z + O.headOffset;
      const vx = m[0] * head.x + m[4] * head.y + m[8] * z + m[12], vy = m[1] * head.x + m[5] * head.y + m[9] * z + m[13];
      const depth = -(m[2] * head.x + m[6] * head.y + m[10] * z + m[14]);
      if (depth <= 0) continue;
      const sx = P.W / 2 * (1 + Pm[0] * vx / depth), sy = P.H / 2 * (1 - Pm[5] * vy / depth);
      const dist = Math.hypot(head.x - eye.x, head.y - eye.y, z - eye.z);
      const frac = (dist - O.nearDist) / (O.farDist - O.nearDist);
      const ds = dist < O.nearDist ? 1 : dist > O.farDist ? O.farScale : frac * O.farScale + 1 - frac;
      const size = O.size * ds, name = p.name || '';
      const w = T.width(name, size, 1, 2);
      T.draw(g, name, Math.floor(sx - w * 0.5 + 0.5), Math.floor(sy + 0.5), size, 1, this.colors.myTeam, clamp01(alpha), 3, 2, size);
    }
  }

  /** the fields of element number id */
  elem(id) {
    let e = this.elems.get(id);
    if (!e) {
      const E = this.M.d.psHud.elems, HE = C4.delta.HUD_INDEX, b = id * E.stride;
      e = {};
      for (const k of Object.keys(HE)) e[k] = E.data[b + HE[k]];
      for (const k of ['x', 'y', 'z', 'fontScale', 'value', 'fromX', 'fromY']) e[k] = u2f(e[k]);
      if (this.elems.size > 4000) this.elems.clear();
      this.elems.set(id, e);
    }
    return e;
  }

  /** CG_Draw2dHudElems(foreground): the elements of the row's player state by their sort - flags 1 foreground (drawn after the
   *  menus), 2 hidden while dead, 4 hidden under a menu (none here) */
  drawElems(S, fg) {
    const H = this.M.d.psHud, E = H.elems;
    if (!this.txt || !E || !E.stride) return;
    const st = H.ref[S.row], list = [], dead = !S.alive;
    for (let i = E.start[st]; i < E.start[st + 1]; i++) list.push([this.elem(E.ids[i]), i]);
    list.sort((a, b) => u2f(a[0].sort) - u2f(b[0].sort) || a[1] - b[1]);
    const T = Object.assign({}, S, { elemCl: H.client[S.row] });
    for (const [e] of list) {
      if ((e.flags & 1) !== fg || (dead && (e.flags & 2))) continue;
      if (e.type === 13) this.drawWaypoint(e, T); else this.drawElem(e, T);
    }
  }

  /** BG_LerpHudColors */
  elemColor(e, now) {
    const color = rgba(e['color.rgba']);
    if (!(e.fadeTime > 0 && now - e.fadeStartTime < e.fadeTime)) return color;
    const f = clamp01((now - e.fadeStartTime) / e.fadeTime), from = rgba(e['fromColor.rgba']);
    return color.map((c, i) => from[i] + (c - from[i]) * f);
  }

  /** DrawOffscreenViewableWaypoint (cg_hudelem.cpp 1322): a script's world icon that stays on the screen (the bomb for the
   *  attackers, "defend" over its carrier ...). Sizes in virtual units times ScrPlace's scaleVirtualToReal; WorldPosToScreenPos in
   *  the whole view, waypointTweakY, ClampScreenPosToEdges inside the safe area (realViewableMin / Max - the part of the view the
   *  viewer's controls leave), the off-screen arrow, then GetScaleForDistance. The icon on whole device pixels (sharp at any size and
   *  pixel ratio). The waypoints without an off-screen image are sprites in the world; the scripts' are never visible
   *  (objpoint_default, alpha 0), so they are not drawn */
  drawWaypoint(e, S) {
    const T = this.txt, cam = this.camera, D = DVARS, { g, P, now, t } = S;
    const mat = e.offscreenMaterialIdx ? this.csAt(C4.constants.CS.SERVER_MATERIALS + e.offscreenMaterialIdx, t).toLowerCase() : '';
    if (!mat || !cam || S.flashed) return;
    const color = this.elemColor(e, now);
    if (color[3] <= 0.002) return;
    const sx = P.sx, sy = P.sy, avg = (sx + sy) / 2;
    let iconW = D.waypointIconWidth * sx, iconH = D.waypointIconHeight * sy;
    const pointerW = D.waypointOffscreenPointerWidth * sx, pointerH = D.waypointOffscreenPointerHeight * sy;
    const pointerDist = D.waypointOffscreenPointerDistance * avg;
    const thresholdAlpha = Math.max(0.1, D.waypointOffscreenDistanceThresholdAlpha * avg);
    const padding = pointerH * 0.5 + pointerDist;
    const padL = D.waypointOffscreenPadLeft * sx + padding, padR = D.waypointOffscreenPadRight * sx + padding;
    const padT = D.waypointOffscreenPadTop * sy + padding, padB = D.waypointOffscreenPadBottom * sy + padding;
    let { x, y, z } = e;
    if (e.targetEntNum !== NO_ENTITY) {
      const o = e.targetEntNum === S.elemCl ? null : this.M.sampleAt(e.targetEntNum, t);
      if (!o || o.age > 1000) return;
      x = o.x; y = o.y;
      z = o.z + (o.prone ? D.waypointPlayerOffsetProne : o.crouch ? D.waypointPlayerOffsetCrouch : D.waypointPlayerOffsetStand);
    }
    // WorldPosToScreenPos (in the whole view; x / y from its top left): behind the eye the left / up projections, pushed out
    // past the view's size
    const m = cam.matrixWorldInverse.elements, Pm = cam.projectionMatrix.elements, VW = P.W, VH = P.H;
    const vx = m[0] * x + m[4] * y + m[8] * z + m[12], vy = m[1] * x + m[5] * y + m[9] * z + m[13], depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
    let px, py;
    if (depth >= 0 && depth > 1e-6) { px = VW / 2 * (1 + Pm[0] * vx / depth); py = VH / 2 * (1 - Pm[5] * vy / depth); } else {
      px = vx; py = -vy;
      if (Math.abs(px) >= 1e-6 || Math.abs(py) >= 1e-6) {
        if (Math.abs(px) < 1e-6) px = 0.001;
        if (Math.abs(py) < 1e-6) py = 0.001;
        while (Math.abs(px) < VW) { px *= VW; py *= VW; }
        while (Math.abs(py) < VH) { px *= VH; py *= VH; }
      } else py = VH * 2;
    }
    py += D.waypointTweakY * sy;
    // ClampScreenPosToEdges: about the view's centre, the borders from the safe area (realViewableMin / Max) and the pads
    const halfW = VW / 2, halfH = VH / 2;
    const bl = P.minX + padL - halfW, br = halfW - (VW - P.maxX + padR), bt = P.minY + padT - halfH, bb = halfH - (VH - P.maxY + padB);
    let qx = px - halfW, qy = py - halfH, clamped = false;
    if (qx < bl) { const k = bl / qx; qx *= k; qy *= k; clamped = true; } else if (qx > br) { const k = br / qx; qx *= k; qy *= k; clamped = true; }
    if (qy < bt) { const k = bt / qy; qx *= k; qy *= k; clamped = true; } else if (qy > bb) { const k = bb / qy; qx *= k; qy *= k; clamped = true; }
    if (D.waypointOffscreenRoundedCorners) {
      const radius = avg * D.waypointOffscreenCornerRadius, left = qx < 0, top = qy < 0;
      const fx = left ? bl + radius : br - radius, fy = top ? bt + radius : bb - radius;
      let dx = qx - fx, dy = qy - fy;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      if (((left && dx < 0) || (!left && dx > 0)) && ((top && dy < 0) || (!top && dy > 0)) && radius < Math.hypot(qx - fx, qy - fy)) {
        qx = radius * dx + fx; qy = radius * dy + fy; clamped = true;
      }
    }
    const sxp = qx + halfW, syp = qy + halfH, col = color.slice(0, 3);
    if (clamped) {
      const dist = Math.hypot(px - sxp, py - syp);
      if (dist > 0) {
        const ux = (px - sxp) / dist, uy = (py - syp) / dist;
        const shrink = D.waypointOffscreenScaleLength * avg;
        const k = shrink <= dist ? D.waypointOffscreenScaleSmallest : (dist / shrink) * D.waypointOffscreenScaleSmallest + (1 - dist / shrink);
        iconW *= k; iconH *= k;
        g.save();
        g.translate(sxp + pointerDist * ux, syp + pointerDist * uy);
        g.rotate(Math.atan2(ux, -uy));
        T.pic(g, 'offscreenobjectivepointer', -pointerW / 2, -pointerH / 2, pointerW, pointerH, col, color[3] * Math.min(1, dist / thresholdAlpha));
        g.restore();
      }
    }
    // GetScaleForDistance (from the eye), then the icon centred on its place - on whole device pixels
    const d3 = Math.hypot(x - cam.position.x, y - cam.position.y, z - cam.position.z);
    const r = d3 <= D.waypointDistScaleRangeMin ? 0 : d3 >= D.waypointDistScaleRangeMax ? 1
      : (d3 - D.waypointDistScaleRangeMin) / Math.max(1, D.waypointDistScaleRangeMax - D.waypointDistScaleRangeMin);
    const ds = r * D.waypointDistScaleSmallest + (1 - r);
    iconW *= ds; iconH *= ds;
    const iw = Math.max(1, Math.round(iconW)), ih = Math.max(1, Math.round(iconH));
    g.save();
    g.imageSmoothingQuality = 'high';
    T.pic(g, mat, Math.round(sxp - iw / 2), Math.round(syp - ih / 2), iw, ih, col, color[3]);
    g.restore();
    // (a check's record of the drawn waypoints - hud.debug, off by default)
    if (this.debug) (this.drawn || (this.drawn = [])).push({ mat, clamped, x: Math.round(sxp - iw / 2), y: Math.round(syp - ih / 2), w: iw, h: ih, alpha: color[3], dist: Math.round(d3) });
  }

  /** the side number of client cl at t (team numbers: 1 axis, 2 allies) or 0 */
  teamNum(cl, t) {
    const M = this.M, p = M.player(cl), r = M.roundAtOrBefore(t), attack = M.d.meta && M.d.meta.attackSide;
    const role = p && r && r.sides ? r.sides[p.team] : null;
    if (!role || !attack) return 0;
    return (role === 'attack' ? attack : attack === 'axis' ? 'allies' : 'axis') === 'axis' ? 1 : 2;
  }

  /** CG_CompassDrawPlayerPointers_MP: the objectives of the player state at t (OBJST_ACTIVE / CURRENT; for cl's team), an
   *  objective on a player at that player, compassObjectiveWidth / Height times compassSize, centred on its place clipped to the
   *  map's edge; beyond compassMaxRange its alpha goes down to compassObjectiveMinAlpha at compassObjectiveMaxRange. (The lines
   *  to an OBJST_CURRENT objective are not drawn: the MP scripts' objectives are "active" ones - _gameobjects.gsc) */
  drawObjectives(g, t, cl, sx, sy, toCompass) {
    const H = this.M.d.psHud, T = this.txt, D = DVARS, me = this.M.sampleAt(cl, t);
    if (!T || !me || !H.objs || !H.objs.length) return;
    const i = lower(H.t, t), list = i >= 0 ? H.objs[H.objRef[i]] : null, mine = this.teamNum(cl, t);
    const w = D.compassObjectiveWidth * D.compassSize * sx, h = D.compassObjectiveHeight * D.compassSize * sy;
    for (const [ox, oy, , icon, ent, team] of list || []) {
      if (team && team !== mine) continue;
      let x = ox, y = oy;
      if (ent < 64) { const o = this.M.sampleAt(ent, t); if (o) { x = o.x; y = o.y; } }
      const dist = Math.hypot(x - me.x, y - me.y);
      let alpha = 1;
      if (dist > D.compassMaxRange) {
        const span = D.compassObjectiveMaxRange - D.compassMaxRange;
        alpha = dist >= D.compassObjectiveMaxRange ? D.compassObjectiveMinAlpha : 1 - (1 - D.compassObjectiveMinAlpha) * (span ? (dist - D.compassMaxRange) / span : 0);
      }
      const [px, py] = toCompass(x, y);
      T.pic(g, this.csAt(C4.constants.CS.SERVER_MATERIALS + icon, t).toLowerCase(), px - w / 2, py - h / 2, w, h, WHITE, alpha);
    }
  }

  /** DrawSingleHudElem2d (cg_hudelem.cpp): GetHudElemInfo (the font by its base scale x fontScale - the font chosen by that x sy
   *  twice, an IW3 quirk; fontHeight whole pixels), the label and the text (ConsolidateHudElemText), the size (text: its width and
   *  fontHeight; a material: its virtual size x the alignment's scale - 0: fontHeight), the place
   *  (GetHudElemOrg: ScrPlace by alignScreen, then the element's alignOrg; whole pixels unless it moves), the pulse and the glow */
  drawElem(e, S) {
    const T = this.txt, { g, P, now, t } = S;
    const color = this.elemColor(e, now);
    if (color[3] <= 0.002) return;
    const [base, kind] = ELEM_FONTS[e.font] || ELEM_FONTS[0], scale = base * e.fontScale, real = scale * P.sy * P.sy;
    const fontHeight = Math.trunc(scale * P.sy * 48), xs = P.sx / P.sy;
    let label = e.label ? T.localize(this.csAt(C4.constants.CS.LOCALIZED + e.label, t)) : '', text = '';
    switch (e.type) {
      case 1: text = e.text ? T.localize(this.csAt(C4.constants.CS.LOCALIZED + e.text, t)) : ''; break;
      case 2: text = String(Number(e.value.toPrecision(6))); break;
      case 3: { const p = this.M.player(Math.round(e.value)); text = p ? p.name : ''; break; }
      case 4: text = this.M.d.meta.map || ''; break;
      case 5: text = this.M.d.meta.gametype || ''; break;
      case 7: text = timer(e.time - now + 999, false); break;
      case 8: text = timer(now - e.time, false); break;
      case 9: text = timer(e.time - now + 99, true); break;
      case 10: text = timer(now - e.time, true); break;
      default: break;
    }
    // ConsolidateHudElemText: the text at the label's &&1, else after it
    if (label && text) { text = label.includes('&&1') ? label.replace('&&1', text) : label + text; label = ''; }
    const isText = TEXT_TYPES.has(e.type);
    if (isText) text = label || text;
    if (isText && !text) return;
    const hs = (e.alignScreen >> 3) & 7, vs = e.alignScreen & 7;
    // the size (HudElemWidth / Height; a material's with its scale change)
    const scaled = (to, from) => {
      const v = to;
      return e.scaleTime > 0 && now - e.scaleStartTime < e.scaleTime ? from + (v - from) * clamp01((now - e.scaleStartTime) / e.scaleTime) : v;
    };
    const matW = v => (v ? (hs === 4 ? v * P.fx : v * P.sx) : fontHeight), matH = v => (v ? (vs === 4 ? v * P.fy : v * P.sy) : fontHeight);
    const ew = isText ? T.width(text, scale, P.sy, kind, real, xs) : scaled(matW(e.width), matW(e.fromWidth));
    // (HudElemHeight raises a material's height to fontHeight for the place, and DrawHudElemMaterial takes the difference off again
    // by the element's vertical alignment, OffsetHudElemY: a material sits by its own height)
    const eh = isText ? fontHeight : scaled(matH(e.height), matH(e.fromHeight));
    // the place (GetHudElemOrg: the screen's alignment, then the element's own); moving from its last one
    const org = (x, y, ao, as) => {
      const ax = (ao >> 2) & 3, ay = ao & 3;
      return [P.x(x, (as >> 3) & 7) - ew * (ax === 1 ? 0.5 : ax === 2 ? 1 : 0), P.y(y, as & 7) - eh * (ay === 1 ? 0.5 : ay === 2 ? 1 : 0)];
    };
    let [x, y] = org(e.x, e.y, e.alignOrg, e.alignScreen);
    const moving = e.moveTime > 0 && now - e.moveStartTime < e.moveTime;
    if (moving) {
      const f = clamp01((now - e.moveStartTime) / e.moveTime), p = org(e.fromX, e.fromY, e.fromAlignOrg, e.fromAlignScreen);
      x = p[0] + (x - p[0]) * f; y = p[1] + (y - p[1]) * f;
    } else { x = Math.round(x); y = Math.round(y); }
    const col = color.slice(0, 3);
    if (isText) {
      const glow = e['glowColor.rgba'] >>> 24 ? rgba(e['glowColor.rgba']) : null;      // (glowAlpha: the colour's alpha byte)
      const pulse = e.fxBirthTime ? { now, birth: e.fxBirthTime, letter: e.fxLetterTime, decayStart: e.fxDecayStartTime, decayDuration: e.fxDecayDuration } : null;
      T.draw(g, text, x, y + fontHeight, scale, P.sy, col, color[3], 3, kind, real, NO_TEAMS, { xs, glow, pulse, glowG: S.glowG });
      return;
    }
    if (e.type !== 6 && e.type !== 11 && e.type !== 12) return;
    const mat = e.materialIndex > 0 ? this.csAt(C4.constants.CS.SERVER_MATERIALS + e.materialIndex, t).toLowerCase() : '';
    if (mat && mat !== 'damage_feedback') T.pic(g, mat, x, y, ew, eh, col, color[3]);
  }
}
