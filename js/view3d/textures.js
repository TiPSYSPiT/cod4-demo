/* The images of the exported data (maps3d/) as three.js textures: every colour, normal, specular, detail and effect map of the
 * 3D view is loaded here.
 *  - A queue: at most MAX_LOADS images are requested at a time, in the order the textures were made (the world's first, then
 *    the props', the players'). A map has about 1,000 of them; all at once, GitHub Pages answered one with HTTP 503. The
 *    connection is as busy as before - the images are small, the transfer is limited by the line, not by the number of
 *    requests in flight.
 *  - Held back: the specular maps (lighting.js materialShading) are not loaded while Specular Lighting is off - its shader
 *    reads the map only when it is on (lgSpecular). About a sixth of a map's download and of its texture memory. The
 *    texture object is the same either way (the materials and their shaders do not change); it gets its image when the
 *    option is switched on.
 *  - A failed load is tried again, then drawn neutral grey (loadTexture).
 *  - A file is requested once, however many textures ask for it (`files`: an effect's sprite sheet is asked for by each
 *    of its materials - 48 of mp_strike's 735 files, 71 requests): the browser does that for the <img>s of one URL (its
 *    image cache); the worker's requests would each go to the server, or to the HTTP cache where the server allows one.
 *  - Decoded off the main thread, where the browser can (Chrome): an <img> is decoded by the browser inside the texture
 *    upload of the first frame that draws it - on the main thread, every image that arrived since the last frame in that
 *    one frame (measured: 0.8 - 1.1 s of blocked frames while mp_strike loads, single uploads of 60 - 95 ms). Here a
 *    worker fetches the file and decodes it (createImageBitmap) and hands the bitmap over; its upload is a copy (0.1 -
 *    0.16 s for the map). In a worker, not here: while a map loads the main thread is busy for seconds, and every step
 *    of a file's way (the response, its bytes, the decoded image) would wait for it - the textures came up to 2 s later
 *    than before.
 *    The same texels: the bitmap is made as three.js uploads an <img> of this view (alpha not premultiplied, no colour
 *    conversion, the texture's flipY - a bitmap's orientation and alpha are fixed when it is made, WebGL's UNPACK_*
 *    settings do not apply to it). Whether this browser's bitmaps give the texels of its <img>, and whether it decodes
 *    them without the main thread, is tested once (bitmapsUsable); if not, the images are loaded as before (viaLoader).
 *    Firefox 160 is such a browser: it decodes a bitmap on the main thread, also when a worker asks for it - the
 *    worker's bitmaps kept the main thread as busy as the <img>s do, and for the textures nothing draws as well. (Its
 *    ImageDecoder decodes beside the main thread but needs a turn of it for every image, gives premultiplied colours
 *    for the images with alpha, and its requests are not held back behind the map's data as an image's are: the
 *    textures came later, the frames were not shorter.)
 *  - Spread over the frames: while textures are being uploaded, the bitmaps reach their textures TEXELS_PER_FRAME at a
 *    time (pump), not all in the frame after they arrived; when none was uploaded for QUIET_MS (the map is loading:
 *    before its first frame - that one takes all that are there, as before; a single model's textures in mid-play) at
 *    once. The worker decodes only DECODE_AHEAD texels ahead of that (a bitmap is 4 bytes a texel in memory, the
 *    file a tenth of it).
 *  - No more memory than before: once its bitmap is uploaded, a texture's image becomes an <img> of the same file
 *    (handOver) and the bitmap is closed - what the texture had from the start before: an image the browser can decode
 *    again (another upload: the next demo's renderer for the shared textures, a restored WebGL context, needsUpdate),
 *    with its compressed bytes as its memory. A bitmap nothing drew for KEEP_MS (a prop out of sight, a hidden effect)
 *    is uploaded first where a view gave its renderer (setTextureUploader: renderer.initTexture - a copy of the decoded
 *    bitmap, at most TEXELS_PER_FRAME a frame) and then handed over: its first draw later - a seek to another part of the
 *    map - finds its texels on the GPU instead of decoding the <img> on the main thread (Chrome: 0.85 s for the textures
 *    of coastal's first seek, in one frame). Without a view it is handed over undrawn and decoded at its first draw, as
 *    all were before - and at most
 *    KEEP_TEXELS wait undrawn in their textures, in the order the textures were asked for (the world's first): beyond
 *    that the ones the last frame did not draw go at once (frameDrawn), and before a view's first frame the next ones
 *    wait decoded in `ready` (at most DECODE_AHEAD) and behind them the files as bytes. The worker is ended when it has
 *    had nothing to do for IDLE_MS (its memory, and the files' bytes it still referenced), and started again when
 *    needed.
 *  - A hidden page (a background tab: no frames, timers once a second) loads as before: its files are not decoded
 *    (plain), and what is on its way goes into the textures at once and is handed over at once. */
import * as THREE from 'three';
import { dataUrl } from './data.js';

const MAX_LOADS = 48;
const queue = [];
let active = 0;
function next() {
  while (active < MAX_LOADS && queue.length) { active++; queue.shift()(); }
}
function done() { active--; next(); }

/** the textures that failed to load (maps3d files): drawn neutral grey, listed here and warned about */
export const failedTextures = new Set();
let grey = null;

/** fn(texture) for each texture whose image arrived (the 3D view: draw a frame). -> a function that ends it */
let loadedHook = null;
export function onTextureLoaded(fn) {
  loadedHook = fn;
  return () => { if (loadedHook === fn) loadedHook = null; };
}

// the held-back textures: their loads by texture (a texture nothing uses any more is not kept by this), started by holdBack(false)
const heldLoads = new WeakMap();
let held = [], holding = 0, wanted = false;

/** the textures made inside fn() wait for their images until holdBack(false) - unless they are wanted already. -> fn() */
export function heldBack(fn) {
  if (wanted) return fn();
  holding++;
  try { return fn(); } finally { holding--; }
}
/** hold: false = load the held-back textures now and the ones made from now on at once; true = hold the new ones back again
 *  (what is loaded stays loaded) */
export function holdBack(hold) {
  wanted = !hold;
  if (!wanted) return;
  const list = held;
  held = [];
  for (const ref of list) {
    const t = ref.deref(), start = t && heldLoads.get(t);
    if (start) { heldLoads.delete(t); start(); }
  }
}
let loading = 0, made = 0, requested = 0;
/** how many textures are on their way: requested, the image not yet in the texture (tools: the worker's requests are
 *  not among the page's in the browser's network log, so "no request open" no longer means "every texture is in") */
export function loadingCount() { return loading; }
/** the textures requested so far (not the held-back ones until they are) and how many of them have their image (or the grey
 *  one of a failed load) - counters that only grow: the load's Textures step counts from where they stood when its map came */
export function textureCounts() { return { requested, arrived: requested - loading }; }

/* ---- the worker: a file fetched and decoded to an ImageBitmap with the texels three.js uploads from an <img> ---- */

const TEXELS_PER_FRAME = 1 << 20;       // into the textures per 60 Hz frame (1024 x 1024: ~2 ms of copying; a longer frame gets more, up to 4 x)
const IMG_TEXELS_PER_FRAME = 3 << 20;   // <img> textures into their textures per drawn frame: decoded at the upload, on the main thread (≈ 20-40 ms in Firefox)
const QUIET_MS = 500;                   // no texture uploaded for this long (the map loads: none drawn yet): nothing to spread over
const DECODE_AHEAD = 8 << 20;           // texels decoded ahead of that (32 MB); the files behind them wait as bytes
const MAX_DECODES = 6;                  // images in the decoder at a time
const KEEP_TEXELS = 48 << 20;           // bitmaps in their textures and not drawn yet: at most this many texels (192 MB)
const KEEP_MS = 5000;                   // one of them nothing drew for this long is handed over undrawn
const HANDOVERS_PER_FRAME = 12;
// the upload of a texture nothing drew yet (setTextureUploader): fn(texture), or null
let uploader = null;
/** fn(texture) uploads a texture to the GPU (the 3D view: renderer.initTexture) - a bitmap nothing drew for KEEP_MS is
 *  uploaded before it is handed over (above). -> a function that ends it */
export function setTextureUploader(fn) {
  uploader = fn;
  return () => { if (uploader === fn) uploader = null; };
}
const IDLE_MS = 10000;                  // the worker is ended after this long without work
const BATCH_MS = 16;                    // the worker's answers come in one message per this long (the tests' at once)
const FRAME = 1000 / 60;

/* The worker's code (made from this text, as the parser's worker: no file of its own that could be an older version than
 * this module). Messages to it:
 *   {id, url, credentials, flipY}   a file to fetch and decode;  {id, blob, flipY}  bytes to decode
 *     now: at once and not counted (the sky, the tests);  plain: not decoded (the page is hidden)
 *   {shown: texels}                 so many texels of its bitmaps are in their textures
 * From it, {batch: [...]}: one message every BATCH_MS with all its answers since the last one (a busy main thread takes a
 * worker's messages one per task in Firefox: with two messages a texture, a map's 1,400 took seconds) - each answer one of
 *   {id, arrived, blob}             the file's bytes are in (the request is over), then one of
 *   {id, blob, bitmap, began, ended}  the ImageBitmap, made as three.js uploads an <img> of this view:
 *                                   UNPACK_PREMULTIPLY_ALPHA_WEBGL false, UNPACK_COLORSPACE_CONVERSION_WEBGL none,
 *                                   UNPACK_FLIP_Y_WEBGL = flipY; when its decoding began and ended (epoch ms)
 *   {id, blob}                      not decoded: the bytes for an <img>
 *   {id, failed}                    the request failed (no response, an HTTP error - as an <img> fails).
 * The requests have a fetch's own priority: asked for with a low one - what an <img> off the page has - Chrome held them
 * back behind every other download (on a 50 Mbit/s line the 100th texture was complete 1.3 s later than as an <img>). */
const WORKER = `'use strict';
const waiting = [];
let decoding = 0, ahead = 0;
let out = [], moved = [], timer = 0;
function flush() {
  clearTimeout(timer); timer = 0;
  if (!out.length) return;
  const batch = out, transfer = moved;
  out = []; moved = [];
  postMessage({ batch }, transfer);
}
function send(m, transfer, now) {
  out.push(m);
  if (transfer) moved.push(transfer);
  if (now) flush(); else if (!timer) timer = setTimeout(flush, ${BATCH_MS});
}
const stamp = () => performance.timeOrigin + performance.now();
function pump() {
  while (decoding < ${MAX_DECODES} && waiting.length && (waiting[0].now || ahead < ${DECODE_AHEAD})) {
    const job = waiting.shift(), began = stamp();
    decoding++;
    createImageBitmap(job.blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: job.flipY ? 'flipY' : 'from-image' }).then(bitmap => {
      decoding--;
      if (!job.now) ahead += bitmap.width * bitmap.height;
      send({ id: job.id, blob: job.blob, bitmap, began, ended: stamp() }, bitmap, job.now);
      pump();
    }, () => { decoding--; send({ id: job.id, blob: job.blob }, null, job.now); pump(); });
  }
}
function add(m, blob) {
  if (m.plain) { send({ id: m.id, blob }, null, m.now); return; }
  waiting[m.now ? 'unshift' : 'push']({ id: m.id, blob, flipY: m.flipY, now: m.now });
  pump();
}
onmessage = e => {
  const m = e.data;
  if (m.shown) { ahead -= m.shown; pump(); return; }
  if (m.blob) { add(m, m.blob); return; }
  fetch(m.url, { credentials: m.credentials }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
    .then(blob => { send({ id: m.id, arrived: true, blob }, null, m.now); add(m, blob); }, () => send({ id: m.id, failed: true }, null, m.now));
};
`;

let worker = null, idleTimer = 0, jobId = 0;
const jobs = new Map();                 // id -> fn(message)
/** a job for the worker (started again if it was ended); on(message) for each of its answers */
function ask(job, on) {
  const id = ++jobId;
  jobs.set(id, on);
  clearTimeout(idleTimer);
  if (!worker) worker = startWorker();
  worker.postMessage(Object.assign({ id }, job));
}
const answer = job => new Promise(res => ask(job, res));
/** end the worker IDLE_MS from now, if it has nothing to do until then */
function rest() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (worker && !jobs.size && !ready.length) { worker.terminate(); worker = null; } }, IDLE_MS);
}
function startWorker() {
  const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
  const w = new Worker(url);
  setTimeout(() => URL.revokeObjectURL(url), 10000);        // (released once the worker has started)
  w.onmessage = e => {
    for (const m of e.data.batch) {
      const on = jobs.get(m.id);
      if (!m.arrived) jobs.delete(m.id);
      if (on) on(m); else if (m.bitmap) m.bitmap.close();
    }
    if (!jobs.size) rest();
  };
  // a worker that fails (its code not accepted): its jobs fail, and the images are loaded as before from now on
  w.onerror = e => {
    if (e && e.preventDefault) e.preventDefault();
    usable = false; decided = true;
    const open = [...jobs.values()];
    jobs.clear();
    for (const on of open) on({ failed: true });
  };
  return w;
}

/** an <img> of a file's bytes (no request: an object URL of the blob, released once the image has its data) */
function imageOf(blob) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.src = url;
    // (decode(): decoded off the main thread before its upload - otherwise the upload decodes it there, all of a map's
    // images in the first frames: seconds in Firefox, which does not take the worker's bitmaps)
    img.decode().then(() => { URL.revokeObjectURL(url); ok(img); }, () => { URL.revokeObjectURL(url); no(new Error('image not decoded')); });
  });
}

/* the files asked for: one that is on its way, or whose bytes a texture still has, or whose <img> one has, is not
 * requested again. url -> { waiting: [fn(blob or null)] while it is requested, blob: WeakRef, img: WeakRef, making:
 * Promise of the <img> while it is made } - the bytes live as long as a texture's record holds them (until it is handed
 * over), the <img> as long as a texture has it */
const files = new Map();
const blobOf = f => (f && f.blob && f.blob.deref()) || null;
const imgOf = f => (f && f.img && f.img.deref()) || null;

// the test images: 4 x 4 lossless and 8 x 8 lossy with an alpha plane, both with colours under low and zero alpha
// (premultiplying changes them) and no two rows alike
const PROBES = ['UklGRmwAAABXRUJQVlA4TF8AAAAvA8AAEIWqyDaoO76opYQCgogn07uGqUg27n2/VkYUPRTTRZRnpo2U+/lV4IcZPTjDAZZeQSQblG8ALcTQRRDiSeVF7FLWMEXbEUBU+kK//kFYKZ+fsi/AEfBSAsiuGwA=',
  'UklGRsgAAABXRUJQVlA4WAoAAAAQAAAABwAABwAAQUxQSDIAAAABP6CmkRQ4fAc9LQ4Q8FsgIgJqnvEHIgHIeDHAC9kFF2xwQUT/g30mOOw94WHhqQ8FD1ZQOCBwAAAAUAIAnQEqCAAIAAJAOCWwAnQ1wD9AAUrnjIWAAP7vrA7ip5fylYrjyJ/xPYkff1Hog57Cgt9E6LLA/39BQ9Ugv5fMO2XLb/zfb1n6rSDdOaOXL4p+ekoV7OQ3XaSKzAMU93nx6+4raorM1/l6h9SAAA=='];
const probe = b64 => new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/webp' });

/** level 0 of a texture made from an image as three.js makes it (texStorage2D + texSubImage2D), with these UNPACK_* */
function texelsOf(gl, image, flipY, premultiply, conversion) {
  const w = image.width, h = image.height, tex = gl.createTexture(), fb = gl.createFramebuffer(), out = new Uint8Array(w * h * 4);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, conversion);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('no read-back');
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** do the worker's bitmaps give the texels of this browser's <img>, in both orientations, whatever UNPACK_* an upload
 *  before them left set? */
async function bitmapsExact(gl) {
  for (const b64 of PROBES) {
    const blob = probe(b64), img = await imageOf(blob);
    for (const flipY of [false, true]) {
      const want = texelsOf(gl, img, flipY, false, gl.NONE);
      const bmp = (await answer({ blob, flipY, now: true })).bitmap;
      if (!bmp) return false;
      const got = texelsOf(gl, bmp, !flipY, true, gl.BROWSER_DEFAULT_WEBGL);     // (the settings of another upload: ignored)
      bmp.close();
      if (!same(want, got)) return false;
    }
    // (the test must see alpha and the orientation: an image decoded opaque or symmetric proves nothing)
    const a = texelsOf(gl, img, false, false, gl.NONE), b = texelsOf(gl, img, true, false, gl.NONE);
    if (!a.some((v, i) => i % 4 === 3 && v < 255) || same(a, b)) return false;
  }
  return true;
}
/** are the worker's bitmaps decoded without the main thread? It decodes one (4 x 4: under a millisecond) while the main
 *  thread is kept busy for BUSY_MS (again if the worker began too late for an answer): done well within that time = yes.
 *  Not a matter of speed: a browser that decodes them here (Firefox 160) cannot finish before this thread is free again */
const BUSY_MS = 24;
async function bitmapsOffMain() {
  const blob = probe(PROBES[0]), now = () => performance.timeOrigin + performance.now();
  for (let k = 0; k < 2; k++) {
    const until = now() + BUSY_MS, got = answer({ blob, flipY: false, now: true });
    while (now() < until);
    const m = await got;
    if (!m.bitmap) return false;
    m.bitmap.close();
    if (m.began < until - BUSY_MS / 2) return m.ended < until - BUSY_MS / 3;       // (it began in time: a clear answer)
  }
  return false;
}

let testing = null, usable = false, decided = false;
/** -> Promise<boolean>: can the textures' images be the worker's bitmaps in this browser - the texels of its <img>,
 *  decoded without the main thread? Tested once, in a WebGL context of its own (released afterwards), when this module is
 *  loaded - the 3D view's code is loaded ahead of the first demo. No request waits for the answer (`usable`, once
 *  `decided`): a texture asked for before it is there is loaded as before */
export function bitmapsUsable() {
  return testing || (testing = (async () => {
    let gl = null;
    try {
      if (typeof Worker === 'undefined' || typeof createImageBitmap !== 'function') return false;
      gl = document.createElement('canvas').getContext('webgl2', { antialias: false, depth: false, stencil: false });
      return !!gl && await bitmapsExact(gl) && await bitmapsOffMain();
    } catch (err) {
      return false;
    } finally {
      const lose = gl && gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  })().then(yes => {
    if (!yes && worker) { clearTimeout(idleTimer); worker.terminate(); worker = null; }
    if (!decided) { usable = yes; decided = true; }
    return usable;
  }));
}

/* ---- the bitmaps on their way into the textures: at once when none was uploaded for a while, else a few a frame; then
 *      handed over to an <img> ---- */

const ready = [];                       // {t, url, image, n (texels), blob, bitmap (it is one), flipY, fail}, in the order they were asked for
let debt = 0;
const shown = [];                       // the bitmaps in their textures, in the order they got there (uploaded or not)
let shownTexels = 0;
const over = [];                        // to be handed over to an <img>
let tickFrame = 0, tickTimer = 0, lastTick = 0, lastUpload = 0, lastFrame = 0;
// <img> texels given to their textures since the view's last drawn frame: an <img> is decoded at its upload, on the main
// thread - at most a frame's share of them waits for each drawn frame (pump)
let imgPending = 0, imgFrame = 0;

/** a view has drawn a frame: the bitmaps that were in their textures and were not uploaded in it are out of sight */
export function frameDrawn() { lastFrame = performance.now(); }
/** <img> textures wait for drawn frames (pump: a frame's share of them per frame) - the view draws the next frame at once */
export function imagesWaiting() { return ready.some(r => !r.bitmap); }

/** run pump in the next frame (a timer as well, for a page without frames: a hidden tab); with nothing to do but to
 *  wait for the undrawn bitmaps' time, twice a second */
function schedule() {
  if (tickFrame) return;
  if (ready.length || over.length) {
    clearTimeout(tickTimer);
    tickFrame = requestAnimationFrame(pump);
    tickTimer = setTimeout(pump, 250);
  }
  else if (shown.length && !tickTimer) tickTimer = setTimeout(pump, 500);
}

/** an image becomes its texture's image (the next frame that draws it uploads it) */
function show(r) {
  const t = r.t;
  t.image = r.image; t.needsUpdate = true;
  if (r.bitmap) {
    r.at = performance.now();
    // (three.js calls onUpdate after the upload)
    const before = t.onUpdate;
    t.onUpdate = (...a) => {
      t.onUpdate = before;
      if (!r.uploaded) { r.uploaded = true; shownTexels -= r.n; lastUpload = performance.now(); over.push(r); schedule(); }
      if (before) before.apply(t, a);
    };
    shown.push(r); shownTexels += r.n;
  }
  if (r.queued) loading--;
  if (loadedHook) loadedHook(t);
}

/** the texture's image from now on: an <img> of the same file (decoded by the browser when a later upload needs it, as
 *  before); the bitmap is closed. A texture whose image was replaced meanwhile is left alone */
function handOver(r) {
  // (the <img> another texture of this file already has: one image of a file, as the <img>s of one URL share theirs)
  const file = r.url && files.get(r.url), have = imgOf(file);
  let making = have ? Promise.resolve(have) : file && file.making;
  if (!making) {
    making = imageOf(r.blob);
    if (file) {
      file.making = making;
      making.then(img => { file.img = new WeakRef(img); }, () => null).then(() => { file.making = null; });
    }
  }
  making.then(img => {
    const s = r.t.source;
    if (s.data === r.image) s.data = img;         // (not needsUpdate: the texels on the GPU are these)
    r.image.close();
  }, () => null).then(() => { r.blob = r.image = r.t = null; });
}

/** the worker's answer for r: its bitmap into `ready` - into the texture at once when none was uploaded lately; a file
 *  the bitmap decoder refuses as an <img> (as before: decoded at its first draw), one no decoder reads fails (r.fail) */
function decoded(r, m) {
  r.blob = r.blob || m.blob;
  r.bitmap = !!m.bitmap;
  if (m.bitmap) enqueue(r, m.bitmap, m.bitmap.width * m.bitmap.height);
  else if (m.blob) imageOf(r.blob).then(img => enqueue(r, img, img.naturalWidth * img.naturalHeight), r.fail);
  else r.fail();
}
/** r's image (n texels) into `ready` */
function enqueue(r, image, n) {
  r.image = image; r.n = n;
  // (in the order the textures were asked for - the world's first - not as the worker finished them: the small images
  // of the props would fill the textures that may wait undrawn, and the world's large ones would miss its first frame)
  let k = ready.length;
  while (k && ready[k - 1].id > r.id) k--;
  ready.splice(k, 0, r);
  if (performance.now() - lastUpload > QUIET_MS) pump(); else schedule();
}

function pump() {
  cancelAnimationFrame(tickFrame); clearTimeout(tickTimer); tickFrame = tickTimer = 0;
  const now = performance.now(), dt = lastTick ? now - lastTick : FRAME;
  lastTick = now;
  // out of the textures: the uploaded ones, then the oldest undrawn ones - after KEEP_MS (until then one may be drawn
  // soon: a prop coming into sight); when KEEP_TEXELS are waiting, those a frame has passed by since they got their
  // image at once (a frame was drawn, or - for a view that does not tell - something else was uploaded). Before a view's
  // first frame none is passed by: the next ones wait behind them. (A hidden page draws no frames: all go at once.)
  const seen = Math.max(lastFrame, lastUpload), hidden = document.hidden;
  const passed = r => hidden || now - r.at > KEEP_MS || (shownTexels >= KEEP_TEXELS && seen > r.at);
  // (an undrawn one is uploaded first where a view gave its renderer - this frame's share of them; its onUpdate marks it
  // uploaded - the rest wait for the next frame)
  const upload = !hidden && !!uploader;
  let early = TEXELS_PER_FRAME;
  while (shown.length && (shown[0].uploaded || passed(shown[0]))) {
    const r = shown[0];
    if (!r.uploaded && upload && r.t && r.t.image === r.image) {
      if (early <= 0) break;
      early -= r.n;
      try { uploader(r.t); } catch (err) { /* (a lost context: handed over undrawn, as without a view) */ }
    }
    shown.shift();
    if (!r.uploaded) { r.uploaded = true; shownTexels -= r.n; over.push(r); }
  }
  for (let k = 0; (hidden || k < HANDOVERS_PER_FRAME) && over.length; k++) handOver(over.shift());
  // into the textures: all that is there when no texture was uploaded lately (the map is loading - its first frame takes
  // them all, as before); else this frame's share (a big image alone, and the frames after it wait for its texels).
  // Without the worker's bitmaps (Firefox) every upload decodes its <img> on the main thread: always the frame's share -
  // all of a map's at once stopped the page for seconds
  const all = hidden || (now - lastUpload > QUIET_MS && decided && usable);
  let budget = all ? Infinity : TEXELS_PER_FRAME * Math.min(4, Math.max(1, dt / FRAME)) - debt, texels = 0;
  if (lastFrame > imgFrame) { imgFrame = lastFrame; imgPending = 0; }
  while (ready.length && budget > 0 && (hidden || !(ready[0].bitmap && shownTexels >= KEEP_TEXELS))) {
    if (!ready[0].bitmap && !hidden && !all && imgPending >= IMG_TEXELS_PER_FRAME) break;
    const r = ready.shift();
    if (!r.bitmap) imgPending += r.n;
    budget -= r.n;
    if (r.bitmap) texels += r.n;
    // (the orientation is part of a bitmap: a flipY changed since the request is decoded anew)
    if (r.bitmap && r.t.flipY !== r.flipY) { r.image.close(); r.flipY = r.t.flipY; ask({ blob: r.blob, flipY: r.flipY }, m => decoded(r, m)); }
    else show(r);
  }
  debt = ready.length && !all ? Math.max(0, -budget) : 0;
  if (texels && worker) worker.postMessage({ shown: texels });
  schedule();
}

/** a loader's URL as it requests it (its path, its manager's URL modifier), absolute: the worker has no base URL */
const resolved = (loader, url) => new URL(loader.manager.resolveURL((loader.path || '') + url), document.baseURI).href;
const credentials = loader => (loader.crossOrigin === 'use-credentials' ? 'include' : 'same-origin');

/** can this texture's image be a bitmap? (not with settings whose <img> upload was not compared: premultiplied alpha,
 *  a colour space of other primaries - nothing in this view) */
const plain = t => !t.premultiplyAlpha && (t.colorSpace === THREE.NoColorSpace || t.colorSpace === THREE.SRGBColorSpace || t.colorSpace === THREE.LinearSRGBColorSpace);

/** load a maps3d texture; a failed load is tried again (3 times, 0.4 / 1.2 / 2.4 s later: a server that drops
 *  connections under the load of a map's hundreds of images), then the texture gets a neutral grey 1 x 1 image
 *  instead of none - three draws a texture without an image black - and a console warning. The texture's flipY,
 *  premultiplyAlpha and colorSpace are read when its request starts: set them right after this call, as every caller
 *  does (a flipY changed until the image is in the texture is still honoured) */
export function loadTexture(url, loader = new THREE.TextureLoader()) {
  const t = new THREE.Texture(), id = ++made;
  const fail = () => {
    failedTextures.add(url);
    console.warn('texture not loaded - drawn neutral grey:', url);
    if (!grey) { grey = document.createElement('canvas'); grey.width = grey.height = 1; const g = grey.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 1, 1); }
    t.image = grey; t.needsUpdate = true;
    loading--;
    if (loadedHook) loadedHook(t);
  };
  const again = n => { if (n < 3) setTimeout(() => attempt(n + 1), [400, 1200, 2400][n]); else fail(); };
  // as before: the loader's <img>, decoded at its upload - into the textures through the queue (pump), a frame's share
  // at a time: all of a map's in its first frame decoded for seconds on the main thread (Firefox, which takes this path)
  const viaLoader = n => loader.load(dataUrl(url), loaded => {
    done();
    const img = loaded.image;
    loaded.dispose();
    enqueue({ t, id, url: null, flipY: t.flipY, queued: true, bitmap: false }, img, (img.naturalWidth || img.width || 1) * (img.naturalHeight || img.height || 1));
  }, undefined, () => { done(); again(n); });
  // the worker's bitmap
  const viaWorker = n => {
    const manager = loader.manager, full = resolved(loader, dataUrl(url)), r = { t, id, url: full, flipY: t.flipY, queued: true, fail: () => again(n) };
    const decode = blob => { r.blob = blob; ask({ blob, flipY: r.flipY, plain: document.hidden }, m => decoded(r, m)); };
    // the file is here or on its way (another texture asked for it): no request - its bytes decoded for this texture,
    // or, when they are gone, the <img> that was made of them (decoded at the first draw, as before)
    const file = files.get(full), blob = blobOf(file), img = blob ? null : imgOf(file);
    if (blob || img || (file && file.waiting)) {
      done();
      if (blob) decode(blob);
      else if (img) { r.bitmap = false; enqueue(r, img, img.naturalWidth * img.naturalHeight); }
      else file.waiting.push(b => (b ? decode(b) : again(n)));
      return;
    }
    if (files.size >= 4096) for (const [k, f] of files) if (!f.waiting && !f.making && !blobOf(f) && !imgOf(f)) files.delete(k);     // (the maps opened before)
    const mine = { waiting: [], blob: null, img: null, making: null };
    files.set(full, mine);
    // (the request is over: the textures that waited for the file go on with its bytes, or try for themselves)
    const settle = b => {
      const waiting = mine.waiting;
      mine.waiting = null;
      if (!b && files.get(full) === mine) files.delete(full);
      for (const fn of waiting) fn(b);
    };
    let requested = true;
    manager.itemStart(full);
    ask({ url: full, credentials: credentials(loader), flipY: r.flipY, plain: document.hidden }, m => {
      if (m.arrived) { requested = false; r.blob = m.blob; mine.blob = new WeakRef(m.blob); done(); manager.itemEnd(full); settle(m.blob); }
      else if (m.failed) { if (requested) { done(); manager.itemError(full); manager.itemEnd(full); settle(null); } again(n); }
      else decoded(r, m);
    });
  };
  const attempt = n => {
    if (!n) { loading++; requested++; }
    // (a load tried again goes first: it is one of the oldest, and the others have waited less. The request starts a
    // microtask later: the first ones are started inside loadTexture, before its caller has set the texture's flipY)
    queue[n ? 'unshift' : 'push'](() => queueMicrotask(() => (decided && usable && plain(t) ? viaWorker(n) : viaLoader(n))));
    next();
  };
  if (holding && !wanted) {
    heldLoads.set(t, () => attempt(0));
    if (held.length >= 4096) held = held.filter(ref => ref.deref());       // (the maps opened before, their textures gone)
    held.push(new WeakRef(t));
  }
  else attempt(0);
  return t;
}

/** a texture with its image, awaited (the sky, the reflection probes: one image each, wanted for the first frame - not
 *  queued, not spread over the frames); flipY: what the caller sets on it (the default is three's, true). A failed load
 *  is tried again as loadTexture's, then it rejects */
export async function loadTextureNow(url, { flipY = true } = {}) {
  const loader = new THREE.TextureLoader();
  for (let k = 0; ; k++) {
    try {
      if (!(decided && usable)) return await loader.loadAsync(dataUrl(url));
      const m = await new Promise((ok, no) => ask({ url: resolved(loader, dataUrl(url)), credentials: credentials(loader), flipY, now: true },
        a => { if (a.failed) no(new Error('not loaded: ' + url)); else if (!a.arrived) ok(a); }));
      const t = new THREE.Texture();
      t.flipY = flipY;
      // (n 0: not counted among the bitmaps kept for their first draw)
      if (m.bitmap) { show({ t, blob: m.blob, image: m.bitmap, n: 0, bitmap: true, flipY }); schedule(); }
      else { t.image = await imageOf(m.blob); t.needsUpdate = true; }
      return t;
    } catch (err) {
      if (k >= 3) throw err;
      await new Promise(res => setTimeout(res, [400, 1200, 2400][k]));
    }
  }
}

bitmapsUsable();
