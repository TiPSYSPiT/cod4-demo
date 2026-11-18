/* Loading with retries: the browser cancels a request now and then (net::ERR_ABORTED, seen in batches while the 3D view loads
 * its hundreds of files), and a local server can drop one under load. A file loaded once - a data list, a HUD or kill feed image -
 * is tried again (0.4 / 1.2 / 2.4 s later) instead of leaving a part of the view without it for the session; an HTTP error is
 * final (a missing file stays missing). A file given up is named in the console.
 * The one retry loop of the viewer's fetches: the 3D view's data files (js/view3d/data.js fetchData, fetchVersioned) use it
 * with their own waits and rules. */
const DELAYS = [400, 1200, 2400];
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** fetch(url, opts) -> Response (also a non-ok one: the caller decides); a network error is tried again, then thrown.
 *  rule, for the callers with other rules: delays - the waits before the tries that follow the first (ms; their number is
 *  the number of retries); http - a failed HTTP status other than 404 is tried again as well (the last try's response is
 *  returned as it is); quiet - no console line for a file given up (the caller reports it). An aborted request
 *  (opts.signal) is not tried again. */
export async function fetchRetry(url, opts, { delays = DELAYS, http = false, quiet = false } = {}) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url, opts);
      if (!http || r.ok || r.status === 404 || k >= delays.length) return r;
    } catch (err) {
      if (k >= delays.length || (opts && opts.signal && opts.signal.aborted)) {
        if (!quiet) console.warn('not loaded:', url, '-', err.message);
        throw err;
      }
    }
    await sleep(delays[k]);
  }
}

/** an image -> Promise<HTMLImageElement>; a failed load is tried again with a new element, then rejected */
export function loadImage(src) {
  return new Promise((ok, no) => {
    const attempt = k => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => {
        if (k < DELAYS.length) setTimeout(() => attempt(k + 1), DELAYS[k]);
        else { console.warn('image not loaded:', src); no(new Error('image not loaded: ' + src)); }
      };
      img.src = src;
    };
    attempt(0);
  });
}
