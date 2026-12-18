/* THE defaults of the viewer's options, and the keys they are remembered under. Nothing else names a default: graphics.js and
 * view3d.js read them here, and "Reset to defaults" (the Display and Graphics popovers) goes back to them. A saved choice wins
 * over a default; only a choice is saved (see settings.js), so a default changed here reaches everyone who never chose. */
export const DEFAULTS = {
  // the camera at the start: 'fp' = POV, first person of the demo's POV (the recording player, or the player they followed
  // then); fallback: when the demo has no POV to look through (no player state in it) - the free camera over the players'
  // area, without a message
  camera: { mode: 'fp', fallback: 'free' },
  display: {
    players: 'models',       // 'models' / 'simple'
    props: 'high',           // 'high' / 'low' / 'boxes' / 'off'
    xray: 'off',             // 'off' / 'players' / 'names'
    xrayLook: 'glow',        // 'glow' / 'silhouette' (xray.js XRAY_LOOKS)
    xrayFade: false,         // the X-Ray fades near the middle of the view
    viewLines: false,
    rings: false,
    enemyNames: false,
    killfeed: true,
    hud: true,
    playerHp: false,         // Player HP: the real health of the player whose player state the demo holds (hpOverlay.js)
    playerHpStyle: 'both',   // 'both' / 'bar' / 'number' (hpOverlay.js HP_STYLES)
    items: true,
    casings: true,
    tracers: false,
    sound: true,
    volume: 0.3
  },
  // the viewer's own (both views: the Layers popover's "Viewer" group)
  viewer: {
    fps: false               // the FPS counter over the view (fps.js)
  },
  graphics: {
    lighting: 'game',        // 'game' / 'scene'
    shadows: 'on',           // 'on' / 'off'
    specular: 'off',         // 'on' / 'off' (Specular Lighting: the game's r_specular)
    fx: 'demo',              // 'all' / 'ambient' / 'demo' / 'off'
    viewmodel: 'on',         // 'on' / 'off'
    crosshair: 'on',         // 'on' / 'off'
    decals: 'off',           // 'on' / 'off' (World decals: the game's r_drawDecals)
    marks: 'on',             // 'on' / 'off' (Impact marks: the game's fx_marks)
    antialias: 'on',         // 'on' / 'off' (Antialiasing: 4x multisampling of the 3D picture)
    scale: '100',            // '100' / '75' / '50' (Render scale: per cent of the view's pixels in each direction)
    promod: 'on',            // 'on' / 'off' (Promod client settings: its LOD bias and no shadow maps, for a Promod demo)
    fov: '80'                // '80' / '85' (Field of view: the first-person camera's cg_fov, x cg_fovScale 1.125 - the Camera popover)
  }
};

// localStorage: the switches 'on' / 'off', the others their value; the graphics one JSON object of the choices
export const DISPLAY_KEYS = {
  players: 'cod4demo.players', props: 'cod4demo.props', xray: 'cod4demo.xray', xrayLook: 'cod4demo.xrayLook', xrayFade: 'cod4demo.xrayFade',
  viewLines: 'cod4demo.viewLines', rings: 'cod4demo.rings', enemyNames: 'cod4demo.enemyNames',
  killfeed: 'cod4demo.killfeed', hud: 'cod4demo.hud', playerHp: 'cod4demo.playerHp', playerHpStyle: 'cod4demo.playerHpStyle', items: 'cod4demo.items', casings: 'cod4demo.casings',
  tracers: 'cod4demo.tracers', sound: 'cod4demo.sound', volume: 'cod4demo.sound.volume'
};
export const VIEWER_KEYS = { fps: 'cod4demo.fps' };      // 'on' / 'off'
export const GRAPHICS_KEY = 'cod4demo.graphics';
export const CAMERA_KEY = 'cod4demo.camera2';     // the camera mode, stored only by the viewer's own choice
// the camera modes, in the order the Cam button and C cycle them (both views: 3D cameras.js, 2D view2d.js centre)
export const CAMERA_MODES = [['fp', 'POV'], ['follow', 'Follow'], ['free', 'Free']];

/** a display switch: the saved choice, else the default */
export function displaySwitch(key) {
  let v = null;
  try { v = localStorage.getItem(DISPLAY_KEYS[key]); } catch (err) { /* default */ }
  return v === 'on' ? true : v === 'off' ? false : DEFAULTS.display[key];
}

/** a viewer switch (VIEWER_KEYS): the saved choice, else the default */
export function viewerSwitch(key) {
  let v = null;
  try { v = localStorage.getItem(VIEWER_KEYS[key]); } catch (err) { /* default */ }
  return v === 'on' ? true : v === 'off' ? false : DEFAULTS.viewer[key];
}

/** forget every saved Display, Graphics and viewer choice and the camera mode */
export function clearOptions() {
  try {
    for (const k of Object.values(DISPLAY_KEYS)) localStorage.removeItem(k);
    for (const k of Object.values(VIEWER_KEYS)) localStorage.removeItem(k);
    localStorage.removeItem(GRAPHICS_KEY);
    localStorage.removeItem(CAMERA_KEY);
  } catch (err) { /* not stored */ }
}
