/* 3D view: the exported map (or the minimap as ground plane), players, effects and four camera
 * modes, drawn from the shared Replay state - so time, selection and filters carry over from 2D. */
import * as THREE from 'three';
import '../c4/ui/killfeed.js';                     // C4.killfeed (an ES module that installs itself on C4: see the file)
import { loadWorld, fetchMapFiles, quiet, groundPlane, resolveMap, loadTexture, nextTask, setTaskSplitting } from './mapLoader.js';
import { onTextureLoaded, frameDrawn, textureCounts, imagesWaiting, setTextureUploader } from './textures.js';
import { loadDataManifest } from './data.js';
import { Actors, EYE, stanceOf, forward } from './actors.js';
import { Effects } from './effects.js';
import { Cameras } from './cameras.js';
import { AuditView } from './audit.js';
import { CharacterLibrary, AnimationLibrary } from './characters.js';
import { SUN, PROBES, setSpecular, setSpecularLights, installGameFog } from './lighting.js';
import { SunShadows, castShadows, STATIC_LAYER, DYNAMIC_LAYER } from './shadows.js';
import { GRAPHICS, graphics, urlGraphics, setGraphics } from './graphics.js';
import { DEFAULTS, DISPLAY_KEYS, CAMERA_KEY, displaySwitch, clearOptions } from '../app/defaults.js';
import { R_ZNEAR, setCgFov, getCgFov } from './pov.js';
import { MatInfo } from './matinfo.js';
import { XRay, XRAY_MODES, XRAY_LOOKS } from './xray.js';
import { Sky } from './sky.js';
import { FxSystem, shotTracer } from './fx.js';
import { ScriptModels } from './scriptModels.js';
import { SoundSystem } from './sound.js';
import { ViewModel, isPromod } from './viewmodel.js';
import { MapMarks } from './mapMarks.js';
import { WorldWeapons } from './worldWeapons.js';
import { Tracers } from './tracers.js';
import { GameHud } from './hud.js';
import { ScrPlace } from './scrPlace.js';
import { HudFrame } from './hudFrame.js';
import { InfoHint, fadeHint, holdHint, dropHint } from '../app/infoHint.js';
import { HP_STYLES } from '../app/hpOverlay.js';
import { PanelBlur } from './panelBlur.js';
import { devParam } from '../app/urlParams.js';

const C4 = window.C4;
const { el, icon, switchRow, selectRow } = C4.ui;
const CAM_KEY = CAMERA_KEY;                    // the camera mode, stored only by the viewer's own choice (default: defaults.js)
// Promod's r_lodBiasRigid / r_lodBiasSkinned on its clients (promod/client.gsc use_config), units: added to a model's distance
// from the eye before the view's zoom (R_UpdateLodParms, r_scene.cpp:1358-1363: ramp.bias = the dvar x invFovScale;
// R_GetAdjustedLodDist, r_state_utils.cpp:237: dist x ramp.scale + ramp.bias) - the Graphics option Promod client settings
const PROMOD_LOD_BIAS = -1000;
/** the Graphics option Render scale ('100' / '75' / '50' per cent) as a factor */
const renderScale = value => { const s = Number(value) / 100; return s > 0 && s <= 1 ? s : 1; };
/** shared colour maps of the exported data (maps3d/_textures), D3D texture coordinates - the players', weapons' and
 *  script models' textures: mipmapped (three's default) and filtered anisotropically (no shimmer at grazing angles) */
const texCache = new Map();
let ANISOTROPY = 1;
function mapTexture(file) {
  if (!file) return null;
  if (!texCache.has(file)) {
    const t = loadTexture('maps3d/' + file);
    t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = ANISOTROPY;
    texCache.set(file, t);
  }
  return texCache.get(file);
}
const MODE_HELP = { free: 'Drag: look · W A S D: move · R / F: up / down · Shift: fast · wheel: speed',
  follow: 'Follows the selected player · drag: turn around them · wheel: distance',
  fp: 'Eyes of the selected player (their real view angles)' };
const stored = key => { try { return localStorage.getItem(key); } catch (err) { return null; } };
const store = (key, v) => { try { localStorage.setItem(key, v); } catch (err) { /* not stored */ } };
// (the options' defaults and keys: app/defaults.js)
const K = DISPLAY_KEYS, DISPLAY = DEFAULTS.display;
const BOB_MAX = 8;                               // bg_bobMax

/* ---------- the map's files, asked for at once - and ahead of the view ---------- */
const soundOff = () => devParam('sound') === 'off';
/** Everything of map `name` (an exported map: resolveMap) that needs neither the renderer nor the demo, asked for together:
 *  the map's own files (mapLoader.js fetchMapFiles), its sounds and its effects - these two were asked for only after the
 *  whole map was there. gfx: graphics(). -> {name, key (the options the files depend on), map, sound, fx} */
const filesKey = gfx => [gfx.lighting !== 'scene', !soundOff(), gfx.fx !== 'off'].join();
function startFiles(name, gfx) {
  const gameLighting = gfx.lighting !== 'scene', sound = !soundOff(), fx = gfx.fx !== 'off';
  const map = fetchMapFiles(name, { gameLighting });
  return { name, key: filesKey(gfx), map,
    sky: quiet(map.info.then(info => (info.sky ? Sky.load('maps3d/' + name + '/', info.sky) : null))),
    sound: sound ? quiet(SoundSystem.load(name)) : null, fx: fx ? quiet(FxSystem.fetch('maps3d/' + name + '/')) : null };
}
let early = null, earlySeq = 0;
/** The demo's map is known while the demo is still analysed (main.js; js/c4/analysis/build.js names the map of the first
 *  map load as soon as it is read): its files are on their way when the 3D view starts. raw: the demo's map name. A demo
 *  whose main map turns out to be another one (a map change in the recording) loads that map's files as before. */
export async function prefetch3d(raw) {
  const seq = ++earlySeq;
  let name = null;
  try { name = await resolveMap(raw); } catch (err) { name = null; }
  // (not when a view took its files meanwhile, or another demo was opened)
  if (name && seq === earlySeq) early = startFiles(name, graphics());
}
/** the 3D view's shared lists, asked for with its code (main.js: before a demo is opened) */
export function warm3d() {
  loadDataManifest();
  resolveMap('').catch(() => null);
}
// the viewer's controls that can lie over the 3D canvas (index.html: one element each) - the HUD's safe area (uiInsets): the
// docked layout keeps them beside the view; the kill feed and the player bar float over it only in fullscreen (skipped
// there: they come and go with the mouse) and on a narrow window (the feed opened over the view)
const UI_IDS = ['sidebar', 'drawer', 'controls'];
// the players' view lines, the team rings at the models' feet, the enemies' names
const ACTOR_SWITCHES = ['viewLines', 'rings', 'enemyNames'];

/** what besides its material decides the shader program three.js builds for an object (View3D.compileNew): skinned,
 *  instanced (with colours), batched, receives shadows, points / line / sprite, the geometry's attributes and morphs */
const geoKinds = new WeakMap();
function objectKind(o) {
  const g = o.geometry;
  let gk = '';
  if (g) {
    gk = geoKinds.get(g);
    if (gk === undefined) { gk = Object.keys(g.attributes).sort().join(',') + '/' + Object.keys(g.morphAttributes || {}).join(','); geoKinds.set(g, gk); }
  }
  return '|' + (o.isSkinnedMesh ? 'S' : '') + (o.isInstancedMesh ? 'I' + (o.instanceColor ? 'c' : '') : '') + (o.isBatchedMesh ? 'B' : '') +
    (o.receiveShadow ? 'r' : '') + (o.isPoints ? 'P' : o.isLine ? 'L' : o.isSprite ? 's' : '') + '|' + gk;
}

export class View3D {
  constructor(replay, container) {
    this.key = '3d';
    this.R = replay;
    this.M = replay.match;
    this.visible = false;
    this.warming = 0;                // (shader compiles that hold the frames: prewarm, warmShaders(true))
    this.t = replay.pb.t;
    this.stage = el('div', { class: 'view-stage view3d' });
    this.stage.hidden = true;
    container.append(this.stage);
    // (antialias: the Graphics option - a property of the context, so the option makes the view anew; stencil: X-Ray)
    this.renderer = new THREE.WebGLRenderer({ antialias: graphics().antialias !== 'off', powerPreference: 'high-performance', stencil: true });
    // (three.js reads every new shader program's link status and logs at its first use: a call that waits for the graphics
    // process - which compiles the program's Direct3D shaders only at its first draw - and stopped the first frames of a map
    // for 0.5 - 1.2 s. The project's shaders compile; the check stays on for ?debug)
    this.renderer.debug.checkShaderErrors = devParam('debug') != null;
    setTaskSplitting(this.renderer.extensions.has('KHR_parallel_shader_compile'));   // (mapLoader.js nextTask: why)
    // the page's pixels per CSS pixel (the HUD canvas, and the 3D picture at Render scale 100 %); the 3D picture's own:
    // times the render scale (applyGraphics 'scale')
    this.pagePixelRatio = Math.min(2, window.devicePixelRatio || 1);
    this.renderScale = renderScale(graphics().scale);
    this.renderer.setPixelRatio(this.pagePixelRatio * this.renderScale);
    ANISOTROPY = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;    // gamma-space colours, as the game
    this.stage.append(this.renderer.domElement);
    // (hidden until the map's first frame - loop: Firefox runs WebGL in another process, and a paint of the page with a
    // visible WebGL canvas waits there until all the work queued for it (the map's uploads, its shaders) is done - seconds
    // in which the page did not answer)
    this.renderer.domElement.style.visibility = 'hidden';
    this.labels = el('div', { class: 'label-layer' });
    this.stage.append(this.labels);
    // the blur behind the viewer's glass panels: drawn into the frame, not by the browser for every frame (panelBlur.js)
    this.panelBlur = new PanelBlur(this.renderer, this.labels);
    // the map's details (the rail's info popover; loading and warnings shown on the view: infoHint.js);
    // `hint` is its box (the export and the test tools check its "warn" class); the camera hint fades
    this.info = new InfoHint(this.stage);
    this.hint = this.info.box;
    // the load's steps (main.js, loadSteps.js): this view reports its own - the loading hint on the view only without them
    this.step = k => { const T = this.R.loadTrack; return T && T.open(k) ? T : null; };
    this.info.set('Loading the 3D map …', { open: !this.step('world') });
    this.camHint = el('div', { class: 'cam-hint', hidden: true });
    this.stage.append(this.camHint);

    const scene = this.scene = new THREE.Scene();
    // (the scene itself never moves: with its matrix composed anew in every update of the matrices - two a frame - three.js
    // would multiply the matrix of every object below it again, the map's static meshes too; see load)
    scene.matrixAutoUpdate = false;
    scene.background = new THREE.Color(0x0b0b0c);
    this.camera = new THREE.PerspectiveCamera(60, 1, R_ZNEAR, 80000);
    const hemi = new THREE.HemisphereLight(0xdde6f0, 0x3a3328, 1.6);
    hemi.position.set(0, 0, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this.sun.position.set(-0.4, -0.5, 1);
    scene.add(hemi, this.sun);
    // (the lights on the shadow passes' layers too: three.js gathers the lights a camera sees - without them each pass's
    // light setup differs from the frame's, and every lit material re-derived its program twice a frame)
    for (const l of [hemi, this.sun]) { l.layers.enable(STATIC_LAYER); l.layers.enable(DYNAMIC_LAYER); }
    this.characters = new CharacterLibrary(mapTexture);
    this.animations = new AnimationLibrary();
    this.actors = new Actors(scene, this.labels, this.M, this.characters, failed => this.showPlayerNotice(failed), this.animations);
    // (what loads after the map - the players, the POV weapon, the effects: their shaders compiled before the frame that
    // first shows them, warmShaders(true); compiled inside that frame they stopped the page for up to a second)
    this.actors.onLoaded = () => { this.R.invalidate(); this.needsRender = true; this.warmShaders(true); };
    // the first-person weapon (viewmodel.js; graphics: POV weapon)
    this.viewmodel = new ViewModel(this.characters);
    this.viewmodel.setSceneLights(hemi, this.sun);
    this.viewmodel.enabled = graphics().viewmodel !== 'off';
    this.viewmodel.crosshair = graphics().crosshair !== 'off';
    this.applyGraphics('specular', graphics().specular);
    this.applyGraphics('fov', graphics().fov);
    this.viewmodel.setMatch(this.M, this.animations);
    this.viewmodel.onLoaded = () => { this.needsRender = true; this.warmShaders(true); };
    this.playerNotice = el('div', { class: 'player-notice', hidden: true });
    this.stage.append(this.playerNotice);
    this.effects = new Effects(scene, this.labels, this.M);
    // the game's kill feed, lower left on the HUD canvas in every camera (js/c4/ui/killfeed.js; drawHud)
    this.feed = new C4.killfeed.Feed(this.M.d);
    this.feedAssets = null;
    C4.killfeed.ready().then(a => { this.feedAssets = a; this.needsRender = true; });
    this.needsRender = true;
    // (a texture's image arrived - also a specular map after Specular Lighting was switched on: a frame, also while paused.
    // At most four a second for this: a map's ~800 images arrive over seconds, and a frame for each took the main thread
    // from the map's other loading work - the effects' traces were ready 2 s later)
    // (a texture got its image: drawn within 250 ms - or in the next frame while <img> textures wait for drawn frames,
    // textures.js pump: Firefox)
    // (a texture nothing drew yet goes to the GPU before its bitmap is given up: a later seek finds it there - textures.js)
    this.offUploader = setTextureUploader(t => this.renderer.initTexture(t));
    this.offTextures = onTextureLoaded(() => {
      if (imagesWaiting()) { this.needsRender = true; return; }
      if (!this.texTimer) this.texTimer = setTimeout(() => { this.texTimer = 0; this.needsRender = true; }, 250);
    });
    this.cams = new Cameras(this.camera, this.renderer.domElement, () => { this.needsRender = true; });
    this.xray = new XRay(this.renderer);
    this.buildToolbar();
    this.setXray(stored(K.xray) || DISPLAY.xray);
    this.setXrayLook(stored(K.xrayLook) || DISPLAY.xrayLook);
    this.setXrayFade(displaySwitch('xrayFade'));
    this.setKillfeed(displaySwitch('killfeed'));
    this.setItems(displaySwitch('items'));
    this.setCasings(displaySwitch('casings'));
    for (const k of ACTOR_SWITCHES) this.setActorSwitch(k, displaySwitch(k));
    // the bullet tracers (tracers.js)
    this.tracers = new Tracers(this.scene, this.M);
    this.setTracers(displaySwitch('tracers'));
    // the game's HUD in first person (hud.js): a 2D canvas over the view (Tab's scoreboard: js/app/scoresOverlay.js)
    this.hud = new GameHud(this.M, null);
    this.hud.onChange = () => { this.needsRender = true; };
    this.hud.camera = this.camera;       // (the waypoints' and the names' places on the screen)
    // (the names over the teammates' heads: j_head of a player's model - the model's bones are current once the frame is
    // rendered - and whether the eye sees it: the world and the other players in the way, as CG_CanSeeFriendlyHead's trace)
    const headV = new THREE.Vector3();
    this.hud.heads = cl => {
      const it = this.actors.items && this.actors.items.get(cl), ch = it && it.modelShown && it.char, bone = ch && ch.byName && ch.byName.get('j_head');
      return bone ? headV.setFromMatrixPosition(bone.matrixWorld) : null;
    };
    this.hud.sees = (cl, from, to, other) => {
      // (seen until the map's collision hierarchy is there: it is built in slices after the map shows - fx.js buildSliced -
      // and a trace now would build the rest at once, a frame of 0.3 - 0.5 s)
      if (!this.fx || !this.fx.tracer || !this.fx.tracer.built) return true;
      const h = shotTracer(this.fx.tracer, this.M, this.t || 0, cl).trace([from.x, from.y, from.z], [to.x, to.y, to.z]);
      return !h || h.player === other;
    };
    // (with the numbers of the demo's Promod version: C4.weapons.promodTable)
    this.characters.viewModels().then(t => { this.hud.table = C4.weapons.promodTable(t, this.M.d.meta); this.needsRender = true; }).catch(() => null);
    this.hudCanvas = el('canvas', { class: 'hud-canvas', 'aria-hidden': 'true' });
    this.stage.append(this.hudCanvas);
    this.hudFrame = new HudFrame(this.hudCanvas);       // (the canvas is drawn only when its picture changes: hudFrame.js)
    // the HUD texts' glow (hudtext.js): a layer of its own over the HUD, added onto the picture (CSS plus-lighter - the game's
    // additive glow material); shown only while a glow is on it
    this.hudGlow = el('canvas', { class: 'hud-glow empty', 'aria-hidden': 'true' });
    this.stage.append(this.hudGlow);
    this.glowFrame = new HudFrame(this.hudGlow);
    this.glowShown = false;
    this.setHud(displaySwitch('hud'));
    // the start: the camera of defaults.js (POV: first person without a selected player - the demo's own view, the
    // recorder's eyes or the player they followed then); the viewer's own choice wins
    // (the camera of both views: the Replay's - the bar's Cam button, C; replay.js startCam)
    this.setMode(this.R.camMode);
    // the players: the character models by default (their cost is in the noise of the map's: docs/validation.md),
    // the capsules when chosen
    this.setPlayersMode(stored(K.players) || DISPLAY.players);

    // click a player to select them (not after a drag)
    let down = null;
    this.renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
    this.renderer.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = this.renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      // audit mode: name the asset under the cursor
      if (this.audit && this.world) {
        const a = this.audit.pick(ray, [this.world.group, this.scriptModels ? this.scriptModels.group : null, this.fx ? this.fx.group : null].filter(Boolean));
        this.auditInfo.textContent = a ? a.kind + ' ' + a.name + ': ' + a.status + (a.issues.length ? ' - ' + a.issues.join('; ') : '')
          : this.audit.legend();
      }
      const cl = this.actors.pick(ray);
      if (cl != null) this.R.setFocus(cl);
    });
    this.offFocus = replay.on(what => { if (what === 'focus') this.syncPlayerSelect(); });
    // ?matinfo=1: the material and textures of the surface under the pointer (matinfo.js)
    if (devParam('matinfo')) this.matInfo = new MatInfo(this, this.renderer.domElement, () => [this.scene]);
    // (the view's own hints have a blurred backdrop too: panelBlur.js)
    this.panelBlur.hints = [this.info.box, this.playerNotice, this.soundHint].filter(Boolean);
    this.panelBlur.warm();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.stage);
    this.loop = this.loop.bind(this);
    this.last = null;
    this.load();
  }

  /* ---------- map ---------- */
  async load() {
    const M = this.M, map = M.d.meta.map;
    let name = null;
    try { name = await resolveMap(map); } catch (err) { name = null; }
    if (name) {
      try {
        // the graphics settings (graphics.js; ?lighting / ?fx / ?shadows override them)
        const gfx = graphics();
        // lighting 'scene': players and props lit by the scene lights instead of the game's light grid
        const gameLighting = gfx.lighting !== 'scene';
        // Promod's client settings (graphics: Promod client settings), for a demo of a Promod server: the LOD bias of every
        // model (props and dynamic entities: props.js; players and their weapons: actors.js; weapons on the ground:
        // worldWeapons.js) and no shadow maps - with sm_enable 0 the game chooses no shadowed light (r_scene.cpp:1578:
        // R_ChooseShadowedLights only if R_GetAllowShadowMaps), draws neither the sun's maps (1581, 1615) nor the lamps'
        // (1652-1661: only for SHADOW_MAP), and no shadow cookies either (R_DynamicShadowType, 1769: sc_enable is off):
        // what lights the picture then is the baked light - the lightmaps' and the light grid's sun visibility.
        // The other picture settings of that list (client.gsc:99-122), each as the game applies it: r_specularColorScale 0 -
        // the sun's and the lamps' highlights are gone, the reflection probes stay (lighting.js setSpecularLights; seen
        // with Specular Lighting on); r_fog 0 - no fog, should the server send one (below); fx_drawClouds 0 and
        // r_dlightLimit 0 - the effects' particle clouds are not drawn and their lights light nothing (fx.js noClouds,
        // noLights). Nothing to do for r_zfeather 0 (no soft particles here), ragdoll_enable 0 and dynent_active 0 (no
        // ragdolls, no physics here), r_desaturation 0 / r_filmtweakinvert 0 (no vision sets here)
        this.promodClient = gfx.promod === 'on' && isPromod(M);
        setSpecularLights(!this.promodClient);
        this.actors.lodBias = this.promodClient ? PROMOD_LOD_BIAS : 0;
        // the map's files, its sounds and effects: asked for together - or on their way already (prefetch3d)
        let files = early;
        early = null; earlySeq++;
        if (!files || files.name !== name || files.key !== filesKey(gfx)) files = startFiles(name, gfx);
        const TW = this.step('world');
        if (TW) {
          TW.start('world');          // (its files are watched from the load's start: main.js newTrack)
          this.trackTextures();
        }
        const w = await loadWorld(name, { gameLighting, files: files.map,
          onProgress: f => {
            const T = this.step('world');
            if (T) T.progress('world', f, Math.round(f * 100) + ' %');
            this.info.set('Loading the 3D map ' + name + ' … ' + Math.round(f * 100) + ' %', { open: !T });
          },
          step: (k, what, note) => { const T = this.step(k); if (T) { if (what === 'start') T.start(k); else T.end(k, note); } } });
        this.world = w;
        this.applyGraphics('decals', gfx.decals);
        // (nor does the map: its meshes and props keep their world matrices - each computed once, when it is added)
        w.group.matrixAutoUpdate = false;
        this.scene.add(w.group);
        this.scene.background = new THREE.Color(0x8ea2b4);
        // the map's sky (sky.js; the flat colour until it is loaded / without one)
        if (w.info.sky) files.sky.then(sky => {
          if (!sky || this.world !== w) return;
          this.sky = sky; this.scene.add(sky.mesh); this.needsRender = true;
        }).catch(err => console.warn('sky not loaded:', err));
        const b = w.info.bounds;
        const span = b ? Math.max(b.maxs[0] - b.mins[0], b.maxs[1] - b.mins[1]) : 8000;
        // the fog: with the game's lighting the fog the server sent (config string 9; most servers send
        // none), else a light distance haze
        const gfog = this.M.d.meta.fog;
        if (gameLighting) {
          installGameFog();
          this.scene.fog = gfog && !this.promodClient ? new THREE.Fog(new THREE.Color(...gfog.color), gfog.start, -gfog.density) : null;   // (r_fog 0 on a Promod client)
        } else this.scene.fog = new THREE.Fog(0x8ea2b4, span * 0.9, span * 3);
        if (w.info.sun && w.info.sun.angles) {
          const [p, y] = w.info.sun.angles.map(a => a * Math.PI / 180);
          this.sun.position.set(Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p));
          if (w.info.sun.sunColor) this.sun.color.setRGB(...w.info.sun.sunColor);
          // the game's sun (sunPosition / sunDiffuse of its shaders): direction towards the sun, colour
          // x (sunLight - ambientScale) x (1 - diffuseFraction); older exports: colour x sunLight
          SUN.dir.value.copy(this.sun.position).normalize();
          if (w.info.sun.dir) SUN.dir.value.set(...w.info.sun.dir).normalize();
          const k = w.info.sun.sunLight != null ? w.info.sun.sunLight : 1;
          if (w.info.sun.diffuse) SUN.color.value.setRGB(...w.info.sun.diffuse);
          else SUN.color.value.setRGB(...(w.info.sun.sunColor || [1, 1, 1]).map(c => c * k));
        }
        this.effects.setSites(w.sites || []);
        if (this.mapMarks) this.mapMarks.dispose();
        this.mapMarks = new MapMarks(this.scene, w.entities);
        // the script models: destructible cars and the gametypes' objects, with their state from the demo
        // (a model loaded: a hidden mesh of it, its shaders compiled in the background before an item shows it - warmMeshes)
        this.scriptModels = new ScriptModels(this.M, w.scriptModels, this.characters, w.lightGrid, () => { this.needsRender = true; if (this.scriptModels && this.scriptModels.warmMeshes()) this.warmShaders(); }, w.props);
        this.scriptModels.setCollision(w.scriptCollision);
        this.scene.add(this.scriptModels.group);
        // the dropped weapons and the grenades in flight (worldWeapons.js)
        this.worldWeapons = new WorldWeapons(this.M, this.characters, w.lightGrid, () => this.actors.weaponTable, () => { this.needsRender = true; });
        this.worldWeapons.enabled = this.itemsOn !== false;
        this.worldWeapons.lodBias = this.promodClient ? PROMOD_LOD_BIAS : 0;
        this.scene.add(this.worldWeapons.group);
        // ?audit=1: the assets coloured by the audit's status (audit.js, tools/audit/asset_audit.py)
        if (devParam('audit')) {
          AuditView.load('maps3d/' + name + '/').then(a => {
            if (!a || this.world !== w) return;
            this.audit = a;
            this.auditInfo = el('div', { class: 'audit-info' }, 'Audit: ' + a.legend() + ' - click an asset');
            this.stage.append(this.auditInfo);
            const apply = () => { a.apply(this.world.group); if (this.scriptModels) a.apply(this.scriptModels.group); if (this.fx) a.apply(this.fx.group); this.needsRender = true; };
            apply();
            this.auditTimer = setInterval(apply, 1000);         // script models appear later
          });
        }
        this.propsRow.hidden = !w.props;
        if (w.props) { w.props.lodBias = this.promodClient ? PROMOD_LOD_BIAS : 0; w.props.lodEye = null; this.propsSel.value = this.loadPropsMode(w.props); }
        this.mapName = name;
        this.actors.setLightGrid(w.lightGrid);
        // the effects (fx.js): the map's ambient effects (smoke, fire, dust from the createfx placements)
        // and the demo's own (explosions, smoke grenades, blood, muzzle flashes, scripted effects);
        // effects 'off': none, 'ambient' / 'demo': only those
        const fxOpt = gfx.fx;
        // the sounds (sound.js; ?sound=off: none): the world impacts come from the effects' traces
        if (files.sound) {
          files.sound.then(async snd => {
            if (snd) await nextTask();                   // (its audio context and the demo's sounds: a task of their own)
            if (!snd || this.world !== w) return;
            this.sound = snd;
            snd.setDemo(this.M, this.fx);
            // (the first-person reload sounds need the weapon files and the view animations' notes)
            this.viewmodel.ready.then(t => { if (t && t.clips && this.sound === snd) snd.addViewNotes(n => this.viewmodel.entry(n), t.clips); }).catch(() => null);
            snd.setVolume(this.soundVolume);
            this.soundRows.hidden = false;
            this.soundBtn.checked = this.soundWanted;
            const active = !navigator.userActivation || navigator.userActivation.hasBeenActive;
            if (this.soundWanted && active) this.setSound(true);
            else if (this.soundWanted) this.soundNote.textContent = 'starts with the first click';
            this.syncSoundHint();
          }).catch(err => console.warn('sounds not loaded:', err));
        }
        if (fxOpt !== 'off') {
          // (a Promod demo: the effects of Promod's weapon files - viewmodels.json, before the demo's effects are set up)
          Promise.all([FxSystem.load('maps3d/' + name + '/', w.lightGrid, w.info.lights, w.info.sun && w.info.sun.index != null ? w.info.sun.index : 1, files.fx),
            isPromod(this.M) ? this.characters.viewModels() : null]).then(([fx, vmt]) => {
            if (!fx || this.world !== w) return;
            fx.marksShown = graphics().marks !== 'off';
            fx.noClouds = fx.noLights = this.promodClient;     // (fx_drawClouds 0, r_dlightLimit 0)
            if (vmt && vmt.promod) fx.setWeaponOverrides(vmt.promod.weapons);
            fx.setModels(this.characters, () => { this.needsRender = true; });   // a debris model loaded
            fx.setDemo(this.M);
            fx.scripts = this.scriptModels;            // the cars stop bullets and debris (scriptModels.js trace)
            // the players' hit boxes in their animated pose (hitboxes.js): the animations in any player mode
            const A = this.actors;
            if (A.anims) {
              fx.animLoad = A.loadAnimations().catch(() => false);
              fx.hitBoxes.setAnimation({ animator: A.animator, anims: A.anims, controllers: A.controllers, ready: () => A.animReady });
            }
            fx.setWorld(w);
            this.fxOpts = { ambient: fxOpt !== 'demo', demo: fxOpt !== 'ambient' };
            this.fx = fx; this.scene.add(fx.group); this.needsRender = true; this.warmShaders(true);
            fx.casings = this.casingsOn !== false;
            if (this.sound) this.sound.setDemo(this.M, fx);
            this.effects.realFx = this.fxOpts.demo;     // no marker clouds where the real smoke is drawn
            this.actors.realFlash = this.fxOpts.demo;   // no marker sphere where the muzzle flash is drawn
          }).catch(err => console.warn('effects not loaded:', err));
        }
        // the reflection probes of the specular maps: part of the specular term, which Specular Lighting switches at once
        // (lighting.js SPECULAR - the game's r_specular takes both, the probes and the highlights)
        PROBES.on.value = 0;
        if (w.probes) w.probes.activate(true);
        this.actors.setProbes(w.probes);
        if (gameLighting) this.viewmodel.setLighting(w.lightGrid, w.probes);
        // the game's sun shadow map (shadows.js): world, props and players cast (graphics: sun shadows)
        if (w.lightGrid && gfx.shadows !== 'off' && !this.promodClient) {
          this.shadows = this.shadows || new SunShadows(this.renderer);
          this.shadows.depthMats.beforeStatic = () => { if (this.world && this.world.props) this.world.props.uncull(); };
          // (every moving caster is below one of these: shadows.js)
          this.movers = [this.actors.root, this.scriptModels.group, this.worldWeapons.group];
          castShadows(w.mesh);
          if (w.props) { castShadows(w.props.high); castShadows(w.props.mid); castShadows(w.props.low); }   // (mid: the dynamic entities' LODs between)
        }
        this.updateHint();
      } catch (err) {
        console.error(err);
        this.fallback('The 3D map data for ' + name + ' could not be loaded (' + err.message + ').');
      }
    } else {
      this.fallback('No 3D map data for ' + (map || 'this map') + ' - run tools/export/export_maps.py (see README).');
    }
    // start the camera over the area the players used
    const b = M.bbox;
    if (b) this.cams.frame({ mins: [b.minX, b.minY, M.zRange[0]], maxs: [b.maxX, b.maxY, M.zRange[1]] });
    // deep link ?cam=x,y,z,yaw,pitch: a free camera there (yaw / pitch in degrees)
    const cam = (devParam('cam') || '').split(',').map(Number);
    if (cam.length === 5 && cam.every(Number.isFinite)) {
      this.cams.place(...cam);
      this.R.camMode = 'free';
      this.R.syncToggles();
      this.camHint.textContent = MODE_HELP.free;
      fadeHint(this.camHint);
    }
    this.needsRender = true;
    this.R.invalidate();
    // (the map's shaders ready before its first frame: no frame of the map has been drawn yet - nothing above awaits)
    if (this.world) await this.prewarm();
    else if (this.step('shaders')) this.step('shaders').end('shaders', 'none');
    if (this.step('frame')) this.step('frame').start('frame');      // (its end: loop, the first frame drawn)
    this.warmShaders();
  }

  /** the load's Textures step: the textures requested since the map came (the world's, the props', the players' - all through
   *  textures.js) against those whose image is in; done when every one of them is (after the map models were built: theirs
   *  are asked for then), or after TEX_WAIT_MS */
  trackTextures() {
    const TEX_WAIT_MS = 60000;
    const base = textureCounts(), t0 = performance.now();
    const tick = () => {
      const T = this.step('textures');
      if (!T || this.destroyed) { clearInterval(this.texTrack); this.texTrack = 0; return; }
      // (the ones on their way when the map came count too: their arrivals are among those counted from then)
      const c = textureCounts(), asked = c.requested - base.arrived, got = c.arrived - base.arrived;
      T.progress('textures', asked ? got / asked : 0, asked ? got + ' of ' + asked : '');
      const built = !T.open('props') && !T.open('world');
      if ((built && got >= asked) || performance.now() - t0 > TEX_WAIT_MS) {
        T.end('textures', got >= asked ? (asked ? '' : 'none') : 'still loading');
        clearInterval(this.texTrack); this.texTrack = 0;
      }
    };
    clearInterval(this.texTrack);
    this.texTrack = setInterval(tick, 250);
    this.step('textures').start('textures');
  }

  /** the map's first frame with its shaders compiled beforehand: ~80 programs, compiled in parallel by the browser (compileAsync,
   *  KHR_parallel_shader_compile) while the view shows its loading hint, instead of one after the other inside the first frame
   *  (a task of 2-6 s). Nothing else is drawn before the first frame. (Drawing the scene off-screen as well - ANGLE finishes
   *  part of the D3D shaders only at their first draw - made the first frame quicker still, but changed some pictures
   *  afterwards in the tools/bench quality check: not used.) Without the extension (Firefox): as before. */
  async prewarm() {
    const r = this.renderer;
    // (without the extension - Firefox: the compiles queued at once, then gpuIdle waits - without blocking - until the
    // WebGL process has done them; compiled inside the first frame they stopped the page for 2-3 s)
    const parallel = r.extensions.has('KHR_parallel_shader_compile');
    this.warming++;
    if (this.step('shaders')) this.step('shaders').start('shaders');
    this.info.set('Preparing the 3D view (shaders) …', { open: !this.step('shaders') });
    try {
      if (parallel) await this.compileNew(this.scene, this.camera, true);
      else { r.compile(this.scene, this.camera); await this.gpuIdle(); }
      await this.firstUse(parallel);
    } catch (err) {
      console.warn('shader warm-up:', err);
    } finally {
      if (this.step('shaders')) this.step('shaders').end('shaders', parallel ? undefined : 'one by one');
      this.warming--;
      this.needsRender = true;
      if (!this.destroyed) this.updateHint();
    }
  }
  /** until the graphics card has done everything queued so far (a fence, polled without blocking: Firefox answers it from
   *  its WebGL process as it gets there), at most maxMs */
  async gpuIdle(maxMs = 15000) {
    const gl = this.renderer.getContext();
    if (!gl.fenceSync) return;
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!f) return;
    // (no gl.flush(): in Firefox it is a round trip that waits for all the queued work - the browser submits the fence
    // with the task's end anyway)
    const t0 = performance.now();
    try {
      while (!this.destroyed && !gl.isContextLost() && gl.getSyncParameter(f, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() - t0 < maxMs) await new Promise(res => setTimeout(res, 30));
    } finally { gl.deleteSync(f); }
  }
  /** the shaders of what in `scene` no warm-up has compiled yet (parallel: compileAsync -> Promise, when they are ready) - with
   *  KHR_parallel_shader_compile (Chrome) only: without it (Firefox) the whole scene's compile at every warm-up stays. There
   *  the compiles of the new objects alone, queued within a few ms of each other, made Firefox's main thread wait for all of
   *  them in one piece (1.9 - 2.5 s, PWebGL SyncPing), and holding the warm-ups back to one at a time made the 3D view ready
   *  0.6 - 1.1 s later (FINAL test H1 2026-12-09: loadbench ab1 / ab2).
   *  three.js's compile() works out every mesh's program parameters and key even where the program exists (getParameters,
   *  getProgramCacheKey): with the whole scene compiled again for each model that came in, that was 2.4 - 2.6 s of a load's
   *  main thread (Chrome profile, FINAL test H1 2026-12-09) against 13 - 35 ms for the map's first warm-up. Per scene the
   *  materials done, by object kind (skinned, instanced, receives shadows, the geometry's attributes - what makes three.js
   *  build another program for one material) and material version; forgotten when what every program depends on changes
   *  (the visible lights, the fog, the tone mapping, the shadow map). What this misses is compiled at its first draw, as
   *  without a warm-up: the same pictures. */
  compileNew(scene, camera, parallel) {
    const r = this.renderer, W = this.warmed || (this.warmed = new WeakMap());
    let lights = '';
    scene.traverseVisible(o => { if (o.isLight) lights += o.type + (o.castShadow ? '+' : '') + ','; });
    const key = lights + '|' + (scene.fog ? scene.fog.type : '') + '|' + r.toneMapping + '|' + r.outputColorSpace + '|' + r.shadowMap.enabled + r.shadowMap.type + '|' + (scene.environment ? 1 : 0);
    let w = W.get(scene);
    if (!w || w.key !== key) W.set(scene, w = { key, done: new WeakMap() });
    const list = [];
    scene.traverse(o => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
      const k = objectKind(o), mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some(m => { const d = w.done.get(m); return !d || !d.has(m.version + k); })) list.push([o, k, mats]);
    });
    if (!list.length) return Promise.resolve();
    for (const [, k, mats] of list) for (const m of mats) { let d = w.done.get(m); if (!d) w.done.set(m, d = new Set()); d.add(m.version + k); }
    // (compile() walks its first argument with traverse() and takes the lights, fog and environment from the scene: these
    // objects only, as parts of `scene`)
    const part = new THREE.Object3D();
    part.traverse = fn => { for (const [o] of list) fn(o); };
    if (parallel) return r.compileAsync(part, camera, scene);
    r.compile(part, camera, scene);
    return Promise.resolve();
  }
  /** the X-Ray's programs (both looks on the players' meshes, the glow's passes - xray.js warmPairs) that no warm-up has
   *  compiled yet, by material and object kind: compiled with the scene's, so turning the X-Ray on does not stop the first
   *  X-Ray frame for them (Chrome: 0.17 - 0.2 s) */
  compileXray(parallel) {
    const r = this.renderer, done = this.xrayDone || (this.xrayDone = new Set()), list = [];
    for (const [o, m] of this.xray.warmPairs(this.actors.xrayTargets(null, null))) {
      const k = m.id + '|' + objectKind(o);
      if (!done.has(k)) { done.add(k); list.push([o, m]); }
    }
    if (!list.length) return Promise.resolve();
    // (compile() takes each object's material as it walks: each one swapped in for its turn, then back; no lights and no
    // fog - the X-Ray draws a player on his own, and three.js builds its programs for that)
    const part = new THREE.Object3D();
    part.traverse = fn => { for (const [o, m] of list) { const was = o.material; o.material = m; try { fn(o); } finally { o.material = was; } } };
    if (parallel) return r.compileAsync(part, this.camera);
    r.compile(part, this.camera);
    return Promise.resolve();
  }
  /** the compiled programs' first use ahead of their first draw, a few ms per task: three.js reads a program's uniforms and
   *  attributes when a frame first draws with it (onFirstUse), and the browser waits there for the program's link - Firefox:
   *  13 programs, 292 ms of the 612 ms frame after a seek to a quarter of FPS_368206_mp_crash_9x6H; Chrome 0.28 s of the
   *  load's frames (getProgramParameter, FINAL test F3 2026-12-09). Only programs whose link is done: Chrome asks without
   *  waiting (isReady, KHR_parallel_shader_compile); without it (Firefox) only after gpuIdle. The same uniforms are read
   *  either way: the same pictures. */
  async firstUse(parallel) {
    const used = this.usedPrograms || (this.usedPrograms = new WeakSet());
    let t0 = performance.now();
    for (const p of (this.renderer.info.programs || []).slice()) {
      if (this.destroyed) return;
      if (used.has(p) || !p.getUniforms || !p.program) continue;
      if (parallel && !p.isReady()) continue;
      p.getUniforms(); used.add(p);
      if (performance.now() - t0 > 8) { await new Promise(res => setTimeout(res, 0)); t0 = performance.now(); }
    }
  }
  /** the shaders of everything in the scene, also what is hidden now (a prop's coarse LOD, an effect's sprite), compiled in the
   *  background shortly after something loaded: otherwise the first frame that shows it stops for up to 300 ms in mid-playback */
  warmShaders(gate = false) {
    clearTimeout(this.warmTimer);
    if (this.scriptModels) this.scriptModels.warmMeshes();        // (the loaded script models' meshes, hidden: compiled here too)
    // gate: what just loaded is in the scene now - no frame until its shaders are compiled (the view keeps its last
    // frame meanwhile); otherwise 300 ms later, in the background
    const run = async () => {
      if (this.destroyed) return;
      const parallel = this.renderer.extensions.has('KHR_parallel_shader_compile');
      if (gate) this.warming++;
      try {
        for (const [scene, camera] of [[this.scene, this.camera], [this.viewmodel.scene, this.viewmodel.camera]]) {
          if (parallel) await this.compileNew(scene, camera, true).catch(() => null);
          else this.renderer.compile(scene, camera);
        }
        if (parallel) await this.compileXray(true).catch(() => null); else this.compileXray(false);
        // (without the extension: the compiles are queued - waited for without blocking before a gated frame)
        if (!parallel && gate) await this.gpuIdle();
        // (the new programs' first use: before the gated frame; else in the background, when they are linked)
        if (gate) await this.firstUse(parallel);
        else if (parallel) this.firstUse(true);
        else this.gpuIdle().then(() => this.firstUse(false));
      } finally {
        if (gate) { this.warming--; this.needsRender = true; }
      }
    };
    if (gate) run(); else this.warmTimer = setTimeout(run, 300);
  }

  fallback(text) {
    const T = this.R.loadTrack;
    if (T) T.skip(['world', 'light', 'props', 'textures', 'shaders'], 'no 3D data');
    this.fellBack = true;
    const g = groundPlane(this.M);
    this.scene.add(g.group);
    this.scene.background = new THREE.Color(0x0b0b0c);
    this.propsRow.hidden = true;
    this.info.set(text + ' Showing the minimap as the ground.', { warn: true });
  }

  /* ---------- options: the Camera, Display and Graphics popovers of the rail (main.js: panels) ---------- */
  buildToolbar() {
    const playerSel = el('select', { onchange: e => { const v = e.target.value; if (v === '') { if (this.R.focus != null) this.R.setFocus(this.R.focus); } else if (Number(v) !== this.R.focus) this.R.setFocus(Number(v)); } });
    this.playerSel = playerSel;
    this.fillPlayerSelect();
    this.propsSel = el('select', { onchange: e => this.setPropsMode(e.target.value, true) },
      el('option', { value: 'high' }, 'Models'), el('option', { value: 'low' }, 'Models (low detail)'),
      el('option', { value: 'boxes' }, 'Boxes'), el('option', { value: 'off' }, 'Off'));
    this.propsRow = selectRow('Props', this.propsSel, "Static models (props) and the map's dynamic entities (bottles, cans, crates - where the map places them): the real models (the game's detail level by distance, or the lowest everywhere), see-through boxes of their bounds (foliage in green), or none");
    this.propsRow.hidden = true;
    this.playersSel = el('select', { onchange: e => this.setPlayersMode(e.target.value, true) },
      el('option', { value: 'simple' }, 'Simple'), el('option', { value: 'models' }, 'Models'));
    // sound: on at 30 % unless the user chose otherwise (remembered); the browsers start audio only
    // after a click or key in the page - until then it waits (armed below), without an error
    this.soundWanted = displaySwitch('sound'); this.soundVolume = DISPLAY.volume;
    const savedVolume = stored(K.volume), volume = Number(savedVolume);
    if (savedVolume != null && savedVolume !== '' && volume >= 0 && volume <= 1) this.soundVolume = volume;
    this.soundBtn = el('input', { type: 'checkbox', onchange: e => this.setSound(e.target.checked, true) });
    this.soundNote = el('span');
    this.soundVol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(this.soundVolume), title: 'Volume', 'aria-label': 'Volume',
      oninput: e => { this.soundVolume = Number(e.target.value); if (this.sound) this.sound.setVolume(this.soundVolume); store(K.volume, String(this.soundVolume)); } });
    this.soundRows = el('div', { class: 'grp', hidden: true }, el('h4', null, 'Sound'),
      switchRow('Game sounds', this.soundBtn, { title: 'The game\'s sounds with the replay: shots, impacts, footsteps, explosions, the announcer (heard at the camera)', small: this.soundNote }),
      el('label', { class: 'sw' }, el('span', { class: 'sw-l' }, 'Volume'), this.soundVol));
    this.xraySel = el('select', { onchange: e => this.setXray(e.target.value, true) }, ...XRAY_MODES.map(([v, label]) => el('option', { value: v }, label)));
    this.xrayLookSel = el('select', { onchange: e => this.setXrayLook(e.target.value, true) }, ...XRAY_LOOKS.map(([v, label]) => el('option', { value: v }, label)));
    this.xrayFadeBox = el('input', { type: 'checkbox', onchange: e => this.setXrayFade(e.target.checked, true) });
    this.killfeedBox = el('input', { type: 'checkbox', onchange: e => this.setKillfeed(e.target.checked, true) });
    this.tracersBox = el('input', { type: 'checkbox', onchange: e => this.setTracers(e.target.checked, true) });
    this.itemsBox = el('input', { type: 'checkbox', onchange: e => this.setItems(e.target.checked, true) });
    this.casingsBox = el('input', { type: 'checkbox', onchange: e => this.setCasings(e.target.checked, true) });
    this.switchBoxes = {};
    for (const k of ACTOR_SWITCHES) this.switchBoxes[k] = el('input', { type: 'checkbox', onchange: e => this.setActorSwitch(k, e.target.checked, true) });
    this.hudBox = el('input', { type: 'checkbox', onchange: e => this.setHud(e.target.checked, true) });
    // Player HP (the Replay's: hpOverlay.js - also shown in 2D)
    this.hpBox = el('input', { type: 'checkbox', checked: this.R.hp.on, onchange: e => this.setPlayerHp(e.target.checked, true) });
    this.hpStyleSel = el('select', { onchange: e => this.setPlayerHpStyle(e.target.value, true) },
      ...HP_STYLES.map(([v, label]) => el('option', { value: v, selected: v === this.R.hp.style ? 'selected' : null }, label)));
    // sound wanted (the default) starts with the first click / key / touch in the page - opening a demo,
    // play, the timeline (a dropped file is no user gesture for the browsers: then the next click)
    const arm = () => { if (this.soundWanted && this.sound && this.visible && (!this.sound.enabled || !this.sound.ctx || this.sound.ctx.state !== 'running')) this.setSound(true); this.syncSoundHint(); };
    // (a demo opened by a link: no click yet, the browser holds the sound back)
    this.soundHint = el('button', { class: 'sound-hint', hidden: true, title: 'The browser starts sound only after a click' }, 'Click to enable sound');
    this.stage.append(this.soundHint);
    const ARM_EVENTS = ['pointerdown', 'pointerup', 'keydown', 'touchend'];
    for (const ev of ARM_EVENTS) window.addEventListener(ev, arm, { capture: true });
    this.offArm = () => { for (const ev of ARM_EVENTS) window.removeEventListener(ev, arm, { capture: true }); };
    // graphics (graphics.js): applied when the map loads - a change rebuilds the 3D view
    const gNow = graphics(), gRows = [], camRows = [];
    this.gSelects = {};
    for (const g of GRAPHICS) {
      const fixed = urlGraphics(g.key);
      if (g.panel === 'camera') {
        // (the Camera popover's: a live choice of two or three values as a segmented control - its .value as a select's)
        const seg = C4.ui.segmented(g.values, v => { seg.value = v; setGraphics(g.key, v); this.applyGraphics(g.key, v); }, 'small');
        seg.value = gNow[g.key];
        if (fixed) for (const b of seg.querySelectorAll('button')) b.disabled = true;
        this.gSelects[g.key] = seg;
        camRows.push(el('div', { class: 'sel seg-row', title: g.title + (fixed ? ' - set by the page address (?' + g.key + '=)' : '') }, el('small', null, g.label), seg));
        continue;
      }
      const sel = el('select', { disabled: fixed ? 'disabled' : null, onchange: e => {
        setGraphics(g.key, e.target.value);
        if (g.live) this.applyGraphics(g.key, e.target.value); else if (this.R.app.reload3d) this.R.app.reload3d('graphics');
      } },
        g.values.map(([v, label]) => el('option', { value: v, selected: v === gNow[g.key] ? 'selected' : null }, label)));
      this.gSelects[g.key] = sel;
      gRows.push(selectRow(g.label, sel, g.title + (fixed ? ' - set by the page address (?' + g.key + '=)' : '')));
    }
    const resetBtn = () => el('button', { class: 'tb wide', title: 'All Display, Sound and Graphics options and the field of view back to their defaults and the camera back to POV (forgets your choices)', onclick: () => this.resetDefaults() }, icon('reset', 's'), 'Reset to defaults');
    this.panels = [
      { key: 'camera', title: 'Camera', hint: 'Cam button / C', icon: 'camera', node: el('div', { class: 'pop-body' },
        el('div', { class: 'grp' },
          selectRow('Player', playerSel, 'Selected player (follow / first person); also click a player in the view or the team panel'),
          ...camRows,
          el('button', { class: 'tb wide', title: 'The free camera back to the overview over the players', onclick: () => this.resetView() }, icon('reset', 's'), 'Reset free camera'))) },
      { key: 'display', title: 'Display', hint: '3D only', icon: 'sliders', node: el('div', { class: 'pop-body' },
        el('div', { class: 'grp' },
          selectRow('Players', this.playersSel, 'Player display: capsules, or the real character models (body and head from the demo, animated with the game\'s animations)'),
          selectRow('X-Ray', this.xraySel, 'Living players behind walls and props in the team colour, the selected player in orange (key X cycles). "Players + names" also shows every name - a player out of sight gets his name on a badge with the team shape (▲ / ◆) - and keeps overlapping names apart'),
          selectRow('X-Ray look', this.xrayLookSel, 'Glow: a glow in the team colour around the hidden parts of a player, never over a player. Silhouette: a see-through silhouette in the team colour over them'),
          switchRow('X-Ray centre fade', this.xrayFadeBox, { title: 'The X-Ray fades near the middle of the view, where the player aims, so it does not cover an enemy there' }),
          this.propsRow,
          switchRow('View lines', this.switchBoxes.viewLines, { title: 'A line from each player\'s eyes along the view (the real pitch), in the team colour' }),
          switchRow('Player rings', this.switchBoxes.rings, { title: 'A ring in the team colour at the feet of each player model (Players: Models)' }),
          switchRow('Enemy names', this.switchBoxes.enemyNames, { title: 'The enemies\' names over their heads (enemies of the player in first person, else of the selected player, else of the player the demo follows). Off: as in the game, only teammates are named; the selected / hovered player and X-Ray\'s "Players + names" keep theirs' }),
          switchRow('Kill feed', this.killfeedBox, { title: "The game's kill feed, lower left in every camera: the obituaries and the server's messages, " + C4.killfeed.WINDOWS[0].time / 1000 + ' s each, friend and enemy from the view of the player seen' }),
          switchRow('Game HUD', this.hudBox, { title: "First person: the game's HUD (Promod's layout, placed as the game places it) - the minimap, ammo and grenades, the round timer and the alive counts, the hit marker, the hints, the server's messages, the teammates' names over their heads, the damage arcs, the low health and flashbang overlays, the grenade warning, the chat, Promod's ready-up panel and \"Following\"" }),
          switchRow('Player HP', this.hpBox, { title: "The real health of the player the demo's player state belongs to - the recording player, or the teammate he follows (named then) - as the demo has it, bottom centre in 2D and 3D. 3D: while the camera shows that player (POV or Follow on him). Hidden with the HUD button (H), for a spectator, in the intermission and a kill cam" }),
          selectRow('Player HP style', this.hpStyleSel, 'Player HP: a bar and the number, the bar alone or the number alone (0 - 100; the bar from red over yellow to green)'),
          switchRow('Grenades and dropped weapons', this.itemsBox, { title: "The grenades in flight (their own model, spinning as the demo has it) and the weapons on the ground, where the demo's entities have them" }),
          switchRow('Shell casings', this.casingsBox, { title: "The cases each shot ejects, the game's shell eject effect at the gun's ejection port" }),
          switchRow('Bullet tracers', this.tracersBox, { title: "The game's bullet tracers: a short glowing streak flying from the muzzle, gone at the impact - for 20 % of the hits the server reports (cg_tracerChance) and half the shots of the player seen in first person (cg_firstPersonTracerChance)" })),
        this.soundRows, el('div', { class: 'grp' }, resetBtn())) },
      { key: 'graphics', title: 'Graphics', hint: 'reloads the 3D map', icon: 'sun', node: el('div', { class: 'pop-body' },
        el('div', { class: 'grp' }, ...gRows),
        el('p', { class: 'pop-note' }, 'Lower settings help on slow graphics cards. A change reloads the 3D map (the POV weapon, crosshair, specular lighting, world decals, impact marks and the render scale switch at once); time, selection and the other options stay.'),
        el('div', { class: 'grp' }, resetBtn())) }
    ];
  }
  fillPlayerSelect() {
    const d = this.M.d, sel = this.playerSel;
    sel.textContent = '';
    sel.append(el('option', { value: '' }, '— POV / followed —'));
    for (const t of d.teams) {
      const ps = d.players.filter(p => p.team === t.key && d.positions[p.client]);
      if (!ps.length) continue;
      const g = el('optgroup', { label: this.R.app.teamName(t.key) });
      for (const p of ps) g.append(el('option', { value: String(p.client) }, p.cleanName));
      sel.append(g);
    }
    this.syncPlayerSelect();
  }
  syncPlayerSelect() { this.playerSel.value = this.R.focus != null ? String(this.R.focus) : ''; this.needsRender = true; }

  /** the camera mode; user: the viewer's own choice (Reset free camera - remembered); the bar's Cam button and C go through
   *  the Replay (replay.js setCamMode), which this follows */
  setMode(mode, user = false) {
    this.cams.setMode(mode);
    if (this.R.camMode !== mode) { this.R.camMode = mode; this.R.syncToggles(); }
    this.R.invalidate();
    if (user) { try { localStorage.setItem(CAM_KEY, mode); } catch (err) { /* not stored */ } }
    this.camHint.textContent = MODE_HELP[mode];
    this.camHint.hidden = false;
    fadeHint(this.camHint);
    this.needsRender = true;
  }
  /** a graphics setting that applies without rebuilding the view (graphics.js "live") */
  applyGraphics(key, value) {
    if (key === 'viewmodel') this.viewmodel.enabled = value !== 'off';
    if (key === 'crosshair') this.viewmodel.crosshair = value !== 'off';
    if (key === 'decals' && this.world) {
      // r_drawDecals: the world's decal groups (mapLoader.js, matinfo kind 'decal'); a material the view never draws stays hidden
      this.world.group.traverse(o => {
        for (const m of !o.material ? [] : Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m.userData.matinfo || m.userData.matinfo.kind !== 'decal') continue;
          if (m.userData.drawn === undefined) m.userData.drawn = m.visible;
          m.visible = m.userData.drawn && value !== 'off';
        }
      });
    }
    if (key === 'marks' && this.fx) this.fx.marksShown = value !== 'off';     // fx_marks (fx.js drawMarks)
    if (key === 'specular') setSpecular(value === 'on');
    if (key === 'fov') {
      // cg_fov (pov.js): the first-person camera takes it with its next frame (renderFrame: viewmodel.fov(); the other cameras
      // keep their own 60 degrees). A video export keeps the one it started with: the choice waits for its end (exportVideo3d.js)
      if (this.exporting) this.fovAfterExport = value; else setCgFov(Number(value));
    }       // r_specular (lighting.js: a uniform; the specular maps load when on)
    if (key === 'scale') {
      // the 3D picture's pixels per CSS pixel; the canvas keeps its place and size on the page, the browser stretches the
      // picture (the video export sets its own size and puts this one back: exportVideo3d.js)
      const s = renderScale(value);
      if (s !== this.renderScale) {
        this.renderScale = s;
        if (!this.exporting) { this.renderer.setPixelRatio(this.pagePixelRatio * s); this.resize(); }
      }
    }
    this.needsRender = true;
  }
  /** cg_fov in use (pov.js: the Field of view preset; during a video export the one it started with) */
  get cgFov() { return getCgFov(); }
  /** every Display, Sound and Graphics option back to app/defaults.js: the saved choices forgotten, the live ones applied at
   *  once, the 3D map reloaded if a graphics option that needs it changed (a URL parameter still wins on its page) */
  resetDefaults() {
    const before = graphics();
    clearOptions();
    const now = graphics(), reload = GRAPHICS.some(g => !g.live && before[g.key] !== now[g.key]);
    this.setMode(this.R.startCam());                    // (the camera of defaults.js, not remembered as a choice)
    this.setXray(DISPLAY.xray);
    this.setXrayLook(DISPLAY.xrayLook);
    this.setXrayFade(DISPLAY.xrayFade);
    this.setKillfeed(DISPLAY.killfeed);
    this.setItems(DISPLAY.items);
    this.setCasings(DISPLAY.casings);
    for (const k of ACTOR_SWITCHES) this.setActorSwitch(k, DISPLAY[k]);
    this.setHud(DISPLAY.hud);
    this.setPlayerHp(DISPLAY.playerHp);
    this.setPlayerHpStyle(DISPLAY.playerHpStyle);
    this.setTracers(DISPLAY.tracers);
    this.soundWanted = DISPLAY.sound;
    this.setSound(DISPLAY.sound);
    this.soundVolume = DISPLAY.volume; this.soundVol.value = String(DISPLAY.volume);
    if (this.sound) this.sound.setVolume(DISPLAY.volume);
    this.setPlayersMode(DISPLAY.players);
    this.setPropsMode(DISPLAY.props);
    if (this.R.app.fps) this.R.app.fps.set(DEFAULTS.viewer.fps);   // (the Layers popover's FPS counter: main.js)
    for (const g of GRAPHICS) {
      this.gSelects[g.key].value = now[g.key];
      if (g.live) this.applyGraphics(g.key, now[g.key]);
    }
    if (reload && this.R.app.reload3d) this.R.app.reload3d('graphics');
  }
  /** X-Ray: 'off' | 'players' | 'names' (xray.js); user: chosen in the popover or with X - remembered */
  setXray(mode, user = false) {
    mode = XRAY_MODES.some(m => m[0] === mode) ? mode : 'off';
    this.xrayMode = mode;
    if (this.xraySel) this.xraySel.value = mode;
    if (user) store(K.xray, mode);
    this.R.invalidate();
    this.needsRender = true;
  }
  /** the X-Ray's look: 'glow' | 'silhouette' (xray.js XRAY_LOOKS); user: chosen in the popover - remembered */
  setXrayLook(look, user = false) {
    look = XRAY_LOOKS.some(m => m[0] === look) ? look : DISPLAY.xrayLook;
    this.xray.look = look;
    if (this.xrayLookSel) this.xrayLookSel.value = look;
    if (user) store(K.xrayLook, look);
    this.needsRender = true;
  }
  /** the X-Ray's centre fade on / off (user: chosen in the popover - remembered) */
  setXrayFade(on, user = false) {
    this.xray.fade = !!on;
    if (this.xrayFadeBox) this.xrayFadeBox.checked = !!on;
    if (user) store(K.xrayFade, on ? 'on' : 'off');
    this.needsRender = true;
  }
  /** the kill feed over the view on / off (user: from the toolbar - remembered) */
  setKillfeed(on, user = false) {
    this.killfeedOn = on;
    this.killfeedBox.checked = on;
    if (user) store(K.killfeed, on ? 'on' : 'off');
    this.needsRender = true;
  }
  /** the grenades in flight and the dropped weapons on / off */
  setItems(on, user = false) {
    this.itemsOn = on;
    if (this.worldWeapons) this.worldWeapons.enabled = on;
    if (this.itemsBox) this.itemsBox.checked = on;
    if (user) store(K.items, on ? 'on' : 'off');
    this.needsRender = true;
  }
  /** the shell casings on / off */
  setCasings(on, user = false) {
    this.casingsOn = on;
    if (this.fx) this.fx.casings = on;
    if (this.casingsBox) this.casingsBox.checked = on;
    if (user) store(K.casings, on ? 'on' : 'off');
    this.needsRender = true;
  }
  /** a player overlay switch (ACTOR_SWITCHES: view lines, player rings, enemy names) on / off */
  setActorSwitch(key, on, user = false) {
    this.actors[key] = on;
    if (this.switchBoxes && this.switchBoxes[key]) this.switchBoxes[key].checked = on;
    if (user) store(K[key], on ? 'on' : 'off');
    this.R.invalidate();
    this.needsRender = true;
  }
  /** the game's HUD in first person on / off */
  setHud(on, user = false) {
    this.hud.enabled = on;
    if (this.hudBox) this.hudBox.checked = on;
    this.R.invalidate();                 // (the teammates' name labels: the HUD's or the view's - actors.js)
    if (user) store(K.hud, on ? 'on' : 'off');
    this.needsRender = true;
  }
  /** Player HP on / off (hpOverlay.js; user: from the popover - remembered) */
  setPlayerHp(on, user = false) {
    this.R.hp.setOn(on, user);
    if (this.hpBox) this.hpBox.checked = !!on;
  }
  /** Player HP's style: 'both' / 'bar' / 'number' (user: from the popover - remembered) */
  setPlayerHpStyle(style, user = false) {
    this.R.hp.setStyle(style, user);
    if (this.hpStyleSel) this.hpStyleSel.value = this.R.hp.style;
  }
  /** the bullet tracers on / off */
  setTracers(on, user = false) {
    this.tracers.enabled = on;
    if (this.tracersBox) this.tracersBox.checked = on;
    if (user) store(K.tracers, on ? 'on' : 'off');
    this.needsRender = true;
  }
  /** the hint while the sound is wanted and the page has had no click yet */
  syncSoundHint() {
    const U = navigator.userActivation;
    this.soundHint.hidden = !(this.sound && this.soundWanted && this.visible && U && !U.hasBeenActive);
  }
  /** sound on / off (user: from the button - remembered) */
  setSound(on, user = false) {
    if (user) { this.soundWanted = on; store(K.sound, on ? 'on' : 'off'); }
    if (!this.sound) return;
    this.sound.enable(on && this.visible);
    this.soundBtn.checked = on;
    this.soundNote.textContent = '';
  }
  loadPropsMode(props) {
    const v = stored(K.props);
    return props.setMode(['high', 'low', 'boxes', 'off'].includes(v) ? v : DISPLAY.props);
  }
  setPropsMode(mode, user = false) {
    const p = this.world && this.world.props;
    if (!p) return;
    this.propsSel.value = p.setMode(mode);
    if (this.shadows) this.shadows.invalidate();              // the props cast from the static map
    if (user) store(K.props, mode);
    this.updateHint();
    this.needsRender = true;
  }
  /** map, triangle counts and load times (world / props) */
  updateHint() {
    const w = this.world;
    if (!w) return;
    const p = w.props, k = n => (n / 1000).toFixed(0) + 'k';
    const propsText = !p ? 'no props' : p.mode === 'off' ? 'props off'
      : p.mode === 'boxes' ? p.instanceCount + ' props as boxes'
      : p.instanceCount + ' props (' + p.modelCount + ' models' + (p.fallbackModels.length ? ', ' + p.fallbackModels.length + ' as boxes' : '') + ', ' + k(p.triangles) + ' triangles' + (p.mode === 'low' ? ', low detail' : '') + ')';
    // (the map's dynamic entities - bottles, cans, crates the game's client pushes around - are drawn with the props, where the map places them)
    const dynText = p && p.dynCount && p.mode !== 'off' ? ', ' + p.dynCount + ' dynamic entities' : '';
    this.info.set('Map: ' + this.mapName + ' (' + k(w.info.triangleCount) + ' triangles, ' + propsText + dynText + '; loaded in ' +
      ((w.worldMs + (w.propsMs || 0)) / 1000).toFixed(1) + ' s). Extracted from the game files.' +
      (this.mapName !== this.M.d.meta.map ? ' Using ' + this.mapName + ' for ' + this.M.d.meta.map + '.' : ''));
  }
  setPlayersMode(mode, user = false) {
    mode = mode === 'models' ? 'models' : 'simple';
    this.playersSel.value = mode;
    this.actors.setMode(mode);
    if (user) store(K.players, mode);
    if (mode === 'simple') this.playerNotice.hidden = true; else if (this.actors.failed.size) this.showPlayerNotice([...this.actors.failed.keys()]);
    this.R.invalidate();
    this.needsRender = true;
  }
  showPlayerNotice(failed) {
    if (this.actors.mode !== 'models' || !failed.length) return;
    this.playerNotice.textContent = 'Player models not available: ' + failed.join(', ') + ' - those players are shown as capsules.';
    this.playerNotice.hidden = false;
  }
  resetView() {
    const M = this.M, b = M.bbox;
    if (this.cams.mode !== 'free') this.setMode('free', true);
    if (b) this.cams.frame({ mins: [b.minX, b.minY, M.zRange[0]], maxs: [b.maxX, b.maxY, M.zRange[1]] });
  }
  capturesKeys(e) {
    if (!this.visible) return false;
    if (e.code === 'KeyX' && !e.shiftKey) { const i = XRAY_MODES.findIndex(m => m[0] === this.xrayMode); this.setXray(XRAY_MODES[(i + 1) % XRAY_MODES.length][0], true); return true; }
    return this.cams.captureKey(e);
  }

  /* ---------- show / hide / size ---------- */
  show() {
    this.visible = true; this.stage.hidden = false; this.resize(); this.needsRender = true; this.last = null; requestAnimationFrame(this.loop);
    if (this.sound && this.soundWanted && this.sound.ctx) this.sound.enable(true);
  }
  hide() { this.visible = false; this.stage.hidden = true; this.panelBlur.release(); if (this.sound && this.sound.enabled) this.sound.enable(false); }
  resize() {
    if (this.exporting) return;                    // the video export renders at its own size
    const r = this.stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.w = r.width; this.h = r.height;
    this.renderer.setSize(r.width, r.height, false);
    const dpr = this.pagePixelRatio;               // (the HUD at the page's resolution, whatever the 3D picture's render scale)
    this.hudCanvas.width = Math.round(r.width * dpr); this.hudCanvas.height = Math.round(r.height * dpr);
    this.hudFrame.reset();                         // (setting the size emptied the canvas)
    this.hudGlow.width = this.hudCanvas.width; this.hudGlow.height = this.hudCanvas.height;
    this.glowFrame.reset();
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  /* ---------- per playback frame ---------- */
  draw(t) {
    this.t = t;
    const R = this.R;
    if (this.mapMarks) this.mapMarks.set(R.opts.mapCams, R.opts.hurt);
    // (the reference of Enemy names: the player in first person / followed - the selected one, else the demo's own view)
    this.actors.update(t, { shown: R.shownPlayers(), focus: R.focus, hover: R.hover, labels: (R.opts.labels && !R.hudHidden) || this.xrayMode === 'names', lastKnown: R.opts.lastKnown,
      xrayNames: this.xrayMode === 'names', ref: R.focus != null ? R.focus : this.M.followedAt(t),
      hudNames: this.cams.mode === 'fp' && this.hud && this.hud.enabled && !R.hudHidden,
      tracer: this.fx && this.fx.tracer, scripts: this.scriptModels });
    this.effects.fp = this.cams.mode === 'fp';
    this.effects.update(t, R);
    if (this.scriptModels) {
      this.scriptModels.update(t);
      if (this.scriptModels.staticChanged && this.shadows) this.shadows.invalidate();
    }
    if (this.worldWeapons) this.worldWeapons.update(t);
    this.needsRender = true;
  }

  /** the centre of the sun shadow map: a point ahead of the camera */
  shadowCenter() {
    const f = new THREE.Vector3();
    this.camera.getWorldDirection(f);
    return this.camera.position.clone().addScaledVector(f, 700);
  }

  /** the weapons the given clients hold between a and b (ms; default the whole demo), each with the
   *  client's body model at its first use -> [{weapon, body}] (ViewModel.preload) */
  viewModelPairs(clients, a = -Infinity, b = Infinity) {
    const M = this.M, out = [], seen = new Set();
    for (const cl of clients) {
      const P = M.d.positions[cl];
      if (!P) continue;
      for (let i = 0; i < P.t.length; i++) {
        const t = P.t[i];
        if (t < a || t > b) continue;
        const name = M.weaponName(P.weapon[i], t);
        if (!name) continue;
        const models = this.actors.modelsAt(cl, t), body = models && models.body;
        const key = name + '|' + body;
        if (!seen.has(key)) { seen.add(key); out.push({ weapon: name, body }); }
      }
      // the recorder's offhand weapons (the grenade he holds and throws: viewanim.js)
      const W = M.d.psWeapon;
      for (let i = 0; W && i < W.t.length; i++) {
        if (W.client[i] !== cl || !W.offhand[i] || W.state[i] < 15 || W.state[i] > 20 || W.t[i] < a || W.t[i] > b) continue;
        const name = M.weaponName(W.offhand[i], W.t[i]), models = this.actors.modelsAt(cl, W.t[i]), body = models && models.body;
        const key = name + '|' + body;
        if (name && !seen.has(key)) { seen.add(key); out.push({ weapon: name, body }); }
      }
    }
    return out;
  }

  /** the player under client cl's crosshair within range (the crosshair's colour of a player without his
   *  player state: CG_CalcCrosshairColor's teammate / enemy test, here a trace along his view against the
   *  world and the players) -> 'friend' | 'enemy' | null */
  aimedPlayer(cl, t, target, range) {
    if (!range || !this.fx || !this.fx.tracer) return null;
    const tr = shotTracer(this.fx.tracer, this.M, t, cl);
    const e = target.eye, f = forward(target.yaw, target.pitch);
    const h = tr.trace([e.x, e.y, e.z], [e.x + f.x * range, e.y + f.y * range, e.z + f.z * range]);
    if (!h || h.player == null) return null;
    const team = c => { const p = this.M.d.players.find(x => x.client === c); return p ? p.team : null; };
    return team(h.player) === team(cl) ? 'friend' : 'enemy';
  }

  /** the player the follow / first-person camera uses: the selection, else the POV's followed player */
  cameraTarget() {
    const M = this.M, t = this.t;
    const cl = this.R.focus != null ? this.R.focus : M.followedAt(t);
    const s = cl != null ? M.sampleAt(cl, t) : null;
    if (!s || s.age > C4.mapConfig.STALE_MS) {
      // (gone - dead or no longer sent: the camera stays at his last place seen alive in this round, his eye and view there -
      // the same place after a step or seek back as when played there)
      const h = cl != null ? M.lastSeenInto(cl, t, this.heldSample || (this.heldSample = {})) : null;
      const A = this.viewmodel.anim;
      const hold = h ? { pos: new THREE.Vector3(h.x, h.y, h.z), eye: new THREE.Vector3(h.x, h.y, h.z + (A ? A.eyeHeight(cl, h.at, h) : EYE[stanceOf(h)])),
        yaw: h.yaw, pitch: h.pitch, roll: 0 } : null;
      return { cl, target: null, hold };
    }
    const pos = new THREE.Vector3(s.x, s.y, s.z);
    // the eye: the recorder's view height, else the stance's moving as the game moves it; in first person
    // the landing dip (viewanim.js)
    const A = this.viewmodel.anim;
    const eyeH = A ? A.eyeHeight(cl, t, s) + (this.cams.mode === 'fp' ? A.landDip(cl, t) : 0) : EYE[stanceOf(s)];
    const eye = new THREE.Vector3(s.x, s.y, s.z + eyeH);
    // the lean moves the first-person eye, at least 8 units over the feet (CG_CalcViewValues)
    const lean = A && this.cams.mode === 'fp' ? A.leanEye(cl, t, s.yaw) : null;
    if (lean) { eye.x += lean[0]; eye.y += lean[1]; eye.z = Math.max(eye.z + lean[2], s.z + 8); }
    if (A && this.cams.mode === 'fp') eye.z = Math.max(eye.z + A.stepOffset(cl, t), s.z + 8);
    // the view's motion in first person: the bob (stock servers: Promod sets bg_bobMax 0) and the flinch when hit
    let pitch = s.pitch, roll = 0;
    if (A && this.cams.mode === 'fp') {
      const b = A.viewBob(cl, t, s, isPromod(this.M) ? 0 : BOB_MAX), y = s.yaw * Math.PI / 180;
      if (b) { eye.x += Math.sin(y) * b.right; eye.y -= Math.cos(y) * b.right; eye.z += b.up; }
      const k = A.damageKick(cl, t, n => this.viewmodel.entry(n));
      if (k) { pitch += k[0]; roll = k[1]; }
    }
    return { cl, target: { pos, eye, yaw: s.yaw, pitch, roll, weapon: s.weapon } };
  }

  loop(now) {
    if (!this.visible) return;
    requestAnimationFrame(this.loop);
    if (this.exporting) { this.last = null; return; }   // the export renders its frames (and plays the WebM's sound) itself
    const dt = this.last == null ? 0 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.xrayMode === 'names' && this.xray.poll()) this.needsRender = true;     // (a name badge changed)
    // (a panel over the view moved, came, went or faded: the frame holds the blur behind it - panelBlur.js)
    if (!this.needsRender && this.panelBlur.moved()) this.needsRender = true;
    // (the shadow fades' clock: the time since the last frame drawn - in the follow and first-person cameras since the last
    // animation frame, as when they drew every frame: a frame not drawn because nothing changed does not pile up fade time)
    const drawn = this.renderFrame(dt, this.lastShadowT == null ? 0 : (now - this.lastShadowT) / 1000);
    this.ticks = (this.ticks || 0) + 1;
    if (drawn) {
      this.R.countFrame(now, this.ticks, this);      // (the FPS counter: frames drawn, not animation frames)
      // (the load's last step: the first frame of the map - or of the ground that stands in for it)
      if (this.world || this.fellBack) {
        const T = this.step('frame'); if (T) T.end('frame');
        if (this.renderer.domElement.style.visibility) this.renderer.domElement.style.visibility = '';
      }
    }
    if (drawn || ((this.cams.mode === 'fp' || this.cams.mode === 'follow') && this.camTargeted)) this.lastShadowT = now;
    // the sounds at the camera; the first-person camera's player hears his own (the "_plr" aliases)
    if (this.sound && this.sound.enabled) {
      const fp = this.cams.mode === 'fp' ? this.cameraTarget().cl : null;
      this.sound.update(this.t || 0, this.camera, this.R.pb, fp);
    }
  }

  /** move the camera by dt (s), then render if anything changed (force: always) - the shadow maps'
   *  fades advance by shadowDt (s). -> the client hidden for the first-person view, or false when
   *  nothing was rendered */
  renderFrame(dt, shadowDt, force = false) {
    if (this.warming > 0 && !force) return false;   // (prewarm / warmShaders(true): the shaders first, the last frame stays)
    const mode = this.cams.mode;
    let hideClient = null, hudClient = null;       // (the HUD also while the player seen in first person is dead)
    if (mode === 'follow' || mode === 'fp') {
      const { cl, target, hold } = this.cameraTarget();
      this.camTargeted = !!target;               // (the camera had a player to place it: loop's shadow clock)
      if (mode === 'fp') hudClient = cl;
      if (this.cams.tick(dt, target || hold)) this.needsRender = true;
      const name = cl != null ? this.M.name(cl) : null;
      const msg = !target ? (name ? name + ' is not visible at this time (dead or not sent by the server)' : 'Select a player to follow') : null;
      // a message (nobody to follow / not visible) stays; the plain help fades like the others
      const text = msg || (mode === 'fp' ? 'First person: ' + name : 'Following ' + name + ' · drag to turn around them');
      if (this.camHint.textContent !== text) {
        this.camHint.textContent = text;
        if (msg) holdHint(this.camHint); else fadeHint(this.camHint);
      }
      if (mode === 'fp' && target) { hideClient = cl; this.actors.hide(cl); }
      // the first-person weapon: the weapon held now, in the hands of the player's character (the
      // player's weapons over the demo are loaded when the camera starts following them)
      if (mode === 'fp' && cl != null && this.vmPreloaded !== cl) { this.vmPreloaded = cl; this.viewmodel.preload(this.viewModelPairs([cl])); }
      // its animations, aiming, crosshair (viewanim.js) - and the sights' zoom of the camera
      const models = mode === 'fp' && target ? this.actors.modelsAt(cl, this.t || 0) : null;
      this.viewmodel.aimTarget = target ? (st, range) => this.aimedPlayer(cl, this.t || 0, target, range) : null;
      this.viewmodel.update(cl, this.t || 0, mode === 'fp' && target ? this.M.sampleAt(cl, this.t || 0) : null, models && models.body);
      if (mode === 'fp') {
        const fov = this.viewmodel.fov();
        if (Math.abs(this.camera.fov - fov) > 1e-3) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); this.needsRender = true; }
      }
      // the view's own motion: the scope's sway (viewanim.js viewSway, with the held breath) and the camera
      // shakes of earthquakes (shakeAngles) - pitch / yaw / roll on top of the player's view angles
      if (mode === 'fp' && target) {
        const st = this.viewmodel.state, sw = st && st.viewSway, sh = this.shakeAngles(this.t || 0, target.eye);
        if (sw || sh) {
          const p = (sw ? sw[0] : 0) + (sh ? sh[0] : 0), y = (sw ? sw[1] : 0) + (sh ? sh[1] : 0);
          this.camera.lookAt(target.eye.clone().add(forward(target.yaw + y, target.pitch + p)));
          if (sh) this.camera.rotateZ(-sh[2] * Math.PI / 180);
        }
      }
    } else {
      this.viewmodel.update(-1, 0, null);
      if (this.cams.tick(dt, null)) this.needsRender = true;
    }
    // (the camera's place, direction or fov changed: a new frame - the follow and first-person cameras are placed every frame,
    // and drawn again only when that moved them)
    if (this.cams.moved()) this.needsRender = true;
    if (!this.needsRender && !force) return false;
    this.needsRender = false;
    // the game's LODs by the eye's distance: the props' (props.js updateLods) and the player models' (characters.js)
    if (this.world && this.world.props) this.world.props.updateLods(this.camera);
    this.actors.updateLods(this.camera);
    // (a dropped weapon: up to its model's last LOD distance - worldWeapons.js)
    if (this.worldWeapons) this.worldWeapons.updateLods(this.camera);
    if (this.shadows) {
      this.camera.updateMatrixWorld();
      // the scene graph's matrices once for all shadow passes (three.js updates the whole graph in each render() - the near, far
      // and lamp passes would each do it again, with nothing moved in between); the main pass updates it again after the effects
      this.scene.updateMatrixWorld();
      this.scene.matrixWorldAutoUpdate = false;
      try {
        this.shadows.update(this.scene, this.shadowCenter(), SUN.dir.value, this.camera, this.world && this.world.info.lights, shadowDt, this.movers);
      } finally { this.scene.matrixWorldAutoUpdate = true; }
    }
    if (this.fx) {
      // the player seen in first person: the view flash and casings at the view model's tags (fx.js)
      this.fx.viewClient = hideClient;
      this.fx.viewMuzzle = hideClient != null && this.viewmodel.enabled ? tag => this.viewmodel.tagFrame(this.camera, tag) : null;
      this.fx.update((this.t || 0) + (this.M.d.meta.firstServerTime || 0), this.camera, (cl, tag) => this.actors.muzzle(cl, tag), this.fxOpts);
    }
    if (this.tracers) {
      const mz = cl => { const f = this.actors.muzzle(cl); return f ? f.origin : null; };
      this.tracers.update(this.t || 0, this.camera, mz, hideClient, (from) => (this.fx && hideClient != null ? this.fx.ownShots(hideClient, from, this.t || 0) : []));
    }
    // (the props: only the placements that can be in this camera's picture - props.js)
    if (this.world && this.world.props) { this.camera.updateMatrixWorld(); this.world.props.cull(this.camera); }
    this.renderer.render(this.scene, this.camera);
    // X-Ray: the players' hidden parts over the finished frame (also in the video export)
    if (this.xrayMode !== 'off') this.xray.render(this.camera, this.actors.xrayTargets(hideClient, this.R.focus));
    this.actors.setXrayHidden(this.xrayMode === 'names' ? this.xray.hidden() : null);
    // the first-person weapon over everything (its own pass, depth cleared: never in a wall), then the
    // crosshair or the scope
    this.viewmodel.render(this.renderer, this.camera);
    // the blur behind the viewer's panels, into the finished frame (panelBlur.js; the video export's frames are the view's alone)
    this.panelBlur.render(!this.exporting);
    frameDrawn();                                 // (textures.js: what this frame did not upload is out of sight)
    // the game's HUD (first person): noted, and drawn on the canvas when it differs from the picture there (hudFrame.js)
    const glowG = this.glowFrame.begin();
    this.drawHud(this.hudFrame.begin(), this.hudCanvas.width, this.hudCanvas.height, hudClient, true, glowG);
    this.hudFrame.end();
    // (the glow layer: shown while something glows on it - more than its clearing was noted, or drawn directly)
    const glowing = this.glowFrame.direct || this.glowFrame.ops.length > 6;
    this.glowFrame.end();
    if (glowing !== this.glowShown) { this.glowShown = glowing; this.hudGlow.classList.toggle('empty', !glowing); }
    if (!this.exporting) {
      this.actors.projectLabels(this.camera, this.w, this.h, hideClient);
      this.effects.projectLabels(this.camera, this.w, this.h);
    }
    // work that goes on over several frames: the effects' collision simulations past this frame's budget (fx.js), a lamp's
    // shadow fading in or out (shadows.js) - the next frame is drawn too, also while the playback stands
    if ((this.fx && this.fx.sims > this.fx.simPerFrame) || (this.shadows && this.shadows.animating())) this.needsRender = true;
    return { hideClient, hudClient };
  }

  /** the HUD of the player seen in first person (cl; null: none) into g, w x h device pixels (clear: the HUD's
   *  own canvas; the video export draws it over its frame). One placement for all of it (scrPlace.js): the whole view, the
   *  viewer's controls as its safe area - the HUD keeps its size, the items at an edge stay clear of them; the export's frame
   *  has none: the game's layout */
  drawHud(g, w, h, cl, clear = true, glowG = null) {
    if (clear) g.clearRect(0, 0, w, h);
    if (glowG) glowG.clearRect(0, 0, w, h);
    // (the HUD button hides both on the page - not in a video export, which keeps its own settings)
    const shown = !(clear && this.R.hudHidden);
    const hud = cl != null && this.hud.enabled && shown, feed = clear && this.killfeedOn && shown && this.feedAssets;      // (the export draws its feed itself)
    if (!hud && !feed) return;
    const ins = clear ? this.uiInsets(w / Math.max(1, this.hudCanvas.clientWidth || w)) : null;
    const P = new ScrPlace(w, h, ins), t = this.t || 0;
    const drawFeed = feed ? () => this.feed.draw(g, t, { place: P, pov: this.povAt(t), assets: this.feedAssets }) : null;
    if (!hud) { drawFeed(); return; }
    const s = this.M.sampleAt(cl, t);
    const st = this.viewmodel.state;
    // (the chat: on the page the player bar's Chat overlay draws it - chatOverlay.js, CoD4's look or the custom one; the game HUD's
    // own only in a video export, with the Chat button on)
    this.hud.chatShown = !clear && !!this.R.chatOn;
    this.hud.draw(g, P, t, cl, s ? { yaw: s.yaw, pitch: s.pitch, flashed: !!(st && st.flashed), scoped: !!(this.viewmodel.scoped && this.viewmodel.scoped()) } : null, drawFeed, glowG);
  }

  /** the player whose view the HUD's relations go by: the selected one, else the demo's own */
  povAt(t) { return this.R.povAt(t); }

  /** the viewer's controls over the 3D canvas (rail, score, drawer, the playback bar) as the HUD's safe area: per
   *  control the canvas edge it hugs, inset past it (device pixels) */
  uiInsets(dpr) {
    const c = this.renderer.domElement.getBoundingClientRect(), ins = { l: 0, t: 0, r: 0, b: 0 }, gap = 8;
    // (in fullscreen the player bar and the kill feed float over the view only while the mouse moves: the HUD stays put)
    const fs = !!document.fullscreenElement;
    // (asked every frame - the controls move and resize with the window, their transitions, their content. Per control: the
    // element by its id, its place, and - only when it lies over the canvas - its computed style, whose live object is kept)
    const styles = this.uiStyles || (this.uiStyles = new WeakMap());
    for (let i = 0; i < UI_IDS.length; i++) {
      const id = UI_IDS[i];
      if (fs && (id === 'controls' || id === 'drawer')) continue;
      const e = document.getElementById(id);
      if (!e) continue;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right <= c.left || r.left >= c.right || r.bottom <= c.top || r.top >= c.bottom) continue;
      let cs = styles.get(e);
      if (!cs) styles.set(e, cs = getComputedStyle(e));
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      // the canvas edge the control hugs: the nearest of l, r, t, b (in this order at a tie)
      const l = r.right - c.left, rt = c.right - r.left, t = r.bottom - c.top, b = c.bottom - r.top;
      let edge = 'l', v = l;
      if (rt < v) { edge = 'r'; v = rt; }
      if (t < v) { edge = 't'; v = t; }
      if (b < v) { edge = 'b'; v = b; }
      ins[edge] = Math.max(ins[edge], v + gap);
    }
    ins.l = Math.round(ins.l * dpr); ins.t = Math.round(ins.t * dpr); ins.r = Math.round(ins.r * dpr); ins.b = Math.round(ins.b * dpr);
    return ins;
  }

  /** CG_ShakeCamera: the strongest earthquake (EV_EARTHQUAKE: scale, radius, duration) at the eye now ->
   *  [pitch, yaw, roll] degrees or null; its size falls off over the radius and the duration, the angles are
   *  sines of the server time / 600 at a phase drawn once per shake */
  shakeAngles(t, eye) {
    const Q = this.M.d.fx3d && this.M.d.fx3d.quakes;
    if (!Q || !Q.length) return null;
    let size = 0, rumble = 0, start = 0;
    for (const q of Q) {
      const dt = t - q[0];
      if (dt < 0 || dt >= q[6] || !(q[4] > 0) || !(q[5] > 0)) continue;
      const x = (1 - dt / q[6]) * q[4];
      const val = 1 - Math.hypot(eye.x - q[1], eye.y - q[2], eye.z - q[3]) / q[5];
      const sz = val < 0 ? val / x : val * x;
      if (sz > size) { size = sz; rumble = x; start = q[0]; }
    }
    if (size <= 0) return null;
    const s = Math.min(1, size), sx = (t + (this.M.d.meta.firstServerTime || 0)) / 600;
    const ph = ((start * 9301 + 49297) % 233280) / 233280 * 2 * Math.PI - Math.PI;
    return [Math.sin(ph + sx * 25.13274) * rumble * 18 * s, Math.sin(ph + sx * 47.12389) * rumble * 16 * s, Math.sin(ph + sx * 37.69911) * rumble * 10 * s];
  }

  /* ---------- video export (exportVideo3d.js, loaded on first use) ---------- */
  exportVideo() {
    import('./exportVideo3d.js').then(m => m.openExport(this)).catch(err => { console.error(err); alert('The video export could not be loaded: ' + err.message); });
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.warmTimer);
    clearInterval(this.texTrack);
    this.visible = false;
    this.offFocus();
    if (this.mapMarks) this.mapMarks.dispose();
    this.actors.dispose();
    this.effects.dispose();
    if (this.tracers) this.tracers.dispose();
    this.cams.dispose();
    if (this.shadows) { this.shadows.dispose(); this.shadows = null; }
    this.xray.dispose();
    this.viewmodel.dispose();
    if (this.sky) { this.sky.dispose(); this.sky = null; }
    if (this.fx) { this.fx.dispose(); this.fx = null; }
    if (this.scriptModels) { this.scriptModels.dispose(); this.scriptModels = null; }
    if (this.worldWeapons) { this.worldWeapons.dispose(); this.worldWeapons = null; }
    if (this.auditTimer) { clearInterval(this.auditTimer); this.auditTimer = null; }
    if (this.matInfo) { this.matInfo.dispose(); this.matInfo = null; }
    if (this.sound) { this.sound.dispose(); this.sound = null; }
    if (this.offArm) this.offArm();
    this.offTextures();
    this.offUploader();
    clearTimeout(this.texTimer);
    dropHint(this.camHint);
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.panelBlur.dispose();
    this.resizeObserver.disconnect();
    // the shared texture cache keeps its images for the next demo, but each texture's GPU copy of this renderer is
    // released: three.js keeps it per texture source, and through it this renderer's context - and this view with its
    // demo - would stay alive after the demo is closed
    for (const t of texCache.values()) t.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();          // free the GPU memory when the next demo is opened
    this.stage.remove();
  }
}
