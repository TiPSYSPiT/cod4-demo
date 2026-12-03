# Bomb waypoint and compass - report

> **Note (2026-11-17).** A record of its date: the project folder holds no git repository today, so the branch, tags and commits named here cannot be looked up there.

2026-11-11. Branch `perf-optimisation` (not merged). Commits `5d8b1f1` (HUD code), `96268fa` (HUD export), `973fd3f` (English
waypoint images). Engine references: KisakCOD-master/src (file:line below). Settings: `js/view3d/hudConfig.js` (`DVARS`).

## 1. How the engine uses each dvar, and how the viewer replicates it

Screen placement (all items): `client/screen_placement.cpp:50-66` - `scaleVirtualToReal[0] = min(height * 4/3, width) / 640`,
`scaleVirtualToReal[1] = height / 480` (square pixels; a screen narrower than 4:3 shrinks x only). On PC the safe area is
the whole viewport. The viewer uses the same two scales; its "viewport" for the HUD is the part of the 3D view that the
viewer's own controls (rail, score pill, panel, playback bar) leave free - in fullscreen the whole view, as in the game.

| dvar (value) | engine | viewer |
|---|---|---|
| `waypointIconWidth` 10, `waypointIconHeight` 10 | `cgame/cg_hudelem.cpp:82, 85` (registered, default 36, no flags); `:1376-1377` `iconWidth = waypointIconWidth * scaleVirtualToReal[0]`, `iconHeight = ... [1]`, the viewport of the whole view; clamped to the screen edges (`ClampScreenPosToEdges :1578`, pads `:1385-1389`, rounded corners radius 105 `:1670`), then x `waypointOffscreenScaleSmallest` (1: unchanged) when clamped, then `GetScaleForDistance :1724` (1 up to 1000 units, 0.8 at 3000+, linear between), drawn centred | `hud.js drawWaypoint`: the same formulas in the same order; WorldPosToScreenPos incl. the behind-the-eye case; the clamp about the view's centre with the borders from the HUD area; the arrow (`offscreenobjectivepointer` 25 x 12, 30 from the icon, alpha over 30 units); the icon rounded to whole device pixels. Measured: 14 px at 1280x720, 22 px at 1920x1080 and 2560x1080 (21:9), 29 px at 2560x1440, 43 px at 1920x1080 x2 (HiDPI) |
| `compassSize` 1 | `cgame/cg_compass.cpp:125` (default 1); `CG_CompassCalcDimensions :704-705` - every compass item's w / h times compassSize, x / y unchanged (top-left anchored); icon sizes times it (`:1392, 1900, 1984`) | `drawCompass`: each item rect `[x, y, w * compassSize, h * compassSize]`, then x / y / w / h times the two scales; icon sizes times compassSize |
| `compassPlayerWidth` / `Height` 12 | `cg_compass.cpp:1392-1393` (MP default 18.75): the player icon (`compassping_player`) centred on the map rect, not turned (`compassRotation` 1) | 12 x compassSize x scale, centred, not turned |
| `compassFriendlyWidth` / `Height` 10 | `cg_compass.cpp:1984-1985` `CalcCompassFriendlySize` (default 18.75), used for the teammates and the enemy pings (`cgame_mp/cg_compassfriendlies_mp.cpp:567, 817`); teammates seen in the last 1500 ms, turned by view yaw - their yaw, clamped to the edge (`compassClampIcons` 1); material `compassping_friendly_mp`, the firing ping `compassping_friendlyfiring_mp` over it, fading over `compassSoundPingFadeTime` 2 s; enemies (g_compassShowEnemies 0): only `compassping_enemyfiring` at the place they fired from | the same; friendly material's image `compassping_green_hollow_mp`, firing `compassping_green_mp` (common_mp.ff / localized_common_mp.ff material tables); pings from the demo's fire events, silenced weapons and grenades left out (`cgame/cg_weapons.cpp:2553`) |
| `compassObjectiveWidth` / `Height` 14 | `cg_compass.cpp:1900-1901` `CalcCompassPointerSize` (default 20): the objectives of the player state (OBJST_ACTIVE / CURRENT), centred on their place clipped to the map's edge (`CG_WorldPosToCompass :536`); alpha 1 within compassMaxRange, towards `compassObjectiveMinAlpha` (1) at `compassObjectiveMaxRange` | 14 x compassSize x scale, the same clipping and alpha |
| (map area) `compassMaxRange` 2500 | `cg_compass.cpp:573` `pixPerInch = mapRect.h / compassMaxRange` - the whole map height spans 2500 units, the edge is 1250 from the player; the map texture radius `:1194-1200` (half the range) | the same; before, the edge was at 2500 units (the map at half the game's scale) |
| (rotation) `compassRotation` 1 | `:1205` map turned by -(view yaw - north yaw); points by the view's yaw vector (`CG_CompassUpYawVector :1611`) | the same transform (the map image of `assets/maps` is the game's compass image turned to the viewer's +X right / +Y up; the transform accounts for it) |
| (tickertape) `compassTickertapeStretch` 0.5 | `CG_CompassDrawTickertape :1689`, `:1754` - the tape `minimap_tickertape_mp` (image `minimap_tickertape_256x16`) from tapeCenter -/+ 0.25 of its width, tapeCenter = -(view yaw - north yaw) / 360 | the same (was not drawn) |

The compass items (virtual units, left / top): the stock menu as compiled into common_mp.ff (`ui_mp/compass_old.menu`) - map
`6 18 102 102`, background `-8 12 125 125`, tickertape border `6 3 102 14`, tape `6 6 102 9`; Promod's hud.menu (the demos'
servers) has the same items with MINIMAP_ORIGIN `6 6`: map `10 13 102 102`, background `-4 7 125 125`, border `10 -2 102 14`,
tape `10 1 102 9` (`hudConfig.js COMPASS_MENU`). Hidden while flashbanged or scoped (the menu's `visible when`).

Which icon when (Promod `maps/mp/gametypes/sd.gsc` over `_gameobjects.gsc`): the bomb's world icon is shown to the attackers
only - `waypoint_bomb` while it lies at the spawn or dropped (`:279`, `:483`), `waypoint_defend` above its carrier (`:493`);
after the plant the bomb is set invisible (`:521-522`), the sites, the planted bomb and the defuse object have compass icons
only (`compass_waypoint_target_a/b` for the attackers, `_defend_a/b` for the defenders, `_defuse_a/b`). The objpoints'
alpha is 0.5 (`_objpoints.gsc` `objpoint_alpha_default`). The viewer draws what the recorded player state holds - the
waypoint element with its server material, target and alpha - so state and team follow the demo. Seen in the tests:
backlot (team B attacks first) `waypoint_bomb` at the spawn, `waypoint_defend` over the carrier, nothing after the plant,
nothing as a defender after halftime; crash (team A defends first) nothing as a defender, then the same as an attacker.

## 2. English assets extracted and used

Source: `C:\Claude\cod4\main\localized_english_iw00.iwd` (waypoints, DXT5 64 x 64) and the base archives; written to
`maps3d/_hud/` as WebP.

| file | source | size | status |
|---|---|---|---|
| waypoint_bomb, waypoint_bomb_red, waypoint_defend, waypoint_defend_a, waypoint_defend_b, waypoint_target, waypoint_target_a, waypoint_target_b, waypoint_defuse, waypoint_defuse_a, waypoint_defuse_b (.webp) | localized_english_iw00.iwd | 17,554 bytes in all (1.4-1.7 KB each) | committed (`973fd3f`) - they replace the German install's files of the same names (SCHÜTZEN, ZIEL; "BOMB" was the German BOMBE with a letter cut off by the old exporter) |
| compassping_green_hollow_mp.webp (the friendly arrow) | iw_01.iwd (not localized) | 518 bytes | **new - not committed, waiting for your OK** |
| minimap_tickertape_256x16.webp (the tickertape) | iw_02.iwd (not localized) | 2,476 bytes | **new - not committed, waiting for your OK** (with their two entries in `maps3d/_hud/hud.json`) |

The compass's other images (`compassping_player`, `compassping_enemyfiring`, `compassping_green_mp`, `minimap_background`,
`minimap_tickertape_background`, `compass_waypoint_*`, `offscreenobjectivepointer`, the map's compass image) are not localized
(no English or German version exists) and were already the game's.

The exporter (`tools/export/hud_export.py`) now reads the base archives plus `localized_english_*` only (`--language`); before,
with both languages installed, `localized_german_*` sorted last and won. The cod4-ff extractor handles the English files
without changes.

## 3. The other localized assets - switched to English (2026-11-11, on request)

| asset | before | now | commit |
|---|---|---|---|
| the HUD font image `gamefonts_pc` | the German install's | localized_english_iw00.iwd (the glyph tables of zone/english/localized_code_post_gfx_mp.ff are the same as the German ones) | `066e683` |
| the HUD / scoreboard strings | German, with a hand-written English list over 60 of them | the game's English strings: 701 from zone/english/localized_code_post_gfx_mp.ff and localized_common_mp.ff; the hand-written list only for 3 keys the zones do not hold as text (MP_DOM_CAPTURING_FLAG - a reference to an identical string -, MP_DRAW, MP_MATCH_STARTING). E.g. "&&1 recovered the explosives!" (was "Explosives recovered by &&1") | `066e683` |
| the other waypoints (waypoint_capture / _captureneutral _a.._e, _defend_c/_d/_e, _kill, _targetneutral) | German | English | `066e683` |
| 588 voice-overs (`maps3d/_sound/voiceovers`) | German | English (localized_english_iw*.iwd); same names, 546 files differ, 42 are the same in both languages; the German set is kept outside the project in `C:\Claude\voice_backup_de` | `62af826` |

The exporters choose the language centrally (`tools/export/game_iwd.py`, commit `eb163ef`): the base archives plus
`localized_<language>_*.iwd`, the zones of `zone/<language>/`; English by default. Checked: browser suites smoke, hud,
scores in Chrome and Edge pass without console messages or failed requests.

## 4. Approximations and open points

- **No in-game screenshots** with these settings were available here, so the comparison is against the engine source only.
- **Firing pings**: in the game a ping stays at full alpha for the length of the fire sound (`SND_GetKnownLength`), then fades
  over 2 s. The export has no sound lengths; the fade starts at the shot (`hudConfig.js PING_HOLD_MS` 0).
- **compassMaxRange**: the stock map scripts set it per map (`setdvar("compassmaxrange", "1800")` on backlot ...), but on the
  server only; the demos' system info does not carry it, so the client keeps 2500. If your own client showed per-map
  ranges, tell me.
- **The HUD area**: outside fullscreen the viewer places the HUD inside the space its controls leave (the game's safe area
  is the whole screen). Positions follow that area; sizes follow the whole view's height (waypoints) or the HUD area's
  (compass, as the rest of the HUD).
- **Not drawn**: the objective guide lines (only for OBJST_CURRENT; the MP scripts use "active" objectives only), the
  friendlies' voice / blink icons (no voice data in a demo), radar pings (no UAV data).
- **Debug hook**: `hud.debug = true` records the drawn waypoints (off by default).

Decision open: commit the two new compass images (3 KB: compassping_green_hollow_mp, minimap_tickertape_256x16, with their two
hud.json entries) - until then the viewer draws the solid friendly arrow and no tickertape.
