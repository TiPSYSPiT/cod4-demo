/* The page's address takes two parameters (README "Opening a demo from a link"):
 *
 *   ?d=<the demo's address: an absolute http:// or https:// URL of a .dm_1 file, URL-encoded or not>
 *   &t=<the start time: seconds from the demo's start, a number >= 0>
 *
 * Every other parameter - the old demo=, demoUrl=, name=, autoplay=, view=, focus=, a "#demoUrl=" - is ignored, with a hint
 * that names the valid ones. On a local development host (localhost, 127.0.0.1, [::1], *.localhost) the developer and test
 * switches (DEV_PARAMS: view=2d|3d for the tests' start, debug views, the graphics overrides, the free camera's place, ...) work
 * as well; on the published
 * site they are ignored like any other parameter. The values are only ever shown as text, never read as HTML. */

export const VALID_HINT = 'Valid parameters: ?d=<demo URL>&t=<seconds>';

// the developer and test switches (only on a local development host)
export const DEV_PARAMS = new Set([
  'view', 'debug', 'audit', 'matinfo', 'cam', 'sound', 'shots', 'maps', 'panelblur',
  // graphics.js urlGraphics
  'lighting', 'shadows', 'fx', 'viewmodel', 'crosshair', 'antialias', 'scale', 'promod', 'fov',
  // the model turntable (?debug=models, turntable.js)
  'body', 'head', 'pose', 'zoom', 'list', 'filter', 'lod', 'time', 'angle', 'page'
]);

/** a local development host: the developer switches work there */
export function devHost(host = typeof location !== 'undefined' ? location.hostname : '') {
  const h = String(host || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
}

/** a developer switch's value (null: not given, or not a development host) */
export function devParam(name) {
  if (typeof location === 'undefined' || !devHost() || !DEV_PARAMS.has(name)) return null;
  return new URLSearchParams(location.search).get(name);
}

/** the address's parameters, checked -> { d: the raw demo address or null, t: seconds (a number >= 0) or null,
 *  hints: [text] - non-blocking notes (unknown parameters, a t that is not a number, negative or without d) } */
export function readLink(loc = location) {
  const q = new URLSearchParams(loc.search), hints = [];
  const dev = devHost(loc.hostname);
  const unknown = [...new Set([...q.keys()].filter(k => k !== 'd' && k !== 't' && !(dev && DEV_PARAMS.has(k))))];
  // (an address after # - the old "#demoUrl=" form - is not read either)
  const hash = loc.hash.replace(/^#/, '');
  const hashKeys = hash.includes('=') ? [...new Set([...new URLSearchParams(hash).keys()])].map(k => '#' + k) : [];
  const ignored = unknown.concat(hashKeys);
  if (ignored.length) hints.push('Ignored: ' + ignored.map(k => k.slice(0, 40)).join(', ') + '. ' + VALID_HINT);
  const d = q.has('d') ? q.get('d') : null;
  let t = null;
  if (q.has('t')) {
    const raw = q.get('t'), shown = raw.slice(0, 40), n = raw.trim() === '' ? NaN : Number(raw);
    if (d == null || d.trim() === '') hints.push('t=' + shown + ' needs a demo: ?d=<demo URL>&t=<seconds>.');
    else if (!Number.isFinite(n)) hints.push('t=' + shown + ' is not a number of seconds - the demo starts at the beginning.');
    else if (n < 0) hints.push('t=' + shown + ' is negative - the demo starts at the beginning.');
    else t = n;
  }
  return { d, t, hints };
}
