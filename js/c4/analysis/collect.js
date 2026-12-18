/* One pass over the demo: collects the raw facts the analysis needs.
 * Times are absolute server times here; build.js converts them to "ms since
 * the first snapshot".
 * Parser and analysis come from the 2D demo viewer this project started from; what this project
 * added to them for its 3D view is marked "3D viewer:". Comments that cite that viewer's own
 * documents (its ANALYSIS.md, its Python reference parser) point into its repository - those files
 * are not part of this project. */
C4.define('collect', function (C4) {
  'use strict';
  const { u2f } = C4.msg;
  const { PS_INDEX, CS_INDEX } = C4.delta;
  const K = C4.constants;
  const { decode, BigConfigString } = C4.servercmd;

  // entityState word offsets (as in the 2D viewer's Python reference parser, states.py)
  const E_TYPE = 1, E_EFLAGS = 2, E_POS_TRTYPE = 3, E_POS_TRTIME = 4, E_POS = 6, E_VEL = 9,
    E_APOS = 15, E_U0 = 21, E_OTHER = 29, E_ATTACKER = 30, E_CLIENTNUM = 35, E_EVENTPARM = 39,
    E_EVENTSEQ = 40, E_EVENTS = 41, E_EVENTPARMS = 45, E_WEAPON = 49, E_SURFTYPE = 33, E_UN1 = 53, E_UN2 = 54,
    E_INDEX = 34,                       // model index (config string MODELS + index)
    E_WEAPONMODEL = 50,                 // the world model variant of the weapon (worldModel[n]: camouflage)
    E_SOLID = 38;
  // 3D viewer: an entity whose solid is SOLID_BMODEL (0xFFFFFF) is a brush model - its index is the
  // map's inline brush model, not a config string model (CG_ScriptMover: R_GetBrushModel(index)); named
  // '*index' like the map's entity string, never looked up among the XModels
  const SOLID_BMODEL = 0xFFFFFF;
  // the bomb (Search & Destroy; the 2D viewer's ANALYSIS.md 3.11): the script model of the bomb lying on the
  // ground / planted, and the compass objectives of the player state
  const BOMB_MODEL_RE = /^prop_suitcase_bomb/;
  const BOMB_OBJ_ICON = 'compass_waypoint_bomb';
  const SITE_OBJ_RE = /^compass_waypoint_(?:defend|defuse)_([ab])$/;
  const SURF_FLESH = 7;
  const CODTV_HITLOC = [null, 'helmet', 'head', 'neck', 'torso_upper', 'torso_lower',
    'right_arm_upper', 'left_arm_upper', 'right_arm_lower', 'left_arm_lower', 'right_hand', 'left_hand',
    'right_leg_upper', 'left_leg_upper', 'right_leg_lower', 'left_leg_lower', 'right_foot', 'left_foot', 'gun'];
  const IMPACT_VICTIM_DIST = 80;    // bullet impact -> nearest player within this distance = victim (≈)
  // CODTV hit through a wall: the shot's start is where the bullet left the wall - on the line from the shooter's eye
  // (standing: 60 over his origin) to the impact, the detour through it at most this many units
  const CODTV_EYE = 60, CODTV_DETOUR = 24;
  // a CODTV record's impact and the victim's place on the client: the server's hit is lag-compensated (the victim where the
  // shooter saw him), so a running or falling victim's impact lies up to ~100 units from it (measured: 80 - 96 on the x64
  // demos, every one confirmed by the victim's health where the demo has it)
  const CODTV_VICTIM_DIST = 128;
  const EXPLOSIONS = new Set([K.EV.GRENADE_EXPLODE, K.EV.FLASHBANG_EXPLODE, K.EV.CUSTOM_EXPLODE,
    K.EV.CUSTOM_EXPLODE_NOMARKS, K.EV.ROCKET_EXPLODE, K.EV.ROCKET_EXPLODE_NOMARKS]);
  // own-kill metrics (ownKills.js): a shot of a player, and every event of a player that makes a sound
  const SHOT_EVENTS = new Set([26, 27, 38]);                // fire_weapon, fire_weapon_lastshot, fire_weapon_mg42
  const SOUND_EVENTS = new Set([9, 15, 16, 17, 18, 19, 20, 21, 23, 26, 27, 28, 30, 31, 32, 33, 35, 36, 37, 38,
    72, 73, 74, 75, 76]);                                    // item pickup, reload, weapon raise / put away, shots,
  const isSoundEvent = ev => SOUND_EVENTS.has(ev) || (ev >= 77 && ev < 135);   // melee, grenade, footsteps, jump; landing (+ pain)
  // 3D viewer (the 3D view's sounds, CG_EntityEvent): the player events that play a sound - foliage,
  // sound alias, reload / raise / put away / pull back, shots, rechamber, melee, footsteps, jump, landings
  // (+ item / ammo pickup, the dry fire of no ammo, the recorder's offhand prepare / use: pin pull and throw)
  const SND_PLAYER_EVENTS = new Set([1, 3, 4, 9, 10, 11, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28, 30, 32, 33, 35, 36, 38]);
  const isSndPlayerEvent = ev => SND_PLAYER_EVENTS.has(ev) || (ev >= 72 && ev < 135);
  const EV_SOUND_ALIAS = 3, EV_SOUND_ALIAS_AS_MASTER = 4, E_LOOPSOUND = 32;
  const PSI = {
    client: PS_INDEX['ClientNum'], pmType: PS_INDEX['pm_type'], eFlags: PS_INDEX['eFlags'], commandTime: PS_INDEX['commandTime'],
    weapon: PS_INDEX['weapon'], ox: PS_INDEX['origin[0]'], oy: PS_INDEX['origin[1]'],
    oz: PS_INDEX['origin[2]'], pitch: PS_INDEX['viewangles[0]'], yaw: PS_INDEX['viewangles[1]'],
    damageEvent: PS_INDEX['damageEvent'], damageYaw: PS_INDEX['damageYaw'], damageCount: PS_INDEX['damageCount'],
    eventSeq: PS_INDEX['eventSequence'], events: [0, 1, 2, 3].map(i => PS_INDEX['events[' + i + ']']),
    eventParms: [0, 1, 2, 3].map(i => PS_INDEX['eventParms[' + i + ']']), perks: PS_INDEX['perks'],
    viewHeight: PS_INDEX['viewHeightCurrent'], aimSpread: PS_INDEX['aimSpreadScale'], weaponPos: PS_INDEX['fWeaponPosFrac'],
    spreadOverride: PS_INDEX['spreadOverride'], spreadOverrideState: PS_INDEX['spreadOverrideState'],
    legsAnim: PS_INDEX['legsAnim'], torsoAnim: PS_INDEX['torsoAnim'],
    moveDir: PS_INDEX['movementDir'], lean: PS_INDEX['leanf'], torsoPitch: PS_INDEX['fTorsoPitch'], waistPitch: PS_INDEX['fWaistPitch'],
    // 3D viewer (the first-person view model): the weapon's animation and state, the movement
    weapAnim: PS_INDEX['weapAnim'], weaponState: PS_INDEX['weaponstate'], weaponTime: PS_INDEX['weaponTime'], weaponDelay: PS_INDEX['weaponDelay'],
    bobCycle: PS_INDEX['bobCycle'], vx: PS_INDEX['velocity[0]'], vy: PS_INDEX['velocity[1]'], vz: PS_INDEX['velocity[2]'],
    groundEnt: PS_INDEX['groundEntityNum'], pmFlags: PS_INDEX['pm_flags'], weapFlags: PS_INDEX['weapFlags'], shotCount: PS_INDEX['weaponShotCount'],
    offhand: PS_INDEX['offHandIndex'], holdBreath: PS_INDEX['holdBreathScale'], grenadeTimeLeft: PS_INDEX['grenadeTimeLeft'],
    shockIndex: PS_INDEX['shellshockIndex'], shockTime: PS_INDEX['shellshockTime'], shockDuration: PS_INDEX['shellshockDuration'],
    // 3D viewer (the first-person HUD): the damage state, the cursor hints, the equipped special grenade
    // (damageEvent, damageYaw and damageCount: above)
    damagePitch: PS_INDEX['damagePitch'], damageDuration: PS_INDEX['damageDuration'], flinch: PS_INDEX['flinchYawAnim'],
    mantle: PS_INDEX['mantleState.flags'], cursorHint: PS_INDEX['cursorHint'], cursorHintString: PS_INDEX['cursorHintString'], offhandSecondary: PS_INDEX['offhandSecondary'],
    // the viewer's Player HP (hpOverlay.js): whose player state it is - otherFlags 4 his own (POF_PLAYER), 2 | 8 followed by the
    // recorder, 2 alone a kill cam (SpectatorClientEndFrame) - and the movement type (0 / 1 alive, 7 / 8 dead, 4 spectator, 5 intermission)
    otherFlags: PS_INDEX['otherFlags']
  };
  // 3D viewer: the player events of the weapon (the first-person view model): item pickup .. fire_weapon_mg42
  // (reload, raise / put away, shots, rechamber, melee swipe / hit / miss, offhand) - every player
  const WEAP_EVENTS_FIRST = 9, WEAP_EVENTS_LAST = 38;
  // 3D viewer: the player's animations (indices into the game's "multiplayer" anim tree, bit 0x200
  // toggles on a restart of the same animation), entity state fields legsAnim / torsoAnim
  const E_LEGS = 51, E_TORSO = 52;
  // ... and what the game's angle controllers use (bg_animation_mp.cpp BG_PlayerAngles): the movement
  // direction relative to the view (degrees, signed 8 bit), the lean (-1 .. 1) and the prone
  // body / waist pitch; player entities only (the lerp union of a player)
  const E_LEAN = 21, E_MOVEDIR = 22, E_TORSOPITCH = 55, E_WAISTPITCH = 56;
  const CSI_TEAM = CS_INDEX['team'];
  // 3D viewer: the character of a player = body model + attached models (head, gear), indices into the model config strings
  const CSI_MODEL = CS_INDEX['modelindex'];
  const CSI_ATTACH = [0, 1, 2, 3, 4, 5].map(i => CS_INDEX['attachModelIndex[' + i + ']']);
  const R = v => Math.round(v * 10) / 10;

  /* position flags */
  const PF = { TRANSMITTED: 1, CROUCH: 2, PRONE: 4, FIRING: 8, DEAD: 16, FROM_PS: 32 };

  class PosTrack {
    constructor() {
      this.t = []; this.x = []; this.y = []; this.z = []; this.yaw = []; this.pitch = []; this.flags = []; this.weapon = [];
      this.legs = []; this.torso = []; this.moveDir = []; this.lean = []; this.torsoPitch = []; this.waistPitch = [];
      // the recorder's own rows only (doPlayerState): {row (index of the row), ct (its commandTime), frame (its archive frame or -1)}
      this.cmd = null;
    }
    /** (yaw / pitch in full precision: rounded to 0.1 degree a slow turn through a scope - 15 degrees of view - stepped
     *  by up to 5 pixels at every snapshot) */
    push(t, x, y, z, yaw, pitch, flags, weapon, legs, torso, moveDir, lean, torsoPitch, waistPitch) {
      this.t.push(t); this.x.push(x); this.y.push(y); this.z.push(z);
      this.yaw.push(yaw); this.pitch.push(pitch); this.flags.push(flags); this.weapon.push(weapon);
      this.legs.push(legs | 0); this.torso.push(torso | 0);
      this.moveDir.push(moveDir | 0); this.lean.push(lean || 0); this.torsoPitch.push(torsoPitch || 0); this.waistPitch.push(waistPitch || 0);
    }
  }

  /* 3D viewer: the recorder's client archive frames (demo record type 1, docs/findings.md): what his client predicted
   * for the frame of each packet it sent - origin, velocity, view angles, bob cycle and movement direction under the
   * command time of that frame (CG_PredictPlayerState -> CL_SetUserCmdOrigin, cgame_mp/cg_predict_mp.cpp:107; kept by
   * CL_WritePacket -> CL_SavePredictedOriginForServerTime, client_mp/cl_input.cpp:254, cl_parse_mp.cpp:47-97). At
   * cl_maxpackets 125 that is a frame every 8 ms - 100,000 and more per demo, so columns that grow instead of objects.
   * A snapshot whose player state comes without origin and angles is completed from the frame of its commandTime
   * (delta.js readDeltaPlayerState); build.js keeps the frames between two such snapshots as the recorder's own track. */
  class ArchiveFrames {
    constructor() {
      this.n = 0;
      this.ct = new Int32Array(0);
      this.x = new Float32Array(0); this.y = new Float32Array(0); this.z = new Float32Array(0);
      this.yaw = new Float32Array(0); this.pitch = new Float32Array(0); this.vz = new Float32Array(0);
      this.bob = new Uint8Array(0); this.moveDir = new Int8Array(0);
    }
    add(fr) {
      const i = this.n++;
      if (i === this.ct.length) {
        for (const k of ['ct', 'x', 'y', 'z', 'yaw', 'pitch', 'vz', 'bob', 'moveDir']) {
          const a = new this[k].constructor(Math.max(4096, 2 * i));
          a.set(this[k]);
          this[k] = a;
        }
      }
      this.ct[i] = fr.serverTime;
      this.x[i] = fr.origin[0]; this.y[i] = fr.origin[1]; this.z[i] = fr.origin[2];
      this.pitch[i] = fr.angles[0]; this.yaw[i] = fr.angles[1]; this.vz[i] = fr.velocity[2];
      this.bob[i] = fr.bobCycle; this.moveDir[i] = fr.movementDir;
    }
    /** the frame a player state of command time ct with this origin was completed from: the newest one at or before ct
     *  among the client's last 256 (CL_GetPredictedOriginForServerTime, cl_parse_mp.cpp:99-134) - its index, or -1
     *  unless it is of exactly that time and origin */
    find(ct, x, y, z) {
      for (let i = this.n - 1; i >= 0 && i >= this.n - 256; i--) {
        if (this.ct[i] > ct) continue;
        return this.ct[i] === ct && this.x[i] === x && this.y[i] === y && this.z[i] === z ? i : -1;
      }
      return -1;
    }
  }

  function createCollector() {
    const c = {
      protocol: 1,
      gamestate: null,
      cs: new Map(),                // current config strings
      csInitial: null,
      gamestates: [],               // {t (null = start), configstrings} - one per map load
      csChanges: [],                // {t, index, old, value}
      commands: [],                 // {t, seq, text, d}
      names: new Map(),             // client -> {name, clantag}
      nameHistory: [],              // {t, client, name, clantag, source}
      teamTimeline: [],             // {t, client, team}
      modelTimeline: [],            // {t, client, model, attach: [model indices]} (3D viewer)
      corpses: [],                  // {num, client, t0, t1, x, y, z, yaw, legs, torso, states} player corpse entities (3D viewer)
      weaponModels: [],             // [t, client, weaponModel] on every change of a player's weapon model variant (3D viewer)
      slotEvents: [],               // {t, client, kind: 'connected'|'disconnected'}
      kills: [],
      tracks: new Map(),            // client -> PosTrack
      grenades: new Map(),          // key -> grenade
      grenadeOrder: [],
      detonations: [],              // unmatched detonations
      scoreboards: [],              // {t, axis, allies, limit, entries}
      issues: [],
      firstTime: null, lastTime: null,
      snapshots: 0,
      snapTimes: new Int32Array(4096), snapN: 0,   // every snapshot's server time (frame stepping: build.js snapTimes)
      povTimeline: [],              // {t, client} changes of the followed client
      // player state of the followed client whenever health / damage counter / client / pm type /
      // weapon changes: {t, client, health (stats[0]), damageEvent, damageYaw, damageCount, pmType, weapon}
      povStates: [],
      // 3D viewer: the recorder's player state commandTime per snapshot [t, commandTime] - the seed of
      // the bullet spread the client guesses for other players' shots (CG_BulletEndpos)
      psCommandTimes: [],
      // 3D viewer: the recorder's weapon per snapshot: [t, client, weapAnim, weaponstate, weaponTime,
      // weaponDelay, bobCycle, vx, vy, vz, groundEntityNum, pm_flags, weapFlags, weaponShotCount, weapon, offHandIndex]
      psWeapon: [],
      // ... and every player's weapon events [t, client, event, eventParm, weapon]
      weapEvents: [],
      // 3D viewer: what the recorder's client fires its own shots with (DrawBulletImpacts for the
      // player state's client): [t, client, aimSpreadScale, fWeaponPosFrac, viewHeightCurrent, leanf,
      // perks, spreadOverride, spreadOverrideState] per snapshot
      psAim: [],
      psHud: [],                    // 3D viewer: the recorder's HUD state per snapshot (see doPlayerState)
      // 3D viewer: the events that show the HUD's invalid command hint (CG_SetInvalidCmdHint, cgame/cg_event.cpp): [t, client,
      // event, eventParm] - EV_STANCE_FORCE_CROUCH / PRONE (7 / 8, parm 1 stand / 2 crouch blocked), EV_NO_FRAG_GRENADE_HINT (67),
      // EV_NO_SPECIAL_GRENADE_HINT (68)
      cmdHints: [],
      psHudRef: [],                 // 3D viewer: per psHud row its entry of hudStates
      psObjRef: [],                 // 3D viewer: per psHud row its entry of objStates
      objStates: [],                // 3D viewer: the compass objectives: [[x, y, z, icon, entNum, teamNum], ...]
      hudElems: [],                 // 3D viewer: the distinct HUD elements (arrays by C4.delta.HUD_INDEX)
      hudStates: [],                // 3D viewer: the element lists (indices into hudElems) in the game's order
      psAmmo: [],                   // 3D viewer: [t, 0 ammo / 1 clip, slot, value] on every change
      hitMarks: [],                 // 3D viewer: the scripts' hit marker HUD element on every change (see doHitMarks)
      shocks: [],                   // 3D viewer: the followed client's shell shocks {client, start, duration, name}
      hitsTaken: [],                // EV_BULLET_HIT_CLIENT_*: {t, victim, attacker, weapon}
      // 3D viewer (the 3D view's effects): every bullet impact the POV received (EV_BULLET_HIT temp
      // entities): [t, x, y, z, normal (DirToByte), surface type, weapon, impact flags (un1), shooter], and
      // every scripted effect (EV_PLAY_FX): [t, x, y, z, pitch, yaw, roll, effect id (CS_EFFECT_NAMES + id)]
      impacts: [], playFx: [], scriptEnts: [],
      items: [],                    // 3D viewer: the weapons lying on the ground (ET_ITEM), as scriptEnts
      quakes: [],                   // 3D viewer: EV_EARTHQUAKE [t, x, y, z, scale, radius, duration ms]
      // the sounds (sound.js): player events [t, client, event, eventParm, weapon, quiet (specialty_quieter, POV
      // only)]; the other entities' sound events (sound alias, grenade bounce) [t, entity, event, eventParm,
      // weapon, x, y, z, surfType]; looping entity sounds {num, index (CS_SOUNDALIASES + index), t0, t1, x, y, z}
      sndEvents: [], sndEntEvents: [], loopSounds: [],
      // EV_BULLET_HIT on flesh shot by the POV: {t, weapon, headshot, lethal, victim (nearest player) | null, dist}
      povImpacts: [],
      /* CODTV: a player hit whose un2 carries the damage. Byte 0 is 1, byte 1 is the hit location,
       * the high 16 bits are the damage, attackerEntityNum is the victim. Only a shot whose start
       * sits next to the shooter (or, through a wall, on the line to the impact) and whose impact sits at
       * the victim is kept, so a stock demo's leftover un2 is not a hit. A stock server's own event for a player hit
       * (PlayerCmd_finishPlayerDamage: surfType flesh, to every client but the victim) leaves un2 at 0.
       * {t, shooter, victim, damage (raw: before the victim's health), hitloc, weapon, x, y, z, through (the shot came
       * through a wall or a player)} */
      codtvHits: [],
      // CODTV hits whose shot start is off the shooter's line of fire (codtvPlayerHit): kept only where the player state
      // confirms them - the victim's damage counter moves in that snapshot (build.js) - {...the hit, serverTime}
      codtvUnsure: [],
      // CODTV hits with damage 0 (no damage done: a dying player, a teammate): {t, shooter, victim} - they tell that the
      // server's record has the shot (combat.js / hits.js: a stock hit event without a CODTV record is one it missed)
      codtvZero: [],
      // lethal flesh impacts of every shooter: {t, shooter, weapon, head} - the weapon of headshot kills
      lethalImpacts: [],
      // per client: times of his shots by source - fire events (entity / player state ring), bullet
      // impacts he caused, clip decrements of the player state (followed client only) - and of his
      // sound events (footsteps, jumps, landings, shots, reload ...); only while he is in the snapshots
      shots: new Map(), impactShots: new Map(), ammoShots: new Map(), sounds: new Map(),
      // exact view height of the followed client (player state viewHeightCurrent): client -> {t: [], vh: []}
      psEye: new Map(),
      // the bomb as the POV sees it: change points {t, obj, site, ent} (doBomb)
      bombObs: [],
      firstArchive: null,
      archive: new ArchiveFrames()   // 3D viewer: the recorder's client frames (see ArchiveFrames)
    };
    let prevClip = null, prevClipClient = -1;
    let bombEntNow = null;          // bomb model of the current snapshot (doEntities -> doBomb)
    const addTime = (map, cl, t) => { let a = map.get(cl); if (!a) map.set(cl, a = []); if (a[a.length - 1] !== t) a.push(t); };
    const playerEvent = (cl, ev, t, parm, weapon, quiet) => {
      if (cl == null || cl >= 64) return;
      if (SHOT_EVENTS.has(ev)) addTime(c.shots, cl, t);
      if (isSoundEvent(ev)) addTime(c.sounds, cl, t);
      if (isSndPlayerEvent(ev)) c.sndEvents.push([t, cl, ev, parm | 0, weapon | 0, quiet ? 1 : 0]);
      if (ev >= WEAP_EVENTS_FIRST && ev <= WEAP_EVENTS_LAST) c.weapEvents.push([t, cl, ev, parm | 0, weapon | 0]);
      if (((ev === 7 || ev === 8) && (parm === 1 || parm === 2)) || ev === 67 || ev === 68) c.cmdHints.push([t, cl, ev, parm | 0]);
    };
    const loopRec = new Map();           // entity number -> current loop sound record (3D viewer)
    let prevPsSeq = null, prevPsEvClient = -1;
    const bigCs = new BigConfigString();
    let prevEntities = new Map();
    const ringSeq = new Map();
    const missileKey = new Map();
    const lastClientState = new Map();
    const lastWeapon = new Map();   // client -> [t, weapon]
    const lastPos = new Map();      // client -> [t, x, y, z]
    let lastPsClient = -1;
    let recorder = -1;              // the recording client's number (of the current map load)

    const track = cl => { let t = c.tracks.get(cl); if (!t) c.tracks.set(cl, t = new PosTrack()); return t; };

    function setName(client, name, clantag, t, source) {
      const prev = c.names.get(client);
      if (prev && prev.name === name && (clantag == null || prev.clantag === clantag)) return;
      c.names.set(client, { name, clantag: clantag != null ? clantag : (prev ? prev.clantag : '') });
      c.nameHistory.push({ t, client, name, clantag, source });
    }

    function csUpdate(t, index, value) {
      if (index == null) return;
      const old = c.cs.has(index) ? c.cs.get(index) : null;
      c.cs.set(index, value);
      c.csChanges.push({ t, index, old, value });
    }

    const visitor = {
      onProtocol(p) { c.protocol = p.protocol; },
      onArchive(fr) { if (c.firstArchive === null) c.firstArchive = fr.serverTime; c.archive.add(fr); },
      onGamestate(gs) {
        if (!c.gamestate) c.gamestate = gs;
        recorder = gs.clientNum;
        // every gamestate with its time (null = start of the recording): a map change loads new
        // configstrings, e.g. another weapon list (weapon indices are assigned per map load)
        c.gamestates.push({ t: gs.serverTime || null, configstrings: new Map(gs.configstrings) });
        for (const [k, v] of gs.configstrings) c.cs.set(k, v);
        if (!c.csInitial) c.csInitial = new Map(gs.configstrings);
        for (const [cl, v] of gs.clients) setName(cl, v.name, v.clantag, null, 'gamestate');
        prevEntities = new Map();
        ringSeq.clear();
        missileKey.clear();
      },
      onConfigClient(cc) { setName(cc.client, cc.name, cc.clantag, cc.serverTime, 'configclient'); },
      onServerCommand(cmd) {
        const d = decode(cmd.text);
        c.commands.push({ t: cmd.serverTime, seq: cmd.seq, text: cmd.text, d });
        if (d.verb === 'd') csUpdate(cmd.serverTime, d.index, d.value);
        else if (d.verb === 'x' || d.verb === 'y' || d.verb === 'z') {
          const done = bigCs.feed(d);
          if (done) csUpdate(cmd.serverTime, done[0], done[1]);
        } else if (d.verb === 'b') {
          c.scoreboards.push({ t: cmd.serverTime, axis: d.scoreAxis, allies: d.scoreAllies, limit: d.scorelimit, entries: d.entries });
        }
      },
      onIssue(i) { c.issues.push(i); },
      onSnapshot(snap, decoder) {
        const t = snap.serverTime;
        if (c.firstTime === null) c.firstTime = t;
        c.lastTime = t;
        c.snapshots++;
        if (c.snapN === c.snapTimes.length) { const a = new Int32Array(c.snapTimes.length * 2); a.set(c.snapTimes); c.snapTimes = a; }
        c.snapTimes[c.snapN++] = t;
        // commands of the gamestate message carry time 0: move them to the first snapshot
        doClients(snap, decoder, t);
        doPlayerState(snap, t);
        doEntities(snap, decoder, t);
        doBomb(snap, t);
      }
    };

    /** what the POV sees of the bomb in this snapshot - one entry per change (c.bombObs):
     *  obj  = compass objective of the bomb (attacking side only): [carrier client or -1, x, y, z]
     *  site = objective at the planted bomb (both sides): [site letter, x, y, z]
     *  ent  = the bomb model lying on the ground / planted (both sides, while sent): [x, y, z] */
    let lastBombKey = null;
    function doBomb(snap, t) {
      let obj = null, site = null;
      for (const o of snap.ps.objectives) {
        if (o[0] !== 1) continue;                               // active objectives only
        const icon = c.cs.get(K.CS.SERVER_MATERIALS + o[4]);
        if (!icon) continue;
        const pos = [R(u2f(o[1])), R(u2f(o[2])), R(u2f(o[3]))];
        if (icon === BOMB_OBJ_ICON) obj = [o[5] < 64 ? o[5] : -1, ...pos];
        else { const m = SITE_OBJ_RE.exec(icon); if (m) site = [m[1].toUpperCase(), ...pos]; }
      }
      const ent = bombEntNow;
      const key = JSON.stringify([obj, site, ent]);
      if (key === lastBombKey) return;
      lastBombKey = key;
      c.bombObs.push({ t, obj, site, ent });
    }

    function doClients(snap, decoder, t) {
      const present = new Set();
      for (const { num, state } of decoder.clientsOf(snap)) {
        present.add(num);
        const prev = lastClientState.get(num);
        if (prev === state) continue;
        const team = state[CSI_TEAM];
        if (!prev) {
          c.slotEvents.push({ t, client: num, kind: 'connected' });
          c.teamTimeline.push({ t, client: num, team });
        } else if (prev[CSI_TEAM] !== team) {
          c.teamTimeline.push({ t, client: num, team });
        }
        if (!prev || prev[CSI_MODEL] !== state[CSI_MODEL] || CSI_ATTACH.some(k => prev[k] !== state[k])) {
          c.modelTimeline.push({ t, client: num, model: state[CSI_MODEL], attach: CSI_ATTACH.map(k => state[k]) });
        }
        lastClientState.set(num, state);
        // stock servers: the name is only in the client state (16 bytes)
        if (c.protocol === 1) {
          const bytes = [];
          for (const i of [0, 4, 8, 12]) {
            const w = state[CS_INDEX['netname[' + i + ']']];
            for (let b = 0; b < 4; b++) bytes.push((w >>> (8 * b)) & 255);
          }
          let s = '';
          for (const ch of bytes) { if (!ch) break; s += String.fromCharCode(ch); }
          if (s) setName(num, s, null, t, 'client_state');
        }
      }
      for (const num of Array.from(lastClientState.keys())) {
        if (!present.has(num)) {
          lastClientState.delete(num);
          c.slotEvents.push({ t, client: num, kind: 'disconnected' });
          c.teamTimeline.push({ t, client: num, team: -1 });
        }
      }
    }

    // 3D viewer (the hit marker): the scripts' damage feedback HUD element (_damagefeedback.gsc - stock and Promod: a
    // material element "damage_feedback", archived, its alpha set to 1 and faded out on every hit) - its state on
    // every change: {t, client, slot, fadeStart, fadeTime, color, fromColor (RGBA packed), x, y, w, h, alignOrg,
    // alignScreen, scaleStart, scaleTime, fromW, fromH}
    const HE = C4.delta.HUD_INDEX, lastHit = new Map();
    function doHitMarks(ps, client, t) {
      const seen = new Set();
      for (const [arr, base] of [[ps.hudArchival, 0], [ps.hudCurrent, 32]]) {
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const e = arr[i];
          if (!e || e[HE.type] !== 6 || !(e[HE.materialIndex] > 0) || c.cs.get(K.CS.SERVER_MATERIALS + e[HE.materialIndex]) !== 'damage_feedback') continue;
          const key = [e[HE.fadeStartTime], e[HE.fadeTime], e[HE['color.rgba']], e[HE['fromColor.rgba']], e[HE.x], e[HE.y], e[HE.width], e[HE.height],
            e[HE.alignOrg], e[HE.alignScreen], e[HE.scaleStartTime], e[HE.scaleTime], e[HE.fromWidth], e[HE.fromHeight]];
          const k = client * 64 + base + i, ks = key.join(',');
          seen.add(k);
          if (lastHit.get(k) === ks) continue;
          lastHit.set(k, ks);
          c.hitMarks.push({ t, client, slot: base + i, fadeStart: key[0], fadeTime: key[1], color: key[2] >>> 0, fromColor: key[3] >>> 0,
            x: u2f(key[4]), y: u2f(key[5]), w: key[6], h: key[7], alignOrg: key[8], alignScreen: key[9], scaleStart: key[10], scaleTime: key[11],
            fromW: key[12], fromH: key[13] });
        }
      }
      // (a slot that no longer holds it: the element moved to another slot or was freed - its end)
      for (const k of lastHit.keys()) {
        if ((k >> 6) !== client || seen.has(k)) continue;
        lastHit.delete(k);
        c.hitMarks.push({ t, client, slot: k & 63, gone: true });
      }
    }

    // 3D viewer (the server's HUD): the player state's elements on every change - the distinct elements once, a state a
    // list of them (GetSortedHudElems: the current ones, then the archived, each up to the first free slot). The
    // world's waypoints (13) are kept for hud.js too
    const hudIds = new Map(), hudSlots = [[], []];
    let hudLast = null;
    function doHudState(ps) {
      const ids = [];
      [ps.hudCurrent, ps.hudArchival].forEach((arr, k) => {
        if (!arr) return;
        for (let i = 0; i < arr.length && arr[i][HE.type]; i++) {
          const e = arr[i];
          const was = hudSlots[k][i];
          if (was && (was.e === e || was.e.every((v, j) => v === e[j]))) { was.e = e; ids.push(was.id); continue; }
          const key = e.join(',');
          let id = hudIds.get(key);
          if (id === undefined) { id = c.hudElems.length; hudIds.set(key, id); c.hudElems.push(e); }
          hudSlots[k][i] = { e, id };
          ids.push(id);
        }
      });
      if (!hudLast || ids.length !== hudLast.length || ids.some((v, i) => v !== hudLast[i])) { c.hudStates.push(ids); hudLast = ids; }
      return c.hudStates.length - 1;
    }

    // 3D viewer (the HUD's objectives): the active ones of the player state on every change (OBJST_ACTIVE, OBJST_CURRENT)
    let objLast = null;
    function doObjState(ps) {
      const list = [];
      for (const o of ps.objectives) if (o[0] === 1 || o[0] === 4) list.push([R(u2f(o[1])), R(u2f(o[2])), R(u2f(o[3])), o[4], o[5], o[6]]);
      const key = list.join(';');
      if (key !== objLast) { c.objStates.push(list); objLast = key; }
      return c.objStates.length - 1;
    }

    const lastAmmo = [null, null];
    let lastShock = null;
    function doPlayerState(snap, t) {
      const f = snap.ps.fields;
      c.psCommandTimes.push(t, f[PSI.commandTime] | 0);
      // 3D viewer (the first-person HUD): health, max health, the player under the crosshair (stats 0 / 2 / 3),
      // the damage state, flinch, cursor hint, the special grenade equipped; the ammo / clip slots that changed; the movement
      // type and otherFlags (the viewer's Player HP: whose state it is, alive or not)
      const S = snap.ps.stats;
      c.psHud.push(t, f[PSI.client], S[0] | 0, S[2] | 0, S[3] | 0, f[PSI.damageEvent] | 0, f[PSI.damageYaw] | 0, f[PSI.damagePitch] | 0,
        f[PSI.damageCount] | 0, f[PSI.damageDuration] | 0, f[PSI.flinch] | 0, f[PSI.cursorHint] | 0, f[PSI.cursorHintString] | 0, f[PSI.offhandSecondary] | 0, f[PSI.mantle] | 0,
        f[PSI.pmType] | 0, f[PSI.otherFlags] | 0);
      c.psHudRef.push(doHudState(snap.ps));
      c.psObjRef.push(doObjState(snap.ps));
      for (const [kind, arr] of [[0, snap.ps.ammo], [1, snap.ps.ammoclip]]) {
        if (!arr) continue;
        const last = lastAmmo[kind];
        for (let i = 0; i < arr.length; i++) if (!last || last[i] !== arr[i]) c.psAmmo.push(t, kind, i, arr[i] | 0);
        lastAmmo[kind] = arr.slice();
      }
      c.psAim.push(t, f[PSI.client], u2f(f[PSI.aimSpread]), u2f(f[PSI.weaponPos]), u2f(f[PSI.viewHeight]), u2f(f[PSI.lean]),
        f[PSI.perks] >>> 0, f[PSI.spreadOverride] | 0, f[PSI.spreadOverrideState] | 0, u2f(f[PSI.holdBreath]), f[PSI.grenadeTimeLeft] | 0);
      // the shell shock of the followed client on every change (the crosshair: CG_Flashbanged)
      if (f[PSI.shockIndex] && f[PSI.shockTime] !== lastShock) {
        lastShock = f[PSI.shockTime];
        c.shocks.push({ client: f[PSI.client], start: f[PSI.shockTime] | 0, duration: f[PSI.shockDuration] | 0, name: c.cs.get(K.CS.SHELLSHOCKS + f[PSI.shockIndex]) || '' });
      }
      c.psWeapon.push(t, f[PSI.client], f[PSI.weapAnim] | 0, f[PSI.weaponState] | 0, f[PSI.weaponTime] | 0, f[PSI.weaponDelay] | 0,
        f[PSI.bobCycle] | 0, R(u2f(f[PSI.vx])), R(u2f(f[PSI.vy])), R(u2f(f[PSI.vz])), f[PSI.groundEnt] | 0, f[PSI.pmFlags] >>> 0,
        f[PSI.weapFlags] | 0, f[PSI.shotCount] | 0, f[PSI.weapon] | 0, f[PSI.offhand] | 0);
      const client = f[PSI.client];
      if (client !== lastPsClient) { c.povTimeline.push({ t, client }); lastPsClient = client; }
      doHitMarks(snap.ps, client, t);
      const pm = f[PSI.pmType];
      // health and damage feedback of the followed client (change points only)
      const health = snap.ps.stats[0] << 16 >> 16, dEv = f[PSI.damageEvent], w0 = f[PSI.weapon];
      const lp = c.povStates.length ? c.povStates[c.povStates.length - 1] : null;
      if (!lp || lp.client !== client || lp.health !== health || lp.damageEvent !== dEv || lp.pmType !== pm || lp.weapon !== w0) {
        c.povStates.push({ t, client, health, damageEvent: dEv, damageYaw: f[PSI.damageYaw], damageCount: f[PSI.damageCount], pmType: pm, weapon: w0 });
      }
      // event ring of the player state (4 slots, CG_CheckPlayerstateEvents): shots / sounds of the
      // followed client - he is not in the entity list of his own snapshot
      const seq = f[PSI.eventSeq];
      if (prevPsSeq != null && prevPsEvClient === client && client < 64) {
        let n = (seq - prevPsSeq) & 0xff;
        if (n > 0 && n < 128) {
          n = Math.min(n, 4);
          for (let k = n; k > 0; k--) {
            const slot = (seq - k) & 3;
            playerEvent(client, f[PSI.events[slot]], t, f[PSI.eventParms[slot]], f[PSI.weapon], (f[PSI.perks] & 0x100) !== 0);
          }
        }
      }
      prevPsSeq = seq; prevPsEvClient = client;
      // shots from the clip: any clip slot of the followed client going down (a reload raises it)
      const clip = snap.ps.ammoclip;
      if (prevClip && prevClipClient === client && client < 64 && clip !== prevClip) {
        for (let i = 0; i < clip.length; i++) if (clip[i] < prevClip[i]) { addTime(c.ammoShots, client, t); break; }
      }
      prevClip = clip; prevClipClient = client;
      if (client < 64 && pm !== 4 && pm !== 5) {
        let e = c.psEye.get(client);
        if (!e) c.psEye.set(client, e = { t: [], vh: [] });
        e.t.push(t); e.vh.push(R(u2f(f[PSI.viewHeight])));
      }
      if (client >= 64 || pm === 4 || pm === 5) return;       // spectator / intermission
      if (snap.ps.originFromArchive && !snap.ps.archiveFound) return;
      const x = u2f(f[PSI.ox]), y = u2f(f[PSI.oy]), z = u2f(f[PSI.oz]);
      if (!x && !y) return;
      const ef = f[PSI.eFlags];
      let flags = PF.TRANSMITTED | PF.FROM_PS;
      if (ef & K.EF.CROUCH) flags |= PF.CROUCH;
      if (ef & K.EF.PRONE) flags |= PF.PRONE;
      if (ef & K.EF.FIRING) flags |= PF.FIRING;
      if ((ef & K.EF.DEAD) || pm === 7 || pm === 8) flags |= PF.DEAD;
      const w = f[PSI.weapon];
      // the player state keeps the prone body / waist pitch after standing up; the entity state of
      // the game carries them only while prone, in -180 .. 180 (BG_PlayerStateToEntityState)
      const pronePitch = v => (ef & K.EF.PRONE) ? R(((v % 360) + 540) % 360 - 180) : 0;
      const tr = track(client);
      if (client === recorder) {
        // 3D viewer (the recorder's own track, build.js recorderTrack): this row is his state at the player state's
        // commandTime, not at the snapshot's time - the command time, and the client frame the state was completed
        // from when the server left origin and angles to the client (it does while the client's prediction was right:
        // MSG_WriteDeltaPlayerstate, qcommon/sv_msg_write_mp.cpp:2233-2242)
        const ct = f[PSI.commandTime] | 0, m = tr.cmd || (tr.cmd = { row: [], ct: [], frame: [] });
        m.row.push(tr.t.length); m.ct.push(ct);
        m.frame.push(snap.ps.originFromArchive ? c.archive.find(ct, x, y, z) : -1);
      }
      tr.push(t, R(x), R(y), R(z), u2f(f[PSI.yaw]), u2f(f[PSI.pitch]), flags, w, f[PSI.legsAnim], f[PSI.torsoAnim],
        f[PSI.moveDir] | 0, u2f(f[PSI.lean]), pronePitch(u2f(f[PSI.torsoPitch])), pronePitch(u2f(f[PSI.waistPitch])));
      lastWeapon.set(client, [t, w]);
      lastPos.set(client, [t, x, y, z]);
    }

    const corpseRec = new Map();         // corpse entity number -> current record (3D viewer)
    const lastWeaponModel = new Map();   // client -> its last weaponModel (3D viewer)
    // 3D viewer: the map's script entities (script models / brush models, turrets, helicopters, planes,
    // vehicles): one record per appearance with every change of model, trajectory, angles, flags and solid
    const SCRIPT_TYPES = new Set([0, 6, 11, 12, 13, 14, 15, 16]);
    const scriptRec = new Map();
    const scriptState = (t, st) => [t, st[E_TYPE], st[E_SOLID] === SOLID_BMODEL ? '*' + st[E_INDEX] : c.cs.get(K.CS.MODELS + st[E_INDEX]) || null, st[E_POS_TRTYPE], st[E_POS_TRTIME], st[5],
      R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])), R(u2f(st[E_VEL])), R(u2f(st[E_VEL + 1])), R(u2f(st[E_VEL + 2])),
      st[12], st[13], st[14], R(u2f(st[E_APOS])), R(u2f(st[E_APOS + 1])), R(u2f(st[E_APOS + 2])), R(u2f(st[18])), R(u2f(st[19])), R(u2f(st[20])),
      st[E_EFLAGS], st[E_SOLID]];
    function onScriptEntity(t, num, st, prev) {
      let rec = scriptRec.get(num);
      // (the decoder keeps an unchanged entity's state object from snapshot to snapshot: the same object as before -> the same
      // state as the record's last one, but for the model name, which comes from the config strings)
      if (rec && prev === st) {
        const last = rec.states[rec.states.length - 1];
        if (st[E_SOLID] === SOLID_BMODEL || (c.cs.get(K.CS.MODELS + st[E_INDEX]) || null) === last[2]) { rec.t1 = t; return; }
      }
      const s2 = scriptState(t, st);
      if (!rec || !prev || prev[E_TYPE] !== st[E_TYPE]) {
        rec = { num, t0: t, t1: t, states: [s2] };
        scriptRec.set(num, rec);
        c.scriptEnts.push(rec);
        return;
      }
      rec.t1 = t;
      const last = rec.states[rec.states.length - 1];
      for (let i = 1; i < s2.length; i++) if (last[i] !== s2[i]) { rec.states.push(s2); return; }
    }
    // 3D viewer: a dropped weapon (CG_Item: index = weapon + 128 x world model; EF 0x20 = not drawn): one
    // record per appearance, a state [t, index, pos trType, trTime, base xyz, delta xyz, angles xyz, eFlags]
    // on every change
    const itemRec = new Map();
    function onItem(t, num, st, prev) {
      // (an unchanged state object: its state is the record's last one - see onScriptEntity)
      const known = itemRec.get(num);
      if (known && prev === st && !(known.t1 < t - 1000)) { known.t1 = t; return; }
      const s2 = [t, st[E_INDEX] | 0, st[E_POS_TRTYPE], st[E_POS_TRTIME], R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])),
        R(u2f(st[E_VEL])), R(u2f(st[E_VEL + 1])), R(u2f(st[E_VEL + 2])), R(u2f(st[E_APOS])), R(u2f(st[E_APOS + 1])), R(u2f(st[E_APOS + 2])), st[E_EFLAGS]];
      let rec = itemRec.get(num);
      if (!rec || !prev || prev[E_TYPE] !== st[E_TYPE] || rec.t1 < t - 1000) {
        rec = { num, t0: t, t1: t, states: [s2] };
        itemRec.set(num, rec);
        c.items.push(rec);
        return;
      }
      rec.t1 = t;
      const last = rec.states[rec.states.length - 1];
      for (let i = 1; i < s2.length; i++) if (last[i] !== s2[i]) { rec.states.push(s2); return; }
    }
    function doEntities(snap, decoder, t) {
      const changed = new Set(snap.changedEntities);
      const cur = new Map();
      bombEntNow = null;
      for (const st of decoder.entitiesOf(snap)) {
        const num = st[0];
        cur.set(num, st);
        const etype = st[E_TYPE];
        const prev = prevEntities.get(num);
        if (etype !== K.ET.PLAYER && etype < K.ET.EVENTS && st[E_SOLID] !== SOLID_BMODEL && BOMB_MODEL_RE.test(c.cs.get(K.CS.MODELS + st[E_INDEX]) || '')) {
          bombEntNow = [R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2]))];
        }
        if (etype >= K.ET.EVENTS) {
          // temporary event entity: played once when it appears (or is reused)
          if (!prev || prev[E_TYPE] !== etype || !sameState(prev, st)) onEventEntity(t, num, st, etype - K.ET.EVENTS);
          continue;
        }
        // event ring of normal entities (CG_CheckEvents arithmetic)
        const evseq = st[E_EVENTSEQ];
        if (!prev || prev[E_TYPE] >= K.ET.EVENTS) {
          let init = 0;
          if (etype === K.ET.PLAYER) init = evseq;
          else if ((etype === K.ET.GENERAL || etype === K.ET.MISSILE) && (st[E_EFLAGS] & 0x10000) && t - (st[E_U0] | 0) > 200) init = evseq;
          ringSeq.set(num, init);
        }
        if (evseq) {
          let p = ringSeq.get(num) || 0;
          if (p > evseq + 64) p -= 256;
          if (evseq - p > 4) p = evseq - 4;
          for (let i = p; i < evseq; i++) {
            const ev = st[E_EVENTS + (i & 3)], parm = st[E_EVENTPARMS + (i & 3)];
            if (EXPLOSIONS.has(ev)) onDetonation(t, num, st, ev, parm);
            else if (etype === K.ET.PLAYER && num < 64) playerEvent(num, ev, t, parm, st[E_WEAPON], false);
            else if (ev === EV_SOUND_ALIAS || ev === EV_SOUND_ALIAS_AS_MASTER || ev === K.EV.GRENADE_BOUNCE) sndEntEvent(t, num, st, ev, parm);
          }
          ringSeq.set(num, evseq);
        } else ringSeq.set(num, 0);

        if (etype !== K.ET.PLAYER) loopSound(t, num, st);
        if (etype === K.ET.PLAYER && num < 64) {
          const ef = st[E_EFLAGS];
          let flags = changed.has(num) ? PF.TRANSMITTED : 0;
          if (ef & K.EF.CROUCH) flags |= PF.CROUCH;
          if (ef & K.EF.PRONE) flags |= PF.PRONE;
          if (ef & K.EF.FIRING) flags |= PF.FIRING;
          if (ef & K.EF.DEAD) flags |= PF.DEAD;
          const x = u2f(st[E_POS]), y = u2f(st[E_POS + 1]), z = u2f(st[E_POS + 2]);
          const w = st[E_WEAPON];
          track(num).push(t, R(x), R(y), R(z), u2f(st[E_APOS + 1]), u2f(st[E_APOS]), flags, w, st[E_LEGS], st[E_TORSO],
            st[E_MOVEDIR] | 0, u2f(st[E_LEAN]), R(u2f(st[E_TORSOPITCH])), R(u2f(st[E_WAISTPITCH])));
          lastWeapon.set(num, [t, w]);
          const wm = st[E_WEAPONMODEL] | 0;
          if (lastWeaponModel.get(num) !== wm) { lastWeaponModel.set(num, wm); c.weaponModels.push([t, num, wm]); }
          lastPos.set(num, [t, x, y, z]);
        } else if (etype === K.ET.PLAYER_CORPSE) {
          // a dead player's body with the death animation the server chose; one record per appearance.
          // Its trajectory on every change, [t, trType, trTime, base xyz, delta xyz, yaw]: the server
          // drops it with TR_GRAVITY from the feet (PlayerCmd_ClonePlayer), moves it by the death
          // animation's delta while it lies (TR_INTERPOLATE, G_RunCorpseMove) and drops it again where
          // that moves it off a ledge
          let rec = corpseRec.get(num);
          // (an unchanged state object: the corpse's state is its last one - see onScriptEntity)
          if (rec && prev === st && rec.client === st[E_CLIENTNUM]) { rec.t1 = t; continue; }
          const s2 = [t, st[E_POS_TRTYPE], st[E_POS_TRTIME], R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])),
            R(u2f(st[E_VEL])), R(u2f(st[E_VEL + 1])), R(u2f(st[E_VEL + 2])), R(u2f(st[E_APOS + 1]))];
          if (!rec || !prev || prev[E_TYPE] !== etype || rec.client !== st[E_CLIENTNUM]) {
            rec = { num, client: st[E_CLIENTNUM], t0: t, t1: t, x: R(u2f(st[E_POS])), y: R(u2f(st[E_POS + 1])), z: R(u2f(st[E_POS + 2])),
              yaw: R(u2f(st[E_APOS + 1])), legs: st[E_LEGS], torso: st[E_TORSO], states: [s2] };
            corpseRec.set(num, rec);
            c.corpses.push(rec);
          } else {
            const last = rec.states[rec.states.length - 1];
            for (let i = 1; i < s2.length; i++) if (last[i] !== s2[i]) { rec.states.push(s2); break; }
          }
          rec.t1 = t;
        } else if (etype === K.ET.MISSILE) {
          onMissile(t, num, st, changed.has(num));
        } else if (SCRIPT_TYPES.has(etype) && st[E_INDEX]) {
          onScriptEntity(t, num, st, prev);
        } else if (etype === K.ET.ITEM) {
          onItem(t, num, st, prev);
        }
      }
      for (const num of prevEntities.keys()) if (!cur.has(num)) missileKey.delete(num);
      prevEntities = cur;
    }

    /** a sound event of an entity other than a player (CG_EntityEvent: EV_SOUND_ALIAS at the entity's
     *  position, EV_GRENADE_BOUNCE: the weapon's bounce sound of the surface) */
    function sndEntEvent(t, num, st, ev, parm) {
      c.sndEntEvents.push([t, num, ev, parm | 0, st[E_WEAPON] | 0, R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])), st[E_SURFTYPE] | 0]);
    }

    /** an entity's loop sound (entityState loopSound: CS_SOUNDALIASES + index; the burning cars) - one
     *  record per entity and alias while the entity is sent */
    function loopSound(t, num, st) {
      const idx = st[E_LOOPSOUND] | 0;
      let rec = loopRec.get(num);
      if (rec && (rec.index !== idx || t - rec.t1 > 1000)) { loopRec.delete(num); rec = null; }
      if (!idx) return;
      if (!rec) {
        rec = { num, index: idx, t0: t, t1: t, x: R(u2f(st[E_POS])), y: R(u2f(st[E_POS + 1])), z: R(u2f(st[E_POS + 2])) };
        loopRec.set(num, rec);
        c.loopSounds.push(rec);
      }
      rec.t1 = t;
    }

    function sameState(a, b) {
      for (let i = 1; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }

    /* CODTV player hit: un2 mark 1, hit location (g_HitLocNames), damage, victim in attackerEntityNum.
     * The record's own event names no weapon (weapon 0: an impact effect always names its weapon - Bullet_ImpactEffect;
     * all 2,429 marked records of the local demos have 0, 2026-12-18). The impact has to lie at the victim (within
     * CODTV_VICTIM_DIST: the hit is lag-compensated). The shot start has to sit next to the shooter, or on the line to the
     * impact (a wallbang) - a record whose start lies off it is not sure: one such took no health (demo0014, 135 on a
     * player at 30 who kept them), others did - it goes to codtvUnsure, which build.js keeps where the victim's own
     * player state shows the damage. Not hits: un2 mark 2 (no location, no damage) and damage 0 (no damage done: a
     * teammate, a player already dying). A stock demo leaves un2 at 0. */
    function codtvPlayerHit(t, st) {
      const packed = st[E_UN2] | 0;
      if ((packed & 0xff) !== 1 || (st[E_WEAPON] | 0) !== 0) return null;
      const loc = (packed >>> 8) & 0xff;
      const damage = (packed >>> 16) & 0xffff;
      if (damage === 0 && loc <= 18 && (st[E_OTHER] | 0) < 64 && (st[E_ATTACKER] | 0) < 64) c.codtvZero.push({ t, shooter: st[E_OTHER] | 0, victim: st[E_ATTACKER] | 0 });
      if (loc > 18 || damage <= 0 || damage > 1000) return null;
      const shooter = st[E_OTHER] | 0;
      const victim = st[E_ATTACKER] | 0;
      if (shooter >= 64 || victim >= 64 || victim === shooter) return null;
      const p = lastPos.get(shooter);
      if (!p || t - p[0] > 300) return null;
      const sx = u2f(st[E_U0]), sy = u2f(st[E_U0 + 1]), sz = u2f(st[E_U0 + 2]);
      const ix = u2f(st[E_POS]), iy = u2f(st[E_POS + 1]), iz = u2f(st[E_POS + 2]);
      const dist = Math.hypot(sx - p[1], sy - p[2], sz - p[3]);
      if (dist < 8) return null;
      const vp = lastPos.get(victim);
      if (!vp || t - vp[0] > 300) return null;
      const atVictim = Math.hypot(ix - vp[1], iy - vp[2], iz - vp[3]);
      if (atVictim > CODTV_VICTIM_DIST) return null;
      // (a CODTV event carries no weapon: the one the shooter holds)
      const held = lastWeapon.get(shooter);
      const weapon = held && t - held[0] <= 1000 ? held[1] : 0;
      // (through: the shot's start is not at the shooter - the bullet came through a wall or a player: the game's
      // DAMAGE_PENETRATION, which Promod's sniper arm rule leaves out - damage.js)
      const hit = { t, shooter, victim, damage, hitloc: CODTV_HITLOC[loc] || null, weapon, x: R(ix), y: R(iy), z: R(iz), through: dist > 140 };
      // the shot's start next to the shooter - or, for a bullet that went through a wall, where it left the last
      // surface: then it lies on the line from the shooter's eye to the impact (the detour through it is short); else
      // not sure (above)
      if (dist > 140) {
        const ez = p[3] + CODTV_EYE;
        const detour = Math.hypot(sx - p[1], sy - p[2], sz - ez) + Math.hypot(ix - sx, iy - sy, iz - sz) - Math.hypot(ix - p[1], iy - p[2], iz - ez);
        if (detour > CODTV_DETOUR) { c.codtvUnsure.push(hit); return null; }
      }
      return hit;
    }

    function onEventEntity(t, num, st, ev) {
      if (ev === K.EV.OBITUARY) {
        const victim = st[E_OTHER], attacker = st[E_ATTACKER], parm = st[E_EVENTPARM];
        const aw = lastWeapon.get(attacker);
        const vp = lastPos.get(victim), ap = lastPos.get(attacker);
        c.kills.push({
          t, attacker, victim, parm,
          attackerWeapon: aw && t - aw[0] <= 1000 ? aw[1] : null,
          victimPos: vp && t - vp[0] <= 1000 ? [R(vp[1]), R(vp[2]), R(vp[3])] : null,
          attackerPos: ap && t - ap[0] <= 1000 ? [R(ap[1]), R(ap[2]), R(ap[3])] : null
        });
      } else if (EXPLOSIONS.has(ev)) {
        onDetonation(t, num, st, ev, st[E_EVENTPARM]);
      } else if (ev === EV_SOUND_ALIAS || ev === EV_SOUND_ALIAS_AS_MASTER || ev === K.EV.GRENADE_BOUNCE) {
        sndEntEvent(t, num, st, ev, st[E_EVENTPARM]);
      } else if (ev === K.EV.EARTHQUAKE) {
        // 3D viewer: a script's earthquake() (CG_StartShakeCamera): lerp.u.earthquake {scale, radius, duration}
        c.quakes.push([t, R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])), u2f(st[E_U0]), u2f(st[E_U0 + 1]), st[E_U0 + 2] | 0]);
      } else if (ev === K.EV.PLAY_FX) {
        c.playFx.push([t, R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])),
          R(u2f(st[E_APOS])), R(u2f(st[E_APOS + 1])), R(u2f(st[E_APOS + 2])), st[E_EVENTPARM]]);
      } else if (ev === K.EV.BULLET_HIT_CLIENT_SMALL || ev === K.EV.BULLET_HIT_CLIENT_LARGE) {
        // a bullet hit the recording client (or the player it follows): attacker = otherEntityNum
        c.hitsTaken.push({ t, victim: st[E_CLIENTNUM], attacker: st[E_OTHER], weapon: st[E_WEAPON] });
      }
      if (ev === K.EV.BULLET_HIT) {
        c.impacts.push([t, R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])), st[E_EVENTPARM],
          st[E_SURFTYPE], st[E_WEAPON], st[E_UN1], st[E_OTHER]]);
        const hit = codtvPlayerHit(t, st);
        if (hit) c.codtvHits.push(hit);
      }
      if (ev === K.EV.BULLET_HIT && st[E_SURFTYPE] === SURF_FLESH && st[E_OTHER] < 64) {
        // every bullet impact on a player proves a shot of the shooter (otherEntityNum)
        addTime(c.impactShots, st[E_OTHER], t);
        // a lethal impact names the weapon of the kill exactly (un1 bit 0 = head, bit 1 = lethal) - the
        // obituary of a headshot names no weapon (build.js). Not sent to the victim.
        if (st[E_UN1] & 2) c.lethalImpacts.push({ t, shooter: st[E_OTHER], weapon: st[E_WEAPON], head: !!(st[E_UN1] & 1) });
      }
      if (ev === K.EV.BULLET_HIT && st[E_SURFTYPE] === SURF_FLESH && c.gamestate && st[E_OTHER] === c.gamestate.clientNum) {
        // a bullet of the POV hit a player (MP damage code, sent to everyone but the victim):
        // otherEntityNum = shooter, un1 bit 0 = head, bit 1 = the hit killed (the 2D viewer's ANALYSIS.md 3.9).
        // The victim is not transmitted: the nearest other player to the impact (position <= 200 ms old)
        const x = u2f(st[E_POS]), y = u2f(st[E_POS + 1]), z = u2f(st[E_POS + 2]);
        let victim = null, best = IMPACT_VICTIM_DIST;
        for (const [cl, p] of lastPos) {
          if (cl === st[E_OTHER] || t - p[0] > 200) continue;
          const d = Math.hypot(p[1] - x, p[2] - y, p[3] - z);
          if (d < best) { best = d; victim = cl; }
        }
        const flags = st[E_UN1];
        c.povImpacts.push({ t, weapon: st[E_WEAPON], headshot: !!(flags & 1), lethal: !!(flags & 2), victim, dist: victim == null ? null : R(best) });
      }
    }

    function onMissile(t, num, st, transmitted) {
      const launch = st[E_U0] | 0;
      const weapon = st[E_WEAPON];
      const key = num + ':' + launch + ':' + weapon;
      let g = c.grenades.get(key);
      // (3D viewer: + the spin - apos trType, trTime, base pitch / yaw / roll, delta: G_FireGrenade's TR_LINEAR)
      const seg = [st[E_POS_TRTIME] | 0, st[E_POS_TRTYPE],
        R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2])),
        R(u2f(st[E_VEL])), R(u2f(st[E_VEL + 1])), R(u2f(st[E_VEL + 2])),
        st[12], st[13] | 0, R(u2f(st[E_APOS])), R(u2f(st[E_APOS + 1])), R(u2f(st[E_APOS + 2])), R(u2f(st[18])), R(u2f(st[19])), R(u2f(st[20]))];
      if (!g) {
        g = { entity: num, weapon, launch, first: t, last: t, segments: [seg], detonation: null };
        c.grenades.set(key, g);
        c.grenadeOrder.push(key);
      } else {
        g.last = t;
        const l = g.segments[g.segments.length - 1];
        if (transmitted && (l[0] !== seg[0] || l[2] !== seg[2] || l[3] !== seg[3] || l[4] !== seg[4] || l[1] !== seg[1])) g.segments.push(seg);
      }
      missileKey.set(num, key);
    }

    function onDetonation(t, num, st, ev, parm) {
      const pos = [R(u2f(st[E_POS])), R(u2f(st[E_POS + 1])), R(u2f(st[E_POS + 2]))];
      // 3D viewer: the surface hit and its normal (eventParm: DirToByte) choose the explosion's effect;
      // a smoke grenade's cloud starts at customExplode.startTime (lerp union word 0, server time)
      const det = { t, x: pos[0], y: pos[1], z: pos[2], event: ev, weapon: st[E_WEAPON], surf: st[E_SURFTYPE], dir: parm | 0,
        start: ev === K.EV.CUSTOM_EXPLODE || ev === K.EV.CUSTOM_EXPLODE_NOMARKS ? st[E_U0] | 0 : null };
      let g = null;
      const key = missileKey.get(num);
      if (key) g = c.grenades.get(key);
      if (!g || g.detonation) {
        // The explosion is a separate temp entity: it appears one snapshot after
        // the grenade entity vanished (measured: always 50 ms, same weapon).
        // Take the grenade of the same weapon that vanished last, nearest first.
        g = null;
        let best = Infinity;
        for (let i = c.grenadeOrder.length - 1; i >= 0; i--) {
          const cand = c.grenades.get(c.grenadeOrder[i]);
          if (t - cand.last > 5000 && cand.first < t - 30000) break;
          if (cand.detonation || cand.weapon !== det.weapon || t < cand.last || t - cand.last > 250) continue;
          const s = cand.segments[cand.segments.length - 1];
          const d = Math.hypot(s[2] - det.x, s[3] - det.y);
          if (d < best) { best = d; g = cand; }
        }
      }
      if (g) g.detonation = det;
      else c.detonations.push(det);
    }

    return { collector: c, visitor, PF };
  }

  C4.collect = { createCollector, PF };
});
