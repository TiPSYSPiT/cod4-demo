/* X-Ray (Display popover, key X): the living players behind walls, props and effects, in their team
 * colour - the selected player in the accent colour. After the frame, two passes over the players only
 * (one draw per mesh each):
 * 1. their visible surface - where they pass the depth test as drawn (LessEqual, pulled slightly forward)
 *    - marks the stencil; colour and depth unchanged. One occlusion query per player (WebGL2) says whether
 *    any of him is in sight: `hidden` for the name badge of mode "Players + names" (a frame late).
 * 2. their hidden parts - where they fail the depth test (GreaterDepth) and the stencil is not marked -
 *    each pixel once (the stencil counts up); not the lowest FEET_BAND units of the player: boots reaching
 *    into the ground (slopes, terrain) fail the depth test as well, and a player in plain sight would get a
 *    tinted patch at his feet.
 * Visible players stay untouched, also where they cover themselves (an arm in front of the body).
 *
 * Two looks (Display, "X-Ray look"):
 * - "glow" (the default): a big and a small blurred glow in the colour AROUND the hidden parts, never over a player.
 *   Pass 2 writes the code of the player's colour slot into the canvas' alpha channel (the colour stays): HIDDEN[g],
 *   up to 4 slots (the two teams, the selected player, any other colour). The canvas is copied into a texture once;
 *   one pass takes the max of each slot over the texels under a glow texel (thin and far players glow as much as
 *   near ones), the small glow is blurred twice, the big one is the small one blurred once more and wider, and both
 *   are drawn over the frame in one pass - wherever the stencil is still 0, so never over a player (tested per
 *   sample: clean edges with antialiasing). The alpha channel is set back to 1 afterwards (opaque()): a video export
 *   reads the canvas as an image. The glow's texels are 2 x the page's pixel ratio apart (GLOW_CSS_PX): the glow
 *   has the same width on the page at any display scaling and render scale.
 *   The codes lie close together below 0.1: an antialiased edge pixel - a code blended with the background's 1 -
 *   lies above them and counts as nothing (never as another slot's colour).
 * - "silhouette": a translucent silhouette in the colour with a brighter rim (a matcap) over the hidden parts.
 * "Centre fade" (both looks; off by default; radius 80 of a 640 x 480 screen, 0.15 at the centre): the X-Ray fades
 * near the middle of the view, where the player aims, so it does not cover an enemy there.
 * Needs a stencil buffer (view3d.js creates the renderer with stencil: true).
 *
 * The glow's shaders (max downsample, gaussian blur, composite) follow a web renderer by eyza, under the MIT licence:
 *   Copyright (c) 2026 eyza
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 *   documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 *   rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
 *   persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice
 *   and this permission notice shall be included in all copies or substantial portions of the Software.
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 *   WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 *   COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 *   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. */
import * as THREE from 'three';

export const XRAY_MODES = [['off', 'Off'], ['players', 'Players'], ['names', 'Players + names']];
export const XRAY_LOOKS = [['glow', 'Glow'], ['silhouette', 'Silhouette']];
const FEET_BAND = 4;                 // units above the player's origin (his feet) without an X-Ray
// the glow's strengths (the big one, the small core) and the centre fade's radius (640 x 480 units) and alpha there
const GLOW_BIG = 1, GLOW_CORE = 0.5, FADE_RADIUS = 80, FADE_ALPHA = 0.15;
const GLOW_CSS_PX = 2;               // page pixels per glow texel (the blurs' sizes are in glow texels)
// how far the glow reaches from a hidden pixel, in glow texels: the downsample's half window, the small glow's two blurs
// (3 taps each), the big one's third (3 taps of 2), the composite's linear fetch - all of it zero beyond. The glow is
// worked out only in the players' rectangle on the canvas grown by this (outside it the result is 0 anyway)
const REACH = 15;
// the players' bounds around their origin for that rectangle (units): sideways (prone: the body lies along the view), down, up
const BOUND_SIDE = 40, BOUND_DOWN = 8, BOUND_UP = 84;
// the colour slots' codes in the canvas' alpha channel: the middles of the bands [g / 40, (g + 1) / 40) - 8 bits keep
// them apart; an edge pixel's blend with 1 (nothing) lies above 0.1 already with 1 sample of 8
const SLOTS = 4, HIDDEN = [0, 1, 2, 3].map(g => (g + 0.5) / 40);
const SLOT_GLSL = /* glsl */ `
vec4 slotOf(float a) {
  if (a >= 0.1) return vec4(0.0);
  float g = floor(a * 40.0);
  return vec4(g == 0.0, g == 1.0, g == 2.0, g == 3.0);
}`;
const FADE_GLSL = /* glsl */ `
uniform vec3 uFade;          // radius (640 x 480 units; 0: off), alpha at the centre, 480 / the view's height in pixels
uniform vec2 uFadeCenter;    // the view's centre in pixels
float centreFade() {
  if (uFade.x <= 0.0) return 1.0;
  return mix(uFade.y, 1.0, smoothstep(0.0, uFade.x, length(gl_FragCoord.xy - uFadeCenter) * uFade.z));
}`;
const QUAD_VERTEX = /* glsl */ `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// the max of each slot over the 2F x 2F canvas texels around a glow texel (F canvas texels per glow texel); where two
// colours meet, their share
const DOWNSAMPLE_FRAGMENT = /* glsl */ `
uniform sampler2D stateMap;
uniform int uF;
out vec4 fragColor;
${SLOT_GLSL}
void main() {
  ivec2 size = textureSize(stateMap, 0) - 1;
  ivec2 base = ivec2(gl_FragCoord.xy) * uF - uF / 2;
  int n = 2 * uF;
  vec4 m = vec4(0.0);
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
    m = max(m, slotOf(texelFetch(stateMap, clamp(base + ivec2(x, y), ivec2(0), size), 0).a));
  float total = m.x + m.y + m.z + m.w;
  fragColor = total > 1.0 ? m / total : m;
}`;
// one direction of a gaussian blur: 7 taps, sigma 2 texels, uStep = the spread in uv. Spread 1 (LINEAR): the taps 1 and 2
// in one linear fetch between them (at 1 + 0.131 / 0.322, weight 0.322) - the same sum with 5 fetches
const BLUR_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec2 uStep;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec4 s = texture(map, vUv) * 0.216;
#ifdef LINEAR
  s += (texture(map, vUv + 1.4068323 * uStep) + texture(map, vUv - 1.4068323 * uStep)) * 0.322;
#else
  s += (texture(map, vUv + uStep) + texture(map, vUv - uStep)) * 0.191;
  s += (texture(map, vUv + 2.0 * uStep) + texture(map, vUv - 2.0 * uStep)) * 0.131;
#endif
  s += (texture(map, vUv + 3.0 * uStep) + texture(map, vUv - 3.0 * uStep)) * 0.070;
  fragColor = s;
}`;
// the big glow (strengthened as drawn twice: one + inverse source alpha) and the small one added on top, in one
// premultiplied draw; the stencil keeps it off the players
const GLOW_FRAGMENT = /* glsl */ `
uniform sampler2D bigMap;
uniform sampler2D smallMap;
uniform vec3 colors[${SLOTS}];
uniform vec2 uScale;         // canvas uv -> glow uv (the glow's texels cover a little more than the canvas)
in vec2 vUv;
out vec4 fragColor;
${FADE_GLSL}
vec4 tint(vec4 m, float k) {
  m *= k;
  return clamp(vec4(colors[0] * m.x + colors[1] * m.y + colors[2] * m.z + colors[3] * m.w, m.x + m.y + m.z + m.w), 0.0, 1.0);
}
void main() {
  float fade = centreFade();
  vec2 uv = vUv * uScale;
  vec4 b = tint(texture(bigMap, uv), ${GLOW_BIG.toFixed(2)} * fade);
  vec4 s = tint(texture(smallMap, uv), ${GLOW_CORE.toFixed(2)} * fade);
  fragColor = vec4(b.rgb * (2.0 - b.a) + s.rgb, 1.0 - (1.0 - b.a) * (1.0 - b.a));
}`;

/** the rim: a matcap from 0.55 in the middle to 1 at the edge (times the team colour) */
function rimTexture() {
  const n = 64, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgb(140,140,140)');
  grad.addColorStop(0.7, 'rgb(170,170,170)');
  grad.addColorStop(1, 'rgb(255,255,255)');
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const _size = new THREE.Vector2(), _v = new THREE.Vector3(), _c = new THREE.Vector3(), _clear = new THREE.Color();

/** m writes only the alpha channel, the value code (opacity), and keeps the colour (zero x source + one x destination) */
function codeMaterial(m, code) {
  return Object.assign(m, { transparent: true, opacity: code, blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor });
}

export class XRay {
  constructor(renderer) {
    this.renderer = renderer;
    const gl = renderer.getContext();
    this.gl = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? gl : null;
    this.queries = new Map();          // client -> {q, pending, hidden}
    this.hiddenMap = new Map();        // hidden()'s answer (kept: no new map per frame)
    this.look = 'glow';                // XRAY_LOOKS
    this.fade = false;                 // the centre fade
    this.mask = new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: false, depthFunc: THREE.LessEqualDepth,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4
    });
    this.rim = rimTexture();
    this.mats = new Map();
    this.feet = { uFeetZ: { value: 0 }, uBand: { value: FEET_BAND } };     // (shared by every hidden-parts material)
    this.fadeU = { uFade: { value: new THREE.Vector3() }, uFadeCenter: { value: new THREE.Vector2() } };
    // the glow's pass 2: the code of a colour slot into the alpha channel
    this.codes = HIDDEN.map(c => this.hiddenParts(codeMaterial(new THREE.MeshBasicMaterial({ depthWrite: false, depthFunc: THREE.GreaterDepth,
      stencilWrite: true, stencilRef: 0, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp }), c), 'xray-code', false));
    this.slots = [];                   // the glow's colours this frame (slot -> THREE.Color)
    this.glow = null;                  // the glow's textures, targets and quad (made when first used)
    // the material swap of a player's meshes (kept: no closures per frame)
    this.swapped = [];
    this.useMat = null;
    this.swapIn = o => { if (o.isMesh && o.visible) { this.swapped.push(o, o.material); o.material = this.useMat; } };
  }

  /** a hidden-parts material: the feet band (the fragment's world height against the player's origin, uFeetZ per
   *  player) and, for the silhouette, the centre fade */
  hiddenParts(m, key, fade) {
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.feet, fade ? this.fadeU : {});
      sh.vertexShader = 'varying float vXrZ;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n  vXrZ = ( modelMatrix * vec4( transformed, 1.0 ) ).z;');
      sh.fragmentShader = 'uniform float uFeetZ;\nuniform float uBand;\nvarying float vXrZ;\n' + (fade ? FADE_GLSL + '\n' : '') +
        sh.fragmentShader.replace('void main() {', 'void main() {\n  if ( vXrZ < uFeetZ + uBand ) discard;')
          .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + (fade ? '\n  gl_FragColor.a *= centreFade();' : ''));
    };
    m.customProgramCacheKey = () => key;
    return m;
  }

  /** the silhouette material of a colour (only where the stencil is 0; it then counts up: once per pixel) */
  material(color) {
    const key = color.getHex();
    let m = this.mats.get(key);
    if (!m) {
      m = this.hiddenParts(new THREE.MeshMatcapMaterial({
        color, matcap: this.rim, transparent: true, opacity: 0.5, depthWrite: false, depthFunc: THREE.GreaterDepth, fog: false,
        stencilWrite: true, stencilRef: 0, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp
      }), 'xray-silhouette', true);
      this.mats.set(key, m);
    }
    return m;
  }

  /** the finished occlusion queries -> true when a player's hidden state changed (the view then draws again;
   *  called by its loop also while nothing else moves) */
  poll() {
    const gl = this.gl;
    let changed = false;
    if (!gl) return false;
    for (const Q of this.queries.values()) {
      if (!Q.pending || !gl.getQueryParameter(Q.q, gl.QUERY_RESULT_AVAILABLE)) continue;
      const hidden = !gl.getQueryParameter(Q.q, gl.QUERY_RESULT);
      Q.pending = false;
      if (hidden !== Q.hidden) { Q.hidden = hidden; changed = true; }
    }
    return changed;
  }

  /** client -> hidden (the last finished query) */
  hidden() {
    const out = this.hiddenMap;
    out.clear();
    for (const [cl, Q] of this.queries) out.set(cl, Q.hidden);
    return out;
  }

  /** root drawn with material m (its visible meshes), then the materials back */
  draw(root, m, camera) {
    const S = this.swapped;
    this.useMat = m;
    root.traverse(this.swapIn);
    this.renderer.render(root, camera);
    for (let i = 0; i < S.length; i += 2) S[i].material = S[i + 1];
    S.length = 0;
  }

  /** the colour slot of a glow colour (the first SLOTS colours of the frame get their own; more share the last) */
  slot(color) {
    const S = this.slots, hex = color.getHex();
    for (let g = 0; g < S.length; g++) if (S[g].getHex() === hex) return g;
    if (S.length < SLOTS) S.push(color);
    return S.length - 1;
  }

  /** targets: [{cl, root (the player's drawn object), color, z (his origin: the feet)}]; the hidden state: hidden() */
  render(camera, targets) {
    const r = this.renderer, gl = this.gl;
    this.poll();
    const size = r.getDrawingBufferSize(_size), W = Math.max(1, Math.round(size.x)), H = Math.max(1, Math.round(size.y));
    const glowLook = this.look === 'glow' && !!gl, F = Math.max(1, Math.round(GLOW_CSS_PX * r.getPixelRatio()));
    // (glow) the glow texels around the players on the canvas; none on screen: nothing to work out
    const rect = glowLook && targets.length ? this.glowRect(camera, targets, W, H, F) : null, glow = !!rect;
    this.fadeU.uFade.value.set(this.fade ? FADE_RADIUS : 0, FADE_ALPHA, 480 / H);
    this.fadeU.uFadeCenter.value.set(W / 2, H / 2);
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.clearStencil();
    // (glow) a clean alpha channel for the codes: the frame's cut-outs and blended layers leave it below 1
    if (glow) this.opaque(rect);
    // 1. the visible surfaces -> stencil, and whether anything of the player is in sight
    for (const p of targets) {
      let Q = this.queries.get(p.cl);
      if (gl && !Q) this.queries.set(p.cl, Q = { q: gl.createQuery(), pending: false, hidden: false });
      const ask = Q && !Q.pending;
      if (ask) gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, Q.q);
      this.draw(p.root, this.mask, camera);
      if (ask) { gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE); Q.pending = true; }
    }
    // 2. the hidden parts: the silhouette, or (glow) the code of the player's colour slot (the glow look with no player on
    // screen: none)
    this.slots.length = 0;
    if (!glowLook || glow) for (const p of targets) {
      this.feet.uFeetZ.value = p.z;
      this.draw(p.root, glow ? this.codes[this.slot(p.color)] : this.material(p.color), camera);
    }
    if (glow) { this.drawGlow(W, H, F, rect); this.opaque(rect); }
    r.autoClear = autoClear;
  }

  /** the glow's rectangle: the targets' bounds on the canvas grown by the glow's reach, on the glow's grid (F canvas
   *  texels per glow texel) -> {gx, gy, gw, gh (glow texels), x, y, w, h (canvas texels; y up)}, or null when no target
   *  is on screen; a target partly behind the camera: the whole canvas */
  glowRect(camera, targets, W, H, F) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, all = false;
    for (let k = 0; k < targets.length && !all; k++) {
      const p = targets[k];
      _c.setFromMatrixPosition(p.root.matrixWorld);
      // (a box wholly behind the camera: not on screen; partly: its picture reaches out of the canvas - all of it)
      let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity, behind = 0;
      for (let i = 0; i < 8; i++) {
        _v.set(_c.x + (i & 1 ? BOUND_SIDE : -BOUND_SIDE), _c.y + (i & 2 ? BOUND_SIDE : -BOUND_SIDE), p.z + (i & 4 ? BOUND_UP : -BOUND_DOWN)).applyMatrix4(camera.matrixWorldInverse);
        if (_v.z > -camera.near) { behind++; continue; }
        _v.applyMatrix4(camera.projectionMatrix);
        const x = (_v.x + 1) / 2 * W, y = (_v.y + 1) / 2 * H;
        if (x < px0) px0 = x; if (x > px1) px1 = x; if (y < py0) py0 = y; if (y > py1) py1 = y;
      }
      if (behind === 8) continue;
      if (behind) { all = true; break; }
      if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1; if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
    }
    const R = this.rect || (this.rect = {}), w = Math.ceil(W / F), h = Math.ceil(H / F);
    if (all) { x0 = 0; y0 = 0; x1 = W; y1 = H; } else if (x1 < 0 || y1 < 0 || x0 > W || y0 > H) return null;
    R.gx = Math.max(0, Math.floor(x0 / F) - REACH); R.gy = Math.max(0, Math.floor(y0 / F) - REACH);
    R.gw = Math.min(w, Math.ceil(x1 / F) + REACH) - R.gx; R.gh = Math.min(h, Math.ceil(y1 / F) + REACH) - R.gy;
    if (R.gw <= 0 || R.gh <= 0) return null;
    R.x = R.gx * F; R.y = R.gy * F; R.w = Math.min(W, (R.gx + R.gw) * F) - R.x; R.h = Math.min(H, (R.gy + R.gh) * F) - R.y;
    return R;
  }

  /** the canvas' alpha set to 1 in the glow's rectangle (with a canvas texel more: the downsample reads half a glow texel
   *  past it) - a clear of the alpha channel alone, then three.js' state cache reset: it did not see these GL calls */
  opaque(R) {
    const gl = this.gl, F = Math.max(1, Math.round(GLOW_CSS_PX * this.renderer.getPixelRatio()));
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(R.x - F, R.y - F, R.w + 2 * F, R.h + 2 * F);
    gl.colorMask(false, false, false, true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.SCISSOR_TEST);
    this.renderer.resetState();
  }

  /** the glow from the codes in the canvas' alpha channel, over the frame - in the rectangle R (glowRect) */
  drawGlow(W, H, F, R) {
    const r = this.renderer, gl = this.gl, G = this.allocGlow(W, H, F), into = r.getRenderTarget();
    // the codes: the rectangle of the canvas (and the canvas texel around it the downsample reads)
    const x = Math.max(0, R.x - F), y = Math.max(0, R.y - F);
    r.state.bindTexture(gl.TEXTURE_2D, r.properties.get(G.state).__webglTexture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, y, x, y, Math.min(W, R.x + R.w + F) - x, Math.min(H, R.y + R.h + F) - y);
    r.state.unbindTexture();
    // the glow's targets: 0 in the rectangle and the blurs' 6 texels around it (what the passes read past what they draw),
    // then every pass only in the rectangle
    const cc = r.getClearColor(_clear).getHex(), ca = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    for (const t of [G.small, G.big, G.tmp]) {
      t.scissor.set(R.gx - 6, R.gy - 6, R.gw + 12, R.gh + 12); t.scissorTest = true;
      r.setRenderTarget(t); r.clear(true, false, false);
      t.scissor.set(R.gx, R.gy, R.gw, R.gh);
    }
    r.setClearColor(cc, ca);
    // the slots' max at the glow's size; the small glow: blurred twice; the big one: the small one blurred once more,
    // twice as wide (the same as blurring the max three times on its own)
    this.pass(G.down, G.small);
    this.blur(G.small, G.small, 1); this.blur(G.small, G.small, 1);
    this.blur(G.small, G.big, 2);
    const C = G.comp.uniforms.colors.value;
    for (let g = 0; g < SLOTS; g++) {
      const c = this.slots[Math.min(g, this.slots.length - 1)];
      c.getRGB(C[g], THREE.SRGBColorSpace);        // (the colour as the page shows it: the canvas takes colours as they are)
    }
    // over the frame, in the rectangle (three.js' scissor is in page pixels; a canvas texel more for the rounding)
    const pr = r.getPixelRatio(), scissor = r.getScissorTest();
    if (!into) { r.setScissor((R.x - 1) / pr, (R.y - 1) / pr, (R.w + 2) / pr, (R.h + 2) / pr); r.setScissorTest(true); }
    this.pass(G.comp, into);
    if (!into) r.setScissorTest(scissor);
  }

  /** a full-screen pass of mat into target (null: the canvas) */
  pass(mat, target) {
    const G = this.glow, r = this.renderer;
    G.quad.material = mat;
    r.setRenderTarget(target);
    r.render(G.scene, G.camera);
  }

  /** a gaussian blur of from's texture into to (through the spare target), spread: the taps' distance in glow texels */
  blur(from, to, spread) {
    const G = this.glow, m = spread === 1 ? G.blur5 : G.blur7, u = m.uniforms;
    u.map.value = from.texture; u.uStep.value.set(spread / G.w, 0); this.pass(m, G.tmp);
    u.map.value = G.tmp.texture; u.uStep.value.set(0, spread / G.h); this.pass(m, to);
  }

  /** the glow's textures and targets for a canvas of W x H, F canvas texels per glow texel (made again when either
   *  changes) */
  allocGlow(W, H, F) {
    let G = this.glow;
    if (G && G.W === W && G.H === H && G.F === F) return G;
    if (G && G.state) this.freeTargets(G);
    G = this.glowParts();
    const w = Math.ceil(W / F), h = Math.ceil(H / F);
    const target = () => new THREE.WebGLRenderTarget(w, h, { type: G.type, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    Object.assign(G, { W, H, F, w, h });
    G.state = new THREE.FramebufferTexture(W, H);
    this.renderer.copyFramebufferToTexture(G.state);    // (its storage: later only the glow's rectangle is copied into it)
    G.small = target(); G.big = target(); G.tmp = target();
    G.down.uniforms.stateMap.value = G.state;
    G.down.uniforms.uF.value = F;
    G.comp.uniforms.bigMap.value = G.big.texture;
    G.comp.uniforms.smallMap.value = G.small.texture;
    G.comp.uniforms.uScale.value.set(W / (F * w), H / (F * h));
    return G;
  }

  /** the glow's materials, quad and scene (made once; its targets: allocGlow) */
  glowParts() {
    let G = this.glow;
    if (!G) {
      const quadMat = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERTEX,
        fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
      const r = this.renderer;
      G = this.glow = {
        // half floats for the blurs where they can be drawn into: no banding in the faint edges
        type: r.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
        scene: new THREE.Scene(), camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
        down: quadMat(DOWNSAMPLE_FRAGMENT, { stateMap: { value: null }, uF: { value: 2 } }),
        blur5: quadMat(BLUR_FRAGMENT, { map: { value: null }, uStep: { value: new THREE.Vector2() } }, { LINEAR: 1 }),
        blur7: quadMat(BLUR_FRAGMENT, { map: { value: null }, uStep: { value: new THREE.Vector2() } }),
        comp: quadMat(GLOW_FRAGMENT, { bigMap: { value: null }, smallMap: { value: null }, uScale: { value: new THREE.Vector2(1, 1) },
          colors: { value: Array.from({ length: SLOTS }, () => new THREE.Color()) }, ...this.fadeU })
      };
      // premultiplied over the frame, the canvas' alpha kept; only where the stencil is 0 (no player)
      Object.assign(G.comp, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        stencilWrite: true, stencilRef: 0, stencilFunc: THREE.EqualStencilFunc, stencilWriteMask: 0,
        stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
      G.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), G.down);
      G.quad.frustumCulled = false;
      G.scene.add(G.quad);
    }
    return G;
  }

  /** [object, material]: the X-Ray's programs for these targets' meshes (both looks) and the glow's passes - for the view's
   *  shader warm-up, so the first X-Ray frame does not stop to compile them */
  warmPairs(targets) {
    const out = [], G = this.glowParts();
    for (const p of targets) {
      const mats = [this.mask, this.codes[0], this.material(p.color)];
      p.root.traverse(o => { if (o.isMesh) for (const m of mats) out.push([o, m]); });
    }
    for (const m of [G.down, G.blur5, G.blur7, G.comp]) out.push([G.quad, m]);
    return out;
  }

  freeTargets(G) {
    for (const k of ['small', 'big', 'tmp']) if (G[k]) G[k].dispose();
    if (G.state) G.state.dispose();
    G.state = G.small = G.big = G.tmp = null;
  }

  freeGlow() {
    const G = this.glow;
    if (!G) return;
    this.freeTargets(G);
    for (const m of [G.down, G.blur5, G.blur7, G.comp]) m.dispose();
    G.quad.geometry.dispose();
    this.glow = null;
  }

  dispose() {
    if (this.gl) for (const Q of this.queries.values()) this.gl.deleteQuery(Q.q);
    this.queries.clear();
    this.mask.dispose();
    for (const m of this.codes) m.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.rim.dispose();
    this.freeGlow();
  }
}

/** labels that overlap: each box {x, y (the bottom centre), w, h, rank (lower: placed first)} gets a new y -
 *  moved up until it is free of the boxes placed before it (at most `tries` steps). Used by the view's
 *  labels (actors.js) and the video export (exportVideo3d.js), so both look the same. */
export function declutter(boxes, gap = 2, tries = 6) {
  const placed = [];
  for (const b of [...boxes].sort((a, c) => a.rank - c.rank)) {
    for (let k = 0; k < tries; k++) {
      const hit = placed.find(o => Math.abs(o.x - b.x) * 2 < o.w + b.w + gap && b.y > o.y - o.h - gap && b.y - b.h - gap < o.y);
      if (!hit) break;
      b.y = hit.y - hit.h - gap;                // just above the label it touches
    }
    placed.push(b);
  }
  return boxes;
}
