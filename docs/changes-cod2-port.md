# Ported from cod2-demo (2026-11-03)

A change log in place of commits (the project folder is not a git repository). The source: the analysis of
cod2-demo's 21 commits (2026-10-27 .. 11-03, its PLAN.md steps 57 - 83); the user chose items 1 - 12 of its
recommended order, with the defaults "start in 3D first person", "trails off", "kill icons option removed",
1024 px colour textures and the full player model pass. Each section names the files it changed; the measurements
are in [validation.md](validation.md#cod2-demo-port-2026-11).

> **Note (2026-11-17).** The stored settings' keys named below as `cod4demo3d.*` have the prefix `cod4demo.` now;
> `js/app/settings.js` moves the old ones at the page's start.

## 1. Shader programs no longer re-derived every frame (cod2 step 78)

- `js/view3d/view3d.js`: the hemisphere light and the sun also on the shadow passes' layers (`STATIC_LAYER`,
  `DYNAMIC_LAYER`). three.js gathers the lights a camera sees; the shadow passes saw none, so the light setup changed
  twice a frame and every lit material re-derived its program (620 - 1 000 a frame on strike / backlot).

## 2. The drawer's kill feed (cod2 step 80)

- `js/app/replay.js`: a clicked entry is the highlighted one from the 2 s before it until the playback passes it
  (before: the entry above it was highlighted, the clicked one dimmed as "future"); every entry carries its time.
- Round separators: each round ("R7", knife round, warm-up, after the match - `d.rounds`, as the timeline), a warm-up
  outside every round, each halftime (`d.halftimes`); a round's separator jumps to its live start, the current
  round's is in the accent. `css/styles.css` `.feed-sep`.

## 3. The first-person weapon of the other players (cod2 step 82, cod4's own causes)

- `js/view3d/viewanim.js`:
  - the others' speed and ground flag from the chord over +-100 ms (`inputAt`; the positions are mostly whole
    units - the ground flag over 50 ms flipped the bob's strength frame by frame on slopes and stairs), the bob's
    ground share followed at 6 / s;
  - the others' ADS fraction from their aiming runs (`adsRunsOf`): each ramp starts where the previous one had got to;
  - the idle sway's time integrated since the map's start (`idleTime`; before: the 2.5 s window - the ADS idle
    speed counted only for 2.5 s, and for 2.5 s after aiming out the sway ran too slow);
  - the turn sway's hip / ADS values mixed by the ADS fraction (switched at a half before: a jump while turning
    and aiming in);
  - no allocation per simulation step (input object and target arrays reused; `match.js sampleInto`).

## 4. Transparent double-sided materials in one pass (cod2 step 78)

- `forceSinglePass` on the double-sided materials: `mapLoader.js`, `props.js`, `characters.js`, `fx.js`,
  `tracers.js`, `actors.js` (rings), `effects.js` (the bomb ring).

## 5. The damage direction indicator's image

- `js/view3d/hud.js`: `hit_direction` (the client's image, iw3mp.exe's media list beside `hint_*` / `stance_*`)
  instead of `damage_feedback` (the scripts' hit marker). `tools/export/hud_export.py` exports it
  (`maps3d/_hud/hit_direction.webp`, +1 image).

## 6. Dev server

- `tools/serve.py` (new): no browser caching, a listen backlog of 256 (`py -m http.server`'s 5 refused connections
  on Windows during the 3D view's bursts). `.claude/launch.json` and the README use it.

## 7. Match samples cached

- `js/app/match.js`: `sampleAt` keeps the last two samples per client (a frame asks for a player from several
  places); `sampleNow` / `sampleInto` compute one.

## 8. The hit marker (cod2 step 72)

- `js/c4/analysis/collect.js` / `build.js`: the scripts' hit marker HUD element of the followed player
  (`DemoData.hitMarks`: a material element named `damage_feedback` - config string 2002 + index - on every change:
  fade, colours, size, placement; and its end when the slot no longer holds it).
- `js/view3d/hud.js`: drawn as `CG_Draw2dHudElems` would - the fade from the server, the image 24 x 48 at -12 / -12
  from the screen's centre; the damage indicator and the hit marker centred on the whole view (the HUD's safe area
  is not centred on the screen: they sat beside the crosshair).

## 9. UI

- `js/app/scoresOverlay.js` (new): the scoreboard while `Tab` is held over the 2D and 3D views in every camera (was:
  first person only, inside the HUD); `main.js` takes `Tab` unless a form field, dropdown, popover or dialog has
  the focus; the shortcut list names it. The HUD's own scoreboard is gone (`hud.js`, `view3d.js`).
- Display: *View lines*, *Player rings*, *Enemy names* (all on by default, remembered: `cod4demo3d.viewLines`,
  `.rings`, `.enemyNames`; `actors.js`). Enemy names off: the enemies of the watched player unnamed unless selected /
  hovered or X-Ray "Players + names".
- The *Kill icons* option removed (`view3d.js`, `effects.js`, `exportVideo3d.js`, `C4.killfeed.drawMark` /
  `markNode`, the `.kf-mark` CSS, `tools/validate/start3d.html`).
- Start state: 3D, first person without a selected player (the demo's own view). The view and the camera are stored
  only by the viewer's own choice, under new keys (`cod4demo3d.view2`, `.camera2`); Layers *Trails* off by default.
  `js/app/settings.js` (new): the settings migration (version 1 drops `cod4demo3d.view`, `.camera`, `.killIcons`
  once - every other remembered setting stays). `index.html`: the toggle starts on 3D.

## 10. Rendering and data (item 12)

- Alpha to coverage on the alpha-tested, unblended world, prop and player materials (`blend.js coverageOptions`:
  three.js sharpens the alpha around the test's threshold; the colour written as it is, the framebuffer's alpha
  kept - the canvas stays opaque for screenshots and videos).
- Prop LODs (`props.js updateLods`): the game's detail level per placement by the eye's distance, scaled by the
  view's zoom, 8 % hysteresis; LOD 0, the coarse LOD, none beyond the cull distance; only the models whose pick
  changed are repacked (matrices and lighting).
- Player model LODs: `characters_export.py` writes every LOD of the body and head models (`lods` in the model json:
  distance, surface range, triangles); `characters.js` makes a skinned mesh per LOD on the same skeleton,
  `Character.setLod`, `actors.updateLods` per frame (also the corpses).
- Material resolution (`tools/export/xmodel.py resolve_handles`, step 4): a model's own handle array placed by its
  coarser LODs' references to its own inline slots, and every other model's reference into it resolved; this
  evidence wins over a chain's guess. Over the 22 zones: 1 241 instead of 2 551 unresolved references, the
  contradictions between zones 29 -> 3. Fixed: the arab "regular" bodies (assault, engineer, sniper, support - the
  most used OpFor bodies, drawn grey before), every arab head's neck / hands, opforce and SAS bodies / heads.
- Colour textures up to 1024 px (`--tex-size`, now the default of `export_maps.py`, `viewmodels_export.py`,
  `weapons_export.py`); all maps re-exported.

## 11. Follow-up: the remaining untextured weapons, view models and projectiles

- `tools/export/xmodel.py resolve_handles` step 4 refined: a candidate base of a model's handle array (from its own
  references back at its inline slots) is scored by its own distinct back-references first, then by the zone's
  references landing on its inline slots (common_mp's `viewmodel_usp_mp`: slots 0 and 5 - `mtl_weapon_usp`,
  `mtl_weapon_peq6` - are `weapon_usp`'s two materials); only the strong evidence (two own back-references)
  overrides an earlier guess, the zone's evidence only fills addresses nothing claimed. A single back-reference
  (a view model's LOD 1 on its slot 0) counts when the material's name matches every model referring to that slot
  (`mtl_weapon_m67_grenade` <- `viewmodel_m67`, `weapon_m67_grenade`, `projectile_m67fraggrenade`).
- Over the 22 zones: unresolved references 1 241 -> 921, no earlier name changed, contradictions between zones
  still 3. Resolved now: the USP, Beretta, M1911 and Desert Eagle (world and view models), C4, claymore, RPG-7 and
  its rocket, the grenades and their projectiles, and props of other maps (sandbags, razor wire, barrels, ...).
- Still open: the suppressors (`mtl_weapon_suppressor_a` / `_b`: no model refers back to its own slot there), the
  world knife (`weapon_parabolic_knife`), a few view model parts.

## 12. First-person view: no red damage indicator, the original crosshair (2026-11-04)

- Removed: the damage direction arc and the red low health overlay (`hud.js`), their images (`hud_export.py`,
  `maps3d/_hud/hit_direction.webp`, `overlay_low_health.webp`). The damage data stays (`psHud`, `povStates`,
  `povDamage`: identical output).
- The crosshair (`viewmodel.js`): the game's images (`side_small`, `center_cross`, `flechette_reticle`,
  `m203_reticle`: `maps3d/_hud`, lossless; the reticle materials of common_mp.ff), each on the device's pixel grid.
- The spread (`viewanim.js spread`): BG_GetSpreadForWeapon by the view height; the recorder's `aimSpreadScale`
  interpolated between snapshots, with his spread override and the steady aim perk; the other players' simulated
  with PM_UpdateAimSpread's rules in `gunFollow` (decay, move, air, shots, jump, moving prone).
- Visibility: AllowedToDrawCrosshair's states (a state of a single snapshot ignored: `heldState`), full ADS, flashed
  (`DemoData.shocks`, CG_Flashbanged); grenades' centre image with the cook pulse (`psAim.grenadeLeft`). The
  viewer's own rules, not the game's: `HIDE_SPRINTING`, `HIDE_SCOPED` in `viewmodel.js` (the engine draws the
  crosshair in both cases: `AllowedToDrawCrosshair` has no sprint state, the sniper files have `reticle_side_small`).
- `main.js`: one 3D load per replay (the 2D / 3D switch pressed during the start's load started a second one).

## 13. From the full gap analysis, items 1 - 6 (2026-11-04)

- First-person fov (`cameras.js`): `FP_FOV` is `cg_fov` 80 as the game means it - the 4:3 screen's horizontal fov, 64.4
  degrees vertical (it was 80 vertical, 96 horizontal on 4:3; every first-person view much too wide).
- The lean moves the first-person eye (`viewanim.js leanEye`, `view3d.js cameraTarget`: AddLeanToPosition, at least 8
  units over the feet); `leanAt` interpolated between snapshots.
- View animations at the game's rate (`viewanim.js STRETCH`: GetWeaponAnimRate, the clip's length / the weapon file's
  time; the recorder's perks: reload x 2, rechamber x 1.33); `viewmodels_export.py` exports the 15 further times.
- ADS zoom (`viewmodel.js fov`, CG_GetViewFov): linear in the 4:3 horizontal fov, `adsZoomOutFrac` when aiming out.
- `?demo=` opens only files on the site (`main.js`).
- Content-Security-Policy meta tag (`index.html`; README, Hosting).

## 14. From the full gap analysis, items 7 - 12 (2026-11-04)

- Map lookups by own keys only (`maps.js resolve`, `mapLoader.js`: `Object.hasOwn`): a map named `constructor` or
  `__proto__` is no map.
- An invalid file is a warning without a stack (`main.js failDemo`); any other failure stays an error with its stack.
- The server's HUD (`hud.js drawElems`, CG_Draw2dHudElems): every 2D element of the player state - texts, values, timers,
  images, with fades, moves, scale changes and the typed-out pulse - by `sort`, the foreground ones last. Data:
  `collect.js doHudState`, `DemoData.psHud.ref / elems` (the distinct elements once; 247 - 15,316 states of 378 - 1,033
  elements on the demos tested). Clocks draw their face only. Waypoints: section 15.
- The game's fonts and strings (`js/view3d/hudtext.js`; `hud_export.py`: Font_s of `localized_code_post_gfx_mp.ff`,
  `gamefonts_pc`, the localize entries). The ammo, weapon name, grenade counts and player names use them too.
- The install is German and holds no other language. `STRINGS_EN` in `hud_export.py` is **written by hand**, not from the
  game's files, for the references a HUD element or the scoreboard shows; any other reference stays German.
- The game's scoreboard (`scoresOverlay.js`, CG_DrawScoreboard_ScoresList): banner with the team's icon, name, count and
  score, a row per player in `g_ScoresColor_*` with status icon, score, kills, assists, deaths, ping (`DemoData.scoreboards`,
  the last `b` the server sent, so the numbers lag between two of them as in the game). Not the game's: the dark backdrop,
  the compressed head (no objective text), the team's score in the banner, no rank and talking columns (not in the demo). A
  player the server has not listed yet shows the viewer's own K / D and `-` for the rest. Promod's status icons 3 / 4 use
  the compass pings as stand-ins (their materials have no image of that name).
- Timeline round labels (`playback.js layoutMarks`, `replay.js separators / timelineMarks / scoreAt`): a lane under the
  bar, thinned out when narrow, the current round lit, click to jump, tooltip with the time and score. `Timeline.dispose`
  disconnects the resize observer when the replay closes. A round's jump now lies past the end of the round before.
- Fullscreen (`main.js setupFullscreen`, `styles.css`): the player bar slides in at the bottom of the screen, on a touch and
  on a seek by the arrow keys, and stays while the mouse is there, a drag runs or a dropdown is open; the cursor and the
  exit button go after 2 s at rest.

## 15. From the full gap analysis, items 13 - 18 (2026-11-04)

- First-person reload sounds (`sound.js addViewNotes`; PlayNoteMappedSoundAliases): the notes of the view animations
  (`xanim.py`, `viewmodels.json` clips `notes`) that the weapon file's `notetrackSoundMap` names, at their fraction of the
  animation, its length the weapon's time and the recorder's perks. A note after the player's next weapon event or death
  is dropped. Only the player in first person hears them; he no longer hears the event's `_npc` sound. `sound_export.py`
  exports the aliases (132 more of 1,579, in `_sound/aliases.json`; only that shared list was rewritten, not the maps' `sounds.json`).
- Stair smoothing (`viewanim.js stepsOf / stepOffset`, `view3d.js`): the eye follows a step within
  `cg_viewZSmoothingTime` 100 ms, at most 16 units behind. CoD4's demos have no step event (`pm->viewChange` stays in the
  client's prediction), so a step is a height change between two snapshots on the ground that the vertical velocity does
  not explain. Only the recorder: the other players' samples do not say whether they are on the ground.
- Allocations (`fx.js`, `shadows.js`, `controllers.js`, `scriptModels.js`, `lighting.js`, `hud.js`, `hudtext.js`): the
  particles' batch entries pooled, no closures or arrays per particle, script model states made once while they do not
  move. The effects' output is unchanged (`fxhash`). `orientation()` keeps its objects: `bouncePath` calls it inside `place`.
- HUD objectives (`hud.js drawObjectives`, `collect.js doObjState`): the player state's objectives of the watched player's
  team on the minimap, a carried one at the carrier, one out of range at the edge. Waypoints (`hud.js drawWaypoint`,
  DrawOffscreenViewableWaypoint): the bomb and its carrier's marker on the screen, at its edge with an arrow when out of
  view. The world-sprite kind is not drawn: the scripts' are `objpoint_default` at alpha 0 in every demo looked at.
- While the player seen in first person is dead the scripts' elements stay on the screen (`hudClient`; found by the suite).
- Touch: `renderer.js` one finger pans, two pinch in 2D; `cameras.js` two fingers fly the free camera. Orbit and follow
  already had OrbitControls' gestures.
- Browser test suite: `tools/audit/browser` (README, Testing).

## 16. From the full gap analysis, items 19 - 24 (2026-11-04)

- Dropped weapons in 2D (`view2d.js drawItems`, `renderer.js drawIcon`): the Layers switch *Dropped weapons* (off by default)
  shows `DemoData.items` as the weapon's kill feed icon, turned as they lie. The x / y follow linear and gravity paths; a
  weapon the server moves state by state jumps between its snapshots here (the 3D view interpolates).
- Rules in Match info (`overview.js rulesOf`): friendly fire, round time or time limit, score limit, voice chat, enemies on
  the compass, pure server, with the bomb timer moved there. Kill cam and anti-lag are not announced in Promod demos, so they
  are not listed.
- The game's messages in the HUD (`hud.js drawMessages`): lower left the obituaries and game messages, over the centre the
  bold messages, 180 under the centre "You killed" / "Killed by". Windows, times and lines from `ui_mp/hud.menu` and the
  client's `con_gameMsgWindow*` defaults; the line height, TEXTSIZE_SMALL (0.3) and TEXTSIZE_DEFAULT (0.375) are my values, the
  headers are not in the files here. The kill icons are the viewer's own (`assets/killfeed`), not the game's. In first person
  with the HUD on, the viewer's top right kill feed gives way to it, in the view and in the 3D export.
- Ping over time (`DemoData.scoreboardTrack`, `statsPopup.js`): average, maximum and a sparkline in the player's stats.
- Switches in Display (`view3d.js setItems / setCasings`): *Grenades and dropped weapons*, *Shell casings*, remembered, both on
  by default as before. cod2 has casings off by default; cod4 keeps its behaviour.
- Faction icons (`match.js factionAt`, `dom.js factionIcon`): in the drawer and the score pill, from the side a team plays at t
  and the `g_TeamIcon_*` dvars, so they swap at half time. None before the first round's sides are known.
- `STRINGS_EN`: the 17 of its 56 strings whose key also exists in CoD2 checked against cod2's real English game strings;
  8 corrected (full stops, "Hold USE [...] to plant explosives"). The other 39 have no CoD2 counterpart.

## 17. From the full gap analysis, items 25 - 30 (2026-11-04)

- Cursor hints (`hud.js drawHints`, CG_DrawCursorhint, CG_DrawMantleHint): the use string (config strings 277 + index, not the
  localized ones) with the key, then the icon, at Promod's places; the mantle hint from `mantleState.flags`. Keys are the game's
  defaults (F, SPACE): the demo has no binds. Weapon pickups always say "swap" (the demo's rows do not say how many primaries
  the recorder has) and show the viewer's kill feed icon (the `hud_icon_*` images are not in the `.iwd` archives).
- Intermission camera and hurt triggers (`mapMarks.js`, `view2d.js drawMapMarks`, `renderer.js drawBox / drawCamera`): Layers
  switches, off by default, in 2D and 3D. `export_maps.py` writes `hurt` into `entities.json` from `trigger_hurt` and the brush
  models' bounds (`clipMap_t cmodels`); `--hurt-only` adds them to the maps already exported.
- "Click to enable sound" (`view3d.js syncSoundHint`): shown while the page has had no click (a demo opened by a link).
- Flinch on the camera (`viewanim.js hitsOf / damageKick`, `cameras.js` roll): BG_CalculateView_DamageKick for the recorder.
- Camera bob (`viewanim.js viewBob`): only without Promod, which sets `bg_bobMax 0`. All 39 demos here are Promod, so it has only
  been run with the maximum forced to 8, never seen on a real stock demo.
- `hurt` in `entities.json`: 17 of the 26 maps have trigger_hurt (mp_convoy 10), kill planes under the map and hazards.
- Audit scripts (`tools/audit`): `demo_audit.mjs` (+ `load_c4.mjs`: parser and analysis in Node, consistency of every demo),
  `site_audit.py` (GitHub Pages readiness), `leftovers.py` (code left from CoD2), `map_audit.py` (every map's files and entities).
  `map_audit.py` is new for CoD4, smaller than cod2's: `asset_audit.py` already goes through a map's assets.

## 18. Option defaults, the game's kill feed, the Scoreboard background (2026-11-04)

Defaults (`js/app/defaults.js`): one table for the Display, Sound and Graphics options and their storage keys. New: view lines
and player rings off, reflections off, effects Demo only (lighting Game, sun shadows, first-person weapon and crosshair were
already so). `?reflections=on` and `?fx=all` are new, as those are no longer the default. *Reset to defaults* in the Display
and Graphics popovers. Saved settings: only choices are saved, so they are kept and no key is dropped; the settings version stays
1. The players' and props' modes were written at every start; now only by a choice, so they no longer pin a default.

Kill feed (`js/c4/ui/killfeed.js`, replacing the DOM rows; `tools/export/killicons_export.py`; `js/c4/analysis/weapons.js`).

From the game and engine sources:

| What | Value | Source |
| --- | --- | --- |
| Line | `^<c>attacker^7 ` icon ` ^<c>victim`, no background; suicide and world without the attacker | `CL_DeathMessagePrint`, `CG_Obituary` |
| Icon | `killIcon`, `killIconRatio`, `flipKillIcon`; 1:1 1.4 x 1.4, 2:1 2.8 x 1.4, 4:1 2.8 x 0.7 lines; empty: `killicondied` | weapon files, `CG_Obituary` |
| Means of death | melee, headshot, crush, falling, suicide, impact replace the weapon; trigger hurt the died icon | `GScr_Obituary`, `CG_Obituary` |
| Images | material to image from the fast files, the images of `main/*.iwd` | `code_post_gfx_mp.ff`, `.iwd` |
| Icon size, place | whole image; size in 1/32 lines of the font's height; centred on the line; mirrored in s; no shadow | `RB_DrawHudIcon` |
| Font | `UI_GetFontHandle(0, 0.28125)`: small / normal / big / extra big by the screen's height; glyphs from `hud.json` | `hud.menu`, `UI_GetFontHandle` |
| Shadow | style 3: 1 screen pixel right and down, black with the text's alpha | `hud.menu`, `RB_DrawText` |
| Colours | 8 the viewer's team, 9 the other, 7 no team; ^8 ^9 from `g_TeamColor_Allies / Axis` (the demo's dvars: Promod's values) | `CG_DrawScoreboard_GetTeamColorIndex`, `CL_LookupColor`, `_scoreboard.gsc` |
| Place | 6, -65 left / bottom of the safe area; first baseline 79 up; line spacing 14 (`SnapFloatToInt(0.28125 * 48)`) | `hud.menu`, `Con_DrawGameMessageWindow`, `Con_DrawMessageWindowNewToOld` |
| Behaviour | 4 lines (+3 padding), 5 s, scroll 250 ms, fade in 250, fade out 500, the fifth line cuts the oldest to the fade; emptied by `map_restart` | `Con_InitMessageBuffer`, `Con_UpdateMessageWindowLine`, `Con_GetMessageAlpha`, `CL_CGameNeedsServerCommand` |
| Bold window, centre print | 0, -60; 0.417; 8 s; 5 lines; fade out 10 ms. Centre print 180 under the centre, 5 s | `hud.menu`, Promod's `hud.menu`, `cg_centertime` |

Approximations:

- `TEXTSIZE_DEFAULT` of the centre print: Promod's source only names it; 0.4583 is the stock `hud.menu`'s value for that item.
- `con_gameMsgWindow*` dvars are the player's: the demo does not have them, so the engine's defaults.
- The safe area is the viewer's own (inside the rail, the bar and the drawer), not `cg_hudSafe*`; the 2D and 3D exports use the whole frame.
- A round's start stands for the `map_restart`, and the kill's time for the obituary's arrival.
- Messages are not wrapped (`con.visiblePixelWidth` is the console's; an obituary never reaches it).
- A team without known sides (before the first round's sides) counts as the allies for ^8 / ^9.
- Team relations are recomputed for the player seen now, where the game fixes them at the obituary.

No in-game screenshot was available to compare with; the check was against the sources and by eye.

In the lists (Round by Round, Kills & Bomb, the weapon in hand) the same table is used, mirrored by `flipKillIcon`. They keep the
weapon next to the headshot icon: the game's line drops the weapon of a headshot, the lists know it (marked ≈ if only held).
`C4.killfeed.itemsAt / parts / draw / Overlay`, `.kf-overlay`, `.kf-row` and `KILLFEED_MS / LINES` are gone; the kill feed's
synthetic bomb lines too (the server's own messages share the window).

Scoreboard: the Tab scoreboard no longer has its 72 % black box; the Scoreboard tab of Match details sits on the page's background
(`--bg`), its head and team rows without dark fills of their own. The other tabs keep the panel colour.

`tools/audit/browser/scenarios/killfeed.js` checks all of it.

## 19. First-person fov and gun position as the engine has them (2026-11-04)

`js/view3d/pov.js` holds `CG_FOV` 80, `CG_FOV_SCALE` 1.125, `CG_FOV_MIN` 10, `CG_GUN_X / Y / Z` 0, `R_ZNEAR` 4, `R_ZNEAR_DEPTHHACK` 0.1 and
`viewFov` / `verticalFov`. Section 13's fov (cg_fov alone, 64.4° vertical) had no `cg_fovScale`.

| What | Value | Source |
| --- | --- | --- |
| Final fov | `max(cg_fovMin, fov x cg_fovScale)`, after the ADS blend, so the sights are scaled too | KisakCOD `cgame_mp/cg_view_mp.cpp:175-204` |
| ADS blend | `(frac - (1 - zoomFrac)) / zoomFrac`, linear from `cg_fov` to `adsZoomFov`; frac 1 is `adsZoomFov` itself (no `min` with `cg_fov`, that is the SP code) | same |
| Aspect | `tanHalfFovY = tan(fov / 2) x 0.75`, `tanHalfFovX = tanHalfFovY x viewAspect` | `cg_view_mp.cpp:451-455`, cod4x `cg_main.c:1188` |
| Screens | stock: 4:3, 16:10, 16:9 only; CoD4X also 21:9, 32:9 | `gfx_d3d/r_init.cpp:3780-3813`, cod4x `r_main.c:976-1024` |
| View model | the same refdef, so the same fov and aspect; own near plane `r_znear_depthhack` 0.1 (world `r_znear` 4) | `gfx_d3d/r_dvars.cpp:617-625`, `rb_tess.cpp:671-686` |
| Gun offset | after the weapon's own position: `origin += cg_gun_x * axis[0] + y * axis[1] + z * axis[2]`, the view's forward, left, up, not faded by the sights | `cgame/cg_weapons.cpp:1610-1613`, `cg_view_mp.cpp:1002-1013` |
| Promod | `cg_gun_x = 0.2 x PROMOD_GUN_X`, stat 0..5, 0 unless changed; no `cg_gun_y / z`; `cg_fovscale` 1 / 1.05 / 1.1 / 1.125 | `promod/client.gsc:155`, `:58-69`, `_quickmessages.gsc:342` |

The demos confirm it: of 39, three hold the recorder's `setclientdvar` (Match_mp_cluster_jOZum75b, Match_mp_strike_JsjiwJTx,
Match_mp_strike_nxzWi1lO), all with `cg_fovscale 1.125` and `cg_gun_x 0`.

Also: the recorder's sights fraction is no longer forced to 0 during reloads and other actions (`viewanim.js`): the player state's
fraction falls by itself, so the zoom leaves at the game's pace instead of snapping. An action cut short now fades into the idle
instead of popping 11-16 units in one frame. The engine's own transition time is 0 (`cg_weapons.cpp:797`); the viewer keeps its 0.12 s
fade. The view model's near plane went from 0.5 to 0.1.

Not replicated: the fov 90 of `PM_INTERMISSION` and 55 of turrets (the first-person camera does not model them). A browser window
has any aspect, so the real one is used where the engine snaps to its list.

## 20. Maps, player and weapon models: audit and polish (2026-11-04)

Report, tables and measures: [asset-audit-3d.md](asset-audit-3d.md). Still no commits: the folder is no git repository, this log stands in for them.

- `tools/export/xmodel.py` `_order_pass`: references no chain placed, paired by the zone's order (block offsets and stream positions rise
  together, so between two placed materials the unplaced materials and the open references are the same list). common_mp: 378 surfaces
  without a material down to 18: world knife, suppressors, M203 grenade, holograph, foregrip, ironsight, the grenadier AK. All maps exported
  again (`weapons_export`, `viewmodels_export`, `export_maps --force-models`, `--usermaps`); +1 MB.
- `js/view3d/scriptModels.js`: one draw per material (`byMaterial`: a destructible car 48 surfaces, 8 materials); frustum culling; models at rest
  cast from the static shadow maps (`staticChanged` -> `shadows.invalidate()`), only moving ones from the dynamic maps. Frame draw calls on
  mp_crossfire 6263 -> 618.
- `js/view3d/view3d.js` `warmShaders`: everything in the scene, hidden too, compiled shortly after a load, no longer on the first frame that shows it.
- World textures: anisotropy 4 -> 8. New tools: `tools/audit/model_inventory.mjs`, `tools/audit/texture_audit.py`.

## 21. Decisions of 2026-11-09

- Kill feed: a headshot's line shows the headshot icon alone, as the game does (kept; the lists keep weapon and headshot).
- First person shows none of the analysis overlays (`effects.js` `fp`): no kill lines, death crosses, grenade arcs and markers, trails
  or bomb marker. The other cameras and both exports outside first person keep them.
- The Graphics option *First-person weapon* is now *POV weapon* (`graphics.js`; the stored key `viewmodel` is unchanged).
- The bomb waypoints say BOMB: the install is German (BOMBE). `hud_export.py` `drop_last_letter` removes the last letter of
  `waypoint_bomb` / `waypoint_bomb_red` and centres the game's own letters again; the other German waypoints (ZIEL, SCHUETZEN, TOETEN,
  EROBERN) are unchanged.

## 22. Textures of all maps: audit and fix (2026-11-09)

Report: [texture-audit.md](texture-audit.md). Still no commits (no git repository).

- `js/view3d/mapLoader.js` `worldAlpha`, `js/view3d/lighting.js` `gameWorld`: the world's blended materials (the b0 technique sets of common_mp)
  draw colour map alpha x vertex alpha, blended; only the alpha-tested ones without blending cut at 0.5. Every map's ground layers.
- `tools/export/export_maps.py` `share_image_refs` (also run by a full export and `--share-materials`): slots the zone names but the entry
  missed, slots whose image reference another material of the map shares. +3 texture files (16 KB).
- `js/view3d/matinfo.js`, `?matinfo=1`: hover / click names the material and textures of the surface (a decal and the surface under it).
- `tools/audit/material_audit.py`, `tools/audit/texture_audit.py`.


## 23. Floating corpses (2026-11-09)

Report: deox fdDx killed by inf.eS NATHZN (20260903_inf_vs_deox_backlot, R2 01:33) lay at chest height in the air. No new assets.

![before / after: the reported body (first row) and two others](screenshots/corpse-fix-before-after.jpg)

Cause: the parser kept only a corpse entity's first state (`collect.js`), and the viewer froze the body there for the rest of the
round, then moved it by the death animation's root motion itself. The game drops the clone with `TR_GRAVITY` from the feet
(`PlayerCmd_ClonePlayer`: the player's velocity, each horizontal axis clamped to `g_clonePlayerMaxVelocity` 80). The server then
moves it by the animation's delta of each frame, only steps of more than a unit, traced against the world (`G_RunCorpseMove`, `TR_INTERPOLATE`),
and drops it again off a ledge. The reported victim jumped off the stairs: the demo drops him from z 131.7 to the floor at 64.1 in 0.3 s;
the viewer kept him at 131.7. Bodies on level ground were also pushed 30-40 units further than the server moves them.

- `js/c4/analysis/collect.js`, `build.js`: a corpse record holds its entity number and its trajectory on every change, `states`
  [t, trType, trTime, base xyz, delta xyz, yaw] (times relative).
- `js/view3d/animator.js` `corpsesAt`: the corpse where the demo has it. `TR_GRAVITY` is evaluated and `TR_INTERPOLATE` interpolated
  between snapshots, as `CG_CalcEntityLerpPositions` does. The animation's delta is no longer applied by the viewer (the game draws
  a corpse at its origin, yaw only). Once the demo stops sending the corpse, the server's frames are simulated from its last state
  (`simulate`: gravity, the animation's delta of each frame, rays against the render world, the props' collision and the cars).
  A corpse lasts until the round ends or another corpse takes its entity slot. Seen again later, it keeps playing its animation.
- Kills without a corpse entity (fallback): the death animation the game picks for the movetype the victim died with
  (`mp/playeranim.script` DEATH, from the living player's legs animation). The body is dropped from the victim's last position with
  his velocity and simulated like the server's. It stays until the round ends (before: only while the death markers showed). Where the
  exported map has no floor under the position at all, it stays at that height.
- `tools/validate/validate.js`: the corpse movement statistic uses the server's states; the fallback count uses `fallbackOf`.

## 24. three.js r170 -> r187 (2026-11-09)

No git (the user's choice): the r170 files are backed up outside the project; rolling back = copying `vendor/three` and the
files listed here back. WebGLRenderer stays, no build step, everything vendored.

- `vendor/three`: `build/three.module.js` + `build/three.core.js` (r171 split the build; the import map still names only
  `three.module.js`, which imports `./three.core.js`), `examples/jsm/controls/OrbitControls.js`, `LICENSE` from the npm package
  `three@0.187.0` (SHA-512 checked against the registry). The import map is unchanged, so the CSP hash in `index.html` stays.
- `vendor/README.md`, `index.html` (the version comment and its CDN alternative), `README.md`: r187.
- `tools/validate/start3d.html`: expects r187 and three files from `vendor/` (module, core, OrbitControls).
- Breaking changes r171-r187 checked against the code (migration guide, release notes): none needed a code change. The colour
  management is unaffected (every texture `NoColorSpace`, output `LinearSRGBColorSpace`, as before). The shadow maps are the
  project's own, not three's (`PCFSoftShadowMap` removal irrelevant). The meshes with `matrixAutoUpdate = false` (fx.js,
  scriptModels.js, worldWeapons.js) already set `matrixWorldNeedsUpdate` (r185). The six patched chunks (common, fog_vertex,
  opaque_fragment, project_vertex, lights_fragment_end, clipping_planes_fragment) still exist; the injected GLSL uses nothing r187
  removed (`transposeMat3`, Lambert's `packing` include).
- Verification, r170 copy and r187 side by side: 104 fixed views of all 26 maps and 18 demo scenes (first person firing / after a
  kill, follow, grenade, sky, 2D) pixel-identical (at most 0.01 % JPEG noise); every Display / Graphics option (18 controls, 60
  states) identical and without a warning; browser suite 30 / 30 (Chrome, Edge, Firefox, incl. the MP4 export); start3d ok;
  fxhash differs in 11 of 24 moments by at most 0.006 units of a particle vertex (float rounding, the hash rounds to 1/64).
