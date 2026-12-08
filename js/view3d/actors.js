/* Players in 3D: a capsule in the team colour (standing 72, crouched 50 units high, prone lying
 * along the view direction), an aim line from the eye with the real pitch, a ring for the
 * selected player and HTML name labels projected on top. Driven by Match.sampleAt - the same
 * positions the 2D view draws.
 * Mode "models": the player's real character (body + head from the demo's client state, see
 * characters.js) with a team-coloured ring at the feet, animated with the game's animations
 * (animator.js: idle / walk / run / sprint / crouch / crawl, deaths, bomb plants); without the
 * exported animations the static stance poses of Phase 1. The capsule stays as the pick target and
 * is drawn instead while a model loads, is missing or the player is stale. */
import * as THREE from 'three';
import { Character } from './characters.js';
import { Animator } from './animator.js';
import { upperBound } from '../app/match.js';
import { Controllers } from './controllers.js';
import { setObjectLighting } from './lighting.js';
import { declutter } from './xray.js';
import { hitsAt, hitLabel } from '../app/hitMarks.js';

const C4 = window.C4;
const CFG = C4.mapConfig;
const PF = C4.collect.PF;
const RADIUS = 14;
const PRONE_R = 11;
export const EYE = { stand: 60, crouch: 40, prone: 11 };
const HEIGHT = { stand: 72, crouch: 50 };
const AIM_LEN = 90;

const D2R = Math.PI / 180;
const FOCUS_COLOR = new THREE.Color(0xff8a1f);   // the selected player's X-Ray silhouette (the accent)
/** CoD view angles -> unit forward vector (pitch > 0 looks down) */
export function forward(yaw, pitch, out = new THREE.Vector3()) {
  const cp = Math.cos(pitch * D2R);
  return out.set(cp * Math.cos(yaw * D2R), cp * Math.sin(yaw * D2R), -Math.sin(pitch * D2R));
}
export function stanceOf(s) { return s.prone ? 'prone' : s.crouch ? 'crouch' : 'stand'; }

/** the demo's server ran Promod (its own weapon files: viewmodels.json / weapons.json "promod") */
export function isPromod(M) {
  const m = M && M.d && M.d.meta;
  return !!(m && (/promod/i.test(m.mod || '') || /promod/i.test(m.fsGame || '') || m.promodVersion));
}

/** the weapon file's entry of an internal weapon name in weapons.json (format 2: weapon -> {models (worldModel ..
 *  worldModel16), knife}; table.usePromod: a Promod server's file first) or null */
function weaponEntry(table, name) {
  if (!table || !name || !table.weapons) return null;
  let n = String(name).toLowerCase();
  if (!/_mp$/.test(n)) n += '_mp';
  return (table.usePromod && table.promod && table.promod[n]) || table.weapons[n] || null;
}

/** the world model of an internal weapon name in its model variant (the entity's weaponModel: worldModel[variant],
 *  a camouflage - the plain model where that variant is not exported); null for none / not drawn */
export function weaponModelName(table, name, variant = 0) {
  const w = weaponEntry(table, name);
  if (!w) return null;
  return w.models[variant] || w.models[0] || null;
}

/** the knife a player holds in a knife melee with this weapon (worldKnifeModel) or null */
function knifeModelName(table, name) {
  const w = weaponEntry(table, name);
  return w ? w.knife || null : null;
}

// the torso animations of a knife melee (playeranim.script events knife_melee / knife_melee_charge: the game's
// animation flag 0x100, BG_IsKnifeMeleeAnim): the world knife on tag_inhand while one plays (cg_players_mp.cpp)
const KNIFE_EVENTS = new Set(['knife_melee', 'knife_melee_charge']);
const FADE_OUT_MS = 600, FADE_IN_MS = 250;           // a player model fading out / in (fadeOf)

export class Actors {
  constructor(scene, labelLayer, match, library, onNotice, anims) {
    this.scene = scene;
    this.library = library;
    this.anims = anims || null;                  // AnimationLibrary (Phase 2), loaded on first use
    this.animReady = false;
    this.animator = anims ? new Animator(match, anims) : null;
    this.controllers = anims ? new Controllers(match, anims) : null;   // the game's legs / torso yaw, pitch, lean
    this.corpses = new Map();                    // corpse id -> holder of its character (animator.corpsesAt)
    this.corpsePool = new Map();                 // body|head -> free corpse characters
    this.weaponModels = new Map();               // world model name -> loaded model | null (missing)
    this.weaponTable = null;
    this.runStarts = new Map();                  // client -> per sample the start time of its run (fadeOf)
    this.easeDeaths = true;                      // a corpse takes over the living model's angle controllers and fades them (updateCorpses)
    this.deathControllers = new WeakMap();       // a kill's hand-over (animator.js handoverOf) -> the victim's controllers then
    this.corpseRest = new WeakMap();             // a corpse's character -> the rest pose of its head's own bones (playCorpse)
    this.onNotice = onNotice || (() => {});
    this.mode = 'simple';
    this.failed = new Map();           // model name -> reason
    this.M = match;
    this.layer = labelLayer;
    this.root = new THREE.Group();
    this.root.name = 'players';
    scene.add(this.root);
    this.items = new Map();
    // one capsule per stance (CapsuleGeometry runs along Y, centred on the origin)
    this.geo = {
      stand: new THREE.CapsuleGeometry(RADIUS, HEIGHT.stand - 2 * RADIUS, 4, 12),
      crouch: new THREE.CapsuleGeometry(RADIUS, HEIGHT.crouch - 2 * RADIUS, 4, 12),
      prone: new THREE.CapsuleGeometry(PRONE_R, 66 - 2 * PRONE_R, 4, 12)
    };
    this.ringGeo = new THREE.RingGeometry(RADIUS + 6, RADIUS + 10, 32);
    this.teamRingGeo = new THREE.RingGeometry(13, 17, 28);
  }

  /** the map's light grid (lighting.js): characters are then lit like in the game */
  setLightGrid(grid) { this.lightGrid = grid || null; }
  /** the map's reflection probes (lighting.js ProbeSet): characters reflect the probe the game picks
   *  (the nearest probe of their DPVS cell) */
  setProbes(probes) { this.probes = probes || null; }

  /** light a character like the game: the light grid at its lighting origin - the origin raised by
   *  32 standing, 20 crouched, 12 prone (cg_players_mp.cpp) */
  lightCharacter(ch, x, y, z, stance) {
    if (!this.lightGrid) return;
    const L = ch.enableGridLighting();
    const s = ch._lgSample || (ch._lgSample = {});
    const lz = z + (stance === 'prone' ? 12 : stance === 'crouch' ? 20 : 32);
    if (this.probes) {
      // the probe of the lighting origin, looked up again after 16 units of movement
      const p = ch._lgProbeAt;
      if (!p || Math.abs(p[0] - x) + Math.abs(p[1] - y) + Math.abs(p[2] - lz) > 16) {
        ch._lgProbeAt = [x, y, lz];
        ch._lgProbe = this.probes.nearest(x, y, lz);
      }
      s.probe = ch._lgProbe;
    }
    if (this.lightGrid.sample(x, y, lz, s)) setObjectLighting(L, s);
  }

  /** 'simple' | 'models' */
  setMode(mode) {
    this.mode = mode === 'models' ? 'models' : 'simple';
    for (const it of this.items.values()) if (it.char) it.char.group.visible = false;
    for (const h of this.corpses.values()) if (h.char) h.char.group.visible = false;
    if (this.mode === 'models' && !this.weaponLoading) {
      this.weaponLoading = this.library.weaponTable().then(t => { this.weaponTable = t && Object.assign({}, t, { usePromod: isPromod(this.M) }); if (this.onLoaded) this.onLoaded(); });
    }
    if (this.mode === 'models') this.loadAnimations();
  }

  /** the player animations of the demo (Models; the traced shots' hit boxes in any mode) -> Promise<bool> */
  loadAnimations() {
    if (!this.anims) return Promise.resolve(false);
    if (!this.animLoading) {
      this.anims.onLoaded = () => { if (this.onLoaded) this.onLoaded(); };   // a clip file loaded on demand
      // all clips the demo uses are loaded before the animations start: a clip loaded on demand in
      // the middle of playback would leave its player on the movement-based fallback for the frames
      // in between and the pose would jump back and forth
      this.animLoading = this.anims.load().then(ok => ok ? this.anims.preload(this.animator.usedClips()).then(() => true) : false).then(ok => {
        this.animReady = ok;
        if (!ok) console.warn('player animations not available - static stance poses are used');
        if (this.onLoaded) this.onLoaded();
        return ok;
      });
    }
    return this.animLoading;
  }

  /** body + head model names of client cl at time t (the demo's client state; while a player has
   *  no model - dead, spectating - the nearest known one) */
  modelsAt(cl, t) {
    const list = (this.M.d.playerModels || {})[cl];
    if (!list || !list.length) return null;
    // the body slot can briefly hold something else (view hands, a head, the bomb case): only
    // entries with a body_* model count
    const pick = e => {
      const names = [e.body, ...e.attach].filter(Boolean);
      const body = names.find(n => n.startsWith('body_'));
      return body ? { body, head: names.find(n => n.startsWith('head_')) || null } : null;
    };
    let best = null;
    for (const e of list) { if (e.t > t) break; best = pick(e) || best; }
    if (!best) for (const e of list) { best = pick(e); if (best) break; }
    return best;
  }

  /** the character of a holder (a player item, or a corpse) for the given models; loads them on
   *  first use; null while loading / when missing */
  character(it, models) {
    const key = models.body + '|' + (models.head || '');
    if (it.charKey === key) return it.char;
    if (it.char) { it.char.group.visible = false; }
    const cached = (it.chars || (it.chars = new Map())).get(key);
    if (cached) { it.char = cached; it.charKey = key; return cached; }
    if (it.loading === key) return null;
    const lib = this.library;
    // models already in memory: build the character now - a promise callback would come a frame
    // later and the capsule would show for that frame (e.g. a respawn with another class)
    const b0 = lib.loaded(models.body), h0 = models.head ? lib.loaded(models.head) : null;
    if (b0 && (!models.head || h0)) {
      const ch = new Character(b0, h0);
      ch.group.visible = false;
      this.root.add(ch.group);
      it.chars.set(key, ch);
      it.char = ch; it.charKey = key; it.loading = null;
      return ch;
    }
    it.loading = key;
    Promise.all([lib.load(models.body), models.head ? lib.load(models.head).catch(err => { this.fail(models.head, err); return null; }) : null])
      .then(([body, head]) => {
        const ch = new Character(body, head);
        ch.group.visible = false;
        this.root.add(ch.group);
        it.chars.set(key, ch);
        if (it.loading === key) { it.char = ch; it.charKey = key; it.loading = null; }
        if (this.onLoaded) this.onLoaded();
      })
      .catch(err => { this.fail(models.body, err); it.loading = null; it.charKey = key; it.char = null; });
    return null;
  }

  /** a player model's fade (1 whole .. 0 gone; lighting.js uLgFade): out over the last 600 ms before it is hidden
   *  (CFG.STALE_MS without data: the POV's snapshots no longer hold the player), in over FADE_IN_MS after it is
   *  sent again after a gap (CFG.GAP_MS) or a respawn - a function of the demo time, so seek and speed agree */
  fadeOf(cl, t, s) {
    let f = s.age <= CFG.STALE_MS - FADE_OUT_MS ? 1 : Math.max(0, (CFG.STALE_MS - s.age) / FADE_OUT_MS);
    const P = this.M.d.positions[cl];
    if (!P || !P.t.length) return f;
    let R = this.runStarts.get(cl);
    if (!R) {
      // per sample: the time its run of samples began (a gap, a death or the recording's start breaks it)
      R = new Float64Array(P.t.length);
      for (let i = 0; i < P.t.length; i++) {
        const brk = i === 0 || P.t[i] - P.t[i - 1] > CFG.GAP_MS || (P.flags[i - 1] & PF.DEAD) && !(P.flags[i] & PF.DEAD);
        R[i] = brk ? (i === 0 ? -Infinity : P.t[i]) : R[i - 1];
      }
      this.runStarts.set(cl, R);
    }
    const i = upperBound(P.t, t) - 1;
    if (i >= 0) f = Math.min(f, Math.max(0, Math.min(1, (t - R[i]) / FADE_IN_MS)));
    return f;
  }

  /** the model variant (the entity's weaponModel: a camouflage) of client cl at t */
  variantAt(cl, t) {
    const list = this.M.d.weaponModels && this.M.d.weaponModels[cl];
    if (!list) return 0;
    let v = 0;
    for (const [tt, x] of list) { if (tt > t) break; v = x; }
    return v;
  }

  /** the knife model of client cl at t: during a knife melee torso animation, the weapon's worldKnifeModel */
  knifeAt(cl, t, index) {
    const P = this.M.d.positions[cl], A = this.anims;
    if (!P || !P.torso || !A || !A.meta) return null;
    const i = upperBound(P.t, t) - 1;
    if (i < 0) return null;
    const c = A.info(A.treeName(P.torso[i]) || '');
    if (!c || !c.game || !(c.game.events || []).some(e => KNIFE_EVENTS.has(e))) return null;
    return this.modelAt(knifeModelName(this.weaponTable, this.M.weaponName(index, t)));
  }

  /** the loaded weapon model held with weapon index `index` (in its model variant) at t (null while loading / none) */
  weaponAt(index, t, variant = 0) {
    return this.modelAt(weaponModelName(this.weaponTable, this.M.weaponName(index, t), variant));
  }

  /** a world weapon model by name, loaded on first use (null while loading / missing); with its last LOD distance
   *  (weapons.json lodDist): beyond it the game does not draw a held weapon (characters.js held) */
  modelAt(model) {
    if (!model) return null;
    if (!this.weaponModels.has(model)) {
      this.weaponModels.set(model, undefined);
      const far = this.weaponTable && this.weaponTable.lodDist && this.weaponTable.lodDist[model];
      this.library.load(model).then(m => { if (m && far > 0) m.lodDist = far; this.weaponModels.set(model, m); if (this.onLoaded) this.onLoaded(); })
        .catch(err => { this.weaponModels.set(model, null); console.warn('weapon model', model, err); });
    }
    return this.weaponModels.get(model) || null;
  }

  fail(name, err) {
    if (this.failed.has(name)) return;
    this.failed.set(name, err && err.message ? err.message : String(err));
    console.warn('character model', name, err);
    this.onNotice([...this.failed.keys()]);
  }

  item(cl) {
    let it = this.items.get(cl);
    if (it) return it;
    const color = new THREE.Color(this.M.color(cl));
    const body = new THREE.Mesh(this.geo.stand, new THREE.MeshLambertMaterial({ color, transparent: true }));
    const group = new THREE.Group();
    group.add(body);
    const aimGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const aim = new THREE.Line(aimGeo, new THREE.LineBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), 0.35), transparent: true }));
    aim.frustumCulled = false;
    const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: 0xffb35c, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, opacity: 0.9, depthTest: false }));
    ring.renderOrder = 5;
    const fire = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0b4 }));
    const label = document.createElement('div');
    label.className = 'p3-label';
    label.style.setProperty('--tc', '#' + color.getHexString());     // the name in the team colour (styles.css)
    // the team's shape (▲ the blue team, ◆ the red one) on the X-Ray badge: readable without the colours
    const team = (this.M.d.players.find(p => p.client === cl) || {}).team, app = this.M.app;
    if ((team === 'A' || team === 'B') && app) label.dataset.mark = team === app.blueTeam ? '▲' : '◆';
    // (before the bomb sites' labels, effects.js setSites: those stay the last ones, drawn over a name - as when the map
    // arrived after the players' labels, which it no longer always does)
    this.layer.insertBefore(label, this.layer.querySelector(':scope > .site'));
    const teamRing = new THREE.Mesh(this.teamRingGeo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, opacity: 0.85, depthWrite: false }));
    teamRing.renderOrder = 4;
    it = { cl, group, body, aim, ring, fire, label, color, teamRing, visible: false, pos: new THREE.Vector3(), eye: new THREE.Vector3(), sample: null };
    this.root.add(group, aim, ring, fire, teamRing);
    this.items.set(cl, it);
    return it;
  }

  /** place every player at time t; opts: {shown:Set, focus, hover, labels, xrayNames, ref (the player whose enemies'
   *  names Enemy names off leaves out), lastKnown}. Switches (Display popover): viewLines, rings, enemyNames */
  update(t, opts) {
    const M = this.M, fwd = new THREE.Vector3();
    for (const it of this.items.values()) it.visible = false;
    const teamOf = cl => { const p = M.player(cl); return p && (p.team === 'A' || p.team === 'B') ? p.team : null; };
    const refTeam = opts.ref != null ? teamOf(opts.ref) : null;
    for (const cl of opts.shown) {
      const s = M.sampleAt(cl, t);
      if (!s) continue;
      const stale = s.age > CFG.STALE_MS;
      if (stale && (!opts.lastKnown || s.age > CFG.LAST_KNOWN_MAX_MS)) continue;
      const it = this.item(cl);
      it.visible = true;
      it.sample = s;
      it.stale = stale;
      const st = stanceOf(s);
      it.pos.set(s.x, s.y, s.z);
      forward(s.yaw, s.pitch, fwd);
      // body
      const b = it.body;
      b.geometry = this.geo[st];
      if (st === 'prone') {
        // lying along the view direction (capsule axis Y turned onto the yaw), centre behind the origin
        b.rotation.set(0, 0, s.yaw * D2R - Math.PI / 2);
        b.position.set(s.x - Math.cos(s.yaw * D2R) * 14, s.y - Math.sin(s.yaw * D2R) * 14, s.z + PRONE_R);
      } else {
        b.rotation.set(Math.PI / 2, 0, 0);
        b.position.set(s.x, s.y, s.z + HEIGHT[st] / 2);
      }
      const focus = cl === opts.focus, hover = cl === opts.hover;
      b.material.opacity = stale ? 0.35 : 1;
      b.material.wireframe = stale;
      b.material.emissive.set(hover || focus ? 0x333333 : 0x000000);
      // aim line from the eye
      const eyeH = s.ps && s.eyeHeight ? s.eyeHeight : EYE[st];
      it.eye.set(s.x, s.y, s.z + eyeH);
      it.aim.visible = !stale && this.viewLines !== false;
      if (it.aim.visible) {
        const a = it.aim.geometry.attributes.position.array;
        a[0] = it.eye.x; a[1] = it.eye.y; a[2] = it.eye.z;
        a[3] = it.eye.x + fwd.x * AIM_LEN; a[4] = it.eye.y + fwd.y * AIM_LEN; a[5] = it.eye.z + fwd.z * AIM_LEN;
        it.aim.geometry.attributes.position.needsUpdate = true;
      }
      it.fire.visible = s.firing && !stale && !this.realFlash;
      it.fire.position.set(it.eye.x + fwd.x * 34, it.eye.y + fwd.y * 34, it.eye.z - 8 + fwd.z * 34);
      // real model (mode "models"): placed at the feet, turned by the yaw, posed by stance and pitch
      let ch = null;
      if (this.mode === 'models' && !stale) {
        const models = this.modelsAt(cl, t);
        ch = models ? this.character(it, models) : null;
      }
      if (it.char && it.char !== ch) it.char.group.visible = false;
      if (ch) {
        ch.group.visible = true;
        if (ch.lg) ch.lg.uLgFade.value = this.fadeOf(cl, t, s);
        ch.group.position.set(s.x, s.y, s.z);
        ch.group.rotation.set(0, 0, s.yaw * D2R);
        const layers = this.animReady ? this.animator.alive(cl, t, s, st) : null;
        it.animSource = layers && layers.length ? this.animator.source : 'pose';
        // the game's animation state comes with the game's angle controllers; the movement-based
        // fallback and the static poses bend the spine by the view pitch instead
        const ctrl = it.animSource === 'game' ? this.controllers.at(cl, t) : null;
        if (layers && layers.length) this.play(ch, layers, ctrl ? 0 : s.pitch, st);
        else ch.pose(st, s.pitch);
        if (ctrl) ch.applyControllers(ctrl);
        this.lightCharacter(ch, s.x, s.y, s.z, st);
        ch.setWeapon(this.weaponAt(s.weapon, t, this.variantAt(cl, t)));
        ch.setKnife(this.knifeAt(cl, t, s.weapon));
      }
      it.modelShown = !!ch;
      b.visible = !ch;                                      // the capsule stays the pick target
      it.teamRing.visible = !!ch && this.rings !== false;
      it.teamRing.position.set(s.x, s.y, s.z + 1);
      it.ring.visible = focus || hover;
      it.ring.position.set(s.x, s.y, s.z + 1.5);
      it.ring.material.color.set(focus ? 0xffb35c : 0xffffff);
      // label text (position is set in projectLabels)
      const name = M.name(cl) + (stale ? ' (' + Math.round(s.age / 1000) + 's ago)' : '');
      // (Enemy names off: the enemies of the reference player unnamed - as the game, which names only a teammate
      // under the crosshair; X-Ray's names still name everyone)
      const enemy = refTeam && teamOf(cl) && teamOf(cl) !== refTeam;
      // (first person with the game's HUD: the teammates' names are the HUD's - over their heads as the game draws them, hud.js)
      const named = opts.labels && (this.enemyNames !== false || !enemy || opts.xrayNames) && !(opts.hudNames && !enemy && !opts.xrayNames);
      it.labelText = named || focus || hover ? name + (focus && !stale ? '  ·  ' + M.weaponLabel(s.weapon, t) : '') : '';
      it.label.classList.toggle('stale', stale);
      it.label.classList.toggle('focus', focus);
    }
    for (const it of this.items.values()) {
      it.group.visible = it.visible;
      if (!it.visible) {
        it.aim.visible = false; it.ring.visible = false; it.fire.visible = false; it.teamRing.visible = false;
        if (it.char) it.char.group.visible = false;
      }
    }
    this.updateCorpses(t, opts);
  }

  /** play animation layers [{key, weight, time}] on a character */
  play(ch, layers, pitch, stance) {
    const list = layers.map(l => ({ clip: this.anims.clip(l.key, ch, !!l.torso), weight: l.weight, time: l.time })).filter(l => l.clip);
    if (list.length) ch.animate(list, pitch, stance); else ch.pose(stance, pitch);
  }

  /** mode "models" with animations: the dead (animator.corpsesAt). The corpse entities of the demo where
   *  the demo has them, playing the death animation the server chose; a kill whose corpse the demo does not
   *  hold: the death the game picks for the victim's movement, dropped and moved like the server's against
   *  the map (opts.tracer: fx.js) - every one until the round ends. Corpse characters are reused through a
   *  pool per body + head.
   *  A death: the corpse first plays what the living model played, the death animation blending in over the game's
   *  blend time (d.layers, animator.js blendIn - as the game, which hands the player's animation tree to the corpse).
   *  While it does (d.live, the living share w going from 1 to 0):
   *   - the place: the corpse starts where the living model stood and reaches its own place with the blend. The
   *     samples do not interpolate a victim into his death, so the living model stands up to a snapshot of his
   *     movement behind the corpse's first place. (The game shows no such step: it draws the entities of the next
   *     snapshot, CG_AddPacketEntities, cgame_mp/cg_ents_mp.cpp:714-734 - a new corpse a snapshot before its drop
   *     time, on its TR_GRAVITY trajectory evaluated before its start, bgame/bg_misc.cpp:1453-1458: about where the
   *     player was last drawn.)
   *   - the angle controllers (easeDeaths; not the game's): the game blends only the animations. It draws a corpse
   *     without the player's controllers (CG_DoControllers has a case for ET_PLAYER, none for a corpse,
   *     cgame_mp/cg_pose_mp.cpp:210-235; CG_Corpse never sets them up, cg_players_mp.cpp:449-499), so the spine's
   *     bend to the view pitch, the legs' turn against the view and the lean are gone in the frame of the death.
   *     Here they fade with the living share instead, so the corpse starts exactly as the living model was drawn
   *     and nothing steps. With easeDeaths off: the game's cut. */
  updateCorpses(t, opts) {
    if (this.animator) this.animator.setTracer(opts.tracer, opts.scripts);
    const want = this.mode === 'models' && this.animReady ? this.animator.corpsesAt(t).filter(d => opts.shown.has(d.cl)) : [];
    const ids = new Set(want.map(d => d.id));
    for (const [id, h] of this.corpses) {
      if (ids.has(id)) continue;
      if (h.char) { h.char.group.visible = false; const p = this.corpsePool.get(h.charKey) || []; p.push(h.char); this.corpsePool.set(h.charKey, p); }
      this.corpses.delete(id);
    }
    for (const d of want) {
      const models = this.modelsAt(d.cl, d.t0);
      if (!models) continue;
      let h = this.corpses.get(d.id);
      if (!h) {
        h = {};
        const key = models.body + '|' + (models.head || ''), p = this.corpsePool.get(key);
        if (p && p.length) { h.char = p.pop(); h.charKey = key; h.chars = new Map([[key, h.char]]); }
        this.corpses.set(d.id, h);
      }
      const ch = this.character(h, models);
      h.shown = !!ch;
      if (!ch) continue;
      ch.group.visible = true;
      const live = d.live;
      const x = live ? d.x + live.dx * live.w : d.x, y = live ? d.y + live.dy * live.w : d.y, z = live ? d.z + live.dz * live.w : d.z;
      ch.group.position.set(x, y, z);
      ch.group.rotation.set(0, 0, d.yaw * D2R);
      this.playCorpse(ch, d.layers || [{ key: d.key, weight: 1, time: d.time }]);
      if (live && this.easeDeaths) ch.applyControllers(this.fadedControllers(live, d.yaw));
      ch.setWeapon(null);
      this.lightCharacter(ch, x, y, z, 'prone');
    }
  }

  /** play a corpse's layers. three.js mixes the layers of a bone one after the other, each slerped in by its share of
   *  the weight so far (PropertyMixer.accumulate), in the order their actions were first played on the character
   *  (AnimationMixer._lendAction) - with three or more layers on a bone, as while a death blends in over a legs and a
   *  torso animation, the pose depends on that order, and so on what else the character played before (a corpse's
   *  character comes from the pool). So that the time alone gives the pose, several layers go to the mixer in a fixed
   *  order (by name; a torso layer after the legs layer of its name): where the character's actions are not in that
   *  order yet (one is new to it, or was first played out of turn), its animation state starts anew (Character.animate
   *  builds it from the rest pose - the head's own bones, which it does not reset, are set back here) and the actions
   *  are made in that order. A single layer needs none of this. */
  playCorpse(ch, layers) {
    const order = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : (a.torso ? 1 : 0) - (b.torso ? 1 : 0);
    const list = (layers.length > 1 ? layers.slice().sort(order) : layers).map(l => ({ clip: this.anims.clip(l.key, ch, !!l.torso), weight: l.weight, time: l.time })).filter(l => l.clip);
    if (!list.length) { ch.pose('stand', 0); return; }
    if (!ch.mixer && !this.corpseRest.has(ch)) {
      // (before its first animation: the head's own bones are at rest)
      this.corpseRest.set(ch, ch.headMesh ? ch.headMesh.skeleton.bones.filter(b => ch.byName.get(b.name) !== b).map(b => ({ b, p: b.position.clone(), q: b.quaternion.clone() })) : []);
    }
    if (ch.mixer && list.length > 1) {
      let n = 0;
      for (const clip of ch.actions.keys()) if (n < list.length && clip === list[n].clip) n++;
      if (n < list.length) {
        for (const o of this.corpseRest.get(ch)) { o.b.position.copy(o.p); o.b.quaternion.copy(o.q); }
        ch.mixer = null; ch.mixed = null;
      }
    }
    ch.animate(list, 0, 'stand');
  }

  /** the living model's angle controllers as his corpse still shows them (live: animator.js blendIn): the
   *  controllers' state when he died (controllers.js, his last sample carried on to the kill), times the living
   *  share live.w -> {angles, tag, offset} for Character.applyControllers (a scratch object). The root is taken
   *  against the corpse's own yaw, which is not the living model's last one (the view turned on in the snapshot of
   *  the death): its yaw is the living model's yaw + the legs' turn - the corpse's yaw, its offset (the lean's shift)
   *  is turned from the living model's frame into the corpse's. */
  fadedControllers(live, yaw) {
    const h = live.h, w = live.w;
    let c = this.deathControllers.get(h);
    if (!c) this.deathControllers.set(h, c = this.controllers.atSample(h.cl, h.j, h.t0));
    const o = this.fadedScratch || (this.fadedScratch = { angles: new Float32Array(18), tag: new Float32Array(3), offset: new Float32Array(2) });
    for (let k = 0; k < 18; k++) o.angles[k] = c.angles[k] * w;
    let turn = (h.yaw + c.tag[1] - yaw) % 360;
    if (turn > 180) turn -= 360; else if (turn < -180) turn += 360;
    o.tag[0] = c.tag[0] * w; o.tag[1] = turn * w; o.tag[2] = c.tag[2] * w;
    const a = (h.yaw - yaw) * D2R, ca = Math.cos(a), sa = Math.sin(a);
    o.offset[0] = (c.offset[0] * ca - c.offset[1] * sa) * w; o.offset[1] = (c.offset[0] * sa + c.offset[1] * ca) * w;
    return o;
  }

  /** HTML labels above the heads (after the camera moved) */
  /** X-Ray (xray.js): the living players as drawn now - not a last known position, not the first-person
   *  camera's own player; the selected one in the accent colour -> [{cl, root, color, z}] */
  xrayTargets(hideClient, focus) {
    const out = [];
    for (const it of this.items.values()) {
      if (!it.visible || it.stale || it.cl === hideClient) continue;
      const root = it.modelShown && it.char ? it.char.group : it.body;
      if (root.visible) out.push({ cl: it.cl, root, color: it.cl === focus ? FOCUS_COLOR : it.color, z: it.pos.z });
    }
    return out;
  }

  /** X-Ray "Players + names": hidden = Map client -> nothing of him in sight (the name gets a badge), and
   *  the labels are kept apart (declutter); null: neither */
  setXrayHidden(hidden) {
    this.declutter = !!hidden;
    for (const it of this.items.values()) it.xrayHidden = !!(hidden && hidden.get(it.cl));
  }

  /** the labels shown at this camera: [{it, x, y (the bottom centre in px), depth}] - the view's labels and
   *  the video export's (exportVideo3d.js) take the same list */
  labelSpots(camera, w, h, hideClient) {
    const v = new THREE.Vector3(), out = [];
    for (const it of this.items.values()) {
      if (!it.visible || !it.labelText || it.cl === hideClient) continue;
      const top = it.sample && it.sample.prone ? 30 : it.sample && it.sample.crouch ? 58 : 80;
      v.set(it.pos.x, it.pos.y, it.pos.z + top).project(camera);
      if (!(v.z < 1 && v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1)) continue;
      out.push({ it, x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, depth: v.z });
    }
    return out;
  }

  /** the Damage button's hits (the player bar, key G - hitMarks.js): over each player hit in the last HIT_LIFE "84 head" (the
   *  body part alone where the demo has no amount), rising and fading; a head hit in yellow, the lethal one in red; a cross on
   *  the impact where the demo has it (CODTV). Every shooter's hits, in step with the playback */
  projectHitDamage(camera, w, h, t) {
    const onScreen = p => p.z < 1 && p.x > -1.1 && p.x < 1.1 && p.y > -1.1 && p.y < 1.1;
    const px = (p, ww, hh) => [(p.x + 1) / 2 * ww, (1 - p.y) / 2 * hh];
    const nodes = this.dmgNodes || (this.dmgNodes = []);
    const marks = this.hitNodes || (this.hitNodes = []);
    const v = this._dmgV || (this._dmgV = new THREE.Vector3());
    const impact = this._dmgP || (this._dmgP = new THREE.Vector3());
    let n = 0, m = 0;
    if (this.hitDamage && this.M.d) {
      const slot = new Map();
      for (const { h: hit, age } of hitsAt(this.M.d, t)) {
        const fade = String(Math.max(0, 1 - age));
        if (hit.x != null) {
          impact.set(hit.x, hit.y, hit.z).project(camera);
          if (onScreen(impact)) {
            const [ix, iy] = px(impact, w, h);
            let mark = marks[m];
            if (!mark) {
              mark = document.createElement('div');
              mark.className = 'p3-hit';
              this.layer.append(mark);
              marks[m] = mark;
            }
            mark.style.display = '';
            mark.style.left = ix.toFixed(1) + 'px';
            mark.style.top = iy.toFixed(1) + 'px';
            mark.style.opacity = fade;
            m++;
          }
        }
        // over the player hit: where he is drawn, else where the demo had him at the hit (else over the impact)
        const it = this.items.get(hit.victim);
        if (it && it.visible && it.sample) {
          const top = it.sample.prone ? 40 : it.sample.crouch ? 70 : 96;
          v.set(it.pos.x, it.pos.y, it.pos.z + top);
        } else {
          const s = this.M.sampleAt(hit.victim, hit.t);
          if (s) v.set(s.x, s.y, s.z + (s.prone ? 40 : s.crouch ? 70 : 96));
          else if (hit.x != null) v.set(hit.x, hit.y, hit.z + 18);
          else continue;
        }
        v.project(camera);
        if (!onScreen(v)) continue;
        const k = slot.get(hit.victim) || 0;
        slot.set(hit.victim, k + 1);
        const [x, y] = px(v, w, h);
        let node = nodes[n];
        if (!node) {
          node = document.createElement('div');
          node.className = 'p3-dmg';
          this.layer.append(node);
          nodes[n] = node;
        }
        const text = hitLabel(hit);
        if (node.textContent !== text) node.textContent = text;
        node.classList.toggle('head', hit.head && !hit.lethal);
        node.classList.toggle('kill', hit.lethal);
        node.style.display = '';
        node.style.left = x.toFixed(1) + 'px';
        node.style.top = (y - age * 28 - k * 15).toFixed(1) + 'px';
        node.style.opacity = fade;
        n++;
      }
    }
    for (let i = n; i < nodes.length; i++) nodes[i].style.display = 'none';
    for (let i = m; i < marks.length; i++) marks[i].style.display = 'none';
  }

  /** HTML labels above the heads (after the camera moved); X-Ray "Players + names": overlapping labels
   *  moved apart (the selected player's first, then the nearest) */
  projectLabels(camera, w, h, hideClient) {
    const spots = this.labelSpots(camera, w, h, hideClient), shown = new Set();
    for (const sp of spots) {
      const it = sp.it;
      shown.add(it);
      if (it.label.textContent !== it.labelText) { it.label.textContent = it.labelText; it.labelSize = null; }
      it.label.classList.toggle('xray-hidden', !!it.xrayHidden);
    }
    for (const it of this.items.values()) {
      if (shown.has(it)) continue;
      it.label.style.display = 'none';
      it.label.classList.remove('xray-hidden');      // (no badge left for when the player shows again)
    }
    if (this.declutter && spots.length > 1) {
      for (const sp of spots) {
        const it = sp.it;
        it.label.style.display = '';
        // (the size is read once per text and badge state: no layout read every frame)
        const key = it.labelText + (it.xrayHidden ? '#' : '');
        if (!it.labelSize || it.labelSize.key !== key) it.labelSize = { key, w: it.label.offsetWidth, h: it.label.offsetHeight };
        Object.assign(sp, { w: it.labelSize.w, h: it.labelSize.h, rank: (it.label.classList.contains('focus') ? -2 : 0) + sp.depth });
      }
      declutter(spots);
    }
    for (const sp of spots) {
      const st = sp.it.label.style;
      st.display = '';
      st.left = sp.x.toFixed(1) + 'px';
      st.top = sp.y.toFixed(1) + 'px';
    }
  }

  /** the player under a screen point (NDC) - for picking with the mouse */
  pick(raycaster) {
    const bodies = [...this.items.values()].filter(it => it.visible).map(it => it.body);
    const hit = raycaster.intersectObjects(bodies, false)[0];
    if (!hit) return null;
    for (const it of this.items.values()) if (it.body === hit.object) return it.cl;
    return null;
  }

  /** hide a player completely (first-person camera: the followed player's own model) */
  /** where client cl's muzzle flash is played now (CG_FireWeapon: bolted to tag_flash): the held
   *  weapon model's tag_flash ({origin, axis: [forward, left, up]}); players drawn as capsules: 34
   *  units ahead of the eye along the view; null if the player is not drawn */
  muzzle(cl, tagName = 'tag_flash') {
    const it = this.items.get(cl);
    if (!it || !it.visible || it.stale || !it.sample) return null;
    const ch = it.char, w = ch && it.modelShown && ch.weapon;
    const tag = w && w.userData.model && w.userData.model.bones && w.userData.model.bones.find(b => b.name === tagName);
    if (tag) {
      ch.updateWorld();                                  // (the weapon's matrix now: characters.js)
      const q =new THREE.Quaternion(...tag.quat), M = new THREE.Matrix4().compose(new THREE.Vector3(...tag.pos), q, new THREE.Vector3(1, 1, 1));
      M.premultiply(w.matrixWorld);
      const e = M.elements, n = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
      return { origin: [e[12], e[13], e[14]], axis: [n([e[0], e[1], e[2]]), n([e[4], e[5], e[6]]), n([e[8], e[9], e[10]])] };
    }
    const s = it.sample, f = forward(s.yaw, s.pitch), y = s.yaw * D2R;
    const left = [-Math.sin(y), Math.cos(y), 0];
    const up = [f.y * left[2] - f.z * left[1], f.z * left[0] - f.x * left[2], f.x * left[1] - f.y * left[0]];
    // capsules (or a weapon without the tag): ahead of the eye; the casings (tag_brass) beside the gun
    const d = tagName === 'tag_brass' ? 16 : 34, side = tagName === 'tag_brass' ? -4 : 0;
    return { origin: [it.eye.x + f.x * d + left[0] * side, it.eye.y + f.y * d + left[1] * side, it.eye.z - 8 + f.z * d], axis: [[f.x, f.y, f.z], left, up] };
  }

  /** the player models' LODs for the view's camera (characters.js setLod): the distance from the eye to the player's
   *  middle, scaled by the view's zoom as the game's LOD distance (tan(fov_y / 2) against the default 65 degree view's) -
   *  also the corpses. this.lodBias (units, 0): the game's r_lodBiasSkinned / r_lodBiasRigid, added to the distance before
   *  the zoom (R_UpdateLodParms: the ramp's scale and bias are both multiplied by it) - the body's, the head's and the held
   *  weapon's LOD distance alike; Promod's clients have -1000 (view3d.js: the Graphics option Promod client settings) */
  updateLods(camera) {
    const e = camera.position, k = Math.tan(camera.fov * Math.PI / 360) / Math.tan(25.53 * Math.PI / 180), bias = this.lodBias || 0;
    const one = ch => { if (!ch || !ch.group.visible) return; const p = ch.group.position; ch.setLod((Math.hypot(p.x - e.x, p.y - e.y, p.z + 36 - e.z) + bias) * k); };
    for (const it of this.items.values()) one(it.char);
    for (const h of this.corpses.values()) one(h.char);
  }

  hide(cl) {
    const it = this.items.get(cl);
    if (!it) return;
    it.group.visible = false; it.aim.visible = it.ring.visible = it.fire.visible = it.teamRing.visible = false;
    if (it.char) it.char.group.visible = false;
  }

  /** players drawn as models / as capsules (for the toolbar notice and the stats) */
  counts() {
    let models = 0, capsules = 0, triangles = 0, corpses = 0, gameState = 0;
    for (const it of this.items.values()) {
      if (!it.visible) continue;
      if (it.modelShown) { models++; triangles += it.char.triangles; if (it.animSource === 'game') gameState++; } else capsules++;
    }
    for (const h of this.corpses.values()) if (h.shown && h.char) { corpses++; triangles += h.char.triangles; }
    return { models, capsules, triangles, corpses, animated: this.animReady, gameState };
  }

  dispose() {
    for (const it of this.items.values()) { it.label.remove(); if (it.chars) for (const c of it.chars.values()) c.dispose(); }
    for (const h of this.corpses.values()) if (h.chars) for (const c of h.chars.values()) c.dispose();
    for (const p of this.corpsePool.values()) for (const c of p) c.dispose();
    this.scene.remove(this.root);
  }
}
