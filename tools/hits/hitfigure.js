/* The Hits tab's player figure and hit-box data, made from the game's own model (tools/hits/make_hitfigure.py runs this page):
 *  - the figure: body_mp_usmc_assault + head_mp_usmc_tactical_mich in the bind pose, built as the 3D view builds a player
 *    (characters.js Character), front and back, drawn as an outline (the silhouette and the model's creases from its normals)
 *    -> assets/hits/figure.png (both views side by side, 2 px per CSS px)
 *  - the data (js/c4/analysis/hitfigure.js, a C4 module: the analysis and the tab read it): every hit box of the two models as
 *    the game tests them (XBoneInfo: the box in the bone's frame - xanim/dobj.cpp DObjTraceline), placed with the game's aiming
 *    animation of each stance (pb_stand_alert, pb_crouch_alert, pb_prone_aim - posed as the 3D view poses a player: characters.js
 *    Character.animate; the constructed stance poses stand upright, ~9 units taller than a player in a fight: the server's head
 *    hits sit at 55 - 57 units standing) and with the figure's bind pose; the engine's
 *    hit location of each bone (XModel.partClassification, read from the fast file: make_hitfigure.py --partclass), the rifle
 *    priority map (game/bullet.h riflePriorityMap) and the figure's projection.
 * window.__run(partclass) -> window.__out {png (data URL), js (text), debug (data URL: the bind boxes over the figure)} */
import * as THREE from 'three';
import { CharacterLibrary, Character, AnimationLibrary } from '../../js/view3d/characters.js';
import { loadTexture } from '../../js/view3d/mapLoader.js';
import { fetchJSON, dataUrl } from '../../js/view3d/data.js';

const BODY = 'body_mp_usmc_assault', HEAD = 'head_mp_usmc_tactical_mich';
// the pose of each stance: the game's aiming animation (its first frame), as the 3D view plays it
const STANCE_CLIPS = { stand: 'pb_stand_alert', crouch: 'pb_crouch_alert', prone: 'pb_prone_aim' };
const S = 10;                        // image pixels per game unit (the tab draws it at half size: 5 CSS px per unit)
const HALF_W = 32, TOP = 76, FEET = 2;   // a view: +-32 units wide, feet 2 units above the bottom, 76 units above them
const W = 2 * HALF_W * S, H = (TOP + FEET) * S;
// g_HitLocNames (game_mp/g_combat_mp.cpp) and the rifle priority (game/bullet.h riflePriorityMap: the higher wins along a ray)
const LOCS = ['none', 'helmet', 'head', 'neck', 'torso_upper', 'torso_lower', 'right_arm_upper', 'left_arm_upper', 'right_arm_lower', 'left_arm_lower',
  'right_hand', 'left_hand', 'right_leg_upper', 'left_leg_upper', 'right_leg_lower', 'left_leg_lower', 'right_foot', 'left_foot', 'gun'];
const PRIORITY = [1, 9, 9, 9, 8, 7, 6, 6, 6, 6, 5, 5, 4, 4, 4, 4, 3, 3, 0];
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 10000) / 10000;
const log = s => { document.getElementById('log').textContent += s + '\n'; };

/** bone -> model rows of a quaternion */
function quatMat(q) {
  const [x, y, z, w] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

async function run(partclass) {
  const texture = file => { const t = loadTexture('../../maps3d/' + file); t.flipY = false; t.colorSpace = THREE.NoColorSpace; return t; };
  const lib = new CharacterLibrary(texture, '../../maps3d/_characters/');
  await lib.available();
  const [b, h] = await Promise.all([lib.load(BODY), lib.load(HEAD)]);
  const index = await fetchJSON('../../maps3d/_characters/index.json');
  const [mb, mh] = await Promise.all([BODY, HEAD].map(async n => (await fetch(dataUrl('../../maps3d/_characters/' + index[n].file))).json()));
  const c = new Character(b, h);
  for (const P of c.parts) P.meshes.forEach((m, j) => { m.visible = j === 0; });
  c.updateWorld();
  const anims = new AnimationLibrary('../../maps3d/_characters/');
  await anims.load();
  await anims.preload(Object.values(STANCE_CLIPS));

  // ---- the boxes: the body's bones posed (stance pose, or the character's bind pose), the head model's own bones hung off
  // their nearest ancestor the body has (hitboxes.js boxes())
  // a bone of class "none" inherits (riflePriorityMap[0] = 1: dobj.cpp, the class of its parent in the DObj's one skeleton) -
  // the head model's root j_spine4 is the body's j_spine4 (torso_lower)
  const loc = (model, bone) => {
    const meta = model === BODY ? mb : mh, cls = n => { const t = partclass[model] && partclass[model].bones; return LOCS.indexOf(t && t[n]); };
    let i = cls(bone);
    if (i <= 0 && model !== BODY) i = LOCS.indexOf(partclass[BODY].bones[bone]);
    let k = meta.bones.findIndex(x => x.name === bone);
    while (i <= 0 && k >= 0) {
      k = meta.bones[k].parent;
      if (k >= 0) { i = cls(meta.bones[k].name); if (i <= 0 && model !== BODY) i = LOCS.indexOf(partclass[BODY].bones[meta.bones[k].name]); }
    }
    if (i <= 0) throw new Error('no hit location for ' + model + ' ' + bone);
    return i;
  };
  const boneWorld = ch => {
    const out = new Map();
    for (const bone of ch.bones) {
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      bone.matrixWorld.decompose(p, q, s);
      out.set(bone.name, { p, q });
    }
    return out;
  };
  const boxesFor = stance => {
    let byName;
    if (stance === 'bind') byName = boneWorld(c);
    else {
      // a character of its own, posed by the stance's animation
      const ch = new Character(b, h), clip = anims.clip(STANCE_CLIPS[stance], ch);
      if (!clip) throw new Error('animation not loaded: ' + STANCE_CLIPS[stance]);
      ch.animate([{ clip, time: 0, weight: 1 }], 0, stance);
      ch.updateWorld();
      byName = boneWorld(ch);
    }
    const out = [];
    const add = (meta, model, poseOf) => {
      for (const hb of meta.hitBoxes || []) {
        const w = poseOf(hb.bone);
        if (!w) continue;
        const name = meta.bones[hb.bone].name;
        out.push({ bone: name, loc: loc(model, name), R: quatMat([w.q.x, w.q.y, w.q.z, w.q.w]).map(r4), p: [w.p.x, w.p.y, w.p.z].map(r2), mins: hb.mins.map(r2), maxs: hb.maxs.map(r2) });
      }
    };
    add(mb, BODY, i => byName.get(mb.bones[i].name));
    const bind = mh.bones.map(x => ({ p: new THREE.Vector3(...x.pos), q: new THREE.Quaternion(...x.quat).normalize() }));
    const placed = new Map();
    const poseOf = i => {
      if (placed.has(i)) return placed.get(i);
      let w = byName.get(mh.bones[i].name) || null;
      if (!w) {
        let a = mh.bones[i].parent;
        while (a >= 0 && !byName.has(mh.bones[a].name)) a = mh.bones[a].parent;
        if (a >= 0) {
          const A = byName.get(mh.bones[a].name), ai = bind[a].q.clone().invert();
          const relP = bind[i].p.clone().sub(bind[a].p).applyQuaternion(ai), relQ = ai.multiply(bind[i].q);
          w = { p: relP.applyQuaternion(A.q).add(A.p), q: A.q.clone().multiply(relQ) };
        }
      }
      placed.set(i, w);
      return w;
    };
    add(mh, HEAD, poseOf);
    return out;
  };
  const stances = {};
  for (const st of ['stand', 'crouch', 'prone', 'bind']) stances[st] = boxesFor(st);
  // the bones (one list, the boxes refer to them by index) and their hit location
  const bones = [...new Set(Object.values(stances).flat().map(x => x.bone))];
  const boneLoc = bones.map(n => stances.bind.concat(stances.stand).find(x => x.bone === n).loc);
  const pack = list => list.map(x => [bones.indexOf(x.bone), ...x.R, ...x.p, ...x.mins, ...x.maxs]);

  // ---- the figure: front (camera at +X: the soldier's left on the image's right) and back, side by side
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  const scene = new THREE.Scene();
  scene.add(c.group);
  scene.overrideMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  const out = document.getElementById('out');
  out.width = 2 * W; out.height = H;
  const og = out.getContext('2d');
  for (const [k, front] of [[0, true], [1, false]]) {
    const cam = new THREE.OrthographicCamera(-HALF_W, HALF_W, TOP, -FEET, 1, 400);
    cam.up.set(0, 0, 1);
    cam.position.set(front ? 200 : -200, 0, 0); cam.lookAt(0, 0, 0);
    renderer.render(scene, cam);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.drawImage(renderer.domElement, 0, 0);
    const src = g.getImageData(0, 0, W, H), dst = g.createImageData(W, H), a = src.data;
    const px = (x, y) => (y * W + x) * 4;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = px(x, y);
      let e = 0;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const j = px(x + dx, y + dy);
        if ((a[i + 3] > 0) !== (a[j + 3] > 0)) e = 1;                                               // the silhouette
        else if (a[i + 3] && Math.abs(a[i] - a[j]) + Math.abs(a[i + 1] - a[j + 1]) + Math.abs(a[i + 2] - a[j + 2]) > 170) e = Math.max(e, 0.42);   // creases
      }
      if (e) { dst.data[i] = 168; dst.data[i + 1] = 52; dst.data[i + 2] = 64; dst.data[i + 3] = Math.round(235 * e); }
      else if (a[i + 3]) { dst.data[i] = 22; dst.data[i + 1] = 22; dst.data[i + 2] = 27; dst.data[i + 3] = 150; }
    }
    g.putImageData(dst, 0, 0);
    og.drawImage(cv, k * W, 0);
  }
  const png = out.toDataURL('image/png');

  // a check: the bind pose's boxes over the figure (their 8 corners projected)
  const dbg = document.createElement('canvas'); dbg.width = 2 * W; dbg.height = H;
  const dg = dbg.getContext('2d'); dg.drawImage(out, 0, 0);
  for (const bx of stances.bind) {
    const corners = [];
    for (const cx of [bx.mins[0], bx.maxs[0]]) for (const cy of [bx.mins[1], bx.maxs[1]]) for (const cz of [bx.mins[2], bx.maxs[2]]) {
      const R = bx.R;
      corners.push([bx.p[0] + R[0] * cx + R[1] * cy + R[2] * cz, bx.p[1] + R[3] * cx + R[4] * cy + R[5] * cz, bx.p[2] + R[6] * cx + R[7] * cy + R[8] * cz]);
    }
    dg.strokeStyle = ['#888', '#f5b72a', '#f5b72a', '#fff', '#4a8cff', '#3cc', '#9c6', '#9c6', '#6a6', '#6a6', '#c9c', '#c9c', '#f80', '#f80', '#c60', '#c60', '#a40', '#a40', '#888'][bx.loc];
    for (const [k, front] of [[0, true], [1, false]]) {
      const xs = corners.map(q => k * W + W / 2 + (front ? q[1] : -q[1]) * S), ys = corners.map(q => H - (q[2] + FEET) * S);
      dg.strokeRect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    }
  }

  const data = {
    model: { body: BODY, head: HEAD },
    locs: LOCS, priority: PRIORITY, bones, boneLoc,
    // a box: [bone index, R (9: bone -> model rows), p (3: bone origin), mins (3), maxs (3)] in model space (X forward, Y left,
    // Z up, the feet at the origin)
    stances: { stand: pack(stances.stand), crouch: pack(stances.crouch), prone: pack(stances.prone) },
    figure: { image: 'assets/hits/figure.png', pxPerUnit: S, viewWidth: W, viewHeight: H, halfWidth: HALF_W, top: TOP, feet: FEET, boxes: pack(stances.bind) }
  };
  const js = '/* GENERATED by tools/hits/make_hitfigure.py (tools/hits/hitfigure.js) - do not edit. The Hits tab\'s player figure data, from the\n' +
    ' * game\'s model ' + BODY + ' + ' + HEAD + ': every hit box as the game tests it (XBoneInfo, xanim/dobj.cpp DObjTraceline) in\n' +
    ' * the stance poses and in the figure\'s bind pose, each bone\'s hit location (XModel.partClassification), the rifle priority map\n' +
    ' * (game/bullet.h) and the figure image\'s projection (assets/hits/figure.png: front | back, ' + S + ' px per unit). Read by the analysis\n' +
    ' * (hits.js, in the worker too) and the Hits tab. */\n' +
    "C4.define('hitFigure', function (C4) {\n  'use strict';\n  C4.hitFigure = " + JSON.stringify(data) + ';\n});\n';
  window.__out = { png, js, debug: dbg.toDataURL('image/png'), boxes: stances.bind.length, bones: bones.length };
  log('done: ' + bones.length + ' bones, ' + stances.bind.length + ' boxes');
}
window.__run = partclass => run(partclass).catch(err => { window.__out = { error: String((err && err.stack) || err) }; });
window.__loaded = true;
