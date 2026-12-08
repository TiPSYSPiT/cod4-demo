/* The blur behind the viewer's glass panels over the 3D view, drawn by the 3D view itself - in Firefox.
 *
 * The panels (css/styles.css .glass: the score, the rail, the drawer, the playback bar, the two buttons) show what is behind
 * them blurred and more saturated: `backdrop-filter: blur(18px) saturate(140%)` (--blur). Behind them is the 3D picture, which
 * changes with every frame - so the browser blurs it anew for every frame. In Firefox that took a fifth to a third of a
 * frame on the measured card (README, "What limits the frame in Firefox"); in Chrome the browser's own filter is the
 * cheaper one - the frame's blur has to read the canvas' multisampled buffer, which the browser's compositor has resolved
 * anyway - so there the panels stay the style sheet's (frameBlurWanted).
 *
 * Here the frame does it: after its last pass the picture under each panel is copied, shrunk, blurred with the same Gaussian
 * (the blur's standard deviation in CSS pixels, read from --blur, times the canvas' pixels per CSS pixel), saturated with the
 * filter's own matrix and drawn back into the canvas under the panel, inside the panel's rounded border box and with its
 * opacity; the panel itself then has no backdrop filter (the class `glb`) and the browser paints its glass colour, border and
 * content over the canvas as before. What is behind a panel besides the 3D picture - a player's name label - is not in the
 * canvas: the labels' layer is cut out under the panels (a label there was a faint smear behind the glass).
 *
 * Only what lies over nothing but the 3D picture is done this way: the panels (PANELS), the warnings under the score
 * (TOASTS) and the view's own hints (the loading / warning hint, the sound hint, the notice of missing models - given by
 * the view). The popovers and the statistics popup open over the HUD and over other panels: they keep the browser's
 * filter, and while one of them is shown (OTHERS) every panel is the style sheet's again - beside a filter of the
 * browser's Firefox antialiases the text of the panels without one differently (seen in the window's own pixels), and
 * the page has to look as it did. Without the 3D picture under a panel (the 2D view, the video export's frames, the
 * stacked layout of a narrow window, no frame drawn yet) and with --blur: none (prefers-reduced-transparency) nothing is
 * done either. */
import * as THREE from 'three';

/** the panels over the 3D view (index.html: one element each) - the docked layout keeps the others beside the view, and in
 *  fullscreen the player bar and the kill feed are nearly opaque, without a blur (css .viewer.fs) */
const PANELS = ['fs-btn'];
/** the warnings' box: each child is a toast with a backdrop of its own */
const TOASTS = 'warnings';
/** what else on the page has a backdrop filter of the browser's while it is shown: a popover (none of the rail's since the
 *  docked layout), the statistics popup, the asset audit's legend, the drop zone over the loaded page */
const OTHERS = '.pop:not([hidden]), .stats-pop, .audit-info, body.dragging .dropzone';
const MAX_PANELS = 12;
const MAX_R = 18;                       // the blur's reach in texels of the shrunk picture (3 standard deviations of at most 6)

const VERT = `precision highp float;
in vec3 position;
in vec4 aRect;
in vec4 aInt;
in vec4 aAtlas;
in vec2 aInfo;
uniform vec2 uSize;
uniform float uScreen;
flat out vec4 vRect;
flat out vec4 vInt;
flat out vec4 vAtlas;
flat out vec2 vInfo;
void main() {
  vRect = aRect; vInt = aInt; vAtlas = aAtlas; vInfo = aInfo;
  // the panel on the canvas (uScreen 1: its pixels, whole ones around its box), else its region of the shrunk picture
  vec2 lo = uScreen > 0.5 ? floor(aRect.xy) : aAtlas.xy, hi = uScreen > 0.5 ? ceil(aRect.zw) : aAtlas.xy + aAtlas.zw;
  gl_Position = vec4(mix(lo, hi, position.xy) / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;
// the picture under a panel, shrunk by uF: a texel is the mean of its uF x uF pixels (a sample between four pixels is their
// mean), the pixels of the panel only
const SHRINK = `precision highp float;
uniform sampler2D uFrame;
uniform vec2 uFrameSize;
uniform float uF;
flat in vec4 vInt;
flat in vec4 vAtlas;
out vec4 color;
void main() {
  vec2 p0 = vInt.xy + (floor(gl_FragCoord.xy) - vAtlas.xy) * uF;
  vec3 sum = vec3(0.0);
  float n = 0.0;
  if (uF < 1.5) { sum = texelFetch(uFrame, ivec2(min(p0, vInt.zw - 1.0)), 0).rgb; n = 1.0; }
  else {
    for (int b = 0; b < 8; b++) {
      if (float(b) >= uF * 0.5) break;
      for (int a = 0; a < 8; a++) {
        if (float(a) >= uF * 0.5) break;
        vec2 q = min(p0 + vec2(float(a), float(b)) * 2.0 + 1.0, vInt.zw - 1.0);
        sum += texture(uFrame, q / uFrameSize).rgb;
        n += 1.0;
      }
    }
  }
  color = vec4(sum / n, 1.0);
}`;
// one direction of the Gaussian blur over a panel's region; beyond the region's edge the picture is mirrored - what Chrome
// and Firefox do at the edge of a backdrop: nothing from outside the panel bleeds in (compared with repeating the edge
// pixels and with blurring the surroundings in: the mirror is the one that matches both)
const BLUR = `precision highp float;
uniform sampler2D uSrc;
uniform vec2 uDir;
uniform float uSigma;
flat in vec4 vAtlas;
out vec4 color;
int mirror(int i, int n) {
  // (the region and its mirror image, over and over: a region narrower than the blur's reach is folded more than once)
  int m = i - (2 * n) * int(floor(float(i) / float(2 * n)));
  return m < n ? m : 2 * n - 1 - m;
}
void main() {
  ivec2 o = ivec2(vAtlas.xy), n = ivec2(vAtlas.zw), t = ivec2(gl_FragCoord.xy) - o;
  int R = int(min(float(${MAX_R}), ceil(3.0 * uSigma)));
  vec3 sum = vec3(0.0);
  float ws = 0.0;
  for (int k = -${MAX_R}; k <= ${MAX_R}; k++) {
    if (k < -R || k > R) continue;
    float w = exp(-float(k * k) / (2.0 * uSigma * uSigma));
    ivec2 s = uDir.x > 0.5 ? ivec2(mirror(t.x + k, n.x), t.y) : ivec2(t.x, mirror(t.y + k, n.y));
    sum += w * texelFetch(uSrc, o + s, 0).rgb;
    ws += w;
  }
  color = vec4(sum / ws, 1.0);
}`;
// the blurred picture back under the panel: saturated (the matrix of the filter function saturate()), inside the panel's
// rounded border box (vInfo.x: the radius), with the panel's opacity (vInfo.y)
const PASTE = `precision highp float;
uniform sampler2D uSrc;
uniform vec2 uAtlasSize;
uniform float uF;
uniform float uSat;
flat in vec4 vRect;
flat in vec4 vInt;
flat in vec4 vAtlas;
flat in vec2 vInfo;
out vec4 color;
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 a = clamp(vAtlas.xy + (p - vInt.xy) / uF, vAtlas.xy + 0.5, vAtlas.xy + vAtlas.zw - 0.5);
  vec3 c = texture(uSrc, a / uAtlasSize).rgb;
  float s = uSat;
  c = clamp(vec3(dot(c, vec3(0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s)),
                 dot(c, vec3(0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s)),
                 dot(c, vec3(0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s))), 0.0, 1.0);
  vec2 h = (vRect.zw - vRect.xy) * 0.5, q = abs(p - (vRect.xy + h)) - h + vInfo.x;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vInfo.x;
  color = vec4(c, clamp(0.5 - d, 0.0, 1.0) * vInfo.y);
}`;

/** is the panels' blur drawn by the frame? ?panelblur=frame / css in the page's address says so (to compare the two, in any
 *  browser); else in Firefox (Gecko), where the browser's filter is the expensive one */
export function frameBlurWanted() {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('panelblur') : null;
  if (q === 'frame') return true;
  if (q === 'css') return false;
  return typeof navigator !== 'undefined' && / Gecko\/\d/.test(navigator.userAgent);
}

export class PanelBlur {
  /** renderer: the view's; labels: the view's label layer (cut out under the panels); hints: the view's own elements
   *  with a blurred backdrop */
  constructor(renderer, labels = null, hints = []) {
    this.renderer = renderer;
    this.canvas = renderer.domElement;
    this.labels = labels;
    this.hints = hints.filter(Boolean);
    this.enabled = frameBlurWanted();
    this.els = null;                       // the panels' elements
    this.styles = new WeakMap();           // element -> its live computed style
    this.sig = new Float64Array(8 + MAX_PANELS * 6);       // what the last frame was drawn for (moved)
    this.now = new Float64Array(this.sig.length);
    this.marked = [];                      // the elements that carry the class now
    this.drawn = 0;                        // (the panels of the last frame: tools)
    this.gl = null;                        // the passes' objects, made with the first frame that has a panel
  }

  /** the filter of the style sheet: {blur: standard deviation in CSS px, sat: saturate()'s factor} or null (--blur: none) */
  filter() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--blur');
    if (raw !== this.rawFilter) {
      this.rawFilter = raw;
      const b = /blur\(\s*([\d.]+)px\s*\)/.exec(raw), s = /saturate\(\s*([\d.]+)(%?)\s*\)/.exec(raw);
      this.parsed = b && Number(b[1]) > 0 ? { blur: Number(b[1]), sat: s ? Number(s[1]) / (s[2] ? 100 : 1) : 1 } : null;
    }
    return this.parsed;
  }

  /** the panels over the canvas now, into this.now: [canvas left, top, width, height, buffer width, height, blur, sat,
   *  then per panel x0, y0, x1, y1 (canvas pixels from its lower left corner), radius, opacity] -> their count */
  measure() {
    const N = this.now, f = this.enabled ? this.filter() : null;
    N.fill(0);
    if (!f || document.querySelector(OTHERS)) return 0;
    if (!this.els) {
      this.els = PANELS.map(id => document.getElementById(id)).filter(Boolean).concat(this.hints);
      this.toasts = document.getElementById(TOASTS);
    }
    const c = this.canvas.getBoundingClientRect(), W = this.canvas.width, H = this.canvas.height;
    if (!(c.width > 0 && c.height > 0 && W > 0 && H > 0)) return 0;
    const sx = W / c.width, sy = H / c.height;
    N[0] = c.left; N[1] = c.top; N[2] = c.width; N[3] = c.height; N[4] = W; N[5] = H; N[6] = f.blur; N[7] = f.sat;
    let n = 0;
    this.list = this.list || [];
    this.list.length = 0;
    const T = this.toasts ? this.toasts.children : null;
    for (let k = 0, m = this.els.length + (T ? T.length : 0); k < m; k++) {
      const el = k < this.els.length ? this.els[k] : T[k - this.els.length];
      if (n >= MAX_PANELS) break;
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      // (over the canvas with its whole box: a panel beside or below the view - the stacked layout - is the style sheet's)
      if (r.left < c.left - 0.5 || r.top < c.top - 0.5 || r.right > c.right + 0.5 || r.bottom > c.bottom + 0.5) continue;
      let st = this.styles.get(el);
      if (!st) this.styles.set(el, st = getComputedStyle(el));
      const opacity = st.visibility === 'hidden' ? 0 : Number(st.opacity);
      if (!(opacity > 0)) continue;
      const o = 8 + n * 6;
      N[o] = (r.left - c.left) * sx; N[o + 1] = (c.bottom - r.bottom) * sy; N[o + 2] = (r.right - c.left) * sx; N[o + 3] = (c.bottom - r.top) * sy;
      N[o + 4] = Math.min(parseFloat(st.borderTopLeftRadius) || 0, r.width / 2, r.height / 2) * sx;
      N[o + 5] = Math.min(1, opacity);
      this.list.push(el);
      n++;
    }
    return n;
  }

  /** has a panel moved, come, gone or faded since the last frame was drawn? (the view draws a frame then - also while the
   *  playback stands) */
  moved() {
    if (!this.enabled && !this.marked.length) return false;
    this.measure();
    const a = this.sig, b = this.now;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
    return false;
  }

  /** after the frame's last pass: the blurred picture under the panels (on: this frame is the view's own picture on the
   *  page - not the video export's) */
  render(on = true) {
    const n = on ? this.measure() : 0;
    const gl = this.renderer.getContext();
    if (!n || gl.isContextLost()) { this.release(); if (on) this.sig.set(this.now); return; }
    try { this.draw(n); } catch (err) {
      console.warn('panel blur:', err && err.message ? err.message : err);
      this.enabled = false; this.release(); return;
    }
    this.sig.set(this.now);
    this.mark(this.list);
    this.drawn = n;
  }

  /** the passes' programs made now, not with the first frame that has a panel (the view calls it when it is made: the
   *  map is still loading then, and a browser without parallel shader compiles links them where it stands) */
  warm() {
    try {
      if (!this.enabled || !this.filter() || this.renderer.getContext().isContextLost()) return;
      const G = this.objects();
      for (const m of [G.shrink, G.blur, G.paste]) { G.mesh.material = m; this.renderer.compile(G.scene, G.camera); }
    } catch (err) { console.warn('panel blur:', err && err.message ? err.message : err); this.enabled = false; }
  }

  objects() {
    if (this.gl) return this.gl;
    const quad = new Float32Array(MAX_PANELS * 18);
    for (let i = 0; i < MAX_PANELS; i++) quad.set([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0], i * 18);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(quad, 3));
    const attr = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(MAX_PANELS * 6 * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    const A = { rect: attr('aRect', 4), int: attr('aInt', 4), atlas: attr('aAtlas', 4), info: attr('aInfo', 2) };
    const material = (fragmentShader, uniforms, extra = {}) => new THREE.RawShaderMaterial(Object.assign({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader,
      uniforms: Object.assign({ uSize: { value: new THREE.Vector2() }, uScreen: { value: 0 } }, uniforms), depthTest: false, depthWrite: false }, extra));
    const shrink = material(SHRINK, { uFrame: { value: null }, uFrameSize: { value: new THREE.Vector2() }, uF: { value: 4 } });
    const blur = material(BLUR, { uSrc: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uSigma: { value: 4.5 } });
    // (over the picture with the panel's coverage and opacity; the canvas' own alpha stays as it is - blend.js)
    const paste = material(PASTE, { uSrc: { value: null }, uAtlasSize: { value: new THREE.Vector2() }, uF: { value: 4 }, uSat: { value: 1 } },
      { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const mesh = new THREE.Mesh(geo, shrink);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    const scene = new THREE.Scene();
    scene.matrixAutoUpdate = false; scene.matrixWorldAutoUpdate = false;
    scene.add(mesh);
    const target = () => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.gl = { geo, A, shrink, blur, paste, mesh, scene, camera: new THREE.Camera(), a: target(), b: target(), frame: null, boxes: [] };
    return this.gl;
  }

  draw(n) {
    const G = this.objects(), R = this.renderer, N = this.now, W = N[4], H = N[5];
    // the standard deviation in canvas pixels; the picture shrunk until it is at most 6 texels
    const sigma = N[6] * W / N[2];
    let f = 1;
    while (sigma / f > 6 && f < 16) f *= 2;
    // the panels' regions of the shrunk picture, one above the other
    let aw = 4, ah = 0;
    const { rect, int, atlas, info } = G.A, boxes = G.boxes;
    boxes.length = 0;
    for (let i = 0; i < n; i++) {
      const o = 8 + i * 6, x0 = Math.max(0, Math.floor(N[o])), y0 = Math.max(0, Math.floor(N[o + 1])), x1 = Math.min(W, Math.ceil(N[o + 2])), y1 = Math.min(H, Math.ceil(N[o + 3]));
      const nx = Math.max(1, Math.ceil((x1 - x0) / f)), ny = Math.max(1, Math.ceil((y1 - y0) / f));
      for (let v = 0; v < 6; v++) {
        const k = i * 6 + v;
        rect.setXYZW(k, N[o], N[o + 1], N[o + 2], N[o + 3]);
        int.setXYZW(k, x0, y0, x1, y1);
        atlas.setXYZW(k, 0, ah, nx, ny);
        info.setXY(k, N[o + 4], N[o + 5]);
      }
      boxes.push(x0, y0, x1 - x0, y1 - y0);
      aw = Math.max(aw, nx); ah += ny + 1;
    }
    for (const a of [rect, int, atlas, info]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 6 * a.itemSize); a.needsUpdate = true; }
    G.geo.setDrawRange(0, n * 6);
    // (the targets grow in steps and never shrink: a panel that folds or fades makes no new texture)
    aw = Math.ceil(aw / 64) * 64; ah = Math.ceil(Math.max(4, ah) / 64) * 64;
    if (G.a.width < aw || G.a.height < ah) { const w = Math.max(aw, G.a.width), h = Math.max(ah, G.a.height); G.a.setSize(w, h); G.b.setSize(w, h); }
    if (!G.frame || G.frame.image.width !== W || G.frame.image.height !== H) {
      if (G.frame) G.frame.dispose();
      G.frame = new THREE.FramebufferTexture(W, H);
      G.frame.minFilter = G.frame.magFilter = THREE.LinearFilter;
      R.initTexture(G.frame);
    }
    const prevTarget = R.getRenderTarget(), prevClear = R.autoClear;
    R.autoClear = false;
    try {
      R.setRenderTarget(null);
      // the frame's pixels under the panels into the texture, each panel's box at its place (as three's
      // copyFramebufferToTexture does for a whole texture: the canvas' multisampled buffer is read resolved)
      const gl = R.getContext();
      R.state.bindTexture(gl.TEXTURE_2D, R.properties.get(G.frame).__webglTexture, gl.TEXTURE0);
      for (let i = 0; i < boxes.length; i += 4) if (boxes[i + 2] > 0 && boxes[i + 3] > 0) gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, boxes[i], boxes[i + 1], boxes[i], boxes[i + 1], boxes[i + 2], boxes[i + 3]);
      R.state.unbindTexture();
      const pass = (material, target, w, h, screen) => {
        material.uniforms.uSize.value.set(w, h); material.uniforms.uScreen.value = screen;
        G.mesh.material = material;
        R.setRenderTarget(target);
        R.render(G.scene, G.camera);
      };
      G.shrink.uniforms.uFrame.value = G.frame; G.shrink.uniforms.uFrameSize.value.set(W, H); G.shrink.uniforms.uF.value = f;
      pass(G.shrink, G.a, G.a.width, G.a.height, 0);
      G.blur.uniforms.uSigma.value = sigma / f;
      G.blur.uniforms.uSrc.value = G.a.texture; G.blur.uniforms.uDir.value.set(1, 0);
      pass(G.blur, G.b, G.a.width, G.a.height, 0);
      G.blur.uniforms.uSrc.value = G.b.texture; G.blur.uniforms.uDir.value.set(0, 1);
      pass(G.blur, G.a, G.a.width, G.a.height, 0);
      G.paste.uniforms.uSrc.value = G.a.texture; G.paste.uniforms.uAtlasSize.value.set(G.a.width, G.a.height); G.paste.uniforms.uF.value = f; G.paste.uniforms.uSat.value = N[7];
      pass(G.paste, null, W, H, 1);
    } finally {
      R.setRenderTarget(prevTarget);
      R.autoClear = prevClear;
    }
  }

  /** the panels drawn in the canvas lose the browser's filter; the labels' layer is cut out under them */
  mark(list) {
    for (const el of this.marked) if (!list.includes(el)) el.classList.remove('glb');
    for (const el of list) if (!this.marked.includes(el)) el.classList.add('glb');
    this.marked = list.slice();
    if (!this.labels) return;
    const N = this.now, sx = N[2] / N[4], sy = N[3] / N[5], px = v => Math.round(v * 100) / 100 + 'px';
    // (a polygon with holes: the layer's box, then each panel's box and back to the corner - even-odd)
    let path = `0px 0px, ${px(N[2])} 0px, ${px(N[2])} ${px(N[3])}, 0px ${px(N[3])}, 0px 0px`;
    for (let i = 0; i < list.length; i++) {
      const o = 8 + i * 6, x0 = px(N[o] * sx), x1 = px(N[o + 2] * sx), y0 = px(N[3] - N[o + 3] * sy), y1 = px(N[3] - N[o + 1] * sy);
      path += `, ${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1}, ${x0} ${y0}, 0px 0px`;
    }
    const clip = 'polygon(evenodd, ' + path + ')';
    if (this.clip !== clip) { this.clip = clip; this.labels.style.clipPath = clip; }
  }

  /** back to the style sheet's panels: no frame of the view's own picture is behind them (hidden view, the export, no panel) */
  release() {
    for (const el of this.marked) el.classList.remove('glb');
    this.marked = [];
    this.drawn = 0;
    if (this.labels && this.clip) { this.clip = ''; this.labels.style.clipPath = ''; }
  }

  dispose() {
    this.release();
    const G = this.gl;
    if (G) {
      G.geo.dispose(); G.shrink.dispose(); G.blur.dispose(); G.paste.dispose(); G.a.dispose(); G.b.dispose();
      if (G.frame) G.frame.dispose();
      this.gl = null;
    }
  }
}
