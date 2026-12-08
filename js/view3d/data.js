/* Fetching the exported data (maps3d/): every JSON and binary file of the 3D view goes through here.
 *  - Cache-busting: maps3d/manifest.json (tools/check_deploy.py manifest) has size and hash of every
 *    file; the URL gets ?v=<hash>, so a JSON header and its binary are always the same version (a
 *    browser or CDN cache never mixes an old one with a new one). Without a manifest: plain URLs.
 *  - Checks: HTTP status, an HTML page (a 404 page served as data) or a Git LFS pointer instead of the
 *    data, the received length against the manifest's / the header's, the views into a buffer
 *    (offset, length, alignment). A failure throws a DataError with a precise message and logs URL,
 *    status, type, size and SHA-256 to the console.
 *  - Binaries are read as a stream into chunks: Content-Length is the size on the wire, and GitHub
 *    Pages gzips (Content-Encoding) - a buffer sized from it cut world.bin short ("Invalid typed array
 *    length"). The progress uses the expected size from the manifest or the caller.
 *  - The maps' binaries are stored gzipped (world.bin.gz ...) and unpacked here (fetchBinary): the JSON headers and the
 *    callers keep the plain names. */

import { fetchRetry } from '../app/retry.js';

const BASE = 'maps3d/';
let manifest = null, manifestLoading = null;

class DataError extends Error {}

/** maps3d/manifest.json, once (revalidated: no-cache) -> manifest or null */
export function loadDataManifest() {
  if (!manifestLoading) {
    manifestLoading = fetchRetry(BASE + 'manifest.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : null)).then(m => (manifest = m && m.files ? m : null))
      .catch(() => null);
  }
  return manifestLoading;
}

/** the manifest's entry [size, hash] of a maps3d URL (or null) */
function entryOf(url) {
  if (!manifest || !url.startsWith(BASE)) return null;
  return manifest.files[url.slice(BASE.length).split('?')[0]] || null;
}

/** a maps3d URL with its version (?v=hash), for fetches and texture loaders */
export function dataUrl(url) {
  const e = entryOf(url);
  return e ? url + (url.includes('?') ? '&' : '?') + 'v=' + e[1] : url;
}

/** does the manifest list this maps3d file? For a file that only newer exports have: it is asked for when it is listed,
 *  so a map exported before it existed gives no failed request (false also without a manifest: not known, not asked) */
export async function dataListed(url) {
  await loadDataManifest();
  return !!entryOf(url);
}

const name = url => url.split('?')[0];
const isText = url => /\.(json|md|txt)$/i.test(name(url));

/** what came instead of the data: 'an HTML page' / 'a Git LFS pointer' / null */
function sniff(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 64)).trimStart();
  if (head.startsWith('version https://git-lfs')) return 'a Git LFS pointer';
  if (/^<(!doctype|html|head|body)/i.test(head)) return 'an HTML page';
  return null;
}

async function sha256(bytes) {
  try {
    const h = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (err) { return 'n/a'; }
}

/** log a failed file (URL, status, type, size, hash) and throw the message */
async function fail(url, r, bytes, message) {
  console.error('data file failed:', message, { url, status: r && r.status, type: r && r.headers.get('content-type'),
    encoding: r && r.headers.get('content-encoding'), size: bytes ? bytes.byteLength : null, sha256: bytes ? await sha256(bytes) : null });
  throw new DataError(message);
}

/** fetch a maps3d file (versioned URL, status checked) -> Response. A network error (no response: a connection
 *  the server dropped while the map's files load at once) is tried again 3 times, 0.3 / 0.9 / 2 s later; an HTTP
 *  error is not (a missing file stays missing) */
export async function fetchData(url, opts) {
  await loadDataManifest();
  let r;
  try { r = await fetchRetry(dataUrl(url), opts, { delays: [300, 900, 2000], quiet: true }); }
  catch (err) { return fail(url, null, null, name(url) + ': ' + err.message); }
  if (!r.ok) return fail(url, r, null, name(url) + ': HTTP ' + r.status + (r.status === 404 ? ' (not found - not deployed?)' : ''));
  return r;
}

/** fetch a maps3d file by its versioned URL -> Response, unchecked (also a non-ok one: the caller decides, and reports
 *  what is missing itself - the character models, the animations, the sounds): a network error is tried again twice,
 *  0.3 / 0.6 s later (a dropped connection under many parallel loads); retryHttp: so is a failed HTTP status other than
 *  404 (a local server under load; a missing file is not asked for again) */
export async function fetchVersioned(url, retryHttp = false) {
  await loadDataManifest();
  return fetchRetry(dataUrl(url), undefined, { delays: [300, 600], http: retryHttp, quiet: true });
}

/** a JSON file of maps3d/_characters that several parts of the view read (the character library and the hit boxes ask for
 *  the same index and model files - each had its own request, the index one per model while the first was on its way): one
 *  request per file and page, the same parsed object for every reader, which must not change it. Unchecked and quiet as
 *  fetchVersioned (the readers report what is missing); a failed one rejects and is asked for again by the next reader */
const sharedFiles = new Map();
export function sharedJSON(url) {
  let p = sharedFiles.get(url);
  if (!p) {
    p = fetchVersioned(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + name(url)); return r.json(); });
    sharedFiles.set(url, p);
    p.catch(() => { if (sharedFiles.get(url) === p) sharedFiles.delete(url); });
  }
  return p;
}

/** a JSON file -> object (an HTML page or an LFS pointer named as such) */
export async function fetchJSON(url, opts) {
  const r = await fetchData(url, opts);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const what = sniff(bytes);
  if (what) return fail(url, r, bytes, name(url) + ': received ' + what + ' (' + bytes.byteLength + ' bytes) instead of JSON');
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch (err) { return fail(url, r, bytes, name(url) + ': not valid JSON (' + bytes.byteLength + ' bytes: ' + err.message + ')'); }
}

/** fetchJSON once per URL and page (checked and reported as fetchJSON; read by several modules: the HUD's hud.json by its
 *  pictures and its text) - the same object for every reader, which must not change it; a failed one is asked for again */
const onceFiles = new Map();
export function fetchJSONOnce(url) {
  let p = onceFiles.get(url);
  if (!p) {
    p = fetchJSON(url);
    onceFiles.set(url, p);
    p.catch(() => { if (onceFiles.get(url) === p) onceFiles.delete(url); });
  }
  return p;
}

/* The maps' binaries are stored gzipped (<file>.gz, tools/export/datafile.py: a third of the space on the site; GitHub
 * Pages compressed them on the way anyway, so the download is the same). Their JSON headers name the plain file; the
 * manifest lists the .gz. */
const PACKED = '.gz';
/** the URL a binary is fetched from: its .gz when the manifest lists that and not the plain file; without a manifest the
 *  .gz as well (what the export writes; fetchBinary falls back to the plain file) */
function storedUrl(url) {
  if (!url.startsWith(BASE)) return url;
  if (!manifest) return url + PACKED;
  const key = url.slice(BASE.length).split('?')[0];
  return !manifest.files[key] && manifest.files[key + PACKED] ? url + PACKED : url;
}
/** gzip data -> the unpacked bytes (the browser's own inflate, off the main thread) */
async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack gzip data (no DecompressionStream)');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** a binary file -> ArrayBuffer. Its length as stored is checked against the manifest's size, the data's length (after
 *  unpacking a .gz) against `expected` (the caller's, from a header); onProgress(0..1) while it streams */
export async function fetchBinary(url, { expected = 0, onProgress = null } = {}) {
  await loadDataManifest();
  let src = storedUrl(url), r;
  try { r = await fetchData(src); }
  catch (err) {
    // (no manifest and no .gz: the plain file of an older export)
    if (manifest || src === url || !/HTTP 404/.test(err.message)) throw err;
    src = url;
    r = await fetchData(src);
  }
  const packed = src !== url;
  const e = entryOf(src);
  const want = e && !isText(src) ? e[0] : packed ? 0 : expected;
  let bytes;
  if (r.body && onProgress) {
    const reader = r.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      if (want) onProgress(Math.min(1, got / want));
    }
    bytes = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { bytes.set(p, o); o += p.length; }
  } else bytes = new Uint8Array(await r.arrayBuffer());
  const what = sniff(bytes);
  if (what && (!want || bytes.byteLength !== want)) return fail(src, r, bytes, name(src) + ': received ' + what + ' (' + bytes.byteLength + ' bytes) instead of the data');
  const wrong = (n, size) => name(src) + ': expected ' + size.toLocaleString('en') + ' bytes, received ' + n.toLocaleString('en') +
    (n < size ? ' (cut short or an old version)' : ' (another version)');
  // (the gzip header 1f 8b: a server that unpacked the .gz on the way - Content-Encoding - sends the data itself, which
  // is checked against `expected` alone)
  const gz = packed && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (want && bytes.byteLength !== want && (gz || !packed)) return fail(src, r, bytes, wrong(bytes.byteLength, want));
  if (gz) {
    const stored = bytes;
    try { bytes = await gunzip(stored); }
    catch (err) { return fail(src, r, stored, name(src) + ': does not unpack (' + err.message + ')'); }
  }
  if (expected && bytes.byteLength !== expected) return fail(src, r, bytes, wrong(bytes.byteLength, expected) + (packed ? ' after unpacking' : ''));
  return bytes.buffer;
}

/** a typed array view into a fetched buffer, checked: offset aligned, inside the buffer */
export function checkedView(T, buf, offset, count, what) {
  const end = offset + count * T.BYTES_PER_ELEMENT;
  if (offset % T.BYTES_PER_ELEMENT || end > buf.byteLength || offset < 0 || count < 0) {
    throw new DataError(what + ': ' + T.name + ' view of ' + count + ' elements at byte ' + offset +
      (offset % T.BYTES_PER_ELEMENT ? ' is not aligned' : ' needs ' + end.toLocaleString('en') + ' bytes, the file has ' + buf.byteLength.toLocaleString('en')));
  }
  return new T(buf, offset, count);
}
