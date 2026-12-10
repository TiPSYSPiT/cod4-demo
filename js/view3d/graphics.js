/* The 3D view's graphics settings (the Graphics popover of the rail - and the field of view, shown in the Camera popover: panel
 * 'camera'): the game's lighting, the sun shadows, the specular lighting, the effects, the POV weapon, the antialiasing, the
 * render scale and cg_fov. They take effect when
 * the 3D map is loaded, so a change rebuilds the 3D view (main.js: app.reload3d) - except a "live" one, which the
 * view applies at once. Remembered in localStorage; a URL parameter (?lighting=scene, ?shadows=off,
 * ?fx=all|ambient|demo|off, ?viewmodel=off, ?crosshair=off, ?antialias=off, ?scale=75|50, ?promod=off, ?fov=85) overrides it for that
 * page. The defaults: app/defaults.js. */
import { DEFAULTS, GRAPHICS_KEY as KEY } from '../app/defaults.js';
import { devParam } from '../app/urlParams.js';

/** key, URL parameter, values ([value, label, title]) */
export const GRAPHICS = [
  { key: 'lighting', label: 'Lighting', title: 'Game: the players, props and effects lit by the map\'s light grid, reflection probes and sun, as in the game. Simple: plain scene lights (faster).',
    values: [['game', 'Game'], ['scene', 'Simple']] },
  { key: 'shadows', label: 'Sun shadows', title: 'The sun\'s shadow map: world, props and players cast shadows (needs the game lighting; not drawn for a demo from a Promod server while Promod client settings is on)',
    values: [['on', 'On'], ['off', 'Off']] },
  // the game's r_specular (KisakCOD r_material_override.cpp Material_GetRemappedFeatures_RunTime): off, every material is
  // drawn with its technique without the specular map - no highlights of the sun and the lights, no reflection probes;
  // on, both (the reflection probes are part of it, as in the game: no option of their own)
  { key: 'specular', label: 'Specular Lighting', live: true, url: false, title: 'Specular highlights (r_specular)',
    values: [['on', 'On'], ['off', 'Off']] },
  { key: 'fx', label: 'Effects', title: 'The game\'s particle effects: the map\'s ambient effects (smoke, fire, dust) and the demo\'s own (explosions, smoke grenades, impacts, muzzle flashes)',
    values: [['all', 'All'], ['ambient', 'Map only'], ['demo', 'Demo only'], ['off', 'Off']] },
  { key: 'viewmodel', label: 'POV weapon', live: true, title: 'In the first-person camera: the weapon the player holds, in their character\'s hands - the game\'s view models and animations as the demo drives them (shots, reloads, switches, aiming down the sights with the zoom and the sniper scope, the knife), drawn over the world',
    values: [['on', 'On'], ['off', 'Off']] },
  { key: 'crosshair', label: 'Crosshair', live: true, title: 'In the first-person camera: the crosshair with the game\'s images - its gap the weapon\'s spread (stance, movement, jumps, shots), hidden aiming down the sights, sprinting and for the scoped rifles',
    values: [['on', 'On'], ['off', 'Off']] },
  // the game's r_drawDecals: the map's decal layers - the world surfaces that lie on another surface (GfxSurface flag 2: signs,
  // graffiti, posters, dirt, stains, cracks; world.json groups "decal"). Off: fewer draw calls and blended layers
  { key: 'decals', label: 'World decals', live: true, url: false, title: 'The map\'s decal layers (the game\'s r_drawDecals): signs, graffiti, posters, dirt, stains and cracks painted over the walls and floors. Off: the plain surfaces underneath, and a faster view (fewer draw calls and blended layers)',
    values: [['on', 'On'], ['off', 'Off']] },
  // the game's fx_marks: the marks effects leave (fx.js addMarks / drawMarks)
  { key: 'marks', label: 'Impact marks', live: true, url: false, title: 'The marks shots and explosions leave for the round (the game\'s fx_marks): bullet holes, blood and grenade craters',
    values: [['on', 'On'], ['off', 'Off']] },
  // the multisampling of the 3D picture: a property of the WebGL context, asked for when the context is made (view3d.js) -
  // a change makes the 3D view anew, with a new context
  { key: 'antialias', label: 'Antialiasing', title: 'Smooth edges: the 3D picture is drawn with several samples per pixel (multisampling). Off: hard edges - a faster view on a slow graphics card',
    values: [['on', 'On'], ['off', 'Off']] },
  // the 3D picture's resolution: per cent of the view's own pixels in each direction (view3d.js resize); the browser
  // stretches the picture to the view. The HUD, the labels and the 2D map are not part of it
  { key: 'scale', label: 'Render scale', live: true, title: 'The resolution of the 3D picture, in per cent of the view\'s size in each direction; the picture is stretched to the view. Lower: softer, and faster on a slow graphics card (75 %: 56 % of the pixels, 50 %: a quarter). The HUD, the labels and the panels stay sharp',
    values: [['100', '100 %'], ['75', '75 %'], ['50', '50 %']] },
  // what Promod sets on its clients (promod/client.gsc use_config: setClientDvars, enforced by its HUD): r_lodBiasRigid and
  // r_lodBiasSkinned -1000 - every model keeps each LOD 1000 units longer and is culled 1000 units later - and sm_enable 0:
  // no shadow maps -, and the other picture settings of that list: r_specularColorScale 0 (no highlights of the sun and the
  // lamps), r_fog 0, fx_drawClouds 0 (no particle clouds: snow, rain, dust in the air, glass and blood spray), r_dlightLimit
  // 0 (no light from explosions and other effects) (view3d.js load). Only for a demo recorded on a Promod server; off:
  // the stock game's values. On by default: what the players of such a demo had on their screens
  { key: 'promod', label: 'Promod client settings', title: 'For a demo from a Promod server: the picture with the settings Promod forces on its players - models keep their detail 1,000 units longer and disappear 1,000 units later (r_lodBiasRigid / r_lodBiasSkinned -1000), no shadow maps (sm_enable 0: the baked light only, whatever Sun shadows says), no light from explosions and other effects (r_dlightLimit 0), no particle clouds - snow, rain, dust in the air, glass and blood spray (fx_drawClouds 0), no fog (r_fog 0), and with Specular Lighting on no highlights of the sun and the lamps (r_specularColorScale 0). Off: the stock game\'s settings. No effect on other demos',
    values: [['on', 'On'], ['off', 'Off']] },
  // the first-person camera's cg_fov (pov.js), both with Promod's cg_fovScale 1.125: the horizontal fov of a 4:3 screen
  // 90 / 95.6 degrees (106.3 / 111.6 at 16:9). Live: the camera takes it with its next frame; a video export keeps the one it
  // started with (view3d.js applyGraphics)
  { key: 'fov', label: 'Field of view', live: true, panel: 'camera',
    title: "The first-person camera's field of view, as the player's game settings: cg_fov 80 or 85, both with Promod's cg_fovScale 1.125 (90° or 95.6° across a 4:3 screen, 106.3° or 111.6° at 16:9 - a wider screen sees more at the sides). A demo does not record it. 85 needs a CoD4X client (the stock game stops at 80). Aiming down the sights the weapon's zoom is the same with both",
    values: [['80', '80', 'cg_fov 80 x cg_fovScale 1.125 = 90°'], ['85', '85', 'cg_fov 85 x cg_fovScale 1.125 = 95.6°']] }
];
const known = (key, v) => GRAPHICS.find(g => g.key === key).values.some(x => x[0] === v);

function stored() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (err) { return {}; }
}

/** the setting given by the page's URL, or null */
export function urlGraphics(key) {
  if (GRAPHICS.find(g => g.key === key).url === false) return null;    // (an option without a URL parameter)
  const v = devParam(key);
  return v != null && known(key, v) ? v : null;       // (?fx=on is not a value: ignored)
}

/** the effective settings: URL parameter, else the stored choice, else the default */
export function graphics() {
  const s = stored(), out = {};
  for (const g of GRAPHICS) {
    const v = urlGraphics(g.key) || s[g.key];
    out[g.key] = known(g.key, v) ? v : DEFAULTS.graphics[g.key];
  }
  return out;
}

/** remember a choice (a URL parameter still wins on pages that set it) */
export function setGraphics(key, value) {
  const s = stored();
  s[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (err) { /* not stored */ }
}
