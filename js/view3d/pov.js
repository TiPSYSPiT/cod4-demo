/* THE numbers of the first-person view: the client's dvars and the field of view as the engine works it out.
 *
 * CG_GetViewFov (cgame_mp/cg_view_mp.cpp): cg_fov, or the weapon's adsZoomFov over the end of the sights' transition, then
 * x cg_fovScale - the scale counts for the sights too - and at least cg_fovMin. CG_UpdateFov: that is the horizontal fov of
 * a 4:3 screen: tanHalfFovY = tan(fov / 2) x 0.75, tanHalfFovX = tanHalfFovY x the screen's aspect. So the height stays and a wider
 * screen sees more at the sides, which is what three's vertical camera.fov with the canvas' aspect does. The view model has no
 * fov of its own (one refdef), only its own near plane (viewmodel.js).
 *
 * cg_fov is the viewer's choice (the Camera popover's Field of view, graphics.js "fov"; default app/defaults.js): a demo never
 * records it (an archived client dvar the server is not told). 80 is the top of the stock game's range (65 .. 80) and of
 * Promod's menu; 85 needs CoD4X, which raises the top to 90 (sys_patch.c cgfov90). Aiming down the sights the weapon's
 * adsZoomFov replaces cg_fov, so the full zoom is the same with both - they differ over the zoom's transition. */

export const CG_FOV_PRESETS = Object.freeze([80, 85]);   // the choices of cg_fov (the Camera popover)
const CG_FOV_SCALE = 1.125;      // Promod's option (promod/client.gsc setFOVScale), with both presets
let cgFov = CG_FOV_PRESETS[0];   // the chosen one (view3d.js applyGraphics 'fov' sets it from graphics.js)
const CG_FOV_MIN = 10;           // the default of cg_fovMin
// cg_gun_x: 0.2 x the player's PROMOD_GUN_X (promod/client.gsc), 0 unless changed (0.2 .. 1.0 are the other values of the menu);
// y and z: Promod leaves them at the game's 0. Units along the view axes: x forward, y left, z up (cg_weapons.cpp CG_AddViewWeapon)
export const CG_GUN_X = 0;
export const CG_GUN_Y = 0;
export const CG_GUN_Z = 0;
export const R_ZNEAR = 4;               // the world's near plane
export const R_ZNEAR_DEPTHHACK = 0.1;   // the view model's

const D2R = Math.PI / 180;
/** CG_UpdateFov: the vertical fov (deg) of an engine fov (the horizontal one at 4:3) */
export const verticalFov = fov => 2 * Math.atan(Math.tan(fov * D2R / 2) * 0.75) / D2R;

/** cg_fov: one of CG_FOV_PRESETS (another value is ignored, as the game rejects one out of the dvar's range) -> the one in use */
export function setCgFov(v) {
  if (CG_FOV_PRESETS.includes(v)) cgFov = v;
  return cgFov;
}
export const getCgFov = () => cgFov;

/** CG_GetViewFov. ads: null, or {zoomFov: adsZoomFov, frac: fWeaponPosFrac, zoomFrac: adsZoomInFrac aiming in, else adsZoomOutFrac} */
export function viewFov(ads) {
  let fov = cgFov;
  if (ads && ads.frac === 1) fov = ads.zoomFov;
  else if (ads && ads.frac !== 0) {
    const z = (ads.frac - (1 - ads.zoomFrac)) / ads.zoomFrac;
    if (z > 0) fov -= (fov - ads.zoomFov) * z;
  }
  return Math.max(CG_FOV_MIN, fov * CG_FOV_SCALE);
}

/** the first-person camera's vertical fov (deg) without the sights: 73.74 with cg_fov 80, 79.22 with 85 */
export const fpFov = () => verticalFov(viewFov(null));
