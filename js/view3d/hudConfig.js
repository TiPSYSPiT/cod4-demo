/* The HUD's console variables (dvars) by their game names - the compass and the waypoints (hud.js) read them only from here.
 *
 * USER: the player's own settings (config_mp.cfg "seta ..."), applied as the engine applies them:
 *   waypointIconWidth / Height   DrawOffscreenViewableWaypoint (cg_hudelem.cpp 1376): virtual 640 x 480 units times
 *                                scaleVirtualToReal (x: min(height * 4 / 3, width) / 640, y: height / 480), then the
 *                                off-screen scale and GetScaleForDistance
 *   compassSize                  CG_CompassCalcDimensions (cg_compass.cpp 704): the width and height of every compass item
 *                                (its x / y stay), and the size of the icons on it
 *   compassPlayer* / Friendly* / Objective*  the icons' sizes in virtual units, times compassSize (cg_compass.cpp 1392,
 *                                1984, 1900)
 * ENGINE: the client's defaults for the dvars the drawing uses as well (cg_compass.cpp CG_CompassRegisterDvars,
 * cg_hudelem.cpp, KisakCOD). compassMaxRange: the stock map scripts set it ("setdvar compassmaxrange 1800" ...), but on the
 * server only - it is no system info dvar and the demos' system info does not carry it - so the client keeps its default. */
export const DVARS = Object.freeze({
  // --- USER (config_mp.cfg)
  waypointIconWidth: 10,
  waypointIconHeight: 10,
  compassSize: 1,
  compassPlayerWidth: 12,
  compassPlayerHeight: 12,
  compassFriendlyWidth: 10,
  compassFriendlyHeight: 10,
  compassObjectiveWidth: 14,
  compassObjectiveHeight: 14,

  // --- ENGINE defaults (cg_compass.cpp)
  compassMaxRange: 2500,                 // world units across the compass map's height (CG_WorldPosToCompass: pixPerInch = h / range)
  compassRotation: 1,                    // the map turns with the view
  compassClampIcons: 1,                  // friendlies / enemy pings held at the map's edge
  compassSoundPingFadeTime: 2,           // s: a firing ping fades over it
  compassObjectiveMaxRange: 2048,
  compassObjectiveMinAlpha: 1,           // (objectives stay at alpha 1 at any distance)
  compassObjectiveDrawLines: 1,          // lines to an OBJST_CURRENT objective (the MP scripts set "active" ones only)
  compassTickertapeStretch: 0.5,         // the share of the tape (of 360 degrees) the tickertape shows

  // --- ENGINE defaults (cg_hudelem.cpp)
  waypointOffscreenPointerWidth: 25,
  waypointOffscreenPointerHeight: 12,
  waypointOffscreenPointerDistance: 30,
  waypointOffscreenDistanceThresholdAlpha: 30,
  waypointOffscreenPadLeft: 103,
  waypointOffscreenPadRight: 0,
  waypointOffscreenPadTop: 0,
  waypointOffscreenPadBottom: 30,
  waypointOffscreenRoundedCorners: 1,
  waypointOffscreenCornerRadius: 105,
  waypointOffscreenScaleLength: 500,
  waypointOffscreenScaleSmallest: 1,
  waypointDistScaleRangeMin: 1000,
  waypointDistScaleRangeMax: 3000,
  waypointDistScaleSmallest: 0.8,
  waypointTweakY: -17,
  waypointPlayerOffsetProne: 30,
  waypointPlayerOffsetCrouch: 56,
  waypointPlayerOffsetStand: 74,
});

/** the viewer's stand-in for what it cannot know: a firing ping stays at full alpha for the length of the fire sound
 *  (CG_CompassAddWeaponPingInfo: SND_GetKnownLength), then fades over compassSoundPingFadeTime - the sound's length is not in the
 *  export, so the fade starts at the shot */
export const PING_HOLD_MS = 0;

/* THE HUD's menu items: their rects in the 640 x 480 virtual screen with the alignments of ScrPlace (scrPlace.js: 0 sub, 1 left /
 * top, 2 centre, 3 right / bottom, 4 fullscreen ...), as the game places them at run time - an item's rect plus its menu's
 * origin (Item_SetScreenCoords, ui_utils.cpp:266; a menu's "exp rect Y" replaces that origin, ui_shared.cpp:4704; an item's
 * "origin" is added at load). [x, y, w, h, horzAlign, vertAlign]
 * Source: the Promods the demos' servers ran - promod_x V2.76 (C:\Claude\cod4-promod_x\ui_mp\hud.menu) and FPSChallenge Promod
 * 2.85 .. 2.94 (C:\Claude\cod4-promod-master\ui_mp\hud.menu, V2.94: the line of each item below). The two agree on every item
 * but the compass' origin / the round timer (LAYOUTS below). (The fps_promod_291 release - C:\Claude\cod4-promod - no demo ran.) */
const L = 1, C = 2, R = 3, T = 1, B = 3;
export const MENU = Object.freeze({
  // weaponinfo (V2.94: 916, menu 0 -10 right / bottom; WEAPINFO_X -4, Y -36): visible when !inkillcam && !ammoCounterHide && !flashbanged && !ui_active &&
  // !ui_hud_hardcore && team != spectator && !spectatingclient
  weapon: {
    ammo: [-69, -13, 57, 0, R, B],              // ammotext (866)   CG_PLAYER_AMMO_VALUE: clip "%2i" at x, reserve "%3i" right at x + w,
                                                //   "|" at (w - its width) / 2 + x - 5; textscale 0.375, shadowed, white (cg_drawBreathHint 1:
                                                //   Promod's "Numerical Ammo Counter", the default - its clip graphic is the other choice)
    fragIcon: [-40, -57, 24, 24, R, B],         // offhandFragIcon (903)   CG_OFFHAND_WEAPON_ICON_FRAG        1 1 1 0.65
    smokeIcon: [-70, -57, 24, 24, R, B],        // offhandSmokeIcon (916)  CG_OFFHAND_WEAPON_ICON_SMOKEFLASH  1 1 1 0.65
    smokeCount: [-49, -32, 25, 25, R, B],       // offHandSmokeAmmo (929)  "%i", 0.375 shadowed, 1 1 1 0.75 (0: the low colour)
    fragCount: [-18, -32, 25, 25, R, B],        // offHandFragAmmo (942)
    name: [-44, -32, 1, 1, R, B],               // weapname (955)   CG_PLAYER_WEAPON_NAME: right-aligned at x + w - 28, 0.375 shadowed, 1 1 1 0.75
  },
  ammoScale: 0.375, ammoAlpha: 1, iconAlpha: 0.65, countAlpha: 0.75, nameAlpha: 0.75,
  // scorebars: the round timer (secondsascountdown(timeleft()), 0.35 shadowed more: white 0.75 from 60 s, 1 0.75 0 0.75 from 30 s,
  // under 30 s or with the bomb planted 1 0.5 0 1 + "." + a tenth) and the bomb's icon (hud_suitcase_bomb 1 1 1 0.25 while
  // ui_bomb_timer) without Promod's mini-scorebar (cg_voiceIconSize 0, the default) - their places: LAYOUTS
  timerScale: 0.35,
  // amitalking (V2.94: 1011, menu 0 45 right / bottom): the alive counts the server sets (self_alive / opposing_alive), centred, 0.48 shadowed;
  // visible when hud_enable && !ui_hud_hardcore && !ui_active && team allies / axis
  aliveSelf: [-60, -62, 1, 1, R, B],            //   0.73 0.99 0.73 1
  aliveEnemy: [-29, -62, 1, 1, R, B],           //   1 0.66 0.66 1
  aliveScale: 0.48,
  // the hints under the screen's centre, 0.375 shadowed: mantlehint (V2.94: 159) 0 105 40 40, cursorhints (178) 0 60 40 40, both
  // hidden while spectating; invalidcmdhint (197) 0 -150, UI_FONT_NORMAL
  mantle: [0, 105, 40, 40, C, C],
  cursor: [0, 60, 40, 40, C, C],
  invalidCmd: [0, -150, 0, 0, C, C],
  hintScale: 0.375,
  // centerobituary (V2.94: 1124): "exp rect Y (180 + ...)" -> 0 180 centre / centre, TEXTSIZE_DEFAULT 0.4583, cg_centertime 5 s
  centerObituary: [0, 180, 0, 0, C, C],
  // the health bar of FPSChallenge Promod 2.94 ("low health" menu, fullscreen; V2.94: 111 .. 154) - drawn only with the player's
  // cg_drawHealth (Promod's option, off by default; the demo has it when the server set it): 4:3 / wider screens (wideScreen)
  healthBar: { back: [258, 466, 124, 6, 4, 4], bar: [259, 467, 122, 4, 4, 4], backWide: [274, 466, 93, 6, 4, 4], barWide: [275, 467, 91, 4, 4, 4],
    backColor: [0.7, 0.7, 0.7], barColor: [0.7, 0.4, 0] },
});

/* The items that differ between the Promods: the compass' origin (its items: MINIMAP_X_MP 4, Y 7, W / H 102, COMPASS_SIZE_MP 125
 * plus the origin) and the scorebars menu's "exp rect Y" (the round timer's item 0 -3 and the bomb icon's 0 -53, menu x 4) */
const compassAt = (ox, oy) => ({
  back: [4 - 14 + ox, 7 - 6 + oy, 125, 125, L, T],     // minimapBG            CG_PLAYER_COMPASS_BACK                minimap_background
  tickerBorder: [4 + ox, 7 - 15 + oy, 102, 14, L, T],  // minimapTickerBorder  CG_PLAYER_COMPASS_BACK                minimap_tickertape_background
  ticker: [4 + ox, 7 - 12 + oy, 102, 9, L, T],         // minimapTicker        CG_PLAYER_COMPASS_TICKERTAPE_NO_OBJ   minimap_tickertape_mp
  map: [4 + ox, 7 + oy, 102, 102, L, T],               // mini_map + the pointers, friendlies, enemies, player on the same rect
});
export const LAYOUTS = Object.freeze({
  // promod_x (V2.76; hud.menu: MINIMAP_ORIGIN 6 6 - 195, scorebars "exp rect Y (BOTTOM_RECT_Y - 16)" - 461, timer 817, bomb 808)
  promod_x: { compass: compassAt(6, 6), timer: [4, -19, 1, 1, L, B], bombIcon: [4, -69, 48, 48, L, B] },
  // FPSChallenge Promod fps_promod_285 .. 294 (V2.94: MINIMAP_ORIGIN 6 6 - 238, scorebars "- 10" - 504, timer 860, bomb 851;
  // 2.85 / 2.88: no source - as 2.94, whose menu offset the 2.91 release between them has too)
  fps: { compass: compassAt(6, 6), timer: [4, -13, 1, 1, L, B], bombIcon: [4, -63, 48, 48, L, B] },
  // the stock game (common_mp.ff ui_mp/compass_old.menu: origin 2 11; no round timer in its HUD)
  stock: { compass: compassAt(2, 11), timer: null, bombIcon: null },
});
/** the layout of a demo's mod (meta.fsGame / mod / promodVersion) */
export function hudLayout(meta) {
  const fs = String((meta && (meta.fsGame || meta.mod)) || '').toLowerCase();
  if (/promod_x/.test(fs)) return LAYOUTS.promod_x;
  if (/promod/.test(fs) || (meta && meta.promodVersion)) return LAYOUTS.fps;
  return LAYOUTS.stock;
}

/* The colours the HUD draws in (cgame: the client's constants; Promod's dvars: promod/client.gsc use_config,
 * _scoreboard.gsc). STOCK: the game's defaults for a demo from another server. */
export const COLORS = Object.freeze({
  low: [0.89, 0.18, 0.01],                      // the low ammo / empty grenades colour (CG_DrawPlayerAmmoValue, CG_DrawOffHandAmmo)
  timer: [[1, 1, 1, 0.75], [1, 0.75, 0, 0.75], [1, 0.5, 0, 1]],     // scorebars: >= 60 s, >= 30 s, < 30 s / bomb
  aliveSelf: [0.73, 0.99, 0.73, 1], aliveEnemy: [1, 0.66, 0.66, 1],
  // g_TeamColor_MyTeam / EnemyTeam: the crosshair over a teammate (CG_CalcCrosshairColor), the friendly names over their heads
  promod: { myTeam: [0.6, 0.8, 0.6], enemyTeam: [1, 0.45, 0.5] },    // _scoreboard.gsc:60-61
  stock: { myTeam: [0.4, 0.6, 0.85], enemyTeam: [0.75, 0.25, 0.25] },
});

/* The client dvars Promod sets on its players (promod/client.gsc use_config: setClientDvars) that the HUD reads - and the stock
 * game's defaults for a demo from another server. */
export const CLIENT = Object.freeze({
  promod: { cg_crosshairEnemyColor: 0, cg_drawCrosshairNames: 0, cg_drawFriendlyNames: 1 },
  stock: { cg_crosshairEnemyColor: 1, cg_drawCrosshairNames: 1, cg_drawFriendlyNames: 1 },
});

/* The friendly names over the teammates' heads (CG_DrawFriendlyNames / CG_DrawOverheadNames, cgame_mp/cg_draw_mp.cpp:976 /
 * 1034; the dvars' defaults: cg_main_mp.cpp): drawn in screen pixels (not the virtual screen), bigFont (cg_overheadNamesFont 2),
 * cg_overheadNamesSize x the distance scale (full up to NearDist, FarScale from FarDist), centred above j_head + 10, on whole
 * pixels, a black glow; fading out over cg_friendlyNameFadeOut when the head is no longer seen (CG_CanSeeFriendlyHead: in front of
 * the eye, within MaxDist, nothing in the way). The rank icon in front of the name is not drawn (the demos' ranks are not read). */
export const OVERHEAD = Object.freeze({
  size: 0.5, nearDist: 256, farDist: 1024, farScale: 0.6, maxDist: 10000, fadeOutMs: 1500, headOffset: 10,
});

/* The game's default key bindings (localized_code_post_gfx_mp.ff default_mp_controls.cfg) - a demo does not record the
 * player's own: the keys of a [{command}] in a text (UI_GetKeyBindingLocalizedString: one key, or "A or B" in the order of the
 * key numbers; a name in KEY_ the localized key name, else the character, upper case) */
export const BINDS = Object.freeze({
  '+attack': ['KEY_MOUSE1'], '+toggleads_throw': ['KEY_MOUSE2'], '+melee': ['V'], '+frag': ['G', 'KEY_MOUSE3'], '+smoke': ['4'],
  '+activate': ['F'], '+reload': ['R'], '+gostand': ['KEY_SPACE'], '+breath_sprint': ['KEY_SHIFT'], '+leanleft': ['Q'],
  '+leanright': ['E'], '+forward': ['W'], '+back': ['S'], '+moveleft': ['A'], '+moveright': ['D'], '+scores': ['KEY_TAB', 'KEY_F4'],
  '+actionslot 1': ['N'], '+actionslot 2': ['7'], '+actionslot 3': ['5'], '+actionslot 4': ['6'], weapnext: ['1', '2'],
  goprone: ['KEY_CTRL'], gocrouch: ['C'], chatmodepublic: ['T'], chatmodeteam: ['Y'], '+talk': ['Z'], mp_QuickMessage: ['B'],
  'vote yes': ['KEY_F1'], 'vote no': ['KEY_F2'],
});

/* The overlays over the first-person view (cgame/cg_draw_indicators.cpp, cg_newDraw_mp.cpp, cg_shellshock.cpp, cg_playerstate.cpp;
 * the dvars' defaults: cg_main.cpp, cg_newdraw.cpp, bg_misc.cpp - Promod sets the damage icon's to the same values,
 * promod/client.gsc use_config) */
export const OVERLAYS = Object.freeze({
  // CG_DamageFeedback / CG_DrawDamageDirectionIndicators: a hit with a direction takes the oldest of 8 slots, hit_direction at
  // cg_hudDamageIconOffset from the crosshair, cg_hudDamageIconWidth x Height, turned to the hit's yaw (+-10 degrees at
  // random), full for the first half of cg_hudDamageIconTime, fading over the second; none in a scope (cg_hudDamageIconInScope 0)
  damageIcon: { width: 128, height: 64, offset: 128, time: 2000, slots: 8, jitter: 20 },
  // CG_DrawFlashDamage: 500 ms of red (0.2 0 0) over the whole screen, alpha min(5, |the view kick's pitch| x the time left /
  // 500) / 5 x 0.7; the kick bg_viewKickScale x the damage within bg_viewKickMin .. Max
  flash: { ms: 500, color: [0.2, 0, 0], maxAlpha: 0.7, kickScale: 0.2, kickMin: 5, kickMax: 90 },
  // CG_PulseLowHealthOverlay (MP): under hud_healthOverlay_pulseStart of the maximum health, pulses of magnitudes 1, 0.8, 0.6,
  // 0.3 - each up (phaseOne) and down in two steps (phaseTwo / phaseThree x the magnitude) - then the fade out (phaseEnd);
  // the next magnitude only once the regeneration pause since the last hit is nearly over
  lowHealth: { pulseStart: 0.35, mags: [1, 0.8, 0.6, 0.3], one: 150, two: 320, twoMul: 0.7, three: 400, threeMul: 0.6,
    endAlpha: 0, end: 700, regenPause: 8000 },
  // the flashbang's shell shock (shock/flashbang.shock: screenType flashed): the screen white, fading out over
  // bg_shock_screenFlashWhiteFadeTime (BlendSmooth); the screen grab's afterimage (flashShotFadeTime 1 s) is not drawn
  whiteFadeMs: 3500,
  // CG_AddHudGrenade / CG_DrawGrenadeIndicators: a frag grenade at rest (speed <= bg_maxGrenadeIndicatorSpeed) within
  // max(cg_hudGrenadeIconMaxRangeFrag, its explosion radius) and cg_hudGrenadeIconMaxHeight - its icon and a pointer
  // cg_hudGrenadeIconOffset from the crosshair towards it, pulsing (cg_hudGrenadePointerPulseFreq / Max / Min); flash grenades
  // only with cg_hudGrenadeIconEnabledFlash (0); not while following a player, nor in a scope
  grenade: { maxSpeed: 20, rangeFrag: { promod: 250, stock: 256 }, maxHeight: 104, offset: 50, iconW: 25, iconH: 25,
    pointerW: 25, pointerH: 12, pivot: [12, 27], pulseFreq: 1.7, pulseMax: 1.85, pulseMin: 0.3 },
});

/* Promod's ready-up panel (its hud.menu "fullscreenmap", line 295: visible while the server's self_ready is set and
 * match_cancelled is not 1) - items [y, text or the dvar it shows, colour, shown when (the dvars)]: centred on x -37 (w 2), right
 * / top, 0.35 shadowed; the texts are the menu's own (not localized) */
export const READY_UP = Object.freeze({
  x: -37, w: 2, scale: 0.35,
  items: [
    [88, 'Waiting On', [0.8, 1, 1], () => true],
    [108, '$waiting_on', [0.98, 0.98, 0.6], () => true],
    [128, 'Players', [0.8, 1, 1], v => v.waiting_on > 1],
    [128, 'Player', [0.8, 1, 1], v => v.waiting_on < 2],
    [153, 'Status', [0.8, 1, 1], () => true],
    [168, 'Ready', [0.73, 0.99, 0.73], v => v.self_ready !== 0],
    [168, 'Not Ready', [1, 0.66, 0.66], v => v.self_ready === 0],
    [318, 'Killing', [0.8, 1, 1], v => v.self_kills_str === '' && v.inTeam],
    [333, 'Disabled', [1, 0.66, 0.66], v => v.self_kills_str === '' && v.inTeam],
    [318, 'Kills', [0.8, 1, 1], v => v.self_kills_str !== '' && v.inTeam],
    [333, '$self_kills', [1, 0.66, 0.66], v => v.self_kills_str !== '' && v.inTeam],
  ],
});

/* The chat (CG_DrawChatMessages / CG_AddToTeamChat, cgame_mp/cg_draw_mp.cpp:224, cg_servercmds_mp.cpp:1010): the server's chat
 * commands to the recorder ("h" all, "i" team), localized, cut into lines of 53 characters at the last space (a cut line goes on
 * in the last colour); cg_chatHeight lines over cg_hudChatPosition (left / top), each for cg_chatTime, its last 200 ms fading; the
 * font 16 virtual units high on a screen up to 768 pixels, else 10; each line on hudcolorbar (white, 0.6 alpha, fading out over
 * its last 5 / 32) in the line's first colour x 0.25, 0.6 alpha, as wide as the text + 3 x fontWidth (12 / 8) */
export const CHAT = Object.freeze({ x: 5, y: 204, yScores: 110, height: 8, time: 12000, fade: 200, lineChars: 52 });

/* CG_DrawFollow (cg_draw_mp.cpp:923): while the recorder watches another player - CGAME_FOLLOWING at y 20 and the player's
 * name at 36, centred (CENTER_SAFEAREA / TOP), the objective font at 1/3, white, shadowed */
export const FOLLOW = Object.freeze({ y1: 20, y2: 36, scale: 1 / 3 });
