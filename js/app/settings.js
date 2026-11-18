/* The remembered settings' migration (called first in main.js, before anything reads a setting). Two parts, in this
 * order:
 *
 * 1. The keys' prefix. The settings were stored as `cod4demo3d.<name>` (the project's first name); they are
 *    `cod4demo.<name>` now, like the two keys of the 2D map (`cod4demo.heatmap`, `cod4demo.mapRotation.<map>`). Every key
 *    with the old prefix moves to its new name - unless the new key exists already (then the new value stays: it is the
 *    later choice) - and the old key is removed. The settings' version moves with them, so part 2 does not run its steps
 *    a second time (step 2 would drop the remembered camera). A storage without an old key is not written to.
 * 2. The version: each step drops exactly the keys whose meaning or default changed - every other remembered setting
 *    stays. A step's entry is a key (dropped), or [key, field]: one field of a key holding a JSON object (the graphics
 *    choices) dropped, the others kept.
 *    Version 1 (2026-11): the start state is 3D in first person (the view and the camera are remembered under
 *    new keys, written only by the viewer's own choice - the old ones were written at every start too, so they could
 *    not tell a choice from the old default) and the Kill icons option is gone.
 *    Version 2 (2026-11): the camera's default (POV: first person of the demo's own view) is now set in defaults.js and
 *    applies to everyone once - a camera chosen before starts in POV again; a choice made after is remembered as before.
 *    The graphics option Specular Lighting (r_specular) starts at its default, off; the Reflections option is part of it
 *    now (its stored choice dropped).
 *
 * The settings live in localStorage only. Earlier versions also wrote their version into sessionStorage, where no
 * setting ever was: that one key is removed. A storage that is blocked or throws (private mode, a full quota) leaves
 * the page as it is: the settings are then the defaults, and a key that could not be moved stays for the next start. */
const SETTINGS_VERSION = 2;
const PREFIX = 'cod4demo.', OLD_PREFIX = 'cod4demo3d.';
const VERSION_KEY = PREFIX + 'settingsVersion', OLD_VERSION_KEY = OLD_PREFIX + 'settingsVersion';
const STEPS = {
  1: [PREFIX + 'view', PREFIX + 'camera', PREFIX + 'killIcons'],
  2: [PREFIX + 'camera2', [PREFIX + 'graphics', 'specular'], [PREFIX + 'graphics', 'reflections']]
};

/** the storage, or null when the browser blocks it */
function storage(name) {
  try { return window[name] || null; } catch (err) { return null; }
}

/** part 1: every `cod4demo3d.<name>` becomes `cod4demo.<name>`; an existing new key keeps its value */
function renameKeys(S) {
  const old = [];
  for (let i = 0; i < S.length; i++) { const k = S.key(i); if (k && k.startsWith(OLD_PREFIX)) old.push(k); }
  for (const k of old) {
    try {
      const to = PREFIX + k.slice(OLD_PREFIX.length);
      if (S.getItem(to) == null) S.setItem(to, S.getItem(k));
      S.removeItem(k);
    } catch (err) { /* not moved (the storage is full or read-only): the old key stays for the next start */ }
  }
}

/** drop one field of a key that holds a JSON object */
function dropField(S, key, field) {
  const raw = S.getItem(key);
  if (raw == null) return;
  let o;
  try { o = JSON.parse(raw); } catch (err) { return; }
  if (!o || typeof o !== 'object' || !(field in o)) return;
  delete o[field];
  S.setItem(key, JSON.stringify(o));
}

export function migrateSettings() {
  const S = storage('localStorage');
  if (S) {
    try {
      renameKeys(S);
      // (the old version key counts while it could not be moved: the steps it stands for have run)
      const from = Number(S.getItem(VERSION_KEY)) || Number(S.getItem(OLD_VERSION_KEY)) || 0;
      if (from < SETTINGS_VERSION) {
        for (let v = from + 1; v <= SETTINGS_VERSION; v++) {
          for (const k of STEPS[v] || []) { if (Array.isArray(k)) dropField(S, k[0], k[1]); else S.removeItem(k); }
        }
        S.setItem(VERSION_KEY, String(SETTINGS_VERSION));
      }
    } catch (err) { /* not stored */ }
  }
  const T = storage('sessionStorage');
  if (T) { try { T.removeItem(OLD_VERSION_KEY); } catch (err) { /* stays until the tab closes */ } }
}
