/* The first-person weapon's motion at a demo time (viewmodel.js draws it): which of the weapon's view
 * animations play and how far, aiming down the sights, the knife, the gun's kick, bob and sway, and
 * the crosshair's spread.
 *
 * Everything is a function of the demo time - nothing is carried from frame to frame - so pausing,
 * seeking and the playback speed need nothing special: the animations run in demo time (faster at
 * 2x / 4x, every shot restarts the fire animation as in the game), and the state after a jump in the
 * timeline is the one the demo gives there. The demo times are continuous (the samples interpolated),
 * so the motion runs at the display's frame rate.
 *
 * Two sources (README "First-person weapon"):
 *   the recorder - the player whose player state the demo holds (the POV): the game's own view model
 *     state per snapshot: weapAnim (the animation the client plays, weapAnimNumber_t), weaponstate and
 *     its timer (weaponTime: when the animation started, with the command time), the offhand weapon,
 *     fWeaponPosFrac (ADS), aimSpreadScale, the view height, the bob cycle, the velocity and the ground
 *     entity (collect.js psWeapon / psAim / psCommandTimes), the clip (psAmmo). His animations run as the
 *     game's client runs them (recorderRuns, recorderAnim);
 *   the other players - their weapon events (shots, reloads, rechamber, raise / put away, melee swipe;
 *     collect.js weapEvents), the knife kills, the legs animation (ADS: a walk movetype as the game's
 *     BG_IsAds; sprint), the stance and the positions (speed, jumps). */

// weapAnimNumber_t (bg_public.h), matched against the demos: idle -> 0, forced idle -> 1, fire_weapon -> 2 / 5 (ADS), reload -> 13,
// reload_from_empty -> 14, reload_start / end -> 15 / 16, put away -> 10 / 19 (quick), raise -> 11 /
// 20 (quick), first raise -> 12, melee -> 8, rechamber -> 4 / 7, sprint -> 23 .. 25, offhand hold -> 26
const WEAP_ANIMS = ['idle', 'idle', 'fire', 'lastShot', 'rechamber', 'adsFire', 'adsLastShot', 'adsRechamber',
  'melee', 'meleeCharge', 'drop', 'raise', 'firstRaise', 'reload', 'reloadEmpty', 'reloadStart', 'reloadEnd',
  'altDrop', 'altRaise', 'quickDrop', 'quickRaise', 'emptyDrop', 'emptyRaise', 'sprintIn', 'sprintLoop', 'sprintOut',
  'holdFire', 'detonate'];
// the animations played stretched to the weapon file's time (GetWeaponAnimRate, g_animRateOffsets: the animation's
// length / the time); the others - idle, fire, last shot, rechamber, ADS - at their own pace
export const STRETCH = { holdFire: 'holdFireTime', melee: 'meleeTime', meleeCharge: 'meleeChargeTime', reload: 'reloadTime', reloadEmpty: 'reloadEmptyTime',
  reloadStart: 'reloadStartTime', reloadEnd: 'reloadEndTime', raise: 'raiseTime', firstRaise: 'firstRaiseTime', drop: 'dropTime',
  altRaise: 'altRaiseTime', altDrop: 'altDropTime', quickRaise: 'quickRaiseTime', quickDrop: 'quickDropTime', emptyRaise: 'emptyRaiseTime',
  emptyDrop: 'emptyDropTime', sprintIn: 'sprintInTime', sprintLoop: 'sprintLoopTime', sprintOut: 'sprintOutTime' };
export const PERK_RELOAD = 0.5, PERK_RATE = 0.75;     // perk_weapReloadMultiplier (sleight of hand), perk_weapRateMultiplier (double tap)
const ADS_VARIANT = { fire: 'adsFire', lastShot: 'adsLastShot', rechamber: 'adsRechamber' };
const ADS_ANIMS = new Set(['adsFire', 'adsLastShot', 'adsRechamber']);
const FIRE_ANIMS = new Set(['fire', 'lastShot', 'adsFire', 'adsLastShot']);
// the animations that end at a held pose (the gun lowered until the next raise)
const HOLD_END = new Set(['drop', 'quickDrop', 'altDrop', 'emptyDrop']);
// demo events (by number: the list in js/c4/common/constants.js) of the other players -> animation
const EVENT_ANIMS = { 15: 'reload', 16: 'reloadEmpty', 17: 'reloadStart', 18: 'reloadEnd', 21: 'raise', 22: 'firstRaise',
  23: 'drop', 26: 'fire', 27: 'lastShot', 28: 'rechamber', 30: 'melee', 31: 'melee' };
const SHOT_EVENTS = new Set([26, 27]);
const MELEE_EVENTS = new Set([30, 31]);
// the game starts every view animation without a blend, only the forced idle (weapAnim 1: a weapon switch taken
// back) fades in over half a second (WeaponRunXModelAnims, cg_weapons.cpp:797, 911)
const FORCE_IDLE_MS = 500;
const ADS_FIRE_FRAC = 0.75;                    // PM_Weapon_SetFPSFireAnim: the ADS shot / rechamber animation above this fraction
// the recorder's animations whose weapon state counts weaponTime down from a time of the weapon file (bg_weapons.cpp:
// PM_Weapon_StartFiring 2753, PM_Weapon_OffHandStart 3051, PM_Weapon_CheckForRechamber 1625, PM_Weapon_MeleeInit 2956 /
// 2962, PM_BeginWeaponChange 2575 - 2587, PM_Weapon_OffHandInit 3223, PM_Weapon_FinishWeaponChange 1734 - 1762,
// PM_Weapon_MeleeEnd 2879, PM_Weapon_OffHandEnd 3090, PM_SetReloadingState 1882 / 1888, PM_BeginWeaponReload 2222,
// PM_Weapon_FinishReload 2099, PM_Weapon_OffHandPrepare 3000, the sprint 3536 / 3549): animation -> [the time, the
// weapon states (weaponstate_t) it runs in]. The animation started when weaponTime was that time (recorderRuns)
const TIMED = { fire: ['fireTime', [5, 17]], lastShot: ['fireTime', [5, 17]], adsFire: ['fireTime', [5]], adsLastShot: ['fireTime', [5]],
  rechamber: ['rechamberTime', [6]], adsRechamber: ['rechamberTime', [6]], melee: ['meleeTime', [12, 13]], meleeCharge: ['meleeChargeTime', [12, 13]],
  drop: ['dropTime', [3]], quickDrop: ['quickDropTime', [4, 15]], emptyDrop: ['emptyDropTime', [3, 4]], altDrop: ['altDropTime', [3, 4]],
  raise: ['raiseTime', [1]], firstRaise: ['firstRaiseTime', [1]], quickRaise: ['quickRaiseTime', [1, 14, 20]], emptyRaise: ['emptyRaiseTime', [1]],
  altRaise: ['altRaiseTime', [2]], reload: ['reloadTime', [7, 8]], reloadEmpty: ['reloadEmptyTime', [7, 8]], reloadStart: ['reloadStartTime', [9, 10]],
  reloadEnd: ['reloadEndTime', [11]], holdFire: ['holdFireTime', [16]], sprintIn: ['sprintInTime', [22]], sprintOut: ['sprintOutTime', [24]] };
// how a run's start was found (recorderRuns)
const START_ROW = 0, START_TIMER = 1, START_CHAIN = 2, START_MID = 3;
const CLIENT_FRAME_MS = 8;                     // a client frame at the usual 125 frames a second (a timer runs out within one)
const ENTITYNUM_NONE = 1023;
const OFFHAND_STATES = [15, 20];               // WEAPON_OFFHAND_INIT .. WEAPON_OFFHAND_END
const SIM_MS = 2500;                           // the gun's follow simulation: the last 2.5 s (gunFollow)
const KICK_STEP_MS = 5;                        // the gun kick's time step within a client frame (BG_CalculateWeaponPosition_GunRecoil)
const KICK_REST_MS = 3000;                     // the gun kick is taken to be at rest this long after the last shot
// bg_bobAmplitudeSprinting / Standing / Ducked / Prone: [horizontal, vertical]
const BOB_AMP = { sprint: [0.02, 0.014], stand: [0.007, 0.007], ducked: [0.0075, 0.0075], prone: [0.03, 0.03] };
const NO_GROUND = 1023;                        // groundEntityNum in the air
// cg_viewZSmoothingMin / Max / Time (the defaults; Promod's client.gsc forces the same), bg_stepSize
const STEP_MIN = 1, STEP_MAX = 16, STEP_MS = 100, STEP_SIZE = 18;
const RETICLE_OFF = new Set([1, 2, 3, 4, 7, 12, 13, 14]);   // AllowedToDrawCrosshair: raising, dropping, reloading, melee
const AIM_SPEED_MIN = 11;                      // bg_aimSpreadMoveSpeedThreshold
const JUMP_SPREAD_ADD = 64;                    // jump_spreadAdd

const lower = (a, t) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m; } return lo - 1; };
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
// BG_GetVerticalBobFactor / BG_GetHorizontalBobFactor (bg_weapons.cpp:3622-3671): cycle (BG_GetBobCycle), amp: the
// speed x the stance's amplitude, capped
const bobVertical = (cycle, amp) => (Math.sin(cycle * 4 + Math.PI / 2) * 0.2 + Math.sin(cycle * 2)) * 0.75 * amp;
const bobHorizontal = (cycle, amp) => Math.sin(cycle) * amp;
// DiffTrack (com_math.cpp:302): cur follows tgt at rate / s, never past it
const diffTrack = (tgt, cur, rate, dt) => { const err = tgt - cur, step = rate * err * dt; return Math.abs(err) <= 0.001 || Math.abs(step) > Math.abs(err) ? tgt : cur + step; };
const angle180 = a => a - Math.floor(a / 360 + 0.5) * 360;
/** BG_CalculateWeaponPosition_GunRecoil_SingleAngle (bg_weapons.cpp:4078-4151): one time step of one kick angle, o[i] its
 *  offset (deg) and o[i + 2] its speed (deg / s): the speed moves the offset (capped, the speed into the cap gone), the
 *  offset is pulled back at accel by its sign, the speed decays by its share sdecay and by stat as friction and is
 *  capped; below a quarter degree and one degree / s it stops -> true: at rest */
const kickStep = (o, i, dt, cap, accel, smax, sdecay, stat) => {
  let off = o[i], sp = o[i + 2];
  if (Math.abs(off) < 0.25 && Math.abs(sp) < 1) { o[i] = o[i + 2] = 0; return true; }
  off += sp * dt;
  if (off > cap) { off = cap; if (sp > 0) sp = 0; } else if (off < -cap) { off = -cap; if (sp < 0) sp = 0; }
  if (off > 0) sp -= accel * dt; else if (off < 0) sp += accel * dt;
  sp -= sp * sdecay * dt;
  sp = sp > 0 ? Math.max(0, sp - stat * dt) : Math.min(0, sp + stat * dt);
  o[i] = off; o[i + 2] = Math.max(-smax, Math.min(smax, sp));
  return false;
};
// a deterministic random number in [0, 1) per shot (the gun kick: the same after every seek)
const hash01 = n => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

export class ViewAnimator {
  /** M: the match; anims: the player AnimationLibrary (legs clip names and movetypes: ADS, sprint) */
  constructor(M, anims) {
    this.M = M; this.anims = anims;
    this.events = new Map();             // client -> {t: Int32Array, ev, weapon[]}
    this.dist = new Map();               // client -> cumulative ground distance per position sample
    this.legsInfo = new Map();           // legs anim index -> {ads, sprint}
    this.adsRuns = new WeakMap();        // weapon params -> client -> the other player's aiming runs (adsRunsOf)
    this.idleRec = new WeakMap();        // weapon params -> client -> the recorder's idle time integral (idleTime)
    this.kicks = new WeakMap();          // weapon params -> client x source -> the gun kick's state after each shot (kick)
    if (anims) anims.load().then(ok => { this.animsReady = ok; });
    const W = M.d.psWeapon;
    this.rec = W && W.t.length ? { W, runs: null } : null;        // (runs: recorderRuns, once the weapon table is there)
  }

  /* ---------- per demo ---------- */
  /** the view model's weapon of the recorder's row i (BG_GetViewmodelWeaponIndex): the offhand one while he throws */
  viewWeapon(i) {
    const W = this.rec.W, st = W.state[i], a = W.anim[i] & 0x1ff;
    return st >= OFFHAND_STATES[0] && st <= OFFHAND_STATES[1] && W.offhand[i] && a !== 19 && a !== 20 ? W.offhand[i] : W.weapon[i];
  }

  /** the times the recorder's rows are shown at: his position rows stand at their command time (build.js recorderTrack:
   *  P.t, with the snapshot times they were stored under in P.snap), the rows of psWeapon at their snapshot's - per
   *  psWeapon row the time of its position row (the snapshot's own where there is none) */
  rowTimes() {
    const R = this.rec;
    if (R.rowT) return R.rowT;
    const W = R.W, n = W.t.length, out = R.rowT = new Float64Array(n), at = new Map();
    for (let i = 0; i < n; i++) {
      out[i] = W.t[i];
      const P = this.M.d.positions[W.client[i]];
      if (!P || !P.snap) continue;
      let j = at.get(W.client[i]) || 0;
      while (j < P.snap.length && P.snap[j] < W.t[i]) j++;
      at.set(W.client[i], j);
      if (j < P.snap.length && P.snap[j] === W.t[i]) out[i] = P.t[j];
    }
    // (in order: a row of another client - at its snapshot's time - beside one of his own)
    for (let i = 1; i < n; i++) if (out[i] <= out[i - 1]) out[i] = out[i - 1] + 0.001;
    return out;
  }

  /** how far t is on the way from the recorder's row ri to the next one, 0..1 (0: there is none of client cl) - on the
   *  times the rows are shown at (rowTimes), as the row itself is looked up (recorderRow) */
  rowShare(cl, ri, t) {
    const W = this.rec.W, T = this.rowTimes();
    return ri + 1 < T.length && W.client[ri + 1] === cl && T[ri + 1] > T[ri] ? clamp01((t - T[ri]) / (T[ri + 1] - T[ri])) : 0;
  }

  /** the replay time of the recorder's command time c in (ct[i - 1], ct[i]], the rows i - 1 and i his: the player state
   *  of a row is the one at its command time and is shown at the row's time (rowTimes), in between interpolated - the
   *  same line here, so an animation starts where the view stands that it started in (the rows spaced as their command
   *  times: the shots of automatic fire as evenly as they were fired) */
  commandToReplay(i, c) {
    const T = this.rowTimes(), ct = this.M.d.psCommandTime.ct, d = ct[i] - ct[i - 1];
    return d > 0 ? T[i] - (ct[i] - c) * (T[i] - T[i - 1]) / d : T[i];
  }

  /** the recorder's weapAnim runs (a run: the rows of one client with the same weapAnim - its bit 0x200 toggles on a
   *  restart - and the same view model weapon; the game's client starts an animation on such a change,
   *  WeaponRunXModelAnims cg_weapons.cpp:795) -> {n, run (row -> run), first (run -> its first row), key (the weapAnim
   *  index), vw (the weapon index), start (ms), how (START_*), fresh, empty, perk}.
   *  start: the snapshots only say that it began between two of them. The weapon state's timer says when: weaponTime
   *  is set to the weapon file's time in the command frame that starts the animation (TIMED) and counts down with the
   *  command time (PM_Weapon_WeaponTimeAdjust, bg_weapons.cpp:2332 - faster with the reload / rate perks, 2290 - 2326), so
   *  the first row's command time less what has run off is the start (START_TIMER). A state without a timer that
   *  follows one with a timer (the sprint loop after the sprint's start, the idle after a raise) starts when that timer
   *  runs out (START_CHAIN). Both only when the result lies between the two snapshots (else the weapon file is not the
   *  server's); the rest - the forced idle of a switch taken back, an animation started in another state - in the
   *  middle of the two (START_MID); the first row after a gap at its own time (START_ROW), or as far in as its timer says.
   *  fresh: the weapon's animations are at rest before the run (another weapon before it, or nothing: the trees are
   *  reset at a death, ResetWeaponAnimTrees cg_weapons.cpp:1012). empty: the weapon's clip is empty at the run's start:
   *  the player state's clip slot of the weapon, the slot being the one that loses a round as the weapon fires (the
   *  demo's own evidence, as ammo.js calibrates its slots); a weapon the recorder never fires: what its animations tell
   *  (the last shot's and the empty raise / drop are chosen by PM_WeaponClipEmpty; bg_weapons.cpp:2843, 1744, 2553).
   *  perk: the rate's factor of StartWeaponAnim (cg_weapons.cpp:939-958) */
  recorderRuns(entryOf) {
    const R = this.rec;
    if (R.runs) return R.runs;
    const M = this.M, W = R.W, n = W.t.length, CT = M.d.psCommandTime, A3 = M.d.psAim;
    const ct = CT && CT.ct.length === n ? CT.ct : null, RT = this.rowTimes();
    const run = new Int32Array(n), first = [], key = [], vw = [], start = [], how = [], fresh = [], empty = [], perk = [];
    const cmd = [], left = [];                 // (per run: its start in command time, the timer's length from there; NaN: unknown)
    let clips = new Map();                     // weapon index -> its clip is empty (this life, by the animations)
    // the clip slots over time, and the slots that lost rounds per snapshot time
    const slots = new Map(), down = new Map(), votes = new Map(), name = [];
    for (const [t, kind, slot, v] of M.d.psAmmo || []) {
      if (kind !== 1) continue;
      let q = slots.get(slot);
      if (!q) slots.set(slot, q = { t: [], v: [] });
      if (q.v.length && q.v[q.v.length - 1] > v) down.set(t, down.has(t) ? -1 : slot);        // (-1: more than one)
      q.t.push(t); q.v.push(v);
    }
    for (let i = 0; i < n; i++) {
      const w = this.viewWeapon(i), r = first.length - 1;
      const linked = i > 0 && W.client[i] === W.client[i - 1] && W.t[i] - W.t[i - 1] < 500;
      if (linked && W.anim[i] === W.anim[i - 1] && w === vw[r]) { run[i] = r; continue; }
      const a = W.anim[i] & 0x1ff, k = WEAP_ANIMS[a] || 'idle', st = W.state[i], T = TIMED[k];
      const wn = M.weaponName(w, W.t[i]), e = entryOf(wn), P = (e && e.params) || {};
      const perks = A3 && i < A3.t.length ? A3.perks[i] : 0, reloading = st >= 7 && st <= 11;
      // (the perks: the timer runs faster - PM_Weapon_WeaponTimeAdjust - and so does the animation - StartWeaponAnim)
      const quick = reloading && (perks & 4) ? PERK_RELOAD : (st === 5 || st === 6) && (perks & 8) ? PERK_RATE : 1;
      const D = T && T[1].includes(st) && P[T[0]] > 0 ? Math.round(P[T[0]] * 1000) : 0;
      const ran = D ? (D - W.time[i]) * quick : -1, step = linked && ct ? ct[i] - ct[i - 1] : 0;
      let t0 = RT[i], c0 = NaN, h = START_ROW;
      if (!linked) { if (ran >= 0 && ran <= D && W.time[i] > 0) { t0 -= ran; if (ct) c0 = ct[i] - ran; } }
      else if (ct && ran >= 0 && ran <= step + 3) { c0 = ct[i] - Math.min(ran, step); t0 = this.commandToReplay(i, c0); h = START_TIMER; }
      else {
        // the timer of the run before ran out (within a client frame of it)
        const c = cmd[r] + left[r];
        if (ct && w === vw[r] && c > ct[i - 1] - CLIENT_FRAME_MS && c <= ct[i]) { c0 = Math.max(c, ct[i - 1]); t0 = this.commandToReplay(i, c0); h = START_CHAIN; }
        else { t0 = (RT[i - 1] + RT[i]) / 2; h = START_MID; }
      }
      if (!linked) clips = new Map();
      if (a === 3 || a === 6 || a === 21 || a === 22) clips.set(w, true);
      else if (a === 2 || a === 5 || (a >= 10 && a <= 12) || (a === 19 && st === 4) || (a === 20 && st === 1)) clips.set(w, false);
      else if (a === 0 && r >= 0 && linked && w === vw[r] && (key[r] === 13 || key[r] === 14 || key[r] === 16)) clips.set(w, false);
      // (a shot of the weapon in hand: one clip slot a round less in this snapshot)
      if (linked && st === 5 && (a === 2 || a === 3 || a === 5 || a === 6) && down.get(W.t[i]) >= 0) {
        let v = votes.get(wn);
        if (!v) votes.set(wn, v = new Map());
        v.set(down.get(W.t[i]), (v.get(down.get(W.t[i])) || 0) + 1);
      }
      name.push(wn);
      run[i] = first.length;
      first.push(i); key.push(a); vw.push(w); start.push(t0); how.push(h); fresh.push(!linked || w !== vw[r] ? 1 : 0);
      empty.push(clips.get(w) ? 1 : 0); cmd.push(c0); left.push(D ? D * quick : NaN);
      perk.push(reloading && (perks & 4) ? 1 / PERK_RELOAD : st === 6 && (perks & 8) ? 1 / PERK_RATE : 1);
    }
    for (let r = 0; r < first.length; r++) {
      const v = votes.get(name[r]);
      if (!v) continue;
      const q = slots.get([...v.entries()].sort((x, y) => y[1] - x[1])[0][0]), k = lower(q.t, W.t[first[r]]);
      empty[r] = k >= 0 && q.v[k] === 0 ? 1 : 0;
    }
    return R.runs = { n: first.length, run, first: Int32Array.from(first), key: Uint8Array.from(key), vw: Uint8Array.from(vw), start: Float64Array.from(start),
      how: Uint8Array.from(how), fresh: Uint8Array.from(fresh), empty: Uint8Array.from(empty), perk: Float32Array.from(perk) };
  }

  /** the recorder's view animations at t, run r being the current one, as the game's client runs them
   *  (WeaponRunXModelAnims, cg_weapons.cpp:795-915; a function of t: the runs back to the last one that does not depend
   *  on what played before it - any animation but the idle starts at once, without a blend):
   *  - weapAnim idle (0): the idle starts when every animation has finished (XAnimHasFinished: one played once at its end,
   *    a looped one as it wraps) - the last shot's recoil, a raise, the sprint's end play out - and then without a blend;
   *    an animation that starts before that takes over;
   *  - weapAnim forced idle (1): the idle starts at once; while something has not finished it comes in over
   *    FORCE_IDLE_MS and what plays goes on - at its own pace, no longer stretched (StartWeaponAnim sets the others'
   *    rate to 1, cg_weapons.cpp:966) - and fades out, the weights linear (XAnimUpdateOldTime, xanim.cpp:839-846); one
   *    that fades already keeps its time (XAnimSetGoalWeightNode, xanim.cpp:3582-3595);
   *  - the idle is the empty idle while the clip is empty (cg_weapons.cpp:900-903).
   *  clip(key) -> {duration, loop} or null, rate(key, perk) -> its rate
   *  -> {cur: {key, t0, rate, ms (the clip's length), loop, in (the time its fade in began, if any)},
   *      from: the ones fading out [{key, t0, rate, ms, loop, w (the weight at f0), f0, f1 (gone)}]} */
  recorderAnim(R, r, t, clip, rate) {
    let a = r;
    while (!R.fresh[a] && R.key[a] < 2 && r - a < 64) a--;
    const idle = j => (R.empty[j] ? 'emptyIdle' : 'idle');
    const node = (j, k, t0) => { const c = clip(k), ms = c ? c.duration * 1000 : 0; return { key: k, t0, rate: rate(k, R.perk[j]), ms, loop: !!(c && c.loop && ms > 0) }; };
    // (finished: a clip not loaded yet at once, one without a rate never)
    const end = q => (q.loop || (q.ms && !(q.rate > 0)) ? Infinity : q.ms ? q.t0 + q.ms / q.rate : q.t0);
    let cur = node(a, R.key[a] < 2 ? idle(a) : WEAP_ANIMS[R.key[a]] || 'idle', R.start[a]), from = [];
    for (let j = a + 1; j <= r; j++) {
      const T = R.start[j];
      from = from.filter(q => T < q.f1);
      if (R.key[j] === 1 && (T < end(cur) || from.some(q => T < end(q)))) {
        const at = (T - cur.t0) * cur.rate, pos = cur.loop ? at % cur.ms : Math.min(at, cur.ms);
        from.push({ key: cur.key, t0: T - pos, rate: 1, ms: cur.ms, loop: cur.loop, w: cur.in != null ? (T - cur.in) / FORCE_IDLE_MS : 1, f0: T, f1: T + FORCE_IDLE_MS });
        cur = node(j, idle(j), T);
        cur.in = T;
      } else if (R.key[j] === 1) { cur = node(j, idle(j), T); from = []; }
      else {
        let at = T;
        for (const q of from) at = Math.max(at, Math.min(end(q), q.f1));
        if (!cur.loop) at = Math.max(at, end(cur));
        else { const p = cur.ms / cur.rate; at = cur.rate > 0 ? cur.t0 + Math.ceil((at - cur.t0) / p) * p : Infinity; }
        if (j < r ? at < R.start[j + 1] : at <= t) { cur = node(j, idle(j), at); from = []; }
      }
    }
    return { cur, from: from.filter(q => t < q.f1) };
  }

  /** a client's weapon events, plus a melee swing for every knife kill without one (the swing starts
   *  meleeDelay before the hit) -> {t, ev, w} sorted */
  eventsOf(cl, meleeDelay = 0.13) {
    let E = this.events.get(cl);
    if (E) return E;
    const list = [];
    for (const r of this.M.d.weapEvents || []) if (r[1] === cl && (EVENT_ANIMS[r[2]] || r[2] === 23)) list.push([r[0], r[2], r[4]]);
    const swings = list.filter(e => MELEE_EVENTS.has(e[1])).map(e => e[0]);
    for (const k of this.M.d.kills || []) {
      if (k.attacker !== cl || !(k.knife || k.mod === 7 || k.mod === 'MOD_MELEE')) continue;
      if (swings.some(s => s > k.t - 1000 && s <= k.t + 100)) continue;
      list.push([Math.round(k.t - meleeDelay * 1000), 30, k.weaponName || null, 'kill']);
    }
    list.sort((a, b) => a[0] - b[0]);
    E = { t: Int32Array.from(list, e => e[0]), ev: list.map(e => e[1]), w: list.map(e => e[2]), synthetic: list.map(e => !!e[3]) };
    this.events.set(cl, E);
    return E;
  }

  /** the legs animation's movetypes: a walk = aiming down the sights (BG_IsAds), the sprint */
  legs(index) {
    const k = index & 0x1ff;
    let v = this.legsInfo.get(k);
    if (v) return v;
    const lib = this.anims;
    if (!lib || !this.animsReady || !lib.meta) return { ads: false, sprint: false };
    const name = lib.treeName(k), c = name && lib.meta.clips[lib.name(name)];
    const WALKS = ['walk', 'walkbk', 'walkcr', 'walkcrbk', 'walkprone', 'walkpronebk'];
    v = { ads: !!(c && c.game && (c.game.movetypes || []).some(m => WALKS.includes(m))), sprint: !!(name && /sprint/.test(name)) };
    this.legsInfo.set(k, v);
    return v;
  }

  /** cumulative ground distance of a client's samples (the bob phase of the other players) */
  distOf(cl) {
    let D = this.dist.get(cl);
    if (D) return D;
    const P = this.M.d.positions[cl];
    D = new Float64Array(P ? P.t.length : 0);
    for (let i = 1; i < D.length; i++) {
      const d = Math.hypot(P.x[i] - P.x[i - 1], P.y[i] - P.y[i - 1]);
      D[i] = D[i - 1] + (d < 64 && P.t[i] - P.t[i - 1] < 300 ? d : 0);
    }
    this.dist.set(cl, D);
    return D;
  }

  /* ---------- per frame ---------- */
  /** the recorder's row at t when it is client cl's (and recent) -> index or -1. The rows are looked up by the times they
   *  are shown at (rowTimes: his own at their command time, as the camera's samples), not by their snapshots' */
  recorderRow(cl, t) {
    const R = this.rec;
    if (!R) return -1;
    const T = this.rowTimes(), i = lower(T, t);
    return i >= 0 && R.W.client[i] === cl && t - T[i] < 250 ? i : -1;
  }

  /** the state of client cl's first-person weapon at t.
   *  s: the client's sample (M.sampleAt); entryOf(name) -> the view model entry (viewmodel.js) or null;
   *  clipInfo(name) -> {duration, loop} or null.
   *  -> {weapon, entry, layers [{clip, time, weight}], knife, offset {pos [f, l, u], rot [p, y, r] deg},
   *      ads (0..1, the sights' fraction), spread (deg, the crosshair), recorder (bool), sources} */
  state(cl, t, s, entryOf, clipInfo) {
    const M = this.M;
    const ri = this.recorderRow(cl, t);
    const W = ri >= 0 ? this.rec.W : null;
    // the weapon: the recorder's (the offhand one while he throws; his current run's - it can start shortly before the
    // snapshot that shows it), else the sample's
    const R = W ? this.recorderRuns(entryOf) : null;
    let run = R ? R.run[ri] : -1;
    if (R && run + 1 < R.n && R.how[run + 1] !== START_ROW && R.start[run + 1] <= t) run++;
    const weapon = M.weaponName(R ? R.vw[run] : s.weapon, t);
    const entry = weapon ? entryOf(weapon) : null;
    const out = { weapon, entry, layers: [], knife: false, ads: 0, spread: 0, recorder: !!W,
      offset: { pos: [0, 0, 0], rot: [0, 0, 0] }, sources: W ? 'player state' : 'events' };
    if (!entry) return out;
    const A = entry.anims || {}, P = entry.params || {};
    // an animation's clip (a weapon without it plays its idle there: CG_CreateWeaponViewModelXAnim, cg_weapons.cpp:244-252),
    // its rate (GetWeaponAnimRate: the stretched ones the clip's length / the weapon file's time, none without a time;
    // perk: the recorder's reload and rechamber faster, StartWeaponAnim), its length at that rate in ms (Infinity:
    // it stands; 0: not loaded yet)
    const info = k => { const n = A[k] || A.idle; return n ? clipInfo(n) : null; };
    const rate = (k, perk = 1) => { const c = info(k), tm = STRETCH[k]; return (tm ? (c && P[tm] > 0 ? c.duration / P[tm] : 0) : 1) * perk; };
    const len = (k, perk = 1) => { const c = info(k), r = rate(k, perk); return !c ? 0 : r > 0 ? c.duration * 1000 / r : Infinity; };
    const loop = k => { const c = info(k); return !!(c && c.loop); };
    const has = k => !!(A[k] && clipInfo(A[k]));

    // ---- the animations: what plays [{key, sec (s into it), rate, w}], the one on top (key, time in s), act: the
    // action that runs (the other players: until its end, a put away until the next raise) ----
    const mix = [];
    let key = 'idle', time = t / 1000, act = null;
    if (W) {
      const T = this.recorderAnim(R, run, t, info, rate);
      for (const q of T.from) mix.push({ key: q.key, sec: (t - q.t0) / 1000, rate: 1, w: q.w * (q.f1 - t) / (q.f1 - q.f0) });
      key = T.cur.key; time = (t - T.cur.t0) / 1000;
      mix.push({ key, sec: time, rate: T.cur.rate, w: T.cur.in != null ? Math.min(1, (t - T.cur.in) / FORCE_IDLE_MS) : 1 });
      // (the game blends by the weights' shares)
      const sum = mix.reduce((x, m) => x + m.w, 0) || 1;
      for (const m of mix) m.w /= sum;
      if (key !== 'idle' && key !== 'emptyIdle') act = key;
    } else {
      const E = this.eventsOf(cl, P.meleeDelay);
      let k = lower(E.t, t);
      // events of another weapon (the one put away) do not drive this one
      while (k >= 0 && E.w[k] && E.w[k] !== weapon && E.ev[k] !== 23) k--;
      if (k >= 0 && t - E.t[k] < 6000) {
        let t0 = E.t[k];
        key = this.eventKey(E, k);
        // the ADS variant of a shot / rechamber: by the sights' fraction when it starts (PM_Weapon_SetFPSFireAnim,
        // PM_Weapon_CheckForRechamber; bg_weapons.cpp:2841, 1620)
        if (ADS_VARIANT[key] && has(ADS_VARIANT[key]) && this.adsOther(cl, t0, P) > ADS_FIRE_FRAC) key = ADS_VARIANT[key];
        // the shotgun reload: the shells go in (the reload animation, again and again) until reload_end
        if (key === 'reloadStart' && has('reload') && t - t0 > len(key)) {
          const d = Math.max(100, len('reload'));
          t0 += len(key); t0 += Math.floor((t - t0) / d) * d; key = 'reload';
        }
        time = (t - t0) / 1000;
        if (key !== 'idle' && (!info(key) || loop(key) || t - t0 <= len(key) || HOLD_END.has(key))) act = key;
        // back to the idle at the action's end (the game's idle waits for it and starts without a blend)
        else if (key !== 'idle') { time -= len(key) / 1000; key = 'idle'; }
      }
      // the knife: during a melee (on the hands' tag_knife_attach)
      out.knife = !!(act && /^melee/.test(act) && has(act));
      if (key === 'idle' && this.emptyOther(E, k, weapon)) key = 'emptyIdle';
    }
    // ---- aiming down the sights ----
    let ads = 0;
    if (W) {
      const A2 = M.d.psAim;
      if (A2 && ri < A2.t.length) {
        ads = A2.ads[ri];
        if (ri + 1 < A2.t.length) ads += (A2.ads[ri + 1] - ads) * this.rowShare(cl, ri, t);
      }
    } else ads = this.adsOther(cl, t, P);
    // no sights during the other players' actions but a shot or a rechamber (the game leaves ADS; the recorder's fraction
    // is the player state's: it falls by itself, the zoom going out at the game's pace)
    if (!W && act && !FIRE_ANIMS.has(act) && !ADS_ANIMS.has(act) && act !== 'rechamber') ads = 0;
    out.ads = ads;
    if (!W) {
      // the sprint (the other players: the legs animation), under an action
      const sp = act ? null : this.sprintOther(cl, t, P);
      if (sp) { key = sp.key; time = sp.time; }
      mix.push({ key, sec: time, rate: rate(key), w: 1 });
    }
    // ---- the layers: the hip set under the ADS one ----
    const push = (list, k, sec, rt, w) => {
      if (w <= 0.001) return;
      const name = A[k] || A.idle, c = name && clipInfo(name);
      // (not loaded yet: the idle meanwhile)
      if (!c) { if (k !== 'idle' && has('idle')) push(list, 'idle', t / 1000, 1, w); return; }
      let x = sec * rt;
      if (c.loop) x = c.duration > 0 ? x % c.duration : 0; else x = Math.min(Math.max(0, x), c.duration);
      list.push({ clip: name, time: x, weight: w, key: k });
    };
    for (const m of mix) push(out.layers, m.key, m.sec, m.rate, m.w);
    // ADS: the weapon's adsUp animation moves only tag_ads (the parent of the hands' torso: back, and
    // aside so that the sights sit on the view axis); it plays at the sights' fraction (0 = hip, its
    // end = aimed) over the other animations, which keep moving the rest (an ADS shot: adsFire)
    if (has('adsUp')) {
      const ov = [];
      push(ov, 'adsUp', len('adsUp') / 1000 * clamp01(ads), 1, 1);
      for (const l of ov) out.layers.push(Object.assign(l, { override: true }));
    }
    if (W) out.knife = !!(act && /^melee/.test(act) && has(act) && time * 1000 <= len(act) + 50);
    out.action = key;

    // ---- the motion: stance offsets, movement, bob, landing, idle sway, turn sway, kick ----
    this.motion(out, cl, t, s, W, ri, P, ads);
    out.spread = this.spread(cl, t, s, W, ri, P);
    out.spreadScale = this.lastScale;                // aimSpreadScale / 255 (the reticle's alpha)
    // the crosshair: not while raising, putting away, reloading, meleeing (AllowedToDrawCrosshair: weapon
    // states 1 - 4, 7, 12 - 14), while flashed (CG_Flashbanged: the recorder's); the sights' direction
    // (CG_TransitionToAds: the in / out fractions). The sprint states 22 - 24 are the viewer's choice (viewmodel.js)
    const isSprint = st => st >= 22 && st <= 24, isOff = st => RETICLE_OFF.has(st);
    out.sprinting = W ? this.heldState(W, ri, cl, isSprint) : !!this.sprintOther(cl, t, P);
    out.flashed = !!W && this.flashedAt(cl, t);
    // the grenade's cook timer (CG_DrawReticleCenter: the centre pulses by grenadeTimeLeft)
    const A3 = M.d.psAim;
    out.grenadeLeft = W && A3 && A3.grenadeLeft && ri < A3.t.length ? A3.grenadeLeft[ri] : 0;
    if (W) out.reticleOff = this.heldState(W, ri, cl, isOff);
    else out.reticleOff = !!(act && /^(raise|firstRaise|quickRaise|altRaise|emptyRaise|drop|quickDrop|altDrop|emptyDrop|reload|reloadEmpty|reloadStart|reloadEnd|melee|meleeCharge)$/.test(act));
    const before = W ? this.adsRecorder(cl, t - 50) : this.adsOther(cl, t - 50, P);
    out.adsIn = ads >= (before == null ? ads : before);
    out.weapFlags = W ? W.weapFlags[ri] : null;
    return out;
  }

  /** the animation of the other player's event k (put away: quick when the same weapon comes back,
   *  raise: quick after a quick put away) */
  eventKey(E, k) {
    const ev = E.ev[k];
    let key = EVENT_ANIMS[ev] || 'idle';
    if (ev === 23) {
      // a put away followed by a raise of the same weapon within 3 s: the offhand throw (quick drop)
      for (let j = k + 1; j < E.t.length && E.t[j] - E.t[k] < 3000; j++) if (E.ev[j] === 21 || E.ev[j] === 22) { if (E.w[j] === E.w[k]) key = 'quickDrop'; break; }
    } else if (ev === 21) {
      for (let j = k - 1; j >= 0 && E.t[k] - E.t[j] < 3000; j--) if (E.ev[j] === 23) { if (E.w[j] === E.w[k]) key = 'quickRaise'; break; }
    }
    return key;
  }

  /** the recorder's ADS fraction at tm (psAim, interpolated) or null */
  adsRecorder(cl, tm) {
    const r = this.recorderRow(cl, tm), A2 = this.M.d.psAim;
    if (r < 0 || !A2 || r >= A2.t.length) return null;
    let a = A2.ads[r];
    if (r + 1 < A2.t.length) a += (A2.ads[r + 1] - a) * this.rowShare(cl, r, tm);
    return a;
  }

  /** the other player's ADS fraction: the legs animation's walk (BG_IsAds) since its last change, at the weapon's
   *  transition times - each ramp starts where the previous one had got to (aiming in again before the sights were
   *  down: no jump to 0 / 1) */
  adsOther(cl, t, P) {
    const R = this.adsRunsOf(cl, P);
    if (!R) return 0;
    const k = lower(R.c, t);
    return k < 0 ? 0 : R.value(k, t);
  }

  /** client cl's aiming runs (built once per weapon params): the change times c (between the two samples), the state
   *  after each (on), the fraction there (v) and the integral of the fraction up to there (area, ms) -> {c, on, v,
   *  area, value(k, t), integral(t)} or null */
  adsRunsOf(cl, P) {
    const Ps = this.M.d.positions[cl];
    if (!Ps || !Ps.legs || !Ps.t.length || !this.animsReady) return null;
    let byCl = this.adsRuns.get(P);
    if (!byCl) this.adsRuns.set(P, byCl = new Map());
    let R = byCl.get(cl);
    if (R) return R;
    const rin = 1 / ((P.adsTransInTime || 0.25) * 1000), rout = 1 / ((P.adsTransOutTime || 0.25) * 1000);
    const c = [Ps.t[0]], on = [this.legs(Ps.legs[0]).ads], v = [0], area = [0];
    // (the fraction d ms after a change from v0 towards up / down, and its integral over those d ms)
    const step = (v0, up, d) => {
      const r = up ? rin : rout, goal = up ? 1 : 0, reach = Math.abs(goal - v0) / r;
      if (d <= reach) { const v1 = v0 + (up ? r : -r) * d; return [v1, d * (v0 + v1) / 2]; }
      return [goal, reach * (v0 + goal) / 2 + (d - reach) * goal];
    };
    for (let i = 1; i < Ps.t.length; i++) {
      const o = this.legs(Ps.legs[i]).ads, k = on.length - 1;
      if (o === on[k]) continue;
      const tc = (Ps.t[i - 1] + Ps.t[i]) / 2, [v1, ar] = step(v[k], on[k], tc - c[k]);
      c.push(tc); on.push(o); v.push(v1); area.push(area[k] + ar);
    }
    R = { c: Float64Array.from(c), on, v: Float64Array.from(v), area: Float64Array.from(area),
      value: (k, t) => step(R.v[k], R.on[k], t - R.c[k])[0],
      integral: t => { const k = lower(R.c, t); return k < 0 ? 0 : R.area[k] + step(R.v[k], R.on[k], t - R.c[k])[1]; } };
    byCl.set(cl, R);
    return R;
  }

  /** the recorder's weapon state at row ri matches, for longer than this one snapshot: a switch key tapped with nothing
   *  to switch to shows WEAPON_DROPPING for 50 ms - a blink of the crosshair (a real raise, drop, reload or melee takes
   *  many snapshots) */
  heldState(W, ri, cl, test) {
    if (!test(W.state[ri])) return false;
    return (ri > 0 && W.client[ri - 1] === cl && test(W.state[ri - 1])) || (ri + 1 < W.t.length && W.client[ri + 1] === cl && test(W.state[ri + 1]));
  }

  /** CG_Flashbanged at t: a flashbang's shell shock of client cl still running (shock files by name: the concussion
   *  grenade's is "blurred" and keeps the crosshair) */
  flashedAt(cl, t) {
    for (const h of this.M.d.shocks || []) if (h.client === cl && t >= h.start && t < h.start + h.duration && /flash/i.test(h.name)) return true;
    return false;
  }

  /** the idle sway's time at t (ms; BG_CalculateWeaponPosition_IdleAngles advances it by frame time x idle speed): the
   *  hip speed since the map's start plus what the ADS speed (and, for the recorder, holdBreathScale) added or took -
   *  integrated from the start, so continuous between frames and the same for the same t (seeks, any speed) */
  idleTime(cl, t, W, P) {
    const hs = P.hipIdleSpeed || 1, as = P.adsIdleSpeed || 1;
    if (!W) {
      const R = this.adsRunsOf(cl, P);
      return t * hs + (R ? (as - hs) * R.integral(t) : 0);
    }
    // the recorder: his rows (psAim: the ADS fraction and the breath per snapshot), a trapezoid between two rows of his
    // less than 250 ms apart (else the last one's rate for up to 250 ms)
    const A2 = this.M.d.psAim;
    if (!A2) return t * hs;
    let byCl = this.idleRec.get(P);
    if (!byCl) this.idleRec.set(P, byCl = new Map());
    let I = byCl.get(cl);
    if (!I) {
      const rt = [], g = [], cum = [];
      for (let r = 0; r < A2.t.length; r++) {
        if (A2.client[r] !== cl) continue;
        const x = (A2.breath ? A2.breath[r] : 1) * (hs + (as - hs) * A2.ads[r]) - hs, n = rt.length;
        if (n) { const d = A2.t[r] - rt[n - 1]; cum.push(cum[n - 1] + (d < 250 ? d * (g[n - 1] + x) / 2 : 250 * g[n - 1])); }
        else cum.push(0);
        rt.push(A2.t[r]); g.push(x);
      }
      byCl.set(cl, I = { rt: Float64Array.from(rt), g: Float64Array.from(g), cum: Float64Array.from(cum) });
    }
    const k = lower(I.rt, t);
    if (k < 0) return t * hs;
    const d = t - I.rt[k];
    let e = I.cum[k];
    if (k + 1 < I.rt.length && I.rt[k + 1] - I.rt[k] < 250) {
      const g1 = I.g[k] + (I.g[k + 1] - I.g[k]) * d / (I.rt[k + 1] - I.rt[k]);
      e += d * (I.g[k] + g1) / 2;
    } else e += Math.min(d, 250) * I.g[k];
    return t * hs + e;
  }

  /** the other player's clip is empty at event k (as far as his events tell): his last shot of this weapon was the
   *  clip's last one (EV_FIRE_WEAPON_LASTSHOT) and he has not reloaded since - the idle is then the empty one */
  emptyOther(E, k, weapon) {
    for (let j = k; j >= 0 && k - j < 64; j--) {
      if (E.w[j] && E.w[j] !== weapon) continue;
      if (E.ev[j] === 27) return true;
      if (E.ev[j] === 26 || (E.ev[j] >= 15 && E.ev[j] <= 18)) return false;
    }
    return false;
  }

  /** the other player's sprint from the legs animation (P: the weapon file's sprintInTime / sprintOutTime, the lengths
   *  its sprint animations are stretched to) -> {key, time (s into it)} or null */
  sprintOther(cl, t, P) {
    const Ps = this.M.d.positions[cl];
    if (!Ps || !Ps.legs || !this.animsReady) return null;
    const i = lower(Ps.t, t);
    if (i < 0) return null;
    const on = this.legs(Ps.legs[i]).sprint;
    let j = i;
    while (j > 0 && i - j < 200 && this.legs(Ps.legs[j - 1]).sprint === on) j--;
    const since = (t - (j > 0 ? (Ps.t[j - 1] + Ps.t[j]) / 2 : Ps.t[j])) / 1000, tin = P.sprintInTime || 0.3, tout = P.sprintOutTime || 0.3;
    if (on) return since < tin ? { key: 'sprintIn', time: since } : { key: 'sprintLoop', time: since - tin };
    return since < tout && j > 0 ? { key: 'sprintOut', time: since } : null;
  }

  /** the gun's offsets at t (model space: x forward, y left, z up; pitch > 0 down, yaw > 0 left, roll), as the game
   *  adds them up (CG_AddViewWeapon cg_weapons.cpp:1608-1651: CalculateWeaponPosition for the position,
   *  BG_CalculateWeaponAngles bg_weapons.cpp:3673-3694 for the angles, which turn the gun before the view's do):
   *  - the base position and angles (CalculateWeaponPosition_BasePosition_movement /
   *    BG_CalculateWeaponPosition_BasePosition_angles): the stance's *Move / *Rot targets by the speed's share
   *    above *MinSpeed of g_speed (none while reloading), the *Ofs of the view height target (crouched,
   *    prone), followed per axis at posMoveRate / posRotRate (posProne* while prone; at least 0.1 / s, never
   *    past), x (1 - 2 ADS) over the first half of the ADS - simulated in 1/60 s steps over the last 2.5 s on
   *    a fixed time grid, so the same t gives the same pose at any speed and after a seek;
   *  - the ADS aim pitch, the lean (roll -2 f, 1.6 f aside), the idle sway (BG_CalculateWeaponPosition_
   *    IdleAngles: hip / ADS amount and speed, the stance factor followed at 0.5 / s, holdBreathScale, sines
   *    of the idle time) - for a scoped weapon the view's sway instead (out.viewSway);
   *  - the landing dip (a quarter of the camera's: landDip);
   *  - the bob (BG_CalculateWeaponPosition_BobOffset, bg_weapons.cpp:3897-3945; angles only in multiplayer): pitch and
   *    yaw against the view's bob an eighth of a cycle on, a roll to one side only, a little behind and half as
   *    strong again, by the speed x 0.16 x the stance's amplitude (at most 10), x adsBobFactor towards the sights,
   *    none through a scope;
   *  - the turn sway (BG_CalculateWeaponPosition_Sway: gunFollow) taken off the angles, the gun moved aside and up by
   *    it (CalculateWeaponPosition_SwayMovement, cg_weapons.cpp:1769-1773);
   *  - the gun kick (kick), added to the angles */
  motion(out, cl, t, s, W, ri, P, ads) {
    const pos = out.offset.pos, rot = out.offset.rot, v = k => P[k] || 0;
    const sim = this.simNow = this.gunFollow(cl, t, W, P);
    pos[0] += sim.org[0]; pos[1] -= sim.org[1]; pos[2] += sim.org[2];
    rot[0] += sim.ang[0]; rot[1] += sim.ang[1]; rot[2] += sim.ang[2];
    rot[0] += ads * v('adsAimPitch');
    // the lean: the gun rolls with it and moves aside (CalculateWeaponPosition, BG_CalculateWeaponAngles)
    const lean = this.leanAt(cl, t, W, ri);
    if (lean) {
      const f = (2 - Math.abs(lean)) * lean;
      rot[2] -= 2 * f;
      if (ads < 1) pos[1] -= (1 - ads) * f * 1.6;
    }
    // the idle sway
    const scoped = P.adsOverlayReticle && P.adsOverlayReticle !== 'none';
    const amount = P.hipIdleAmount === 0 && !P.adsIdleAmount ? 80 : v('hipIdleAmount') + (v('adsIdleAmount') - v('hipIdleAmount')) * ads;
    let scale = amount * sim.idleFactor * sim.breath;
    // the idle time: the hip / ADS speed (and the breath) integrated since the map's start
    const it = this.idleTime(cl, t, W, P);
    // the scope's sway moves the view, not the gun (CG_CalculateView_IdleAngles: weapons with an overlay
    // reticle - amount x stance factor x ADS x holdBreathScale; pitch / yaw degrees for the camera)
    out.viewSway = scoped && ads > 0 ? [scale * ads * Math.sin(it * 0.001) * 0.01, scale * ads * Math.sin(it * 0.0007) * 0.01] : null;
    if (scoped) scale *= 1 - ads;
    rot[2] += scale * Math.sin(it * 0.0005) * 0.01;
    rot[1] += scale * Math.sin(it * 0.0007) * 0.01;
    rot[0] += scale * Math.sin(it * 0.001) * 0.01;
    // the landing dip: the gun a quarter of the camera's (CalculateWeaponPosition)
    pos[2] += 0.25 * this.landDip(cl, t);
    // the bob
    const B = this.bobInput(cl, t, s), speed = sim.speed * 0.16, cycle = B.cycle + Math.PI / 4 + Math.PI * 2;
    const k = (ads ? 1 - (1 - v('adsBobFactor')) * ads : 1) * (scoped ? 1 - ads : 1);
    rot[0] -= k * bobVertical(cycle, Math.min(10, speed * B.amp[1]));
    rot[1] -= k * bobHorizontal(cycle, Math.min(10, speed * B.amp[0]));
    rot[2] += k * Math.min(0, bobHorizontal(cycle - 0.4712389409542084, Math.min(10, speed * 1.5 * B.amp[0])));
    // the gun kick
    const kick = this.kick(cl, t, P, !!W);
    rot[0] += kick[0]; rot[1] += kick[1];
    // the turn sway
    rot[0] = angle180(rot[0] - sim.sway[0]); rot[1] = angle180(rot[1] - sim.sway[1]);
    pos[1] -= sim.sway[2]; pos[2] += sim.sway[3];
  }

  /** the bob's inputs of client cl at t (s: his sample): the cycle (BG_GetBobCycle: the recorder's bobCycle, else the
   *  distance walked, one cycle per 2 steps) and the stance's amplitudes [horizontal, vertical] (bg_bobAmplitude*: prone
   *  and crouched by the stance, else sprinting or standing) */
  bobInput(cl, t, s) {
    const ri = this.recorderRow(cl, t), W = ri >= 0 ? this.rec.W : null, Ps = this.M.d.positions[cl];
    let cycle = 0, sprint = false;
    if (W) {
      // (his client's own frames where the demo has them around t - the cycle every 8 ms, on the camera's time base:
      // build.js recorderTrack - else between the two snapshots)
      const A = Ps && Ps.archive, j = A ? lower(A.t, t) : -1;
      let b = W.bob[ri];
      if (j >= 0 && A.link[j]) {
        let d = A.bob[j + 1] - A.bob[j]; if (d < -128) d += 256;
        b = A.bob[j] + d * clamp01((t - A.t[j]) / (A.t[j + 1] - A.t[j]));
      } else {
        const f = this.rowShare(cl, ri, t);
        if (f) { let d = W.bob[ri + 1] - b; if (d < -128) d += 256; b += d * f; }
      }
      cycle = b / 255 * Math.PI * 2 + Math.PI * 2;
      sprint = W.state[ri] >= 22 && W.state[ri] <= 23;
    } else if (Ps) {
      const D = this.distOf(cl), i = lower(Ps.t, t);
      let d = i >= 0 ? D[i] : 0;
      if (i >= 0 && i + 1 < Ps.t.length && Ps.t[i + 1] > Ps.t[i]) d += (D[i + 1] - D[i]) * clamp01((t - Ps.t[i]) / (Ps.t[i + 1] - Ps.t[i]));
      cycle = d / 96 * Math.PI;
      sprint = i >= 0 && !!Ps.legs && this.legs(Ps.legs[i]).sprint;
    }
    return { cycle, amp: s.prone ? BOB_AMP.prone : s.crouch ? BOB_AMP.ducked : sprint ? BOB_AMP.sprint : BOB_AMP.stand };
  }

  /** the inputs of the gun's motion at demo time tm: horizontal speed, stance flags, the view height
   *  target, reloading, the ADS fraction, the view angles - the recorder's player state (interpolated), else the samples */
  inputAt(cl, tm, W, P, out = {}) {
    const M = this.M, s = M.sampleInto(cl, tm, this.scratchS || (this.scratchS = {}));
    if (!s) return null;
    out.prone = s.prone; out.crouch = s.crouch && !s.prone; out.speed = 0; out.ground = true; out.reloading = false; out.ads = 0; out.breath = 1;
    out.pitch = s.pitch; out.yaw = s.yaw;
    const r = W ? this.recorderRow(cl, tm) : -1;
    if (r >= 0) {
      const f = this.rowShare(cl, r, tm), n = f ? r + 1 : r;
      out.speed = Math.hypot(W.vx[r] + (W.vx[n] - W.vx[r]) * f, W.vy[r] + (W.vy[n] - W.vy[r]) * f);
      out.ground = W.ground[r] !== ENTITYNUM_NONE;
      out.reloading = W.state[r] === 7;
      const A2 = M.d.psAim;
      if (A2 && r < A2.t.length) {
        out.ads = A2.ads[r] + (A2.ads[n] - A2.ads[r]) * f;
        // holdBreathScale (PM_UpdateHoldBreath): 0 holding the breath, above 1 gasping after it
        if (A2.breath) out.breath = A2.breath[r] + (A2.breath[n] - A2.breath[r]) * f;
      }
    } else {
      // (the positions are mostly whole units: over 50 ms one unit of rounding was 20 units / s, the ground flag - and
      // with it the spread's growth - flipping frame by frame on a slope or stairs; the chord over +-100 ms instead, a
      // half faster than 600 units / s - a teleport, a respawn - left out)
      const a = M.sampleInto(cl, tm - 100, this.scratchA || (this.scratchA = {})), b = M.sampleInto(cl, tm + 100, this.scratchB || (this.scratchB = {}));
      const half = q => (q ? Math.hypot(q.x - s.x, q.y - s.y) * 10 : Infinity), okA = half(a) <= 600, okB = half(b) <= 600;
      if (okA && okB) { out.speed = Math.hypot(b.x - a.x, b.y - a.y) * 5; out.ground = Math.abs(b.z - a.z) * 5 < 60; }
      else if (okA || okB) { const q = okA ? a : b; out.speed = half(q); out.ground = Math.abs(q.z - s.z) * 10 < 60; }
      out.ads = this.adsOther(cl, tm, P);
      out.reloading = this.reloadingOther(cl, tm, P);
    }
    return out;
  }

  /** another player reloads at tm: a reload event less than the weapon's reload time before (until a
   *  raise / put away) */
  reloadingOther(cl, tm, P) {
    const E = this.eventsOf(cl, P.meleeDelay);
    for (let k = lower(E.t, tm); k >= 0 && tm - E.t[k] < 4000; k--) {
      const ev = E.ev[k];
      if (ev === 15 || ev === 16 || ev === 17) return tm - E.t[k] < (P.reloadTime || 2.5) * 1000 || ev === 17;
      if (ev === 18 || ev === 21 || ev === 22 || ev === 23 || ev === 26 || ev === 27) return false;
    }
    return false;
  }

  /** the base position / angles' follow simulation (see motion) -> {org [f, r, u], ang [p, y, r], idleFactor, speed,
   *  breath, aim (the others' aimSpreadScale 0 - 255: PM_UpdateAimSpread on the same steps - the recorder's is in the
   *  demo), sway [pitch, yaw (deg), aside, up (units)]}.
   *  sway: the turn sway on the same steps (BG_CalculateWeaponPosition_Sway, bg_weapons.cpp:4365-4473): the view's turn
   *  per 1/60 s, at most swayMaxAngle, x the pitch / yaw scales is what the sway angles follow at swayLerpSpeed
   *  (DiffTrackAngle), x the horizontal / vertical scales what the offsets follow (DiffTrack); the hip and ADS
   *  values by the sights' fraction for a weapon that aims down its sights; through a scope it stands. The game
   *  steps it per client frame: here two steps per 1/60 s (the view turning evenly between them - 8.3 ms, a frame at
   *  125 a second has 8); what a turn leaves is gone within the 2.5 s (e ^ -10 at the usual lerp speed 4).
   *  The weapon file's swayShellShockScale (more sway while stunned) is not applied */
  gunFollow(cl, t, W, P) {
    const STEP = 1000 / 60, v = k => P[k] || 0, G_SPEED = 190;
    let tm = Math.floor((t - SIM_MS) / STEP) * STEP;
    const org = [0, 0, 0], ang = [0, 0, 0];
    let idle = null, last = null, aim = 0, wasGround = true, view = null;
    const sway = [0, 0, 0, 0], adsWeapon = P.aimDownSight > 0, scoped = P.adsOverlayReticle && P.adsOverlayReticle !== 'none';
    const shots = W ? null : this.shotsOf(cl);
    let shot = shots ? lower(shots, tm) + 1 : 0;
    const follow = (cur, target, rate, dt) => {
      if (target === cur) return cur;
      let d = dt * (target - cur) * rate;
      if (target > cur) { d = Math.max(d, dt * 0.1); return Math.min(target, cur + d); }
      d = Math.min(d, -dt * 0.1); return Math.max(target, cur + d);
    };
    while (tm < t) {
      const dt = Math.min(STEP, t - tm) / 1000;
      tm += dt * 1000;
      // (one input object per simulation: 150 steps a frame, nothing allocated per step)
      const inp = this.inputAt(cl, tm, W, P, this.scratchIn || (this.scratchIn = {}));
      // (no sample - dead, not in the snapshots: the sway starts again from the view he comes back with)
      if (!inp) { view = null; continue; }
      last = inp;
      const st = inp.prone ? 'prone' : inp.crouch ? 'ducked' : 'stand';
      // the position: *Move by the speed above *MoveMinSpeed, the *Ofs of the stance
      const target = this.scratchT || (this.scratchT = [0, 0, 0]), angT = this.scratchR || (this.scratchR = [0, 0, 0]);
      target[0] = target[1] = target[2] = angT[0] = angT[1] = angT[2] = 0;
      const mMin = v(st + 'MoveMinSpeed'), rMin = v(st + 'RotMinSpeed');
      if (inp.speed > mMin && !inp.reloading) {
        const sc = Math.min(1, (inp.speed - mMin) / (G_SPEED - mMin));
        target[0] = v(st + 'MoveF') * sc; target[1] = v(st + 'MoveR') * sc; target[2] = v(st + 'MoveU') * sc;
      }
      if (inp.crouch || inp.prone) { const o = inp.prone ? 'prone' : 'ducked'; target[0] += v(o + 'OfsF'); target[1] += v(o + 'OfsR'); target[2] += v(o + 'OfsU'); }
      if (inp.speed > rMin && !inp.reloading) {
        const sc = Math.min(1, (inp.speed - rMin) / (G_SPEED - rMin)) * (1 - inp.ads);
        angT[0] = v(st + 'RotP') * sc; angT[1] = v(st + 'RotY') * sc; angT[2] = v(st + 'RotR') * sc;
      }
      const mRate = inp.prone ? v('posProneMoveRate') : v('posMoveRate'), rRate = inp.prone ? v('posProneRotRate') : v('posRotRate');
      for (let a = 0; a < 3; a++) { org[a] = follow(org[a], target[a], mRate, dt); ang[a] = follow(ang[a], angT[a], rRate, dt); }
      // the idle sway's stance factor at 0.5 / s (not while scoped)
      const fT = inp.prone ? (P.idleProneFactor || 1) : inp.crouch ? (P.idleCrouchFactor || 1) : 1;
      if (idle == null) idle = fT;
      if (!scoped || inp.ads === 0) idle = idle < fT ? Math.min(fT, idle + dt * 0.5) : Math.max(fT, idle - dt * 0.5);
      // the turn sway
      const f = adsWeapon ? inp.ads : 0;
      if (!(f > 0 && scoped)) {
        if (!view) view = [inp.pitch, inp.yaw];
        const mix = (h, a) => v(h) + (v(a) - v(h)) * f, max = mix('swayMaxAngle', 'adsSwayMaxAngle'), lerp = mix('swayLerpSpeed', 'adsSwayLerpSpeed');
        // (the same turn per 1/60 s in both halves of the step)
        const turn = d => Math.max(-max, Math.min(max, angle180(d) / (dt * 60))), half = dt / 2;
        const dp = turn(inp.pitch - view[0]), dy = turn(inp.yaw - view[1]);
        const tp = dp * mix('swayPitchScale', 'adsSwayPitchScale'), ty = dy * mix('swayYawScale', 'adsSwayYawScale');
        const th = dy * mix('swayHorizScale', 'adsSwayHorizScale'), tv = dp * mix('swayVertScale', 'adsSwayVertScale');
        for (let n = 0; n < 2; n++) {
          sway[2] = diffTrack(th, sway[2], lerp, half);
          sway[3] = diffTrack(tv, sway[3], lerp, half);
          // (DiffTrackAngle: towards the target the short way round)
          sway[0] = angle180(diffTrack(sway[0] + angle180(tp - sway[0]), sway[0], lerp, half));
          sway[1] = angle180(diffTrack(sway[1] + angle180(ty - sway[1]), sway[1], lerp, half));
        }
        view[0] = inp.pitch; view[1] = inp.yaw;
      }
      if (!W) {
        // PM_UpdateAimSpread: the decay (hipSpreadDecayRate x the stance's factor, half in the air) unless something
        // adds - hipSpreadMoveAdd x speed / g_speed above bg_aimSpreadMoveSpeedThreshold, 2 x 1.28 in the air; nothing
        // while fully aiming. PM_Weapon_AddFiringAimSpreadScale: + hipSpreadFireAdd a shot, Jump_Start: + jump_spreadAdd
        // 64, moving prone: the maximum (PM_Weapon)
        let rate = v('hipSpreadDecayRate');
        if (!inp.ground) rate *= 0.5; else if (inp.prone) rate *= v('hipSpreadProneDecay'); else if (inp.crouch) rate *= v('hipSpreadDuckedDecay');
        let add = 0;
        if (inp.ads < 1) {
          if (v('hipSpreadMoveAdd') && inp.speed > AIM_SPEED_MIN) add += v('hipSpreadMoveAdd') * inp.speed / G_SPEED;
          if (!inp.ground) add += 2.56;
        }
        aim += (add > 0 ? add : -rate) * dt * 255;
        if (wasGround && !inp.ground) aim += JUMP_SPREAD_ADD;
        wasGround = inp.ground;
        for (; shot < shots.length && shots[shot] <= tm; shot++) if (inp.ads < 1) aim += v('hipSpreadFireAdd') * 255;
        if (inp.prone && inp.ads < 1 && inp.speed > AIM_SPEED_MIN) aim = 255;
        aim = aim < 0 ? 0 : aim > 255 ? 255 : aim;
      }
    }
    const ads = last ? last.ads : 0, k = ads === 0 ? 1 : ads < 0.5 ? 1 - 2 * ads : 0;
    return { org: org.map(x => x * k), ang: ang.map(x => x * k), idleFactor: idle == null ? 1 : idle,
      speed: last ? last.speed : 0, breath: last ? last.breath : 1, aim, sway };
  }

  /** the lean (-1 .. 1) of client cl at t: the recorder's player state, else the entity's */
  leanAt(cl, t, W, ri) {
    const A2 = this.M.d.psAim;
    const lerp = (a, T, i, ok) => (ok && T[i + 1] > T[i] ? a[i] + (a[i + 1] - a[i]) * clamp01((t - T[i]) / (T[i + 1] - T[i])) : a[i]);
    if (W && A2 && ri < A2.t.length) return lerp(A2.lean, A2.t, ri, ri + 1 < A2.t.length && A2.client[ri + 1] === cl);
    const Ps = this.M.d.positions[cl];
    if (!Ps || !Ps.lean) return 0;
    const i = lower(Ps.t, t);
    return i >= 0 ? lerp(Ps.lean, Ps.t, i, i + 1 < Ps.t.length) : 0;
  }

  /** the eye's move by the lean at t (CG_CalcViewValues: AddLeanToPosition - 20 x f units along the right vector of the
   *  view's yaw with a roll of 16 x f degrees, f = GetLeanFraction) -> [x, y, z] or null */
  leanEye(cl, t, yaw) {
    const ri = this.recorderRow(cl, t), l = this.leanAt(cl, t, ri >= 0 ? this.rec.W : null, ri);
    if (!l) return null;
    const f = (2 - Math.abs(l)) * l, y = yaw * Math.PI / 180, r = 16 * f * Math.PI / 180, d = 20 * f;
    return [Math.cos(r) * Math.sin(y) * d, -Math.cos(r) * Math.cos(y) * d, -Math.sin(r) * d];
  }

  /** the recorder's stair steps per client: {t, from, amount}. The demo has no step event (pm->viewChange stays in the
   *  client's prediction): a step is the height between two snapshots on the ground that the vertical velocity does not
   *  explain (on a ramp the velocity follows the plane, on stairs it is level), at least cg_viewZSmoothingMin, at most a
   *  step (18 units: a teleport or a mantle is none) */
  stepsOf(cl) {
    const C = this.steps || (this.steps = new Map());
    let S = C.get(cl);
    if (S) return S;
    S = { t: [], from: [], amount: [] };
    C.set(cl, S);
    const W = this.rec && this.rec.W, P = this.M.d.positions[cl];
    if (!W || !P) return S;
    // (the recorder's rows stand at their command time, build.js recorderTrack: P.snap has the snapshot times his
    // player state rows are stored under, P.archive his client's own frames between two rows)
    const T = P.snap || P.t, A = P.archive;
    // (the height moved, and more than the velocity says - a standing player keeps a small velocity into the ground)
    const add = (t, from, dz, vz) => {
      const a = dz - vz * (t - from) / 1000, step = Math.sign(dz) * Math.min(Math.abs(dz), Math.abs(a));
      if (a * dz > 0 && Math.abs(step) >= STEP_MIN && Math.abs(dz) <= STEP_SIZE) { S.t.push(t); S.from.push(from); S.amount.push(step); }
    };
    let j = 0, prev = null;
    for (let i = 0; i < W.t.length; i++) {
      if (W.client[i] !== cl) { prev = null; continue; }
      while (j < T.length && T[j] < W.t[i]) j++;
      if (j >= T.length) break;
      if (T[j] !== W.t[i]) { prev = null; continue; }
      if (prev && W.ground[i] !== NO_GROUND && W.ground[prev.i] !== NO_GROUND && W.t[i] - W.t[prev.i] <= 100) {
        let k = A ? lower(A.t, P.t[prev.j]) : -1;
        // his client's frames: the step is the height of one of them (8 ms), as his game saw it
        if (k >= 0 && A.link[k]) for (; A.link[k] && A.t[k + 1] <= P.t[j]; k++) add(A.t[k + 1], A.t[k], A.z[k + 1] - A.z[k], (A.vz[k] + A.vz[k + 1]) / 2);
        else add(P.t[j], P.t[prev.j], P.z[j] - prev.z, (W.vz[i] + W.vz[prev.i]) / 2);
      }
      prev = { i, j, z: P.z[j] };
    }
    return S;
  }

  /** the height added to the first-person eye at t: the recorder's stair steps spread over cg_viewZSmoothingTime
   *  (CG_PredictPlayerState + CG_SmoothCameraZ: the eye keeps its height and follows a step within 100 ms, at most
   *  cg_viewZSmoothingMax behind - the game does so live, its demo playback does not). While the snapshots' interpolation
   *  already rises towards a step, that rise is held back too */
  stepOffset(cl, t) {
    const S = this.stepsOf(cl);
    if (!S.t.length) return 0;
    const k = lower(S.t, t);
    let off = 0;
    for (let i = k; i >= 0 && t - S.t[i] < STEP_MS; i--) off -= S.amount[i] * (1 - (t - S.t[i]) / STEP_MS);
    if (k + 1 < S.t.length && t > S.from[k + 1]) off -= S.amount[k + 1] * (t - S.from[k + 1]) / (S.t[k + 1] - S.from[k + 1]);
    return Math.max(-STEP_MAX, Math.min(STEP_MAX, off));
  }

  /** the recorder's hits: ps.damageEvent changed with a damageCount (CG_CheckPlayerstateEvents -> CG_DamageFeedback) */
  hitsOf(cl) {
    const C = this.hits || (this.hits = new Map());
    let L = C.get(cl);
    if (L) return L;
    L = { t: [], count: [], yaw: [], pitch: [] };
    C.set(cl, L);
    const H = this.M.d.psHud;
    for (let i = 1; H && i < H.t.length; i++) {
      if (H.client[i] !== cl || H.client[i - 1] !== cl || H.damageEvent[i] === H.damageEvent[i - 1] || !H.damageCount[i]) continue;
      L.t.push(H.t[i]); L.count.push(H.damageCount[i]); L.yaw.push(H.damageYaw[i]); L.pitch.push(H.damagePitch[i]);
    }
    return L;
  }

  /** the recorder's flinch when hit (CG_DamageFeedback, BG_CalculateView_DamageKick): the kick is the damage x bg_viewKickScale
   *  0.2 (5 .. 90) along the view - pitch by the damage direction's share forward, roll by its share to the left (no
   *  direction: pitch up by all of it) - rising over 100 ms and falling over the next 400 ms (GetLeanFraction), half as much at
   *  full ADS (x (1 + ADS / 2) with a scope) -> [pitch, roll] (degrees) or null */
  damageKick(cl, t, entryOf) {
    const L = this.hitsOf(cl), k = lower(L.t, t);
    if (k < 0 || t - L.t[k] >= 500) return null;
    const M = this.M, dt = t - L.t[k], A = M.d.psAim, r = A ? lower(A.t, t) : -1, ads = r >= 0 && A.client[r] === cl ? A.ads[r] : 0;
    const lf = f => f * (2 - Math.abs(f)), s0 = M.sampleAt(cl, t), e = s0 ? entryOf(M.weaponName(s0.weapon, t)) : null;
    let scale = 1 - 0.5 * ads;
    if (ads && e && e.params && e.params.overlayReticle && e.params.overlayReticle !== 'none') scale *= 1 + 0.5 * ads;
    const v = dt < 100 ? scale * lf(dt / 100) : (1 - lf((dt - 100) / 400)) * scale;
    const kick = Math.min(90, Math.max(5, L.count[k] * 0.2));
    if (L.yaw[k] === 255 && L.pitch[k] === 255) return [-kick * v, 0];
    const s = M.sampleAt(cl, L.t[k]);
    if (!s) return null;
    const D2 = Math.PI / 180, dy = L.yaw[k] / 255 * 360 * D2, dp = L.pitch[k] / 255 * 360 * D2;
    const dir = [Math.cos(dp) * Math.cos(dy), Math.cos(dp) * Math.sin(dy), -Math.sin(dp)];
    const vy = s.yaw * D2, vp = s.pitch * D2;
    const fw = [Math.cos(vp) * Math.cos(vy), Math.cos(vp) * Math.sin(vy), -Math.sin(vp)], left = [-Math.sin(vy), Math.cos(vy), 0];
    const kp = (dir[0] * fw[0] + dir[1] * fw[1] + dir[2] * fw[2]) * kick, kr = -kick * (dir[0] * left[0] + dir[1] * left[1]);
    return [kp * v, kr * v];
  }

  /** the first-person camera's bob at t (CG_OffsetFirstPersonView: BG_GetVerticalBobFactor / HorizontalBobFactor; the
   *  bob's cycle and amplitudes: bobInput) -> {up, right} (units). Promod sets bg_bobMax 0: none there */
  viewBob(cl, t, s, bobMax) {
    if (!bobMax) return null;
    const M = this.M, ri = this.recorderRow(cl, t), W = ri >= 0 ? this.rec.W : null, B = this.bobInput(cl, t, s);
    let speed;
    if (W) {
      const f = this.rowShare(cl, ri, t), nx = f ? ri + 1 : -1;
      speed = Math.hypot(W.vx[ri] + (nx > 0 ? (W.vx[nx] - W.vx[ri]) * f : 0), W.vy[ri] + (nx > 0 ? (W.vy[nx] - W.vy[ri]) * f : 0));
    } else {
      const a = M.sampleAt(cl, t - 50);
      speed = a ? Math.hypot(s.x - a.x, s.y - a.y) * 20 : 0;
    }
    return { up: bobVertical(B.cycle, Math.min(bobMax, speed * B.amp[1])), right: bobHorizontal(B.cycle, Math.min(bobMax, speed * B.amp[0])) };
  }

  /** the landing dip (units, <= 0) of client cl's view at t (CG_EntityEvent EV_LANDING / EV_LANDING_PAIN,
   *  CG_CalcViewValues): the event's parameter, or with fall damage 4 + (h - 12) / 26 x 4 (at most 24) of the
   *  fall height h (bg_fallDamageMinHeight / MaxHeight 128 / 300) - down over 150 ms, back over 300 ms */
  landDip(cl, t) {
    let L = this.lands;
    if (!L) {
      L = this.lands = new Map();
      for (const r of (this.M.d.sounds3d && this.M.d.sounds3d.events) || []) {
        const ev = r[2];
        let change = null;
        if (ev > 77 && ev < 105) change = -r[3];
        else if (ev > 106 && ev < 134) {
          const h = r[3] * 0.01 * (300 - 128) + 128;
          const dip = h > 12 ? Math.min(24, Math.floor((h - 12) / 26 * 4 + 4)) : 0;
          if (dip > 0) change = -dip;
        }
        if (change == null) continue;
        let a = L.get(r[1]); if (!a) L.set(r[1], a = { t: [], c: [] });
        a.t.push(r[0]); a.c.push(change);
      }
    }
    const a = L.get(cl);
    if (!a) return 0;
    const k = lower(a.t, t);
    if (k < 0) return 0;
    const d = t - a.t[k];
    if (d <= 0 || d >= 450) return 0;
    return a.c[k] * (d < 150 ? d / 150 : 1 - (d - 150) / 300);
  }

  /** the eye's height over the origin of client cl at t: the recorder's view height (interpolated), else
   *  the stance's (60 / 40 / 11) moving over PM_GetViewHeightLerpTime (200 ms; 400 ms to prone and up from
   *  prone to crouched) */
  eyeHeight(cl, t, s) {
    const H = x => x.prone ? 11 : x.crouch ? 40 : 60;
    const ri = this.recorderRow(cl, t), A2 = this.M.d.psAim;
    if (ri >= 0 && A2 && ri < A2.t.length) {
      let vh = A2.vh[ri];
      if (ri + 1 < A2.t.length) vh += (A2.vh[ri + 1] - vh) * this.rowShare(cl, ri, t);
      return vh;
    }
    const Ps = this.M.d.positions[cl], to = H(s);
    if (!Ps) return to;
    const i = lower(Ps.t, t);
    let j = i;
    const PF = window.C4.collect.PF, flag = k => (Ps.flags[k] & PF.PRONE) ? 11 : (Ps.flags[k] & PF.CROUCH) ? 40 : 60;
    while (j > 0 && flag(j - 1) === to && t - Ps.t[j - 1] < 1000) j--;
    if (j <= 0 || flag(j - 1) === to) return to;
    const from = flag(j - 1), since = t - (Ps.t[j - 1] + Ps.t[j]) / 2;
    const dur = to === 11 ? 400 : to === 40 ? (from === 11 ? 400 : 200) : 200;
    return from + (to - from) * clamp01(since / dur);
  }

  /** the gun kick's angles at t (deg, added to the gun's pitch and yaw) -> [pitch, yaw].
   *  A shot adds to the kick's speed (BG_WeaponFireRecoil, bg_weapons.cpp:3599-3613): a random value in the weapon
   *  file's hip range, in the ADS range once the sights' fraction is above 0 (the demo does not hold the game's random
   *  numbers: one per shot from its time), x the reduced kick's percent for the burst's first *ReducedKickBullets
   *  shots (weaponRestrictKickTime, PM_Weapon_StartFiring bg_weapons.cpp:2761). Between the shots
   *  BG_CalculateWeaponPosition_GunRecoil (4000-4076) steps both angles (kickStep) every client frame, in steps of at
   *  most 5 ms: acceleration, speed cap and decays between the hip and ADS values by the sights' fraction, the offsets
   *  capped at gunMaxPitch / gunMaxYaw; only a weapon that aims down its sights kicks.
   *  The kick carries its state from shot to shot, and the game's result depends on its frames (the pull back is
   *  stiff: the small swings about zero differ with the frame length). Here: frames of CLIENT_FRAME_MS (125 a second,
   *  the usual one) from each shot's time, stepped from the first shot of the chain - the shots less than
   *  KICK_REST_MS apart, before which the kick is at rest; the state after every shot is kept (the same whichever
   *  time asks for it first), so a time is stepped from its last shot only.
   *  rec: the recorder's shots (the starts of his fire animations, recorderRuns), else the player's shot events */
  kick(cl, t, P, rec) {
    if (!(P.aimDownSight > 0)) return [0, 0];
    const S = rec ? this.recorderShots(cl) : this.shotsOf(cl);
    const k = lower(S, t);
    if (k < 0 || t - S[k] >= KICK_REST_MS) return [0, 0];
    let byP = this.kicks.get(P);
    if (!byP) this.kicks.set(P, byP = new Map());
    let K = byP.get(cl * 2 + (rec ? 1 : 0));
    if (!K) byP.set(cl * 2 + (rec ? 1 : 0), K = { o: new Float64Array(4 * S.length), done: new Uint8Array(S.length), nth: new Uint8Array(S.length) });
    const g = n => P[n] || 0, mix = (n, f) => g('hipGunKick' + n) + (g('adsGunKick' + n) - g('hipGunKick' + n)) * f;
    const frac = tm => (rec ? this.adsRecorder(cl, tm) || 0 : this.adsOther(cl, tm, P));
    const o = this.scratchK || (this.scratchK = new Float64Array(4));
    // from a (ms) to b: the client's frames (the last one shorter), each in steps of at most 5 ms; done when both
    // angles are at rest
    const run = (a, b) => {
      for (let tm = a; tm < b;) {
        const frame = Math.min(CLIENT_FRAME_MS, b - tm), f = frac(tm + frame);
        const acc = mix('Accel', f), smax = mix('SpeedMax', f), sd = mix('SpeedDecay', f), st = mix('StaticDecay', f);
        for (let left = frame; left > 1e-9;) {
          const dt = Math.min(KICK_STEP_MS, left) / 1000, stop = kickStep(o, 0, dt, g('gunMaxPitch'), acc, smax, sd, st);
          if (kickStep(o, 1, dt, g('gunMaxYaw'), acc, smax, sd, st) && stop) return;
          left -= KICK_STEP_MS;
        }
        tm += frame;
      }
    };
    // the chain's shots up to k whose state is not kept yet
    let j = k;
    while (!K.done[j] && j > 0 && S[j] - S[j - 1] < KICK_REST_MS) j--;
    for (; j <= k; j++) {
      if (K.done[j]) continue;
      const chained = j > 0 && S[j] - S[j - 1] < KICK_REST_MS, f = frac(S[j]), pre = f > 0 ? 'adsGunKick' : 'hipGunKick', full = f === 1 ? 'adsGunKick' : 'hipGunKick';
      if (chained) { o.set(K.o.subarray(4 * j - 4, 4 * j)); run(S[j - 1], S[j]); } else o.fill(0);
      // (a burst: the shots that follow each other at the weapon's fire time)
      K.nth[j] = chained && S[j] - S[j - 1] < g('fireTime') * 1500 + 60 ? Math.min(255, K.nth[j - 1] + 1) : 1;
      const less = K.nth[j] <= g(full + 'ReducedKickBullets') ? g(full + 'ReducedKickPercent') * 0.01 : 1;
      o[2] += (g(pre + 'PitchMin') + (g(pre + 'PitchMax') - g(pre + 'PitchMin')) * hash01(Math.round(S[j]) * 7 + cl)) * less;
      o[3] += (g(pre + 'YawMin') + (g(pre + 'YawMax') - g(pre + 'YawMin')) * hash01(Math.round(S[j]) * 13 + cl)) * less;
      K.o.set(o, 4 * j); K.done[j] = 1;
    }
    o.set(K.o.subarray(4 * k, 4 * k + 4));
    run(S[k], t);
    return [o[0], o[1]];
  }

  /** the times of client cl's shots (his shot events) */
  shotsOf(cl) {
    const key = 'shots' + cl;
    if (!this[key]) {
      const a = [];
      for (const r of this.M.d.weapEvents || []) if (r[1] === cl && SHOT_EVENTS.has(r[2])) a.push(r[0]);
      this[key] = Int32Array.from(a);
    }
    return this[key];
  }

  /** the times of the recorder's shots while he follows client cl: the starts of the fire animations of the weapon in
   *  hand (recorderRuns: to the client frame, where the shot events only have their snapshot's time) */
  recorderShots(cl) {
    const C = this.recShots || (this.recShots = new Map());
    let S = C.get(cl);
    if (!S) {
      const R = this.rec.runs, W = this.rec.W, a = [];
      for (let r = 0; r < R.n; r++) { const i = R.first[r], x = R.key[r]; if (W.client[i] === cl && W.state[i] === 5 && (x === 2 || x === 3 || x === 5 || x === 6)) a.push(R.start[r]); }
      C.set(cl, S = Float64Array.from(a));
    }
    return S;
  }

  /** the crosshair's spread (deg): BG_GetSpreadForWeapon's stance minimum and maximum by the view height, between them
   *  aimSpreadScale (CG_CalcReticleSpread) - the recorder's from the player state, interpolated between the
   *  snapshots with his spread override and the steady aim perk; the others' simulated (gunFollow) */
  spread(cl, t, s, W, ri, P) {
    const v = k => P[k] || 0, A2 = this.M.d.psAim, rec = W && A2 && ri < A2.t.length;
    const vh = this.eyeHeight(cl, t, s);
    let mn, mx;
    if (vh <= 40) { const f = clamp01((vh - 11) / 29); mn = v('hipSpreadProneMin') + (v('hipSpreadDuckedMin') - v('hipSpreadProneMin')) * f; mx = v('hipSpreadProneMax') + (v('hipSpreadDuckedMax') - v('hipSpreadProneMax')) * f; }
    else { const f = clamp01((vh - 40) / 20); mn = v('hipSpreadDuckedMin') + (v('hipSpreadStandMin') - v('hipSpreadDuckedMin')) * f; mx = v('hipSpreadDuckedMax') + (v('hipSpreadMax') - v('hipSpreadDuckedMax')) * f; }
    let scale;
    if (rec) {
      const f = ri + 1 < A2.t.length ? this.rowShare(cl, ri, t) : 0, n = f ? ri + 1 : ri;
      scale = (A2.aim[ri] + (A2.aim[n] - A2.aim[ri]) * f) / 255;
      const so = A2.spreadOverrideState[ri];                     // PSOS_RESETTING 1, PSOS_ENABLED 2
      if (so === 2) mn = mx = A2.spreadOverride[ri]; else if (so === 1) mx = A2.spreadOverride[ri];
      if (A2.perks[ri] & 2) { mn *= 0.65; mx *= 0.65; }          // perk_weapSpreadMultiplier
    } else scale = (this.simNow ? this.simNow.aim : 0) / 255;
    this.lastScale = scale;
    return (mx - mn) * scale + mn;
  }
}
