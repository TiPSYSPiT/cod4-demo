# Validation

> **Note (2026-11-17).** This report is a record: each section describes the project on the day of its test. Since then
> `demos/` holds 67 of the 69 demos in one folder (no `infes/`; `Match_mp_strike_TjLEPKo1.dm_1` and
> `Match_mp_strike_nxzWi1lO.dm_1` are gone, and two of the 67 are the same recording), 26 maps are exported, the tools drive
> Chrome and Firefox and no longer Edge, there is no `?reflections=` parameter (the Graphics option *Specular Lighting* took
> its place), the folders `design-proposals/` and `_review/` named below are not in the repository, and the stored settings' keys
> named below as `cod4demo3d.*` have the prefix `cod4demo.` (`js/app/settings.js` moves the old ones).

All 69 sample demos in `C:\Claude\cod4-demo\demos` (35 in the folder itself, 34 in `infes/`)
were run through the viewer's own parser and checked for plausibility and for the alignment of
the player positions with the 2D background and the 3D map, including the prop models. Run it
again with the dev tool `tools/validate/validate.html`:

```
py tools/serve.py 8766 --directory ..
```

(the folder above the project, so that the site is under `/cod4-demo/`). Then open `http://127.0.0.1:8766/cod4-demo/tools/validate/validate.html?dir=/cod4-demo/demos/`.
The page prints this report. The tables below "Demos" are generated; the text around them is
the analysis.

## Result

| | |
|---|---|
| Demos | 69 parsed, **0 failed**, 0 errors, 11 warnings, 43 infos; 32.8 hours of recordings; parse time 0.14-1.9 s per demo, 0.68 s on average (headless Chrome, all 69 demos in 3 minutes) |
| Kill feed | 11,525 of 11,537 kills (99.9 %) with a weapon icon in the side panel, the 3D kill feed and the MP4 / GIF exports; 12 shown as text (obituaries without weapon and means of death) |
| 3D start | all 69 demos (`tools/validate/start3d.html`): map, props, kill feed with icons, settings; three.js r170 from `vendor/`, one instance, no request to another site |
| GitHub Pages | the 3D map failed only because of the gzip encoding (`Content-Length` compressed): fixed in `js/view3d/data.js`, versioned with `maps3d/manifest.json`, checked with `tools/check_deploy.py` |
| UI redesign | "Minimal / clean" (as cod2-demo): the 69 demos parse and validate as before (the report unchanged), all 69 start in 3D through the new UI, the 9 3D export cases and the 2D MP4 / GIF export pass, the Graphics popover rebuilds the 3D view keeping time and selection; 1920 x 1080 to 390 px wide and 125 % zoom checked - section "UI redesign" |
| 3D module loading | "Failed to fetch dynamically imported module: .../view3d.js" = a file of the 3D chain the server did not deliver (the new `js/view3d/graphics.js` / `js/app/infoHint.js` are not on GitHub yet); the page now names the file and the reason, `tools/check_imports.py` checks the module graph (and `--url` the site) - section "3D module loading" |
| X-Ray | Off / Players / Players + names (Display popover, key X): checked with 6 demos on 5 maps (mp_strike, mp_citystreets, mp_crossfire and the usermaps mp_cluster and mp_backlot_x) at 3 moments each, no error; +0.3-0.6 ms GPU per frame with 8 players; the 69 demos start in 3D, the 9 export cases pass - section "X-Ray" |
| First-person weapon | the 13 weapons of the 69 demos all have their view model, the hands follow the 8 body models (US Marines, Arab); the recorder animated from his player state (`weapAnim`, `fWeaponPosFrac`), the others from their events; aiming down the sights with the zoom, the sniper scope, the knife (151 knife kills, 12 knife rounds), the crosshair; seek = play, no doubled shot at 0.5-4×, no flicker, in the MP4 export, Edge and Firefox; +0-0.6 ms GPU - section "First-person weapon" |
| Sound defaults | on at 30 % without a saved choice, a saved off / volume kept; the audio context made in the first click, so after opening a demo the sound plays without another click (Edge, Firefox) - section "First-person weapon" |
| Maps | mp_strike 23, mp_backlot_x 17, mp_crash 11, mp_cluster 8, mp_crossfire 5, mp_citystreets 5 (all S&D, Promod, CoD4X protocol 21) |
| Kills | 11,537 in total, 10,062 in the live match; **0 duplicates**; **0** players killed twice in one round without being alive in between; of 2,379 deaths visible in the positions (alive → dead flag), **3** have no killfeed entry within 1 s |
| Rounds | 1,391 match rounds; in every demo the round wins add up to the final score and agree with the server's team scores |
| Bomb | 520 plants, 98 defuses, 67 explosions |
| 2D | no position outside the compass rectangle of the demo (config string 823) on any map; the rectangle matches `assets/maps/maps.js` on all 6 maps |
| 3D | 83-88 % of all live positions stand on a world or prop surface (±6 units), 1.0-2.6 % on props (dumpsters, cars, crates, sandbags ...), none outside the 3D map |
| Animations | on 1.59 M samples of living players the animation is the game's own (legs / torso of the sample) in 100 %, its stance matches the stance flags in 99.9 %; every firearm held has a weapon model; 11,531 of 11,532 deaths are animated, 11,348 with the demo's corpse entity |
| Sky, effects | the sky cube on all 23 maps; 952 ambient effect placements on the 21 stock maps, all with their definitions; all 59,318 effects the demos record have a definition; 243,837 shots traced as the game's client guesses them (the frame before the shot's snapshot, the recorder's command time as the seed, other players from their weapon's `tag_flash` with the guessed spread - ADS by the legs animation -, the recorder's own shots with its player state's spread) against the world, the props' collision, the cars where they stand and the players' hit boxes in their animated pose (84.4 % leave an impact effect, 16.0 % of the hits on props, 6.8 % on cars, 4.4 % of the shots stop at a player, 3.5 % pass through a wall or a car); the effects at a demo time do not depend on how the view got there |
| Script models | 5,109 script entities in the 69 demos (summed per demo), 1,192 linked to the map's `script_model` entities, 553 destroyed during the demos (the cars), shown in the state the demo records; 0.5-1.3 % of the positions stand on one (the cars), "still in the air" down from 3.5-4.6 % to 2.9-4.0 %; every model the stock files hold is exported (only Promod's own sandbags, corkboard and camouflaged weapons are missing); 6.8 % of the traced bullet hits land on a car; the brush models (`script_brushmodel`) have no render geometry on any map |
| Sound | 1,779,204 sound events with an alias: 99.9 % of 244,004 shots, 100 % of 612,909 footsteps, 96.7 % of 258,836 traced world impacts (the rest: exits of large-calibre bullets - more of them now that bullets pass through cars -, which the game plays as silence), bullets passing by the camera (whizby, checked against the game's rule), master / slave ducking and random start points as the game's sound system, 100 % of 48,672 server sound events, 90.5 % of 6,636 local sounds (the rest: Promod's own `promod_planted` ...); the audio files of all aliases a demo can play decode (0 failures); the MP4 export's sound track decodes to the video's length (AAC in Chrome / Edge, Opus in Firefox), the WebM fallback's Opus track too |
| Lighting | 98.2 % of the player positions lit from the light grid; 632,287 sight traces of flagged grid points against the collision model (55.0 % blocked, 3.4 % of the positions lit differently than without traces); reflection probes (the game's cell rule: every position inside a DPVS cell), normal / specular / detail maps, the lightmap direction, the lamps (159 on 11 maps) with their shadow maps, the light grid's full 4 × 4 × 4 blocks and the sun shadow map (two partitions) on all 23 maps with the formulas of the game's compiled shaders; no demo sends fog |

**The 2D background, the 3D world and the props line up with the player positions on all six
maps.** A wrong offset, scale or rotation would leave next to no position on a floor. The rest
are players in the air (jumps peak around 39 units, see the height table) or standing on
surfaces that are not drawn. Checked on the most frequent "standing still in the air" spots
against the collision geometry of cod4-ff:
- mp_strike (1728, 192, 51) and (384, 1216, 49): a `playerclip` surface exactly under the feet
  (invisible clip brushes over stairs and terrain)
- mp_backlot_x (-384, 1152, 122): `playerclip`

Visual check: the 2D view (rotation 0°) and the 3D view straight from above, same moment:

| mp_crash 2D | mp_crash 3D (with props) |
|---|---|
| ![crash 2D](validation/crash_2d.jpg) | ![crash 3D](validation/crash_3d.jpg) |
| **mp_cluster 2D** | **mp_cluster 3D** |
| ![cluster 2D](validation/cluster_2d.jpg) | ![cluster 3D](validation/cluster_3d.jpg) |

## Player models (3D, "Players: Models")

Each player's body and head come from the demo itself (client state `modelindex` /
`attachModelIndex`). On all six maps the teams play USMC vs Arab OpFor and swap factions at
halftime. In all 69 demos, every one of the 692 playing clients has a model, and every body / head
used is exported (`maps3d/_characters`, 42 models from the 23 map zones, 6.3 MB).

**Ground and height**, measured on the skinned meshes (lowest and highest vertex, three models):

| Stance | Lowest point | Top | Game (bounding box) |
|---|---|---|---|
| stand | -0.1 … 0.0 | 71.4 … 72.6 | 72 |
| crouch | -0.6 … 1.4 | 54.1 … 55.3 | ~50 |
| prone | -0.3 … 1.3 | 26.5 … 27.7 | ~30 |

The character stands at the player's origin, which is on a floor for 83-88 % of the samples
(table above), so the models stand on the map, neither floating nor sinking. Facing is the
view yaw; the model's own forward axis is +X, the same as the game's. Prone close-ups on all six
maps, each at the first live prone moment of a demo (ring = player origin):

![prone players](validation/players_prone.jpg)

Stances (USMC from the front, Arab OpFor from the side): stand, crouch, prone:

![stances](validation/players_stances.jpg)

**Performance** (NVIDIA T400, 1600 × 1000, overview camera; one frame = update of all players
incl. poses + render):

| Map | Simple | Models (players of the demo) | Models, 40-41 characters (full lobby test) | Loading the models |
|---|---|---|---|---|
| mp_strike | 1.14 ms (8 capsules) | 1.36 ms (8 models, 59k triangles) | 2.84 ms | 294 ms |
| mp_crash | 1.43 ms (9 capsules) | 1.72 ms (9 models, 68k triangles) | 2.93 ms | 242 ms |

A model costs about 0.03 ms per player per frame; 40 characters fit in 3 ms, far within one
frame at 60 fps. Every model is loaded once and its geometry and materials are shared; each
player has its own bones.

## Player animations (3D)

In "Players: Models" the characters play the game's own animations (242 animations of
`common_mp.ff`, `maps3d/_characters/anims*`) and hold the world model of their weapon (52 models,
`maps3d/_characters/weapon_*`). Everything is computed from the demo time, so seeking, pausing
and the playback speed give the same frame (`js/view3d/animator.js`).

### The game's animation state (Phase 3)

Every player sample carries the legs and torso animation the game played (`legsAnim` /
`torsoAnim`: indices into the game's player anim tree, rebuilt by `tools/export/animtree.py`). The
legs animation drives the whole body, a torso animation (fire, reload, melee, grenade) the upper
body over it; corpse entities play the server's death animation until the round ends. How the
indices were mapped to names and checked against the demos (stance flags, speeds, fire / reload /
melee / jump events) is in `docs/findings.md` ("Animations (Phase 3)").

Over all 69 demos (generated table "Player animations" below): all 1.59 million samples of living players are driven by the game's animation state (also the recording player's 278,000); the movement-based fallback is never needed. The legs animation's stance matches the stance flags in 99.9 % (1.42 million samples without jumps, mantles, deaths and hit reactions). A torso animation plays in 10.8 % of the samples (reload 45 %, fire 36 %, grenade 18 %, melee 1 %). Of 11,532 deaths, 11,348 are shown with the demo's corpse entity, 183 (kills without a corpse entity in the demo) with a clip chosen from the movement, one not at all (no victim position). In all 520 bomb plants the planter holds the bomb case; 442 crouched or prone plants play `pb_crouch_bombplant` / `pb_prone_bombplant`, while for the 78 standing plants the server sends `pb_stand_alert`, not `pb_stand_bombplant` - the viewer shows what the game played.

In the viewer (`FPS_324092_mp_strike_pdy1`): a rifle reload while running (torso animation over
the legs), a jump with the Desert Eagle (pistol set), a grenade throw with the R700, a corpse
with the server's death animation:

![game animations](validation/players_game_anims.jpg)

### The game's blending and angle controllers

Since the next-steps update the players also blend and turn like in the game
(`js/view3d/animator.js`, `js/view3d/controllers.js`; how the game does it is in
`docs/findings.md`):

- **Blend times** of every animation change from `mp/playeranim.script` (`blendtime`, 30 ms for
  firing) or the game's rule by movement (120 / 170 / 250 ms) and stance (at least 400 ms), linear
  and chained; a moving loop continues at the normalised time of the moving loop before it and
  plays at the game's rate (measured speed / the animation's move speed, clamped like
  `BG_RunLerpFrameRate`).
- **Corpses** already lying when the recorder first saw them show the death clip's end pose.
- **Angles**: legs yaw with the game's tolerance (20°) and swing speed, torso yaw and pitch, the
  controller bones `back_low`, `back_mid`, `neck`, `head`, `pelvis` and the root, lean from the
  entity's `leanf`, the prone slope from `fTorsoPitch` / `fWaistPitch`. Simulated along the
  samples (16 ms steps, checkpoints every 10 samples), so a demo time always gives the same pose.

Looking down (side view) and leaning right (front view), each without / with the controllers;
with them, the back bends by the view pitch and the rifle follows the view while neck and head
keep the head level (the MP models have no `back_up` bone, which the game skips as well), and the
torso rolls into the lean:

![controllers](validation/players_controllers.jpg)

Over all 69 demos (generated table "Player animations" below): 1.59 million samples, no
non-finite controller angle; the legs point within 5° of the view in 43.5 % of the samples, 5-20°
off in 29.1 %, 20-45° in 19.9 % and more than 45° (running sideways) in 7.5 %; 13.7 % of the
samples lean, 1.2 % lie prone on a slope; the spine pitches at most 85° (the view pitch limit).
Frame-by-frame probe over all demos (as in the flicker check below): no model / capsule flips, no
degenerate skeletons, no reversing pose jumps, nothing moves while paused. Cost: simulating the
controllers of all players takes 0.07-0.09 ms per frame, applying them to the bones ~0.003 ms per
character; a seek to a new place simulates the players' current lives once (22-41 ms in total).

### The game's model lighting

Players, their weapons, corpses and props are lit like in the game (`js/view3d/lighting.js`):
the map's light grid (`maps3d/<map>/lightgrid.bin`, decoded by `tools/export/light_grid.py`;
every grid point of all 23 maps decoded exactly once) at the lighting origin - the player's
origin raised by 32 / 20 / 12 units by stance, the centre of a prop's bounds - trilinear between
the 8 surrounding grid points with the game's suppression of flagged points (traced against the
map's collision model, below), the game's default colours above / below the grid, plus the sun
where the grid sees it. `?lighting=scene` in the URL shows the old scene lighting for comparison.

Scene lighting (left) / the game's lighting (right): a player on a sunlit roof of mp_crash
(above the light grid: the game's open-sky default) and in a dark room of mp_strike:

![model lighting](validation/players_lighting.jpg)

Over all 69 demos (generated table below): 98.1 % of the player positions are lit from grid
points, 1.7 % by the open-sky default above the grid, 0.2 % by the default below it; 50.8 % are in
the sun (the game's choice of the primary light; 51.6 % when only the sun was considered); no position is unexpectedly dark. The props' lighting is computed once when the map loads.

**Sight traces.** Grid points the game checks with a sight trace (`needsTrace`) are traced against
the map's collision model (`maps3d/<map>/sight.bin`: the world brushes and terrain / patch
triangles that block `CM_BoxSightTrace` with the game's mask). Checks: a vertical trace through
the middle of every tested map is blocked, one above the map is free; on mp_strike, mp_crash,
mp_carentan and mp_showdown 56-68 % of the traces from random positions are blocked. Over the 69
demos 8.2 % of the player positions have such grid points; of their 606,144 traces 54.6 % are
blocked, and the lighting of 3.4 % of all positions changes against the earlier rule (every
flagged point blocked). 1-2 µs per lookup.

**The game's own shading formulas.** The fast files hold the game's compiled shaders (614 pixel and
236 vertex shaders on mp_strike, named after their HLSL sources: `lm_*` world, `lm_sun_*` the
sun's surfaces, `lm_sm_sun_*` with the sun shadow map, `lp_*` models; `tools/export/d3dshader.py`
disassembles them). The world, the props, the players and their weapons are now shaded by their
formulas (`docs/findings.md`, "The game's shaders"): the two lightmap layers with the light direction
of their alpha channels and the normal map, the sun on the sun's surfaces (primary lightmap ×
sunDiffuse × N·sun), the light grid × 2 plus the sun for models, the probe reflection (rgb × alpha:
a quarter of what the earlier estimate used) and the sun's highlight. The earlier lightmap
composite (`lerp(A, B, primary) × 2`) remains for `?lighting=scene` and blended decals.

mp_strike, a corner with a dumpster - the earlier estimates (left), the scene lights (middle), the
game's formulas (right; the shutter under the arch gets the lightmaps' directional light):

![the game's shaders](validation/world_game_shading.jpg)

**Normal / specular maps and reflection probes.** Materials with a normal map shape the light of
players, weapons, props and the world; with a specular map they add the sun's highlight and the
reflection of the map's reflection probes (props: the probe of each placement; players: the probe
the game picks, the nearest probe of their DPVS cell - every player position of the 69 demos is
inside a cell, and the pick differs from the earlier "nearest probe a sight trace reaches" at
47 % of them; the world: the probe of each surface). The probes' face orientation was measured
(`tools/probes/orient.html`: renders of the world from each probe origin correlate best with the
identity mapping, r = 0.61-0.86 on every probe with structure). `?maps=off` drops the maps,
`?reflections=off` only the reflections.

mp_strike, reflections off (left) / on (right) - the roller shutters, windows and the metal door
reflect their probe:

![world reflections](validation/world_reflections.jpg)

A player with the maps off (left) / on (right):

![player maps](validation/players_maps.jpg)

**Sun shadow map.** As the game's `lm_sm_sun` / `lp_sm_sun` shaders: on the world the sun stays off
where the baked visibility (primary lightmap) is 0, elsewhere the shadow map decides; on models
the shadow map replaces the light grid's sun visibility; 4 taps, fading to the baked values at the
map's edge. 2048² over 2,400 units around the view; the world and the props render into it only
when it moves, the players, their weapons and the corpses every frame. Checks: with all casters
the dynamic building shadows on the ground match the baked ones; with no casters at all the
ground equals the baked lighting (this found the lossy primary lightmap: WebP noise had turned
exact zeros into 1-3 / 255 - now exported lossless). `?shadows=off` to compare.

![sun shadows](validation/players_sun_shadows.jpg)

**The light grid as the game reads it, lamps, detail maps, fog.** Models now sample the grid's full
56-colour block (a 4 × 4 × 4 3D texture per player, one atlas for all props) at the game's lookup
position; the primary light is chosen and weighted like `R_GetLightGridSampleEntryQuad` /
`R_LightGridLookup` (the sun or a lamp). The map's lamps (159 on 11 maps, from the `ComWorld`)
light the world's lamp surfaces and the models near them with the game's falloff ramp and spot cone.
Detail maps on 26 world and 24 prop materials. The fog the server sent: none in any of the 69
demos (config string 9 is "0"), so the viewer draws none, as the game does. A lamp corner of
mp_strike, lamps off (left) / on (right):

![lamps](validation/world_lamps.jpg)

**Far partition and lamp shadow maps.** The sun's shadow map has the game's second, coarser
partition (4 × the extent: 9,600 units, the near map fading into it, it into the baked shadows),
and the lamps cast shadows: the 4 lamps the game would pick for the view (its score, 1 s fade) get
a 512² map from the light; players, props and the world cast into it. mp_crossfire, a player under
a market-hall lamp, shadows off (left) / on (right):

![lamp shadows](validation/players_lamp_shadows.jpg)

GPU time per frame (WebGL timer query, median of 60 frames, 1600 × 1000, NVIDIA T400, overview of
the whole map, players as models; this GPU's results vary by about ±1 ms between runs):

| Map | Game shading + shadows | `?shadows=off` | `?maps=off&shadows=off` | `?lighting=scene` |
|---|---|---|---|---|
| mp_strike | 7.2-7.4 ms (+ grid volume and lamps: 8.9-9.8 ms; + far partition and lamp shadows: 10.0 ms) | 6.3 ms (later 7.9-8.2 ms) | 3.5 ms | 2.5 ms |
| mp_crash | 9.1-9.3 ms (+ grid volume and lamps: 7.9-9.9 ms) | 5.6 ms | 2.7 ms | 2.0 ms |
| mp_crossfire (38 lamps) | 9.4-9.6 ms (all shadow maps) | 7.2-7.6 ms | | |

Per pass (mp_crash): the moving casters 0.5 ms per frame, the static casters 2.0 ms when the map
moves, the main render with the shadow lookups 6.0 ms. The normal / specular maps cost 2-3.5 ms
(on mp_strike in a street view: world reflections +0.7 ms, props +2.3 ms). The first version of
the maps - every grid-lit material per pixel with the lighting in flat varyings - took 9-12 ms;
materials without maps are therefore lit per vertex, and per-pixel props read their placement's
lighting from a small data texture. An earlier note said the game's lighting cost nothing
measurable: that was CPU time.

### The map's sky and ambient effects

**Sky.** All 23 maps have their sky cube (`sky.webp`, 5.4 MB in total). Checked on mp_strike: the
faces join without seams, the skyline of the cube continues the map's horizon, and the side
towards the sun is the hazy one. Towards the sun (left) / away from it (right):

![sky](validation/map_sky.jpg)

**Ambient effects.** `fx.json` on all 21 stock maps (2.5 MB in total; the usermaps mp_cluster and
mp_backlot_x have no createfx file / no placements): 952 placements, every one with its
definition, 107 different definitions (with the effects their runners start). On mp_strike the
exporter resolves every material reference of the effect definitions (37 of 49 references; the
others point to XModel assets, which are not drawn, and one effect name of a runner of
`dust_wind_fast`). Materials without a colour map after the export: `gfx_ash_fallout` (its image is a
reference; drawn as a soft dot) and `gfx_spotlight_beam` (a wavelet-compressed image the decoder
cannot read). mp_strike, the burnt-out car of `fire/firelp_small_pm`, effects off (left) / on
(right):

![effects](validation/map_effects.jpg)

- Seeking: the particles at a time are the same whether the view arrives there by playing,
  jumping forward 37 s or back 2 min (compared value by value, 202 sprites).
- CPU (`AmbientFx.update`, all placements of the map, camera at a placement): 0.2-0.8 ms per frame
  on mp_strike, up to 1.2 ms on mp_overgrown (insect runners) and 0.9 ms on mp_cargoship (rain);
  100-430 sprites near a placement.
- GPU (NVIDIA T400, 634 × 463, WebGL timer query): +0.9 ms (hallway smoke), +1.2 ms (dust
  spirals), +2.3 ms (fire with its large smoke and mist sprites) over the same view with
  `?fx=off`. The cost is the overdraw of large transparent sprites near the camera, as in the game.

### The demo's effects

Explosions, smoke grenades, flashbangs, blood, muzzle flashes and the bullets' impacts on the world
(traced like the game's client, through thin walls as the game's penetration table allows) on mp_strike - smoke grenade 4 s after it popped, frag grenade
120 ms after, bullet impacts on a concrete wall, a muzzle flash with its light:

![demo effects](validation/demo_effects.jpg)

Over all 69 demos (section "Effects of the demos" below): all 59,318 demo effects have a
definition (mp_citystreets and mp_overgrown load again, the burning barrels' effects are exported;
812 bullet hits on players fall on an empty table entry - fatal headshots, where the game plays
nothing either), 99.5 % of 245,635 shots with a muzzle flash, 243,628 shots traced against the world
and the props' collision surfaces (99.4 % hit something, 15.3 % of the hits are props, 85.3 % leave
an impact effect, 1.9 % pass through a wall: 5,333 exit effects; 0.060 ms per trace with the
penetration traces, 155-592 ms to build the hierarchy). No demo has a rocket or launched grenade
(Promod matches): the trails were checked with a synthetic rocket. CPU for the effects up
to 1.3 ms per frame with 1,100 sprites; GPU (T400, 1024 x 768) about +0.8 ms for the sprites and
+0.2 ms for a light.

Debris and bouncing - a frag grenade on wood on mp_citystreets, 350 ms after the explosion: the
splinters (`fx_wood_splinter01/02`, models of `common_mp.ff`) fly out of the fireball, bounce off the
cobbles and come to rest (in the shade of the awnings here, lit by the light grid):

![debris](validation/demo_debris.jpg)

Colliding elements are simulated once (traces every 50 ms of their life; glass shards: 1-2 bounces,
at rest after 0.6-1.1 s), at most 60 per frame; at that explosion (600 sprites, 37 debris models,
about 100 simulated elements) the first frame takes 13-36 ms, later frames 1.5-2.5 ms CPU (the
in-app pane, timings noisy).

### The map's script models

An exploding car on mp_strike (`20260903_inf_vs_deox_strike`, round 9): one second before (the
destructible model) and three seconds after (burnt out; the server swapped the model and moved it
with four trajectories in 1.2 s). The grey spheres are the smoke grenade markers (effects off for
the picture):

![exploding car](validation/script_car.jpg)

The cars stop bullets with their collision surfaces where they stand at the shot: a segment through
the car above's spawn hits it 85.7 units in front of its centre on `paintedmetal`; over all 69 demos
6.8 % of the traced bullet hits land on a car (section "Effects of the demos"). None of the maps'
brush models (`script_brushmodel`: the gametypes' objects) has render surfaces - nothing is missing
there.

Over all 69 demos (section "Positions" below): 0.5-1.3 % of the positions stand on a script model
- nearly all on the cars, intact or burnt out -, which were "in the air" before. The cars are drawn in
the state the demo records; a car destroyed in one round stands intact again after the next round
start (`map_restart`), also when the recorder did not see it then.

### Sound

The sound coverage over all 69 demos is in the section "Sound" below. Checked on mp_strike
(`20260903_inf_vs_deox_strike`) with the offline renderer (`SoundSystem.render`, 10 s around a car
explosion, a fixed listener 400 units from the car): 421 sounds - footsteps and gear rattle of the
running players, AK-47 and Remington shots with their reload / rechamber, grenade bounces and
explosions on their surfaces, bullet impacts, the car's explosion, flare-up and breaking glass; the
render takes 3 s for 10 s of sound (48 kHz stereo), the loudness (RMS per 0.5 s) between 0.09 and
0.78. Live, in the Chrome pane: the first shot after switching the sound on plays at the attenuated
volume (0.11) and to the side the shooter is on. The ADPCM round trip of the export (Python encoder,
the reference decoder): 22 dB SNR on a mortar hit, 33 dB on an engine loop, the exact sample count.

Bullets passing by (whizby): 92 shot lines of other players in 30 s of mp_strike; for one 1,662
units long, a listener 100 units beside its middle hears `whizby`, at 200 units nothing, 30 units
after the muzzle nothing, 20 units past the impact nothing, and the shooter himself (first person)
nothing - the game's `WhizbySound` rule (64 units after the muzzle and before the end, 140 units
around the path).

Ducking and random starts (FPS_324092_mp_strike_pdy1): a footstep (`step_run_dirt`, slave, 0.85)
plays at 0.319 and at 0.271 while a master sound (`breathing_hurt`) plays - the lerp follows the
masters at 500 ms per full swing, in the live playback and the export; the looping
`fire_barrel_small` (random start) starts 2.944 s into its 6.11 s, a whole number of 128 ms steps.

Players as obstacles (section "Effects of the demos" below): 4.4 % of 243,837 traced shots stop at a
player's hit boxes (the game's bone boxes in the player's animated pose - all 10,693 stops) and leave
no impact there; 28.3 % of the 19,939 flesh impacts the server sent have a traced shot of the same
shooter within 100 ms that a player stops. The shots are traced from the client's view: the frame
50 ms before the shot's snapshot, seeded with the recorder's command time, other players from their
weapon's `tag_flash` with ADS guessed from the legs animation (42.1 % of their shots), the
recorder's own 39,272 shots with its player state's spread, eye and lean - 41.5 % of the server's
5,448 flesh impacts of those match, 23.3 % of the other players' 14,491. Step by step on
FPS_324087 / 89 / 92 (568 flesh impacts): the snapshot's view with hip spread 91 matched, + ADS 104,
+ the client's frame and seed 115 (a lag of 0 ms: 107, 25 ms: 112, 100 ms: 118), + the muzzle 110,
+ the recorder's own shots from its player state 126 (its own: 53 of 121). The hit-box muzzle and
the drawn weapon's muzzle flash are the same point (0 units; FPS_324092, 120 s: 24-28 units ahead of
the eye, 0-26 below). Earlier, from the snapshot's view: 3.7 % / 22.9 % (the boxes in the stance
pose: 3.6 % / 22.2 %; a capsule per player: 4.3 % / 24.8 % - the bone boxes are thinner). With `?shots=server` a shot ends at the server's flesh hit of its shooter (within 100 ms): on FPS_324092 the 284 such shots of 1,713 draw 108 impact effects instead of 227 (no wall impacts behind the victims). The posed hit-box skeleton and the
drawn character agree exactly (head, pelvis, wrist and knee bones 0 units apart; FPS_324092, 120 s). The boxes' heights: the helmet box at 69 units standing, 51 crouched, 24 prone; a
ray at chest and head height hits, 80 units up and above a prone player misses. On FPS_324092 the server's hit
points lie a median 1.1° (19 units at a median 904 units) off the line traced from the snapshot's
view angles; 56 of its 144 flesh impacts were killing shots, whose victim the snapshot already
flags dead (counted as alive at the shot now: 30 instead of 20 matched).

### Movement-based fallback (Phase 2)

For samples without animation state (none in the sample demos), the clip is chosen from the
movement:

- **Locomotion**: ground speed and direction (relative to the view yaw) from the positions
  ±150 ms around t. Idle / walk / run / sprint (stand), crouch run, prone crawl; forward / back /
  left / right are blended by the direction. The cycle phase is the distance walked divided by
  the clip's stride, so the feet keep pace with the ground.
- **Stance changes** cross-fade over 250 ms (450 ms into / out of prone).
- **Deaths**: from the kill on, a death clip by stance (running > 150 u/s → a running death),
  the same clip for the same kill every time; the clip's root motion moves the body, up to
  125 units away from the death cross (as in the game). Shown as long as the death markers
  (5 s).
- **Bomb plants**: the planter (from the "planted the bomb" event) plays the plant clip of
  their stance in the 5 s before the plant, while standing still.
- **View pitch** bends spine, neck and head on top of every clip.

**Decoding checks.** All 1,042 XAnimParts of `common_mp.ff` decode with every data stream used
up exactly (a byte-exact check of the layout; the name scan's 26 other hits are shader constants
and menu names, not animations), 234 of them with root motion. The root motion gives the speeds of the game:
run 184-189 u/s (`g_speed` 190), sprint 281, crouch run 91-126, prone crawl 22-27, walk 74-94.
`pb_crouch_death_falltohands` holds the same data as `pb_crouch_death_clutchchest` and is left
out. Clips sampled with the dev tool `tools/characters/preview.html?anims=…&time=…&weapon=…`
(idle, walk, run, sprint, crouch run, prone crawl, death):

![clips](validation/players_clips.jpg)

In the viewer (mp_strike, `FPS_324092_mp_strike_pdy1`): running in the knife round, a strafe
walk with the R700, a death in mid-fall, a prone crawl between crates:

![animated players](validation/players_animated.jpg)

**Performance** (NVIDIA T400, 1600 × 1000, overview camera, 10 living players, time with the
most players alive; one frame = player update incl. animation + render):

| Map | Simple | Models, static poses (Phase 1) | Models, animated + weapons (Phase 2) | Models, the game's animations (Phase 3) | Loading models + animations (Phase 2 / 3) |
|---|---|---|---|---|---|
| mp_strike | 1.08-1.33 ms | 1.38-1.58 ms | 2.0-2.6 ms (84k triangles) | 2.08 ms | 410-550 / 765 ms |
| mp_crash | 1.14-1.17 ms | 1.38-1.44 ms | 1.97-2.13 ms (83k triangles) | 1.99 ms | 365-430 / 519 ms |

Phase 3 loads the clips a demo uses (129-144 clips in 95-109 files on three checked demos) when *Models* is switched
on; per frame it costs the same as Phase 2.

Animating costs ~0.07 ms per character (three.js `AnimationMixer`, ~110 tracks per clip, up to
6 blended clips). Full-lobby test with 32 extra animated characters with weapons (42 in total,
1.2-1.5 M triangles, 800 draw calls): 8-12 ms per frame, of which animation 2.2-2.4 ms and the
GPU render 5-8.6 ms; weapons add ~1.5 ms. The same lobby with static poses and no weapons:
8.2-8.4 ms - the extra characters' triangles dominate on this GPU, not the animation. The
numbers vary between runs by ~30 % (the T400's clock).

## Bugs found and fixed

| Bug | Where | Fix |
|---|---|---|
| Vertical traces missed floors (spawn points "without a floor" on mp_manorhouse and mp_marketcenter, 6 on mp_strike): for a ray that does not move along an axis the slab test computed 0 x Infinity = NaN when the ray lay in a box face - a ray through a vertex column of grid-aligned floors skipped the box with the floor (also the debris falling straight down, the bullet traces in such a face) | `js/view3d/trace.js` | an axis without movement: the start inside the slab, no division |
| **3D map data failed to load on GitHub Pages** ("Invalid typed array length: 932169", no props, no player models): Pages serves the files gzip-compressed, `Content-Length` is the compressed size (world.bin of mp_strike: 3,226,966 of 13,018,860 bytes); the loader sized its buffer from it and stopped reading at the first chunk that did not fit - 3.6 MB arrived, the 932,169 floats of the positions did not fit. Locally (`py -m http.server`, no compression) it worked. The deployment itself was right: all 6,233 data files and the code identical to the local ones (the JSON only with LF instead of CRLF) | `js/view3d/mapLoader.js` (fetchWithProgress) | `js/view3d/data.js`: binaries read as a stream into chunks, their length checked against the manifest / the header; `maps3d/manifest.json` with `?v=<hash>` for every data file; clear errors for 404, HTML pages, LFS pointers, wrong lengths, views outside the buffer; `tools/check_deploy.py` |
| Black panels in front of mp_citystreets' mosque: the floodlights' beam sprites (blend `invdestcolor/one`, an RGB texture: a light cone on black) drawn with normal blending; also the fire-ball atlases; `srcalpha/one` not additive, the 2x multiply decals half as bright, script models' blends ignored | `js/view3d/fx.js`, `mapLoader.js`, `props.js`, `characters.js` | `js/view3d/blend.js`: the game's blend factors exactly for every renderer, the framebuffer's alpha kept; a texture that fails to load is drawn neutral grey with a warning |
| A beige surface floating in the archway at mp_strike's bombsite A (and a TNT bomb at B, 14 objects on mp_citystreets): the bombzones' brush models (`solid` 0xFFFFFF = SOLID_BMODEL, the index is the inline model's) named after config-string XModels; they also stopped traced bullets | `js/c4/analysis/collect.js` | such an entity is named `*index` and not drawn (`CG_ScriptMover`: `R_GetBrushModel`) |
| `wc/caulk_shadow` (mp_bloc, mp_broadcast, mp_cargoship, mp_cluster) and `wc/aa_default` (mp_showdown) drawn: technique sets without a lit or emissive technique, which the game's scene never draws (`TECHNIQUE_UNLIT` only with r_fullbright) | `tools/export/export_maps.py material_style` | `noDraw`: hidden, no shadow; audit status `non-render`; the five maps re-exported |
| "The 3D view could not be started: Cannot read properties of undefined (reading 'Overlay') ... three.js is loaded from a CDN": `view3d.js` used the global `C4.killfeed`, which only a new `<script>` tag of `index.html` loaded - a cached older `index.html` (the dev server sends no cache headers) lacked it; the message blamed the CDN for every error | `js/view3d/view3d.js`, `index.html`, `js/app/main.js` | the modules import `js/c4/ui/killfeed.js` themselves; `main.js` tells three.js failures (the file / the network) from the view's own errors (with the message, the stack in the console); three.js r170 from `vendor/` |
| Trees with grey blocks instead of leaves, palms with flat brown trunks, untextured car paint, chairs, balconies and 15 world materials: a material using an image an earlier material loaded holds a reference, which stayed unresolved (85 assets on the 6 demo maps) | `tools/export/image_refs.py`, `cod4ff/images.py` | the image fields and insert slots are placed in the virtual block like the models' material handles; a reference resolves to an image of the slot's semantic (docs/asset-audit.md) |
| Black cards next to trees: shadow-caster-only materials (`mc/mtl_tree_shadow_caster`) drawn in the colour pass | `export_maps.py technique_class`, props / world / characters | `shadowOnly`: hidden, still cast in the shadow pass |
| Foliage without its tint and shading: the models' vertex colours were not exported (154 assets) | `props_export.py`, `characters_export.py`, `props.js`, `characters.js` | `color` sections, multiplied in like the game's `lp_*` shaders |
| Ground decals drawn as whole patches: their alpha is the vertex colour's (`lm_*_t0*`: colour alpha x vertex alpha >= 0.5) | `lighting.js gameWorld`, `mapLoader.js` | `vertexAlpha` groups cut like the game |
| Normal maps written without the swizzle (x in alpha) and 182 colour maps at 256 px: `TextureCache.get` overwrote its `kind` parameter | `tools/export/export_maps.py` | variable renamed, the entries written again |
| Black bands under multiply decals, dark fringes on leaves, altered lightmap colour: transparent texels lost their colour (premultiplied resize, WebP without `exact`) | `tools/export/export_maps.py` | colour and alpha resized apart, `exact` for textures with alpha and the secondary lightmaps |
| Grey surfaces of canopies, corrugated metal and car parts: unresolved material handles (91 assets) | `props_export.share_materials`, `characters_export.py` | the same model's material from another map's zone (464 surfaces) |
| `me_roof_sign_03`'s I-beam frame grey (mp_citystreets) and 6 other surfaces: a material handle no chain explains, and no other zone has the same model | `props_export.share_materials` | the material of a geometric twin - a surface of another model with the same triangles and UVs (`materialTwin`) |
| Black bands along walls: the multiply decals multiplied the canvas's alpha too, and the page showed through (three.js's canvas always has an alpha channel) | `mapLoader.js`, `props.js`, `fx.js` | multiply blends keep the framebuffer's alpha (`blendSrcAlpha` zero, `blendDstAlpha` one) |
| The yellow sedan's paint and other materials unresolved: a model a few bytes off its chain's calibrated base (an alignment guessed wrong inside it) missed every reference to its inline materials | `tools/export/xmodel.py resolve_handles` | the one shift within ±16 bytes that explains the model's references (+74 to +250 handles per map, none changed) |
| Signs and facades without texture: the image's name is a reference to the model's name string | `image_refs.py`, `xmodel.py` | the model layout places the strings too |
| Perk icons and some effect sprites missing: wavelet-compressed IWIs could not be decoded | `cod4ff/wavelet.py` | the game's decoder ported, its tables read from the user's iw3mp.exe |
| A grey haze with debris on the ground around a telegraph pole (mp_strike's deox spawn; mp_crash, mp_showdown, mp_convoy): `dust/dust_wind_fast`'s runner fired a guessed effect that loops forever every 500 ms, so the endless dust effects piled up | `tools/export/fx_export.py guess_references` | a looping runner never gets an endlessly looping effect; the fallback guess is the zone's otherwise unused definition (`dust/dust_ground_gust`, a one-shot gust) |
| Untextured or guessed materials where another map's zone resolved the same material (19 materials over the 23 maps; 24 name guesses confirmed) | `props_export.share_textures` | the material's texture fields from that zone |
| Chains of models with a single referenced inline material unplaced (cargocontainer_20ft_green's roof, com_barrel_piece2) | `tools/export/xmodel.py resolve_handles` | placed between their placed neighbours (or the zone's data start) where exactly one reference fits the window (+5 to +48 handles per map, none changed) |
| A map change was reported once per gamestate (4 identical "Map change at 13:23" warnings in `Match_mp_cluster_jOZum75b`) | `js/c4/analysis/build.js` (copied from cod4-demo) | one entry per change of the map name |
| Props drawn as boxes: models that share vertex / index buffers with another model (17 models on mp_strike) | `tools/export/xmodel.py` | references into the vertex and index blocks are resolved (layout of all model buffers, voted base, size check) |
| Props drawn as boxes: models stored in `common_mp.ff` (`fx_me_brick_01` on backlot / crash / cluster, `prop_flag_opfor`, `projectile_cbu97_clusterbomb`) | `tools/export/export_maps.py` | `common_mp.ff` is read as a second model source |
| mp_creek: 7 models not readable (two groups of shared buffers with different block bases) | `tools/export/xmodel.py` | several voted bases, each hit checked against the array size |
| Player models: three.js recomputed the inverse bind matrices of the head (`SkinnedMesh.bind` without a bind matrix), so the hands stretched to the floor | `js/view3d/characters.js` | explicit bind matrix |
| Player models: prone characters floated ~25 units above the ground (the model root bone pinned the "lowest point") | `js/view3d/characters.js` | only skeleton joints, not root / tag bones, set the ground |
| The body slot of a client state can briefly hold view hands, a head or the bomb case | `js/view3d/actors.js`, validator | only `body_*` / `head_*` names are used |
| **Flickering player models ("Players: Models")**: the skeletons degenerated within a few frames (head 1e6 … 1e180 units from the player, or every rotation collapsing to 0 while paused), so models stretched out of view or vanished and reappeared. three.js's `AnimationMixer` writes a bone only when the mixed value differs from its own previous write (`PropertyMixer.apply`); the view-pitch bend, applied to the spine / neck / head after the mixer, therefore stayed on bones with a constant value (static tracks, paused playback, a clip held at its end) and was applied again every frame. The bend used `Quaternion.invert()` (the conjugate) on slightly non-unit products, so the error compounded exponentially. A static stance pose between animated frames left stale bones the same way | `js/view3d/characters.js` (`animate`, `bendPitch`) | before each mixer update the bones are set back to the values the mixer last wrote (a per-character snapshot), the bend works on normalised quaternions |
| Black patches on the ground (mp_strike: around (500, -650), up to a third of the picture from some views): the world's alpha-blended surfaces (`one/invsrcalpha`: grass and dirt decals, signs, posters) still used the older `lightmap<N>.webp`, which no longer matches the lightmap coordinates | `js/view3d/mapLoader.js` | they are lit with the game's lightmaps like the opaque surfaces (multiply and additive decals stay unlit); found by the video export test |
| mp_showdown: the watermelon stand's six chunk models came out as palm trees, signs and a canopy - six references to neighbouring asset list entries fit many list starts equally, the vote picked a wrong one | `tools/export/fx_export.py` (`asset_list`) | the list start must be a clear winner (else unresolved); the chunks are now found by name (`fx_watermelonchunk_01` .. `06`, marked as a guess) |
| Effects moving with a projectile: elements relative to the effect placed 10^10 units away - `axisFromDir` used the velocity as an axis without normalising it | `js/view3d/fx.js` | normalised |
| One-frame pose jumps whenever a character played a clip for the first time: a new `AnimationAction` starts with weight 1 (three.js default) and the layer weight was added to it | `js/view3d/characters.js` | new actions start at weight 0 |
| Weapons drawn pure black with the sun shadow map: texture reads with implicit derivatives inside divergent branches are undefined on ANGLE / Direct3D (every value up to the output was right; debug outputs changed the compiled code and hid it) | `js/view3d/lighting.js` | `textureLod` for every lookup in a branch, branches select results |
| A lossy primary lightmap: WebP noise turned the baked "no sun" zeros into 1-3 / 255, so the shadow map lit areas the game keeps dark | `tools/export/export_maps.py` | primary lightmap lossless |
| Pose jumping between the game's animation and the movement-based fallback: a clip loaded on demand in the middle of playback left the player on the fallback for the frames in between | `js/view3d/actors.js`, `animator.js`, `characters.js` | all clips a demo uses (its legs / torso indices and corpses) are loaded before the animations start |
| A capsule for one frame when a player's character changed (respawn with another class): the character was built in a promise callback even when its models were already loaded | `js/view3d/actors.js`, `characters.js` | built in the same frame when the models are in memory |
| Pose snapping back and forth when the server switches the legs animation every snapshot (e.g. crouch-strafing: `pb_crouch_ads` ↔ `pb_crouch_shoot_run_right` every 50 ms): each cross-fade started from the pure previous animation, not from the blended pose at the moment of the change, so a change during a fade jumped (14-19 units at the head) | `js/view3d/animator.js` (`chain`) | chained cross-fades: each change fades in from the blended state at its moment (legs 180 ms, torso 120 ms) |
| Spine bent up to 143° on two demos: the recorder's player state keeps the prone body / waist pitch (`fTorsoPitch` / `fWaistPitch`, e.g. -61.6°) after standing up | `js/c4/analysis/collect.js` | zeroed unless prone and normalised to -180..180, as the game's `BG_PlayerStateToEntityState` does; largest spine pitch now 85° |
| Hips dropping and pumping during stance changes: the demo's torso animation can be a full-body clip (`pb_prone_aim`, `pb_crouch_shoot_run_left` ...) and was blended over the whole body | `js/view3d/animator.js`, `characters.js` | torso layers drive only the upper body (the bones of the game's `pt_*` torso clips); a torso clip equal to the legs clip is not layered again |
| mp_citystreets and mp_overgrown: no 3D map at all ("map geometry could not be loaded") since the lighting export: the search for the ComWorld header matched float data first (2 lights on both maps), `world.json` held garbage lights with `NaN` - not valid JSON | `tools/export/export_maps.py` (`export_lights`) | the header must be followed by the ComWorld's name `maps/....d3dbsp`; the lights of both maps re-exported |
| Exploding cars shown destroyed before they exploded: a map entity took the round's first recorded state at any time of the round | `js/view3d/scriptModels.js` (`stateAt`) | the last state known at t, the round's first only when a round started while the entity was not sent |
| Cars never stopped a bullet in the first version of the script-model traces: the entity state's `solid` field (taken as "solid") is 0 for the cars - it is the client's prediction box | `js/view3d/scriptModels.js` | every drawn script model is solid, as the server's traces hit the model's collision |
| mp_pipeline: 11 debris parts of the red hatchback not exported, and the zones' destructible cars not read from the map zones at all: cod4ff's XModel header check rejected models with more than 64 surfaces (the destructible cars have 123-135) | `tools/export/cod4ff/assetnames.py` | any surface count (u8); every map zone now reads all the XModels of its asset list |
| Hit boxes of the head model's own bones (eyes, helmet, fingers) 20 units below the ground: the head model's bind pose is in its own space (root `j_spine4` at the origin) | `js/view3d/hitboxes.js` | placed by their nearest ancestor of the body's skeleton |
| Killing shots passed through their victim in the traces: the victim's position sample at the shot already carries the dead flag | `js/view3d/fx.js` (`shotTracer`) | the victim's state 50 ms before the shot |
| WebM fallback with sound: a 1 kB file when the page had no user gesture - `MediaRecorder` writes nothing while the audio track's `AudioContext` is suspended | `js/view3d/exportVideo3d.js` | the audio track is added only when the context runs (else a silent WebM and a note) |
| The validator's sound check was skipped on a busy machine: the local server dropped the request for `sound.js`, and a failed dynamic import stays failed; one audio file the same way | `tools/validate/validate.js`, `js/view3d/sound.js` | the import retried under another URL, the sound files fetched with retries |
| Sound export: the alias lists' shared parts (sound files, strings, falloff curves) pointed a few bytes off - the virtual block's layout missed the 4-byte slot of the `LoadedSound` data's insert pointer and assumed an aligned start | `tools/export/sound_export.py`, `cod4ff/sounds.py` | the slot is laid out, the block's phase (start modulo 4) calibrated with the aliases' names; curves resolved through the field of the alias that loaded them |
| 18,269 scripted effects without a definition on mp_citystreets (the burning barrels): partly the map above, partly `props/barrelexp`, an effect of `common_mp.ff` that the map's own script `maps/mp/_explosive_barrels.gsc` loads | `tools/export/fx_export.py` | `fx.json` holds every effect the map zone's scripts load, also those of `common_mp.ff` that `_fx/common.json` does not |

The validator's own first version flagged false alarms that are now classified correctly. Respawn
deaths in the warm-up and the aftermatch no longer count as "killed twice". Map reloads (~7 s,
knife → match, halftime, overtime) are listed as expected gaps. Warm-up positions are left out
of the map checks, because players climb anywhere then (strike: z 1024 at (250, 1137)).

## Flicker check ("Players: Models")

`Players: Models` flickered, `Simple` did not. A probe hooked into the 3D view's draw step records
every frame: per player whether the model, the capsule and the team ring are shown and the head
bone's position relative to the player; flicker shows as A→B→A flips, as pose jumps > 12 units that
reverse within 2 frames, as a pose that changes while paused, or as a degenerate skeleton (head
more than 150 units from the player, also for corpses).

Before the fix, on `FPS_324092_mp_strike_pdy1` (6 s at 1×, ~860 frames): 121 head jumps, growing
from 20 to 1e180 units within 4 frames for several players; paused, the spine rotation of two
players decayed to (0, 0, 0, 0) - the model collapses. 2 capsule frames when players respawned
with another class. Simple mode: none of these.

After the fixes, all 69 demos (one page load each, camera mode picked at random per demo: orbit 22,
first person 19, follow 16, free 12): 5 s at 1× from 40 % of the demo, 4 s at 4× from 70 %, 60
redraws paused, 30 random seeks (scrubbing):

| Check | 1× (48,659 frames) | 4× (37,495) | Paused (4,209) | Scrubbing (4,167) |
|---|---|---|---|---|
| Model / capsule / ring shown → hidden → shown | 0 | 0 | 0 | 0 |
| Degenerate skeleton (players and corpses) | 0 | 0 | 0 | 0 |
| Pose jump > 12 units that reverses within 2 frames | 0 | 0 | 0 | - |
| Pose changes while paused | - | - | 0 | - |
| Head moves > 6 units in one frame (≤ 20 ms) | 5 | - | - | - |

The 5 remaining one-frame moves are turns of the view yaw in the demo (the head keeps its distance
from the body axis and rotates with the player), not pose errors. With the game's blend times (next-steps
update) the probe counts 81 one-frame moves at 1× in 48,651 frames: grenade throws, which
`mp/playeranim.script` blends in over 10 ms (`blendtime 10`) - the game snaps into the throw as
well (checked in three demos: every move is the start of `stand_grenade_throw`); still no flips,
reversing jumps, degenerate skeletons or drift in any demo. Before the chained cross-fade,
`FPS_327111_mp_crash_bFjF` and `FPS_324092_mp_strike_pdy1` had 13 such moves each in 5 s at 1×
(now 0). Toggling Simple ↔ Models and 2D ↔ 3D three times during playback (`FPS_324089_mp_crash_E6Hk`):
models, rings and corpses only in Models, never a model and its capsule together, characters reused,
no errors.

**Frame time** (NVIDIA T400, 1600 × 1000, overview, 10 players; the script of the Phase 2 table):

| Map | Simple | Models | Models before (Phase 2 table) | Loading models + clips |
|---|---|---|---|---|
| mp_strike | 1.16 ms | 2.08 ms | 2.0-2.6 ms | 765 ms |
| mp_crash | 1.46 ms | 1.99 ms | 1.97-2.13 ms | 519 ms |

The fix itself costs ~0.008 ms per character per frame (bone snapshot) plus 0.003 ms (chained
fades) - unchanged frame rates. Loading takes ~150-300 ms longer because the demo's clips are
loaded up front.


Checked and not the cause:
- **Frustum culling**: the skinned body / head meshes and the weapons are drawn with
  `frustumCulled = false` (their bind-pose bounds do not cover the posed or animated limbs); no
  model was culled wrongly. Computing exact bounds every frame would cost more than drawing the
  few off-screen characters (at most 10 players at a time in these demos).
- **Mesh / material churn**: characters, materials and skeletons are created once per player and
  model pair (corpses through a pool) and reused; the probe sees no model ↔ capsule flips.
- **Visibility gaps between snapshots, duplicate rendering**: the capsule is the pick target and
  hidden whenever the model is shown; no frame with both or neither (except the respawn frame
  fixed above).
- **Z-fighting of the team ring**: the ring is 1 unit above the player origin; the rendered floor is
  at the origin (±0.25) for 45-70 % of the samples and 0.25-1 above it for 4-18 % (strike, crash,
  backlot_x). Rendered over and over with tiny camera moves, the ring's visible pixels stay
  constant at 400, 1500 and 3000 units (no on / off), with and without a polygon offset - left
  as it is.
- **Transparency**: only goggles and eye highlights (21 of 146 character materials) blend; they are
  small and `depthWrite` off - no visible sorting effect. No shadows are rendered.

## Video export (3D)

`tools/validate/export3d.html` opens a demo in the viewer (an iframe, 3D view), runs the export
cases of `js/view3d/exportVideo3d.js` without downloading, and checks each file:
- MP4: decoded again frame by frame with WebCodecs `VideoDecoder` (the file's own avcC and
  samples): frame count, length, the brightness of every 30th frame, a still of the middle frame.
- GIF: frames and delays read from the file.
- WebM: played back by the video element.
- The MP4's sound track (second track: `mp4a` + `esds` or `Opus` + `dOps`): decoded with WebCodecs
  `AudioDecoder`: codec, packets, the decoded length against the track's, the loudness per second.

While rendering, every frame is compared with the previous one at 96 × 54 pixels: a frame that
differs much more from both neighbours than they differ from each other counts as a flicker, and
frames darker than 4 / 255 count as black. Afterwards the replay's time, camera position, camera
mode, selection, player display and canvas size are compared with the values before the export.
Local receiver for the files: `?post=` (dev tool).

```
py -m http.server 8766 --bind 127.0.0.1 --directory C:/Claude
http://127.0.0.1:8766/cod4-demo/tools/validate/export3d.html?demo=/cod4-demo/demos/FPS_324092_mp_strike_pdy1.dm_1
```

Demo `FPS_324092_mp_strike_pdy1` (mp_strike, round 2), a kill of YYT VICTORVONDOOM; headless
browsers with the GPU (NVIDIA T400), 2026-10-19. "ms / frame" includes the loading pass before the
first frame.

| Case | Format, size, fps, speed | Players, camera | Chrome 155 | Edge 155 | Firefox 158 |
|---|---|---|---|---|---|
| Kill, 3 s before / 2 s after | MP4 1280 × 720, 30, 1× | Simple, follow | 1.52 MB, 151 / 151 frames, 5.033 s, 29 ms / frame | 1.53 MB, 27 ms | 1.55 MB, 44 ms |
| Kill | GIF 640 × 360, 15, 1×, 256 colours | Models, follow | 5.82 MB, 75 / 75 frames, 5.00 s, 49 ms | 5.81 MB, 35 ms | 5.80 MB, 58 ms |
| Kill | MP4 1920 × 1080, 60, 1×, high | Models, free | 8.45 MB, 300 / 300 frames, 5.00 s, 52 ms | 8.44 MB, 34 ms | 5.99 MB, 83 ms |
| Kill | GIF 480 × 270, 15, 0.5×, dithered | Simple, free | 1.55 MB, 151 / 151 frames, 10.07 s, 50 ms | 1.55 MB, 26 ms | 1.56 MB, 45 ms |
| Whole round (live start to round end) | MP4 1280 × 720, 30, 1× | Models, follow | 10.6 MB, 1,075 / 1,075 frames, 35.833 s, 37 ms | 10.6 MB, 36 ms | 10.8 MB, 52 ms |
| Whole round | MP4 854 × 480, 30, 2× | Simple, free | 2.36 MB, 537 / 537 frames, 17.9 s, 55 ms | 2.36 MB, 55 ms | 2.40 MB, 51 ms |
| Timeline selection (4 s) | MP4 viewport (814 × 534), 30, 1× | Models, first person | 0.71 MB, 121 / 121 frames, 4.033 s, 39 ms | 0.71 MB, 40 ms | 0.76 MB, 46 ms |
| Round, cancelled after 1.5 s | MP4 1280 × 720 | Models, follow | no file, "Export cancelled" | same | same |
| Kill without WebCodecs (`VideoEncoder` hidden) | WebM 854 × 480, 30 | Simple, free | 0.60 MB WebM, plays; 6.7 s instead of 5.0 s (real time, see below) | - | - |

In all three browsers, every case: all frames decoded, the exact length (frames / fps), no black
frame, no flicker, and the replay state identical before and after (also after the cancel; the
playback clock runs again). The estimate of the dialog: the MP4 files came out between 43 % below (Firefox, 1080p60 with a still camera) and 34 % above it;
GIF 256 colours with a moving camera 0.34 bytes per pixel and frame (the estimate assumes 0.36), a
still camera much less (only the changed rectangle is stored). Overlays in the frames: name labels,
the kill line and death cross, the kill feed, score and timer, and the title - a frame from the
middle of the round case (Models, follow camera):

![export](validation/export_round.jpg)

**Sound in the MP4** (2026-10-20, same demo and kill; the export's *Sound* option on): Chrome 155
encodes AAC-LC (Edge 155 too), Firefox 158 has no AAC encoder in WebCodecs and takes Opus.

| Case | Chrome 155 | Edge 155 | Firefox 158 |
|---|---|---|---|
| Kill, MP4 1280 × 720, 30 fps, Simple, follow | AAC, 236 packets, 5.035 s decoded (video 5.033 s), RMS per second 0.17-0.39, 1.7 MB | AAC, 236 packets, 5.035 s, RMS 0.20-0.50, 1.6 MB | Opus, 252 packets, 5.04 s, RMS 0.20-0.49, 1.6 MB |
| Whole round, MP4 854 × 480, 2× | AAC, 840 packets, 17.92 s (video 17.9 s; at 2× pitched up as in the playback), 3 of 17 seconds nearly silent (before the fighting) | - | - |
| Timeline selection, first person | AAC, 190 packets, 4.053 s (video 4.033 s); the followed player's own `_plr` shots and steps | - | - |

Rendering and encoding the sound adds 1-3 s to a 5 s clip and about 10 s to a whole round. All
cases decode without errors, the replay is restored afterwards, no flicker.

The WebM fallback (Chrome 155 without `VideoEncoder`, kill clip 854 × 480): 688 kB, plays (4.92 s),
an Opus track that the browser decodes to 4.98 s with loudness 0.09-0.24 in every second - the live
sound recorded in real time. Without a user gesture (headless without the autoplay switch) the audio
does not start and the WebM stays silent with a note.

Not covered by these tests: Safari (no Windows build), real GPUs other than the T400, and memory
limits of very long exports (the MP4 is collected in memory: about 18 MB per minute at 720p30
medium).

## Kill feed (3D view and video exports)

(Since 2026-11-04 the feed is the game's obituary window on the HUD canvas, `js/c4/ui/killfeed.js`, with the weapon files' icons:
docs/changes-cod2-port.md section 18; the counts below are of the earlier mapping, whose icon list was hand-made.)

The kill feed over the 3D view and in the MP4 / GIF exports of both views use the side panel's mapping
(`C4.weapons.killIcons`). Every kill of the 69 demos through it (generated table "Kill feed icons"
below): 11,525 of 11,537 kills (99.9 %) get a weapon icon - 14 icons in use (AK-47, AK-74u, grenade,
R700, Desert Eagle, M40A3, suicide, knife, car, M4, G3, falling, M1014, W1200); special cases: 1,042
headshots (229 of them with the weapon the killer held, marked ≈), 632 suicides, 1,244 grenade kills,
151 knife kills, 20 falls, 139 car explosions, 405 team kills, 20 world kills, no bomb kill. Shown as
text: 12 kills whose obituary names neither a weapon nor a means of death (weapon index 0, no MOD:
the last kill of a round 50 ms before "Defence eliminated", entity kills after the match) - "None"
as in the side panel.

Checked in the view (mp_strike, `FPS_324092`): the entries of the last 5 s of the round, newest at
the bottom, fading over 0.8 s; the same rows after seeking backwards and forwards, while playing at
4x, paused; all four camera modes and both player displays (the feed is independent of them); a
teamkill tag, the suicide, grenade, sniper and headshot icons; *Kill icons* puts the weapon icon over
each death cross. In the exports: a GIF (640 x 360) and an MP4 (follow camera, Models) of a kill and
a GIF of the 2D view - the icons in the frames, their aspect ratio kept, readable on bright walls and
smoke (a dark row behind each entry).

## 3D start, three.js and the deployment

- **three.js** r170 from `vendor/three` (the npm package's files, checked against the registry's
  SHA-512; byte-identical to the CDN's): one instance (`window.__THREE__` "170", no "multiple
  instances" warning), no request to another site - so it works offline and with the CDN blocked. The
  CDN alternative in the import map (a comment in `index.html`) loads the same version, also one
  instance.
- **Start errors** (`js/app/main.js`): three.js missing (a wrong `vendor/` path, an unreachable CDN
  host) -> "The 3D view needs three.js, which could not be loaded from ..." with the file and the
  network or folder as the cause; an error of the view itself -> "The 3D view failed to start: <the
  error>" (the stack in the console); both keep the 2D view, and a second try starts the 3D view.
- **3D start test** (`tools/validate/start3d.html`, every demo in an iframe with `view=3d`):
  all 69 demos start the 3D view (the six maps; three batches: `?from=0&to=22`, `?from=22&to=44`, `?from=44` - one page holding 44 demos one after another ran out of memory): no start error, no error or rejection in the page, the map loaded (no fallback), three.js r170 once from `vendor/` (two files, nothing from another site); at a moment with kills 205 kill feed rows = entries, 220 icons, none broken, 205 kill icons over the death crosses; Players Models / Simple, Props Models / Low / Boxes / Off and the kill icons switched without an error. Start time (parse + map) 1.0-23.8 s, 6.1 s on average. The test waits with a worker's timer: a hidden tab throttles its own timers to about one a minute.
- **GitHub Pages** (https://tipsyspit.github.io/cod4-demo/): all 6,233 data files, the code and the
  vendor files were deployed and identical to the local ones (JSON with LF instead of CRLF); still the
  3D map failed with "Invalid typed array length: 932169". Pages serves gzip-compressed with the
  compressed size as `Content-Length` (mp_strike's world.bin: 3,226,966 for 13,018,860 bytes); the
  loader sized its buffer from it and stopped at the first chunk that did not fit (3,599,463 bytes
  arrived). Reproduced on the live site (headless Chrome, a local demo) and with a local server that
  compresses like Pages (`Content-Encoding: gzip`, `Content-Length` compressed): the old loader cut
  world.bin short, `js/view3d/data.js` reads all of it. With that server all six demo maps load world,
  props, player models (17-25 per demo) and the kill feed icons, and all 180 data requests of a map
  carry their version (`world.bin?v=6cb36acea6ca`). The error messages: a 404 ("HTTP 404 (not found -
  not deployed?)"), an HTML page and a Git LFS pointer instead of the data ("received a Git LFS pointer
  (133 bytes) instead of the data"), a wrong length ("expected 13,018,861 bytes, received
  13,018,860"), a view outside the buffer ("Float32Array view of 932169 elements at byte 0 needs
  3,728,676 bytes, the file has 133") and an unaligned one - each also logged with URL, status, type,
  encoding, size and SHA-256. `tools/check_deploy.py check` against the live site (still the code
  before the fix): the data files of mp_strike and the shared folders match; reported are
  `maps3d/manifest.json` (not deployed yet) and the eleven changed modules - after the next push it
  must report none.

## Custom maps without a demo (mp_coastal, mp_manorhouse, mp_marketcenter)

No demo of the three new usermaps exists, so they are checked against their own data
(`tools/validate/mapcheck.html?map=...`): every spawn point (all game modes) and the bomb sites of the map
entity string, against the 2D map's rectangle and the floor of the exported 3D world (a vertical trace
through the world and the prop collision: standing on it = the origin 4 units below to 40 above the floor;
the maps place their spawns up to ~30 units above the floor and the game drops the player onto it).

**The 2D rectangle.** `minimap_export.py` computes it like the game's `setupMiniMap` from the two
`minimap_corner` entities and `northyaw` (aspect ratio 1). For the six maps with demos the result is the
demos' config string 823 exactly (mp_backlot, mp_citystreets, mp_cluster, mp_crash, mp_crossfire,
mp_strike: all four numbers equal), so the new maps' rectangles are what a demo of them would send.

| Map | Rectangle (x1 y1 x2 y2) | Points | On the floor | Floating | Below | No floor | Outside the 2D map |
|---|---|---|---|---|---|---|---|
| mp_coastal | 3673.5 1880 -2119 -3912.5 | 488 | 488 | 0 | 0 | 0 | 0 |
| mp_manorhouse | 2488 2517 -3255.5 -3226.5 | 627 | 627 | 0 | 0 | 0 | 0 |
| mp_marketcenter | 2776 4056 -1832 -552 | 288 | 278 | 8 | 2 | 0 | 0 |
| mp_strike (reference, demos) | 3304 2904 -3128 -3528 | 222 | 220 | 2 | 0 | 0 | 0 |

mp_marketcenter's ten: Sabotage / CTF spawns, 8 placed 44 units above the floor, 2 with the origin 18 units
into a step - every S&D spawn and both bomb sites stand on the floor; mp_strike's two are TDM / DM spawns
60 units up. The pictures of the page (the 3D map from above under the half-transparent compass image)
show the compass outlines on the 3D walls on all three maps. Assets: docs/asset-audit.md, section 17.

## UI redesign ("Minimal / clean", as cod2-demo)

The page was rebuilt after the design proposal `design-proposals/02-minimal-clean` with the structure
of cod2-demo (presentation only - the parser, playback, renderers and every option are unchanged):
the view full-bleed, the score pill, the icon rail with its popovers (Layers; 2D: Heatmap; 3D: Camera,
Display and the new **Graphics**: lighting, sun shadows, reflections, effects - the settings that were
URL parameters only), the drawer (teams, kill feed; hideable, foldable), the player bar with the new
timeline, the match details and both export dialogs restyled; one stylesheet with every design token
in `:root`, the fonts (Inter, JetBrains Mono) from `assets/fonts`. Screenshots before / after:
`docs/screenshots/redesign/` (2D, 3D, every popover, the details, both export dialogs, 1440 x 900,
1366 x 768, 125 % zoom; `tools/validate/redesign_shots.py`, headless Edge via `tools/shoot.py`).

| Check | Result |
|---|---|
| Parsing and analysis | `validate.html`: 69 demos, 0 failed; the generated report is the same as before the redesign line for line (only the time measurements differ) |
| 3D start | `start3d.html` through the new page: 69 / 69 ok, no error or rejection, the map loaded (no fallback), three.js r170 twice from `vendor/` (module + OrbitControls), 0 requests to another site; 205 kill feed rows, 220 icons, none broken; Players Models / Simple, Props Models / Low / Boxes / Off and the kill icons switched without an error; start 2.3-8.3 s, 5.0 s on average (headless Edge, NVIDIA T400) |
| 3D video export | `export3d.html`: the 9 cases as before - 6 MP4 (H.264, decoded frame by frame: 121-1075 frames, the AAC track), 2 GIF, the WebM fallback, the cancel (the replay restored) |
| Export dialogs | 2D: a 3 s custom range as MP4 (876 kB, 1340 x 720) and GIF (271 kB); 3D: "Around a kill" (10:03 deox nOObz0r [R700] inf.eS paramore) as MP4 with sound (150 frames, AAC) - one frame of each file checked: the overlays (round, time, score, kill feed with icons; labels and HUD in 3D) in the new colours and Inter |
| Graphics popover | Sun shadows off and on again: the 3D view rebuilt each time (one view stage left), time 10:05 and the selected player kept, the popover open again, the choice stored (`cod4demo3d.graphics`); a URL parameter wins and locks its select |
| Stored settings | the existing keys unchanged (`cod4demo3d.view` / `camera` / `players` / `props` / `sound` / `killfeed` / `killIcons` / `showFinalScore`, heatmap, map rotation) - nothing to migrate; new: `cod4demo3d.drawer` (+ `.teams` / `.feed`) and `cod4demo3d.graphics` |
| Screens | 1920 x 1080, 1440 x 900, 1366 x 768 (narrower drawer and popovers, no file name), 125 % browser zoom (1536 x 864 CSS px), 1024 px and 390 px wide (one column: view, player bar, drawer) |
| Accessibility | every icon-only button has a tooltip and an `aria-label`; popovers: `aria-expanded`, `Esc` closes and returns the focus; a visible focus ring everywhere (inset in the scrolling drawer); player rows and team names reachable with `Tab` and `Enter`; the timeline a `slider` with its time as `aria-valuetext`; `Space` on a focused button presses it instead of playing. Contrast (WCAG): text 16.3 : 1, muted 5.5 : 1, dim 4.6 : 1 (was 2.8 in cod2-demo's palette), team colours 8.0-8.2 : 1 on the panels. Team colours plus shapes: ▲ the blue team, ◆ the red team (score pill, drawer), kills of the blue team above the timeline, the red team's below. `prefers-reduced-motion` and `prefers-reduced-transparency` respected |
| Glass over the 3D view | frame time while playing (1920 x 1080, follow camera, models): 30.8 ms with the backdrop blur, 31.0-31.1 ms without (after the warm-up) - the blur costs nothing measurable; the 3D view is now 96 % of the screen instead of 58 %, so it draws more pixels; the Graphics popover lowers the cost on slow cards |

The browser's HTTP cache: `py -m http.server` and GitHub Pages (10 minutes) let a browser keep old
copies of the scripts for a while; right after the update an old `dom.js` with the new `view3d.js`
fails ("C4.ui.segmented is not a function", shown as the 3D start error) until the copies expire -
`Ctrl+F5` loads the new ones at once.

## 3D module loading ("Failed to fetch dynamically imported module")

**Report:** switching to 3D showed *The 3D view failed to load its code: Failed to fetch dynamically
imported module: http://localhost:8000/js/view3d/view3d.js*.

**What the message means** (Chromium, measured with `import()` of test modules):

| What is wrong | What the browser says |
|---|---|
| the module or **any module it imports** is missing (404), unreachable or not JavaScript | `TypeError: Failed to fetch dynamically imported module: <the module imported first>` |
| a syntax error in a module of the chain | `SyntaxError: Unexpected token ';'` (no file name) |
| an imported name that is not exported | `SyntaxError: The requested module './sound.js' does not provide an export named 'SoundSystem'` |
| a bare specifier the import map does not map | `TypeError: Failed to resolve module specifier "lil-gui"` |

So the message means one thing: a file of the chain was not delivered - with the URL of view3d.js
even when a dependency is missing.

**Cause:** the project folder is complete - `tools/check_imports.py` finds every import (exact case)
and every imported name; the 3D view loads 5 / 5 from `python -m http.server` (port 8000, the project
folder, a fresh browser profile each time; 21 modules of js/view3d, no failed request). The 3D chain
gained two modules after the last push (2026-10-22): `js/app/infoHint.js` (the UX quick wins) and
`js/view3d/graphics.js` (the redesign), both imported by `view3d.js`. Neither is in the repository
nor on the site (`check_imports.py --url https://tipsyspit.github.io/cod4-demo/`: 404 for both, for
the new `moduleCheck.js`, the fonts and `assets/maps/usermaps.js`). A copy of the site built from the
repository plus some of the updated files - or one without the new files - has exactly this error;
a copy of the repository with the redesign's files and both new modules has a complete graph
(checked: `--root` on such a tree finds only `usermaps.js` missing, a classic script that 2D needs for
the custom maps). Nothing in the code had to be repaired.

**Changes:**

- `js/app/moduleCheck.js`: when the import of three.js or of the 3D view fails, the page downloads the
  chain itself (static imports, the import map) and names the first file that fails and why; when
  every file downloads, it imports the modules one by one (the imported ones first) and names the
  broken one. Tested on a copy of the site served on its own port:

| Broken on purpose | Message on the page |
|---|---|
| `js/view3d/graphics.js` removed | *js/view3d/graphics.js is not on the server (HTTP 404) - imported by js/view3d/view3d.js. The site's copy is incomplete: upload that file.* |
| a syntax error appended to `sky.js` | *a module is broken - js/view3d/sky.js: SyntaxError: Unexpected token ';'* |
| `sound.js` no longer exports `SoundSystem` | *a module is broken - js/view3d/view3d.js: SyntaxError: The requested module './sound.js' does not provide an export named 'SoundSystem'* |
| `vendor/.../OrbitControls.js` removed | *The 3D view needs three.js ...: vendor/three/examples/jsm/controls/OrbitControls.js is not on the server (HTTP 404) ...* |
| the CDN import map, the CDN blocked | *... https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js could not be downloaded (Failed to fetch). Check the network connection to the CDN.* |
| nothing (the intact copy) | no message, the 3D view starts |

- `tools/check_imports.py` (Python, stdlib): the module graph of `index.html` and the test pages -
  missing files, upper / lower case different from the disk (GitHub Pages is case-sensitive), imported
  names that are not exported (`export *` followed), bare specifiers the import map does not resolve,
  an import map that is invalid or after a module script, missing `<script src>`; `--root` checks
  another copy (a git checkout), `--url` downloads every file `index.html` needs from a deployed site
  (modules, classic scripts, stylesheet, fonts; status and JavaScript MIME type). Tested on a copy with
  five faults (a missing module, a renamed export, a case mismatch, an unmapped bare specifier, the
  import map after the module script): all reported with file and reason. `check_deploy.py manifest`
  runs it before the push, `check_deploy.py check --url` after it.
- Offline: with every host but the local server blocked, the 3D view loads (three.js from `vendor/`,
  no request to another site).

**Regression after the change** (2026-10-28, headless Edge, NVIDIA T400):

| Check | Result |
|---|---|
| Parsing | 69 demos, 0 failed; the report the same as before (only the time measurements differ) |
| 2D -> 3D | 69 / 69 start in 3D through the page (start 2.3-7.9 s, 4.2 s on average), no error, 0 requests to another site; kill feed 205 rows, 220 icons, none broken; players Simple / Models, props Models / Low / Boxes / Off, kill icons switched without an error |
| 3D export | the 9 cases: 6 MP4 decoded frame by frame (121-1075 frames), 2 GIF, the WebM fallback, the cancel (replay restored) |
| Export dialogs | 2D MP4 (876 kB) and GIF (271 kB) of a custom range, 3D MP4 around a kill with sound (150 frames) |
| Props / foliage | Boxes mode (the foliage boxes in their own colour) and back to Models |
| Graphics | Effects off: the 3D view rebuilt without effects (time 10:05 and the selected player kept, the popover open again, one view stage), Effects all: back with effects; stored as `cod4demo3d.graphics` |
| Usermaps | mp_coastal, mp_manorhouse, mp_marketcenter in the 2D registry with their rectangles, compass images 200 |

**Before every push:** `py tools/check_deploy.py manifest` (or `py tools/check_imports.py --root <git
checkout>`); push every file it needs; after the deployment `py tools/check_deploy.py check --url
https://tipsyspit.github.io/cod4-demo/`.

## X-Ray (3D)

Agreed with the user: the hidden parts of a player as a translucent silhouette in the team colour
(visible players unchanged), names as before in *Off* / *Players* (Layers → Names decides - they were
always drawn over walls), *Players + names* shows every living player's name with a badge for a player
out of sight, all shown players (eye, team toggle and *None* apply; the selected player in orange),
nothing else through walls (no corpses, grenades, bomb). Technique (`js/view3d/xray.js`, ported from
cod2-demo): after the frame two passes over the players only - their visible surface marks the
stencil (the renderer now has a stencil buffer), then the parts that fail the depth test and are not
marked are drawn as a matcap silhouette (50 % opacity, brighter rim; the lowest 4 units left out, the
boots in the ground); one WebGL2 occlusion query per player decides the badge (a frame late).

| Check | Result |
|---|---|
| Look | mp_strike 10:05: the four deox players behind the wall in front of the followed inf.eS TiPSY as red silhouettes, TiPSY untouched; two close free cameras behind a low wall: models and capsules tinted only where hidden, a player half in sight (fdDx's head above the wall) normal where seen; first person: the camera's own player not drawn, the others through the wall |
| Names | *Players + names*: the players in sight with their plain name, those out of sight on a badge in the team colour with ▲ / ◆; four names over one spot moved apart (above each other) - also in the video |
| Maps | 3 moments (20 / 50 / 80 % of the middle round) in every mode on mp_strike, mp_citystreets, mp_cluster (usermap), mp_backlot_x (usermap, 2 demos), mp_crossfire: 0 errors; *Off* / *Players*: 0 badges; *Players + names*: one name per living player (4-10), badges 0-7 (the players out of sight). The three custom maps without demos (mp_coastal, mp_manorhouse, mp_marketcenter) have no players to show |
| Cost | GPU time per frame (WebGL timer query, 60 frames each, 1920 x 1080, models, 8 living players, NVIDIA T400): Off 12.9-13.2 ms, Players 13.5 ms, Players + names 13.2-13.6 ms - +0.3-0.6 ms; frame time while playing 13.9 ms (median) in all three modes |
| Settings | stored as `cod4demo3d.xray`; kept over 2D ↔ 3D and a Graphics rebuild; key X cycles (listed in Match info → Shortcuts) |
| Video export | the dialog's *X-Ray* row defaults to the view's mode ("Players + names (as in the view)"): MP4 around a kill with silhouettes, badges and the moved names; the view's mode restored after the export |
| Regression | 69 / 69 demos start in 3D (X-Ray off), no error, 0 requests to another site, kill feed 220 icons, none broken; the 9 export cases (6 MP4 decoded frame by frame, 2 GIF, WebM, cancel) as before; `check_imports.py`: 33 modules, every import resolves |
| Found and fixed | a badge class stayed on the label of a player who left the view (hidden, but it could show for one frame when he came back): cleared when a label is hidden |

## Favicon, brand logo and drop zone icon (as cod2-demo)

cod2-demo: `favicon.ico` in the site root (one 256 x 256 image) with `<link rel="icon" href="favicon.ico" sizes="any">`, no
other formats, no manifest, no `theme-color`; the header logo is an inline SVG drawn after the favicon (`.brand-mark`, 22 px);
the title is the brand name and never changes; the drop zone (upload icon in an accent square, text, "choose a file",
drag-over border) is the same markup and CSS as here. cod4-demo now has the same: the new `favicon.ico` (a faceted
steel star with a "4") as the only icon (the old orange data-URI triangle removed), and the header logo as an inline SVG
of it (the star fitted to the favicon's outline, IoU 0.94, facet colours from the favicon, the "4" as a path - no font).

| Check | Result |
|---|---|
| Empty drop zone | the upload icon (and the "Open demo" folder icon) were added by `js/app/main.js` - empty whenever the scripts do not run: the page opened from disk (`file://`, modules blocked) or an old cached script. Both icons are now in the HTML (`index.html`), shown without the scripts |
| Tab icon | `favicon.ico` 200, `image/x-icon`, 95,121 bytes, 256 x 256; the only `rel=icon` of the page |
| Sizes | 1920 x 1080, 1440 x 900, 1366 x 768 and the logo at 2x: `docs/screenshots/brand/before|after/` |
| Opening a demo | "choose a file" in the drop zone (the file chooser's way, CDP) and a real drop on the drop zone: the demo loads; the drag-over state (accent border) on and off again; no 404, console clean |
| Checks | `check_imports.py`: 33 modules, every import resolves; `check_deploy.py check` against the local server: 7,174 files match (`favicon.ico` now in its list, as cod2-demo) |
| GitHub Pages | not checked: the site answers 404 for every path (28 Oct) |

## First-person weapon and sound defaults

**What the demos give** (all 69 demos, `_review` analysis; 2.36 million player-state rows - every demo has
the recorder's):

| Data | The recorder (player state, every snapshot) | The other players (entity state, events) |
|---|---|---|
| The weapon's view animation | `weapAnim` (`weapAnimNumber_t`: idle 0/1, fire 2, last shot 3, rechamber 4, ADS fire 5, ADS last shot 6, ADS rechamber 7, melee 8, melee charge 9, drop 10, raise 11, first raise 12, reload 13, reload empty 14, reload start / end 15 / 16, quick drop / raise 19 / 20, empty raise 22, sprint in / loop / out 23-25, offhand hold 26 - matched against the events: of 38,681 shots 32,871 start 5 and 5,724 start 2; 1,986 of 1,997 reloads 13, 506 of 514 empty reloads 14, all 78 melee 8), `weaponstate`, `weaponTime`, `weaponDelay`, the offhand weapon | - |
| Events | fire 38,681, last shot 608, rechamber 1,291, reload 1,997 / empty 514 / start 578 / end 221, raise 5,667, first raise 1,263, put away 26,818, melee swipe 71 / fire melee 78, offhand prep / use 2,334 / 2,387, reset ADS 467,713 | fire 201,011, last shot 3,704, rechamber 8,101, reload 10,739 / empty 3,372 / start 3,670 / end 1,696, raise 64,822, first raise 17,754, put away 211,925, melee swipe 746 - no offhand, no ADS events |
| Aiming down the sights | `fWeaponPosFrac` (31 % of the rows fully aimed, 6 % in between) | the legs animation's movetype (a walk = ADS, the game's `BG_IsAds`) |
| Spread | `aimSpreadScale`, view height, perks | - |
| Movement | velocity, ground entity, bob cycle, view height | positions (speed, vertical speed), stance flags, legs animation (sprint) |
| Melee | `weapAnim` 8 + events | the swipe events; the knife kills (151, `MOD_MELEE`; 12 demos start with a knife round: round 0 only knife kills) |

**Driven by real data**: the recorder's animation, ADS fraction, spread, bob cycle, landing; every player's
shots, reloads, rechambers, raises / put aways, melee swings and knife kills, ADS (legs animation), sprint,
stance; the weapon file's numbers (zoom, transition times, kick, spread, sway, offsets, reticle sizes, melee
delay). **Approximated**: the timing of an event's animation within its snapshot (the middle between two
snapshots: < 25 ms), the other players' spread scale, and the motion formulas of bob, idle sway, turn sway,
landing dip and gun kick (the game's code is not public - its numbers are used).

**Export** (`tools/export/viewmodels_export.py`): 127 weapon files, 113 with a view model in the files (the
others: AT4, binoculars, the AC-130, debug weapons - no player holds them); 58 gun models + base hands from
`common_mp.ff`, 5 faction hands from the map zones (mp_backlot, mp_bloc, mp_carentan), the knife; 3 guns
whose zone shares another's bone arrays took the sibling's skeleton (`viewmodel_m16m203` <- `_mp`, the gold
Desert Eagle, the plain USP) - since item 4 the arrays are read by their reference (`xmodel.link_shared_arrays`); the sleeves' unresolved image references take the gloves' atlas (the same
image of another slot / the same reference); 715 view animations (single-frame poses included); the M40A3
scope overlay. 11.4 MB.

| Check | Result |
|---|---|
| Weapons of the demos | 13 (AK-47, AK-47 silenced, AK-74u, M4, M4 silenced, G3, G3 silenced, R700, M40A3, M1014, W1200, Desert Eagle, USP silenced): all with their view model and animations; no LMG / grenade launcher in Promod; grenades are thrown as offhand (the recorder: shown, the grenade hold and throw) |
| Hands | 8 body models: `body_mp_usmc_*` -> `viewmodel_base_viewhands`, `body_mp_arab_regular_*` -> `viewhands_desert_opfor`; the other 18 bodies of the character scripts -> their hands (exported, not in the demos) |
| Screenshots (1920 x 1080, `docs/screenshots/viewmodel/`: without a weapon / the static idle pose / now) | ADS shot (iron sights on the view axis), hip shot with the crosshair, reload, grenade cooked, the recorder's knife (M40A3), the sniper scope, another player's knife in a knife round (mp_backlot_x, usermap), another player aiming (Desert Eagle); also idle, raise, sprint, ADS moving, X-Ray and other players' shots / reloads (mp_strike, mp_crash, mp_backlot_x) |
| Seek / pause / speed | the state after playing into a moment = after a jump there (layers identical); at 0.5×, 1×, 2×, 4× every fire animation start seen belongs to a shot (5 / 5 / 5 / 4 of 5 starts; the 5th shot at 4× fell between two frames: skipped, not doubled; 0 unmatched) |
| Flicker | 300 frames of playback through a reload: the view model in every frame the player is alive (0 gaps), no jump of the rig |
| Knife | the recorder (`weapAnim` 8): the rifle drops, the knife slashes across at +300 ms, back at the clip's end; another player's knife kill in a knife round: the swing from the swipe event, the knife from +210 ms |
| Video export | first person, MP4 around a kill, X-Ray off: the view model in 150 of 150 frames, the crosshair in 150 of 150 (it was 147 of 150 before the offhand grenades were preloaded) |
| Performance | GPU time per frame (timer query, NVIDIA T400, 1920 x 1080, the recorder at the hip): 17.0-17.7 ms with the weapon and the crosshair, 17.1 ms without (+0-0.6 ms; 5,600-6,900 triangles); the state per frame 0.007 ms (recorder) / 0.05 ms (another player) of CPU |
| Firefox 159 | ADS zoom 52°, hip crosshair, the view model shown; sound on at 0.3, running after one click; console clean |
| Sound defaults (Edge 155 without the autoplay exemption) | fresh profile, demo from the URL: on, 30 %, no audio context before a gesture ("starts with the first click"), running after the first click; a click, then a demo opened: the sound plays without another click (it stayed suspended before: the context was made seconds after the click); saved off + 0.6: kept; saved on + 0.8: kept |
| Regression | `validate.html`: 69 demos, 0 failed, the report the same line for line (times aside); `start3d.html` (in three runs of 23): 69 / 69 started, no error, console clean; `check_imports.py`: 36 modules, every import resolves; `check_deploy.py manifest`: 7,970 files, 910.4 MB |

## From cod2-demo: casings, smooth first person, crosshair, combat statistics, HUD and more

The cod2-demo features chosen for this viewer (its steps 49-67), built on the CoD4 client's own code
(KisakCOD, read only) and, for Promod demos, Promod's weapon files (`cod4-promod_x/weapons/mp`, read only).
Test scripts in `_review/` (temporary), headless Edge with the GPU, 1920 x 1080.

| Check | Result |
|---|---|
| Casings of the bolt actions | `CG_EjectWeaponBrass`: the R700, M40A3 and W1200 eject on `EV_EJECT_BRASS` (when the bolt / pump is worked), every other weapon on each shot, the last shot its `worldLastShotEjectEffect`; the casings start at the weapon's `tag_brass` (they had started at `tag_flash`: the effect's tag was dropped on the way) |
| Smooth first person | the gun's base position follows the movement (`posMoveRate` / `posRotRate`), the ADS aim pitch, the lean, the exact idle sway; another player's eye height follows a stance change at the game's lerp times (60 -> 40 units over ~200 ms); the landing dip of `EV_LANDING`; 0.12 ms per frame |
| Crosshair | `CG_DrawCrosshair` as the game: AK-74u standing, a gap of ~20 px at 1080p; hidden fully aimed and while raising / reloading / in melee; the scope's overlay fades in with the reticle zoom. The team colours: none of the demos' weapons has `crosshairColorChange` (Promod: 0) - not seen |
| Round combat statistics | 6 demos: every match round with a credited live kill has its opening duel (13 / 13, 20 / 20, 15 / 15, 23 / 23, 18 / 18, 18 / 18), 11-21 trades, 2-13 rounds with 3+ kills, 13-26 clutches per demo (a 13:0 match: 13 lost clutches of the losing team - checked round by round against the deaths); the scoreboard columns, the round cards and the kill badges shown; console clean |
| View flash and casings | the recorder in first person: the casings from the view model's `tag_brass` (5 units from the eye, `shellejects/rifle_view`), flying away; the view flash at `tag_flash` (17 units) - Promod has none, shown with the stock effect forced |
| Fullscreen | `F` calls `requestFullscreen` (the built-in browser pane does not grant it, headless refuses it); in the free camera `F` stays its key (no call); the layout with the class set: only the view, the player bar on mouse move; the fullscreen button moves the score pill aside below 1100 px |
| Bomb countdown | 6 demos, every plant: the plant's game end time (config string 11) found, 45 s (Promod's `bombtimer`) - "0:42" in the score pill 3 s after the plant; the 2D bomb shows the seconds |
| Hold breath | 2 of 69 demos hold the breath (Match_mp_crossfire_0JILLpdq, 20261001_inf_vs_bravo_crossfire: M40A3, `holdBreathScale` 0 .. 4.1): Promod's M40A3 has no ADS sway (`adsIdleAmount` 0) - no view sway, as in the game; with the stock file the view sways ±0.09° shrinking while the breath is held; the breath sounds: 4 breath in, 2 out |
| Camera shake | `EV_EARTHQUAKE` in every demo (122-197; scale 0.3, radius 400, 500 ms - the grenades' explosions) |
| Pickup / ammo events | 2 demos: 8 / 44 weapons picked up, 1 / 17 out of ammo, 0 / 27 out of grenades; the sounds `weap_pickup` and the dry fire (`weap_dryfire_pistol_plr`) as cues. The grenades' pin pull and throw have no sound in the game files (`pullbackSound` / `fireSound` empty, the view animations without sound notetracks) |
| Weapons tab | mp_backlot (Promod): AK-47 40->30 at 38-51 m, 2 / 3 / 3 hits, 706 RPM, 30 / 180, 31 kills; AK-74u, R700, Desert Eagle, frag grenade (270 -> 67.5 within 7 m) |
| Tracers | 29 of 133 server hits draw a tracer (20 %), the recorder's shots in first person half; from the shooter's `tag_flash` |
| Dropped weapons, grenades | 77-178 lying weapons per demo (`ET_ITEM`); the grenades in flight with `projectile_m67fraggrenade` / smoke / concussion, turning by `apos` (-600°/s); the M84's model shares bone arrays and is not exported |
| HUD | mp_backlot, the recorder (AK-74u): the ammo "25 \| 150" (Promod's `maxAmmo` 180 - 30 fired; the slots counted as `BG_SetupAmmoIndexes`: trimmed, case-sensitive names in the weapon list's order - ak74u ammo 9 / clip 10, Desert Eagle 13 / 16), smoke 1 / frag 0, the minimap turned with the view, teammates, the Tab scoreboard (also while dead); inside the viewer's panels |
| Regression | `validate.html`: 69 demos, 0 failed; the report the same except the sound table ("weapon handling" grew - mp_backlot_x +576, mp_crash +497: the pickup, dry fire and offhand events now play) and the times; `start3d.html` (three runs of 23): 69 / 69 started, console clean; `check_imports.py`: 39 modules; `check_deploy.py manifest`: 8,025 files, 911.3 MB, `check --url` against the local server: 8,166 files match |
| Exports | `viewmodels_export.py`: + Promod (36 files, 34 with other numbers), ammo / clip names, HUD icons, 3 projectile models; `sound_export.py`: + the breath aliases, pickup / dry fire sounds; `fx_export.py`: + the tracer image; `hud_export.py`: 29 images (the weapons' `hud_icon_*` are not in the archives - the kill feed's icons are used) |

## Player and weapon models: audit (2026-11)

The player and weapon models of the 3D view checked against the 73 demos of `demos/` (39 + `infes/` 34) and the
exported files (163 models, 402 materials, 239 textures); the changes in [changes-models.md](changes-models.md).
Headless Edge with the GPU (NVIDIA T400), 1920 x 1080.

| Item | Before | Cause | Now |
|---|---|---|---|
| Factions | ok: USMC vs Arab OpFor on all 6 maps, switching at halftime | the demo's client state names body and head | unchanged |
| Bodies / heads | ok: 10 bodies, 10 heads used, all exported; 2 heads have a `,mc/lambert1` surface without a texture (the engine's default material) | - | unchanged (the game draws that surface with its default texture) |
| Mesh | ok: positions, packed normals, UVs, skin weights, vertex colours; no NaN | - | unchanged; no tangents (the normal maps use the shader's derivatives) |
| LODs | only LOD 0 | the export takes LOD 0 | unchanged: the players cost 2-3 ms of GPU time in all (below); no LOD switch, so no LOD popping |
| Animations | 242 clips, 44 missing: 42 turret poses (not used) and `pt_crouch_pullout_pose` / `pt_prone_pullout_pose` (used: 27-1123 samples per demo) | single-frame poses (numframes 0) were skipped | 286 clips, 0 missing |
| Weapon mapping | a hand-written table (base weapon -> plain / silenced / launcher model) | not read from the weapon files | the weapon files' `worldModel` .. `worldModel16`, stock and Promod |
| Camouflages | missing: the demos use variants (AK-74u 4 / 8 / 10, AK-47 2 / 6 / 11 / 13, G3 SD 2, Desert Eagle 6, R700 7) | the entity's `weaponModel` was not read | read (`DemoData.weaponModels`), drawn (cmdtgr AK-74u, bshdwl G3 SD checked); for the demo weapons' variants (the user's choice: 3.3 MB) |
| Knife (third person) | missing | `worldKnifeModel` not exported or drawn | on `tag_inhand` during the knife melee clips (`knife_melee` events: pt_melee_pistol_1 / 2, pt_melee_prone_pistol) |
| Flashbang world model, gold Desert Eagle | missing | shared bone arrays: no skeleton | the family's skeleton (gold Desert Eagle), bones at the origin (M84); since item 4 the shared arrays themselves, by their reference |
| Material images | 210 normal map references to one image | the engine's identity normal map (no own normal map) - not missing | unchanged; 4 real unresolved references left: the gloves' sleeve (filled from the sibling material), the Beretta's tritium sight colour, the M84's specular map |
| Textures | ok: no black, pink or placeholder texture; the dark specular maps are matt (RGB 5-30, gloss 0-7) | - | unchanged |
| Alpha modes | ok: opaque / alpha test / blend from the materials' state bits | - | unchanged |
| Colour space | gamma-space maths as the game's shaders | - | unchanged |
| Anisotropic filtering | world only (4) | not set for the models' textures | players, weapons, script models: up to 8 |
| Popping | a player not sent for 1.2 s vanished at once | no fade | fades out over its last 600 ms, in over 250 ms after a gap or a respawn (dither). In these Promod demos every player is in every snapshot (gaps only at deaths): the fade in after a respawn is what shows |
| Culling | every player model in every pass | `frustumCulled = false` | culled by a sphere around the player (radius 80): +586 -> +224 draw calls for the models on mp_strike (near view) |
| Memory | +140 MB of JS heap per demo opened (after GC); every old view, replay and match kept | the shared texture cache kept the old renderers' GPU copies (three.js per texture source) and through them their views; window listeners of the cameras and the 2D renderer | the cache's GPU copies released on close, the listeners removed: the heap returns to 246-273 MB (5 switches), one View3D / Replay / Match alive |
| Loading | a texture or data file dropped by the server stayed grey / failed | no retry | 3 retries (textures, data files: network errors only) |
| Default | Players: Simple | - | Players: Models (a stored Simple stays) |

**Checks** (`_review/`, temporary):

| Check | Result |
|---|---|
| Playback 4x / 1x, 240 frames each, 3 demos (mp_strike, mp_crash, mp_backlot_x) | 0 pops (a model hidden while its player has a sample), 0 / 0 / 1 weapon flips (A -> B -> A within 300 ms - a quick grenade throw, in the data), 0 / 1 / 0 jumps (40 units in one 4x frame: a fall in the data) |
| Scrubbing (30 seeks each, from 20 s away) | 300 / 288 / 300 states identical to playing into the time (weapon, tag_weapon_right within 0.5 units) |
| Close-ups (3 demos, both teams, 13 weapons) | textured, the side's faction (USMC / Arab, swapped after halftime), the weapon held incl. the camouflage, the game's animation state |
| Console, HTTP | no error or warning, no 404 (3 demos in 3D, models) |
| Demo switching (strike -> crash -> strike -> crash -> strike) | GPU: geometries 196 / 218, textures 889-890 / 855-857, programs 59 / 62 per map - stable |

| Performance (GPU ms median / P95, draw calls, triangles summed over all passes; T400 1080p, follow camera on the busiest player) | Models | Simple (capsules) |
|---|---|---|
| mp_strike (8 players near) | 14.1 / 19.0, 2987, 1.53 M | 11.5 / 12.3, 2763, 1.34 M |
| mp_crash (9) | 15.4 / 18.3, 2951, 1.36 M | 13.3 / 14.1, 2649, 1.11 M |
| mp_backlot_x (9) | 14.3 / 18.1, 2481, 1.16 M | 12.9 / 14.2, 2263, 0.98 M |

The map, its props and shadows are most of the frame; the overview of a whole map stays at 16-19 ms on this card.
Before the culling the player models added 300-600 draw calls (they were drawn in every pass): mp_strike 3349 -> 2987,
mp_crash 3145 -> 2951, mp_backlot_x 2561 -> 2481 draw calls with the models.

| Download per map (fresh browser, 3D with models, three rounds loaded) | Total | Map folder | Shared models | Textures | Today's new assets loaded |
|---|---|---|---|---|---|
| mp_strike | 72.8 MB | 25.8 MB | 14.1 MB | 16.3 MB | 0.12 MB |
| mp_crash | 79.2 MB | 20.1 MB | 14.7 MB | 17.6 MB | 0.12 MB |
| mp_backlot_x | 77.7 MB | 28.6 MB | 14.6 MB | 15.5 MB | 0.28 MB |

`maps3d/` grew by 3.7 MB (61 weapon models 3.26 MB, 44 clips 0.28 MB, 5 textures 0.18 MB).

## Known issues (not bugs in the viewer)

| Issue | Demos | Why |
|---|---|---|
| Map change during the recording | `Match_mp_cluster_jOZum75b` (13:23 → mp_backlot_fix, 14:00 → mp_backlot_x), `Match_mp_strike_JsjiwJTx` (29:50 → mp_crash), `infes/20260916_inf_vs_revolt_backlot` (36:19 → mp_strike), `infes/20260927_inf_vs_nosweat_backlot` (20:05), `infes/20260928_inf_vs_deox_crossfire` (30:46) | the recording continues on the next map; everything after the change is "aftermatch" and not counted. The 2D / 3D views show the first map only |
| Warm-up only, no match round | `Match_mp_cluster_jOZum75b` | the scoreboard counts nothing; a 134 s stretch without positions in the warm-up (03:00), and positions on roofs outside the drawn map |
| Recording starts mid-match | `Match_mp_strike_TjLEPKo1` (9:7), `infes/20261005_inf_vs_sag_citystreets` (1:1), `infes/20261005_inf_vs_sag_crash` (5:5) | earlier rounds are missing; the game's scoreboard includes them, so 9-10 players per demo differ from the killfeed count (expected) |
| Scoreboard ≠ killfeed by one | `Match_mp_cluster_HWybxCU0` (ALPHA Shooter D 11 vs 10, deox m1taR K 14 vs 13), `Match_mp_crossfire_Q4yUjGvh` (deox reflex- D 0 vs 1) | the scoreboard is the server's own count. The difference of one could not be attributed to a specific event (possible: a reconnect, a death the scoreboard does not count). The viewer shows the scoreboard and logs the difference (`console.debug`) |
| Deaths without killfeed entry | `FPS_324087_mp_backlot_x_BDaN` (2 of 35), `Match_mp_strike_BpCHnb5O` (1 of 31) | the position track shows the player dying, but no obituary arrives within 1 s, so the kill is missing in the feed and in every count derived from it. The parser decodes these demos without errors; the cause is not visible in the demo |
| ~2.9-4.0 % of positions "standing still in the air" | all maps | invisible clip brushes and caulked faces (never drawn, but walkable) and brush models (`script_brushmodel`), which are not in the render export; the script models (cars) are counted since this round |
| Script models of the mod: Promod's sandbags and corkboards (mp_strike), the camouflaged `weapon_m82_mp_*` / `weapon_g36_mp_*` models (mp_citystreets) are not in the stock files and are not drawn | mp_strike, mp_citystreets | the mod's own fast file |
| Sound: no ambient track in any sample demo - their Promod servers set none (`CS_AMBIENT` empty), so the 3D view plays none either; Promod's own sounds (`promod_planted`, `promod_defused`, `promod_destroyed`: 631 local sounds) were not played when this table was made - they are exported from the Promod files since (`_sound/aliases.json` → `promod`, played for Promod demos) | all demos | as the game's client with these servers; the maps' ambient tracks are exported for demos of stock servers |
| Sound: stereo panning by the direction (the game's Miles 3D mixing is not public); GIF is silent. The game sets no reverb in multiplayer | all demos | `js/view3d/sound.js` |
| Traced shots and the server's hits: 28.3 % of the server's flesh impacts have a traced shot that stops at a player (the recorder's own shots 41.5 %); the others leave a wall impact behind the victim | all demos | the game's client guesses the same way - from the frame before the shot's snapshot, with its own seed - and the server seeds with a different time (`lastServerTime`), so even the recorder's own client draws its bullets elsewhere than the server hits (`docs/findings.md` "The client's view of the shot") |
| Lighting: the sun's two shadow partitions are fixed squares around the view (2,400 / 9,600 units, 2048²), not the game's frustum-fitted 1024² maps | all maps | `js/view3d/shadows.js`, `docs/findings.md` |
| Animations: the players play the game's own animations, blend times and angle controllers; the playback rate of moving animations follows the distance walked exactly (the game scales it by speed / move speed, clamped); a corpse plays its death from the start when a kill of its player is within 1.5 s (the game reads an entity flag the parser does not keep) | all demos | `js/view3d/animator.js`, `controllers.js`; samples without animation state fall back to the movement-based choice |
| Corpses lie up to 125 units from the death cross (the death clip's root motion, as in the game); the demo's corpse entities stay until the round ends, a kill without a corpse entity in the demo is shown for 5 s | all demos | `animator.corpsesAt` |
| Weapons: scopes, red dots and grips are not drawn - the game has no third-person models for them either; the gold Desert Eagle uses the silver one, flashbangs have no model (skeletons in shared arrays); the USP has no texture (grey) | all demos | `tools/export/weapons_export.py`, `docs/findings.md` |
| Looking up / down, the third-person head stays level and only the back bends by the view pitch | all demos | as in the game: the MP models have no `back_up` controller bone (`docs/findings.md`) |
| Turret (mounted SAW) animations: not in `common_mp.ff`, and which of their anim-tree entries the game omits is inferred (`tools/export/animtree.py`) | none of the sample maps has turrets | |
| Stale players (not sent by the server) are drawn as the hollow capsule; while a model loads the capsule stands in | all demos | by design |
| Video export, WebM fallback (browsers without H.264 in WebCodecs): `MediaRecorder` records in real time, so a computer that renders slower than the frame rate makes the video longer and uneven (test: 6.7 s instead of 5.0 s at 48 ms per frame), and the WebM has no duration in its header (some players show no length until played through) | - | the browser's recorder takes the wall clock; MP4 and GIF are timed per frame and not affected |
| Video export, follow camera: it starts where the live follow camera is; switched on just before the export it starts 220 units behind the player, without collision - walls can stand between camera and player | - | as the live follow camera |

## Demos (generated)

| Demo | Map | Mode | Length | Players A/B (+spec) | Rounds (match/all) | Score | Kills (live / TK / suicide / world) | Bomb P/D/E | Parse | Issues |
|---|---|---|---|---|---|---|---|---|---|---|
| `FPS_324087_mp_backlot_x_BDaN.dm_1` | mp_backlot_x | sd | 11:44 | 5/5 | 13/14 | // 13 : inf.eS 0 | 96 (87 / 0 / 8 / 0) | 1/0/0 | clean | 1 info |
| `FPS_324089_mp_crash_E6Hk.dm_1` | mp_crash | sd | 28:49 | 5/5 | 20/21 | inf.eS 7 : LANER 13 | 163 (149 / 0 / 1 / 1) | 4/1/0 | clean | 1 info |
| `FPS_324092_mp_strike_pdy1.dm_1` | mp_strike | sd | 13:45 | 5/5 | 15/16 | inf.eS 2 : YYT 13 | 111 (103 / 1 / 8 / 0) | 3/0/0 | clean | none |
| `FPS_327111_mp_crash_bFjF.dm_1` | mp_crash | sd | 23:34 | 5/5 (+1) | 23/23 | Team A 13 : Team B 10 | 159 (159 / 1 / 1 / 0) | 5/1/0 | clean | 1 info |
| `Match_mp_backlot_x_8xQPAHh5.dm_1` | mp_backlot_x | sd | 17:21 | 6/5 | 18/18 | LAFINE 5 : myQuest 13 | 140 (138 / 1 / 1 / 0) | 5/2/0 | clean | none |
| `Match_mp_backlot_x_uGGDzj83.dm_1` | mp_backlot_x | sd | 20:03 | 5/5 | 18/19 | Team A 5 : Team B 13 | 136 (126 / 0 / 10 / 0) | 5/1/0 | clean | none |
| `Match_mp_backlot_x_uR4pgAiK.dm_1` | mp_backlot_x | sd | 17:21 | 6/5 | 18/18 | LAFINE 5 : myQuest 13 | 140 (138 / 1 / 1 / 0) | 5/2/0 | clean | none |
| `Match_mp_cluster_HWybxCU0.dm_1` | mp_cluster | sd | 30:46 | 5/5 | 20/21 | deox 7 : ALPHA 13 | 188 (152 / 2 / 12 / 0) | 8/0/1 | clean | 1 info |
| `Match_mp_cluster_jOZum75b.dm_1` | mp_cluster | sd | 24:02 | 1/2 | 0/0 | Team A 0 : Team B 0 | 8 (0 / 0 / 8 / 0) | 0/0/0 | clean, 3 warning(s) | 4 warn 2 info |
| `Match_mp_crash_5xynbeJD.dm_1` | mp_crash | sd | 28:03 | 5/5 | 22/23 | ALPHA 13 : deox 9 | 178 (163 / 0 / 9 / 0) | 7/1/0 | clean | 1 info |
| `Match_mp_crash_W8hgKGr1.dm_1` | mp_crash | sd | 33:46 | 5/5 (+1) | 29/30 | deox 16 : W@rZ 13 | 228 (217 / 1 / 9 / 0) | 4/0/0 | clean | 2 info |
| `Match_mp_crash_c5l9TsrJ.dm_1` | mp_crash | sd | 19:17 | 6/5 | 19/20 | inf.eS 13 : CAS1 6 | 149 (141 / 1 / 9 / 1) | 4/0/1 | clean | 1 info |
| `Match_mp_crash_eCMiGVlm.dm_1` | mp_crash | sd | 27:14 | 5/5 | 22/22 | Team A 9 : Team B 13 | 165 (165 / 3 / 0 / 0) | 7/1/0 | clean | 2 info |
| `Match_mp_crossfire_0JILLpdq.dm_1` | mp_crossfire | sd | 29:36 | 5/5 | 23/24 | ALPHA 13 : deox 10 | 175 (167 / 0 / 0 / 0) | 12/4/0 | clean | 1 info |
| `Match_mp_crossfire_FXrJV0U6.dm_1` | mp_crossfire | sd | 16:27 | 4/4 | 18/18 | Team A 12 : Team B 6 | 93 (93 / 0 / 0 / 0) | 5/0/0 | clean | 1 info |
| `Match_mp_crossfire_Q4yUjGvh.dm_1` | mp_crossfire | sd | 31:41 | 5/7 | 22/22 | Team A 13 : Team B 9 | 191 (165 / 1 / 9 / 0) | 12/3/1 | clean | 3 info |
| `Match_mp_strike_3A39ZNZr.dm_1` | mp_strike | sd | 23:46 | 5/5 | 20/21 | deox 7 : ALPHA 13 | 154 (143 / 2 / 10 / 0) | 7/2/0 | clean | 1 info |
| `Match_mp_strike_BpCHnb5O.dm_1` | mp_strike | sd | 21:24 | 5/5 (+1) | 16/17 | [SaG] 6 : RL 9 | 127 (116 / 2 / 9 / 0) | 5/2/0 | clean | 1 info |
| `Match_mp_strike_JsjiwJTx.dm_1` | mp_strike | sd | 33:28 | 5/5 | 20/20 | Team A 13 : Team B 7 | 176 (143 / 0 / 3 / 1) | 8/1/0 | clean, 1 warning(s) | 1 warn 1 info |
| `Match_mp_strike_KG4JQgq7.dm_1` | mp_strike | sd | 20:56 | 5/5 | 20/20 | myQuest 13 : LAFINE 7 | 146 (146 / 0 / 0 / 0) | 3/0/0 | clean | none |
| `Match_mp_strike_TjLEPKo1.dm_1` | mp_strike | sd | 04:10 | 5/5 (+1) | 4/4 | RL 13 : [SaG] 7 | 28 (28 / 1 / 0 / 0) | 1/1/0 | clean, 1 warning(s) | 1 warn 1 info |
| `Match_mp_strike_nxzWi1lO.dm_1` | mp_strike | sd | 02:29 | 5/5 | 1/1 | myQuest 1 : LAFINE 0 | 11 (9 / 0 / 1 / 0) | 0/0/0 | clean | 1 info |
| `Match_mp_strike_qPN2I122.dm_1` | mp_strike | sd | 20:56 | 5/5 | 20/20 | myQuest 13 : LAFINE 7 | 146 (146 / 0 / 0 / 0) | 3/0/0 | clean | none |
| `Match_mp_strike_rpDItOUs.dm_1` | mp_strike | sd | 35:25 | 5/5 | 24/25 | [SaG] 13 : inf.eS 11 | 187 (175 / 1 / 10 / 0) | 10/0/2 | clean | none |
| `backlot_deox1st.dm_1` | mp_backlot_x | sd | 15:59 | 5/5 (+1) | 15/15 | BRAVO 13 : deox 2 | 107 (102 / 0 / 0 / 2) | 3/3/0 | clean | none |
| `demo0024.dm_1` | mp_backlot_x | sd | 28:32 | 5/5 | 22/23 | ALPHA 9 : RL 13 | 168 (159 / 0 / 10 / 0) | 8/2/0 | clean | 1 info |
| `demo0025.dm_1` | mp_cluster | sd | 16:28 | 5/5 | 15/16 | ALPHA 13 : RL 2 | 119 (108 / 0 / 11 / 0) | 2/1/0 | clean | 1 info |
| `demo0026.dm_1` | mp_strike | sd | 26:22 | 5/5 | 20/20 | ALPHA 13 : RL 7 | 165 (141 / 2 / 9 / 0) | 5/2/0 | clean | none |
| `deoxstrike2nd.dm_1` | mp_strike | sd | 30:32 | 5/5 (+1) | 23/24 | deox 10 : BRAVO 13 | 198 (166 / 3 / 9 / 1) | 11/2/0 | clean | none |
| `dmglive_Match_mp_citystreets_EMrLg06G.dm_1` | mp_citystreets | sd | 24:51 | 6/6 | 21/22 | LAFINE 8 : BRAVO 13 | 161 (149 / 2 / 3 / 1) | 8/2/2 | clean | 1 info |
| `dmglive_Match_mp_crash_MagGPbhC.dm_1` | mp_crash | sd | 25:44 | 6/6 | 22/23 | BRAVO 13 : LAFINE 9 | 168 (158 / 1 / 8 / 0) | 8/1/7 | clean | 1 info |
| `infes/20260903_inf_vs_deox_backlot.dm_1` | mp_backlot_x | sd | 34:15 | 5/5 | 24/25 | deox 13 : inf.eS 11 | 241 (174 / 3 / 15 / 0) | 8/1/1 | clean | 1 info |
| `infes/20260903_inf_vs_deox_cluster.dm_1` | mp_cluster | sd | 26:33 | 5/5 | 19/20 | deox 13 : inf.eS 6 | 166 (145 / 1 / 9 / 0) | 10/4/0 | clean | none |
| `infes/20260903_inf_vs_deox_strike.dm_1` | mp_strike | sd | 20:44 | 5/5 | 16/16 | inf.eS 13 : deox 3 | 119 (113 / 0 / 5 / 0) | 6/1/0 | clean | none |
| `infes/20260909_inf_vs_lafine_backlot.dm_1` | mp_backlot_x | sd | 36:47 | 5/6 | 24/25 | inf.eS 11 : LAFINE 13 | 188 (172 / 0 / 12 / 1) | 6/1/0 | clean | none |
| `infes/20260909_inf_vs_lafine_cluster.dm_1` | mp_cluster | sd | 26:34 | 5/5 | 19/20 | LAFINE 6 : inf.eS 13 | 158 (141 / 0 / 10 / 0) | 11/3/0 | clean | none |
| `infes/20260909_inf_vs_lafine_strike.dm_1` | mp_strike | sd | 35:11 | 6/5 | 19/20 | LAFINE 6 : inf.eS 13 | 190 (139 / 1 / 19 / 2) | 6/1/0 | clean | none |
| `infes/20260914_inf_vs_warz_backlot.dm_1` | mp_backlot_x | sd | 08:26 | 5/5 | 7/8 | inf.eS 5 : W@rZ 1 | 106 (43 / 2 / 7 / 0) | 1/0/0 | clean | none |
| `infes/20260914_inf_vs_warz_strike.dm_1` | mp_strike | sd | 19:33 | 5/5 | 16/16 | inf.eS 13 : W@rZ 3 | 114 (113 / 0 / 0 / 0) | 6/1/0 | clean | none |
| `infes/20260915_inf_vs_alpha_cluster.dm_1` | mp_cluster | sd | 28:45 | 5/5 | 21/22 | inf.eS 8 : ALPHA 13 | 175 (152 / 0 / 11 / 0) | 7/2/0 | clean | none |
| `infes/20260915_inf_vs_alpha_strike.dm_1` | mp_strike | sd | 31:30 | 5/5 | 21/22 | inf.eS 8 : ALPHA 13 | 195 (157 / 0 / 10 / 1) | 6/1/0 | clean | none |
| `infes/20260916_inf_vs_revolt_backlot.dm_1` | mp_backlot_x | sd | 42:42 | 5/5 | 22/24 | RL 9 : inf.eS 13 | 229 (163 / 1 / 22 / 1) | 8/1/0 | clean, 1 warning(s) | 1 warn  |
| `infes/20260916_inf_vs_revolt_strike.dm_1` | mp_strike | sd | 25:34 | 5/5 | 19/21 | inf.eS 13 : RL 6 | 149 (138 / 1 / 9 / 0) | 7/1/0 | clean | none |
| `infes/20260917_inf_vs_myquest_backlot.dm_1` | mp_backlot_x | sd | 34:35 | 5/7 | 23/24 | myQuest 13 : inf.eS 10 | 211 (165 / 0 / 18 / 0) | 12/2/4 | clean | 1 info |
| `infes/20260917_inf_vs_myquest_strike.dm_1` | mp_strike | sd | 24:16 | 5/5 | 16/17 | myQuest 13 : inf.eS 3 | 132 (118 / 1 / 9 / 0) | 7/1/0 | clean | none |
| `infes/20260920_inf_vs_cas1_backlot.dm_1` | mp_backlot_x | sd | 30:19 | 5/6 | 22/23 | CAS1 9 : inf.eS 13 | 212 (160 / 4 / 16 / 1) | 6/1/1 | clean | none |
| `infes/20260920_inf_vs_cas1_citystreets.dm_1` | mp_citystreets | sd | 30:12 | 5/6 | 20/21 | CAS1 7 : inf.eS 13 | 174 (147 / 0 / 25 / 1) | 9/1/0 | clean | 1 info |
| `infes/20260920_inf_vs_cas1_crash.dm_1` | mp_crash | sd | 19:17 | 6/5 | 19/20 | inf.eS 13 : CAS1 6 | 149 (141 / 1 / 9 / 1) | 4/0/1 | clean | 1 info |
| `infes/20260920_inf_vs_cas1_strike.dm_1` | mp_strike | sd | 31:09 | 5/5 | 16/17 | CAS1 3 : inf.eS 13 | 161 (117 / 1 / 27 / 1) | 4/0/0 | clean | none |
| `infes/20260922_inf_vs_sag_backlot.dm_1` | mp_backlot_x | sd | 39:53 | 5/5 | 29/30 | inf.eS 16 : [SaG] 13 | 265 (211 / 2 / 12 / 3) | 15/3/0 | clean | 2 info |
| `infes/20260922_inf_vs_sag_cluster.dm_1` | mp_cluster | sd | 33:29 | 5/5 | 22/23 | [SaG] 9 : inf.eS 13 | 198 (169 / 1 / 4 / 0) | 10/3/0 | clean | none |
| `infes/20260922_inf_vs_sag_strike.dm_1` | mp_strike | sd | 35:25 | 5/5 | 24/25 | [SaG] 13 : inf.eS 11 | 187 (175 / 1 / 10 / 0) | 10/0/2 | clean | none |
| `infes/20260924_inf_vs_bravo_backlot.dm_1` | mp_backlot_x | sd | 54:59 | 6/5 (+1) | 36/36 | BRAVO 17 : inf.eS 19 | 285 (255 / 3 / 9 / 0) | 18/1/8 | clean | 1 info |
| `infes/20260924_inf_vs_bravo_strike.dm_1` | mp_strike | sd | 72:22 | 6/5 (+1) | 36/37 | BRAVO 19 : inf.eS 17 | 337 (268 / 4 / 28 / 0) | 15/3/4 | clean | 1 info |
| `infes/20260927_inf_vs_nosweat_backlot.dm_1` | mp_backlot_x | sd | 20:22 | 5/5 | 18/18 | nosweat 13 : inf.eS 5 | 131 (130 / 1 / 0 / 0) | 9/1/0 | clean, 1 warning(s) | 1 warn  |
| `infes/20260927_inf_vs_nosweat_strike.dm_1` | mp_strike | sd | 34:09 | 5/5 | 24/25 | inf.eS 11 : nosweat 13 | 191 (174 / 2 / 12 / 0) | 8/1/0 | clean | 1 info |
| `infes/20260928_inf_vs_deox_citystreets.dm_1` | mp_citystreets | sd | 34:35 | 5/5 (+1) | 22/23 | inf.eS 13 : deox 9 | 208 (159 / 1 / 14 / 0) | 9/5/0 | clean | 1 info |
| `infes/20260928_inf_vs_deox_crash.dm_1` | mp_crash | sd | 35:06 | 5/5 (+1) | 24/25 | inf.eS 11 : deox 13 | 193 (177 / 1 / 12 / 0) | 10/0/0 | clean | 2 info |
| `infes/20260928_inf_vs_deox_crossfire.dm_1` | mp_crossfire | sd | 32:44 | 5/5 (+1) | 22/23 | inf.eS 13 : deox 9 | 176 (155 / 1 / 12 / 0) | 13/3/0 | clean, 1 warning(s) | 1 warn 1 info |
| `infes/20261001_inf_vs_bravo_citystreets.dm_1` | mp_citystreets | sd | 36:40 | 5/6 (+1) | 23/23 | inf.eS 13 : BRAVO 10 | 176 (170 / 1 / 3 / 0) | 10/2/6 | clean | 1 info |
| `infes/20261001_inf_vs_bravo_cluster.dm_1` | mp_cluster | sd | 40:39 | 6/5 (+1) | 21/22 | BRAVO 8 : inf.eS 13 | 173 (153 / 1 / 2 / 0) | 13/3/7 | clean | none |
| `infes/20261001_inf_vs_bravo_crash.dm_1` | mp_crash | sd | 39:53 | 6/5 (+1) | 23/24 | BRAVO 13 : inf.eS 10 | 201 (166 / 1 / 15 / 1) | 9/1/4 | clean | 2 info |
| `infes/20261001_inf_vs_bravo_crossfire.dm_1` | mp_crossfire | sd | 57:11 | 5/6 (+1) | 30/31 | inf.eS 14 : BRAVO 16 | 281 (215 / 1 / 37 / 0) | 21/4/7 | clean | 1 info |
| `infes/20261005_inf_vs_sag_citystreets.dm_1` | mp_citystreets | sd | 35:58 | 5/5 (+1) | 28/28 | inf.eS 14 : [SaG] 16 | 205 (198 / 2 / 3 / 0) | 8/1/0 | clean, 1 warning(s) | 1 warn 3 info |
| `infes/20261005_inf_vs_sag_crash.dm_1` | mp_crash | sd | 39:41 | 5/6 (+1) | 25/25 | [SaG] 19 : inf.eS 16 | 210 (171 / 1 / 3 / 0) | 11/4/0 | clean, 1 warning(s) | 1 warn 4 info |
| `myquest_maffia_backlot.dm_1` | mp_backlot_x | sd | 33:59 | 5/7 | 23/24 | myQuest 13 : inf.eS 10 | 207 (165 / 0 / 18 / 0) | 12/2/4 | clean | 1 info |
| `myquest_maffia_strike.dm_1` | mp_strike | sd | 23:56 | 5/5 | 16/17 | myQuest 13 : inf.eS 3 | 128 (118 / 1 / 9 / 0) | 7/1/0 | clean | none |
| `myquest_sleedy_backlot.dm_1` | mp_backlot_x | sd | 33:59 | 5/7 | 23/24 | myQuest 13 : inf.eS 10 | 207 (165 / 0 / 18 / 0) | 12/2/4 | clean | 1 info |
| `myquest_sleedy_strike.dm_1` | mp_strike | sd | 23:56 | 5/5 | 16/17 | myQuest 13 : inf.eS 3 | 128 (118 / 1 / 9 / 0) | 7/1/0 | clean | none |

## Positions against the 2D and 3D map

Every 8th transmitted position of a living player during the live match (warm-up, knife round and pauses are left out). *On floor*: a world or prop surface at most 6 units below the feet (found by a vertical ray, surfaces up to 18 units above the feet count). *Air*: the floor is further below (jumps, falls, ladders, and things that are not in the export, e.g. destructible cars and brush models). *Inside prop*: the chest point inside the box of a prop at least 16 units thick (shrunk by 6 units).

| Map | Demos | Samples | Outside compass rect | Outside 3D bounds | On world floor | On prop | On script model | Air | No floor | Inside prop box | Standing most on (props) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| mp_backlot_x | 17 | 333611 | 0.0 % | 0.0 % | 83.6 % | 1.0 % | 1.1 % | 14.4 % | 0.0 % | 0.3 % | me_dumpster_close 610, me_corrugated_metal4x8 396, com_pallet 314 |
| mp_crash | 11 | 232010 | 0.0 % | 0.0 % | 80.8 % | 2.6 % | 0.5 % | 16.1 % | 0.0 % | 1.7 % | ch_rubble_chunk02 1321, me_dumpster_close 1237, me_canopy_04 663 |
| mp_strike | 23 | 433333 | 0.0 % | 0.0 % | 82.7 % | 1.0 % | 0.6 % | 15.7 % | 0.0 % | 0.2 % | me_basket_wicker05 1242, me_dumpster_close 1062, vehicle_80s_sedan1_brndest 566 |
| mp_cluster | 8 | 141380 | 0.0 % | 0.0 % | 86.8 % | 1.2 % | 1.0 % | 11.0 % | 0.0 % | 0.0 % | bc_hesco_barrier_med 539, me_corrugated_metal4x4 341, vehicle_80s_sedan1_reddest 118 |
| mp_crossfire | 5 | 111190 | 0.0 % | 0.0 % | 85.2 % | 1.1 % | 1.3 % | 12.5 % | 0.0 % | 0.5 % | vehicle_80s_sedan1_tandest 274, vehicle_bus_destructable 222, com_cafe_table2 116 |
| mp_citystreets | 5 | 117565 | 0.0 % | 0.0 % | 85.3 % | 1.0 % | 1.0 % | 12.7 % | 0.0 % | 0.0 % | me_dumpster_close 425, vehicle_80s_sedan1_reddest 230, vehicle_delivery_truck 136 |

Script models (`js/view3d/scriptModels.js`: the script_model entities of the map and the script entities of the demo; *on script model*: an air sample in the box of one at its state at that time):

| Map | Script entities (per demo, summed) | Linked to a map entity | Destroyed during the demo | Models | Not exported (neither a script nor a prop model) | Standing most on |
|---|---|---|---|---|---|---|
| mp_backlot_x | 1025 | 323 | 136 | 14 | none | vehicle_80s_sedan1_silv_destructible_mp 1217, vehicle_80s_wagon1_brn_destructible_mp 1202 |
| mp_crash | 591 | 143 | 77 | 16 | none | vehicle_80s_sedan1_red_destructible_mp 757, vehicle_80s_sedan1_brn_destructible_mp 154 |
| mp_strike | 2023 | 253 | 148 | 15 | mil_sandbag_desert_long, ch_corkboard_metaltrim_3x4 | vehicle_80s_sedan1_green_destructible_mp 937, vehicle_80s_sedan1_brn_destructible_mp 752 |
| mp_cluster | 420 | 112 | 46 | 10 | none | vehicle_80s_sedan1_green_destructible_mp 1064, vehicle_80s_sedan1_green_destroyed 222 |
| mp_crossfire | 366 | 125 | 58 | 14 | none | vehicle_80s_sedan1_silv_destructible_mp 905, vehicle_80s_sedan1_green_destructible_mp 239 |
| mp_citystreets | 684 | 236 | 83 | 22 | ch_corkboard_metaltrim_4x8 | vehicle_80s_sedan1_silv_destructible_mp 441, vehicle_80s_wagon1_brn_destructible_mp 346 |

Height of the feet above the floor for the samples counted as *air* (share of all samples):

| Map | 6-16 | 16-32 | 32-64 | 64-128 | 128+ | Still in the air | Most frequent still spots (x, y, z: samples) |
|---|---|---|---|---|---|---|---|
| mp_backlot_x | 3.5 % | 3.3 % | 4.4 % | 2.0 % | 1.1 % | 4.0 % | 0,-2112,146 550, -256,-1920,164 206, 640,512,206 181 |
| mp_crash | 3.7 % | 5.0 % | 4.8 % | 1.5 % | 1.2 % | 3.7 % | 1792,320,244 655, 0,960,240 242, 1728,640,175 144 |
| mp_strike | 3.1 % | 3.6 % | 6.2 % | 2.2 % | 0.6 % | 3.7 % | 1728,192,51 441, 384,1216,49 437, -1280,1472,74 364 |
| mp_cluster | 3.2 % | 2.6 % | 4.1 % | 0.6 % | 0.5 % | 3.3 % | -3456,2944,358 782, -3456,3008,358 443, -3456,3072,358 409 |
| mp_crossfire | 4.0 % | 3.4 % | 3.9 % | 0.9 % | 0.3 % | 2.9 % | 4864,-1920,192 89, 5568,-3008,28 76, 4032,-2496,110 62 |
| mp_citystreets | 4.6 % | 2.9 % | 4.1 % | 0.6 % | 0.5 % | 3.0 % | 4928,960,44 83, 5056,-2112,36 78, 4736,-832,5 48 |

## Sound

The sounds the 3D view plays (`js/view3d/sound.js`) against the exported aliases (`maps3d/_sound/aliases.json`, `maps3d/<map>/sounds.json`). *Cues*: the sound events of the demo with an alias (player events, the server's sound alias events, explosions, the demo's bullet impacts, the local sounds); *world impacts*: the traced bullet hits (fx.js) with an impact sound; *files*: the audio files the demo's aliases can play, each decoded once (failures counted).

| Map | Demos | Cues | Shots with sound | Footsteps with sound | World impacts with sound | Server sounds with alias | Local sounds with alias | Loops | Most frequent | Without alias | Files (decode failures) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| mp_backlot_x | 17 | 452387 | 99.9 % of 66871 | 100.0 % of 152310 | 97.7 % of 69141 | 100.0 % of 12207 | 90.5 % of 1690 | 268 | footsteps / landings 322306, shots 66821, weapon handling 25534 | promod_planted 134, no fire sound: none 50, promod_defused 25, promod_destroyed 2 | 146 (0) |
| mp_crash | 11 | 272371 | 99.9 % of 43871 | 100.0 % of 90395 | 95.6 % of 47513 | 100.0 % of 6541 | 92.5 % of 1115 | 107 | footsteps / landings 192659, shots 43847, weapon handling 14066 | promod_planted 73, no fire sound: none 24, promod_defused 10, promod_destroyed 1 | 150 (0) |
| mp_strike | 23 | 577273 | 99.9 % of 70989 | 100.0 % of 203829 | 96.2 % of 75959 | 100.0 % of 13048 | 91.9 % of 2113 | 300 | footsteps / landings 435078, shots 70925, weapon handling 31914 | promod_planted 145, no fire sound: none 64, promod_defused 22, promod_destroyed 4 | 153 (0) |
| mp_cluster | 8 | 179301 | 99.8 % of 19271 | 100.0 % of 64924 | 96.0 % of 20639 | 100.0 % of 5496 | 88.2 % of 651 | 123 | footsteps / landings 136733, shots 19242, weapon handling 9376 | promod_planted 61, no fire sound: none 29, promod_defused 16 | 144 (0) |
| mp_crossfire | 5 | 155365 | 99.9 % of 25443 | 100.0 % of 51596 | 97.3 % of 26796 | 100.0 % of 5031 | 85.3 % of 556 | 314 | footsteps / landings 109072, shots 25422, weapon handling 8312 | promod_planted 63, no fire sound: none 21, promod_defused 14, promod_destroyed 5 | 149 (0) |
| mp_citystreets | 5 | 144974 | 99.9 % of 17559 | 100.0 % of 49855 | 91.5 % of 21018 | 100.0 % of 6349 | 89.0 % of 511 | 377 | footsteps / landings 105437, shots 17539, weapon handling 8010 | promod_planted 44, no fire sound: none 20, promod_defused 11, promod_destroyed 1 | 158 (0) |

## Kill feed icons

Every kill of the demos through `C4.weapons.killIcons` - the mapping the side panel, the 3D kill feed (`js/c4/ui/killfeed.js`) and the MP4 / GIF exports use. A kill without a weapon icon shows the name of the weapon as text.

| Check | Result |
|---|---|
| Kills with a weapon icon | 11525 of 11537 (99.9 %) |
| Weapons / means of death used (kills, icon) | ak47_mp 3587 (ak47.png), ak74u_mp 3255 (akd74u.png), frag_grenade_mp 1244 (grenade.png), remington700_mp 1119 (remington_700.png), deserteagle_mp 822 (desert_eagle.png), m40a3_mp 643 (m40a3.png), MOD_SUICIDE 426 (suicide.png), MOD_MELEE 151 (knife.png), destructible_car 139 (car.png), m4_silencer_mp 36 (m4carbine.png), m4_mp 35 (m4carbine.png), g3_mp 21 (g3.png), MOD_FALLING 20 (falling.png), unknown 15 (-), g3_silencer_mp 13 (g3.png), m1014_mp 6 (benelli_m4.png), winchester1200_mp 5 (winchester1200.png) |
| Icons drawn | ak47.png 3587, akd74u.png 3255, grenade.png 1244, remington_700.png 1119, desert_eagle.png 822, m40a3.png 643, suicide.png 429, knife.png 151, car.png 139, m4carbine.png 71, g3.png 34, falling.png 20, benelli_m4.png 6, winchester1200.png 5 |
| Special cases (kills) | headshot 1042, suicide 632, grenade 1244, knife 151, falling 20, car 139, teamkill 405, bomb 0, world 20 |
| Headshots whose weapon is the one the killer held (the obituary names none; marked ≈) | 229 |
| Shown as text for want of an icon | unknown ("None") 8, unknown ("World entity (None)") 4 |

## Player models

Bodies and heads from the client states of the demo (`DemoData.playerModels`), checked against `maps3d/_characters`. Stances: share of the transmitted samples of playing clients; transitions = stance changes.

| Map | Demos | Factions team A / B (over both halves) | Models used | Missing | Stand / crouch / prone | Stance changes |
|---|---|---|---|---|---|---|
| mp_backlot_x | 17 | arab, usmc / usmc, arab | 20 | none | 78.3 % / 19.0 % / 2.7 % | 70557 |
| mp_crash | 11 | arab, usmc / usmc, arab | 16 | none | 75.9 % / 21.6 % / 2.5 % | 47402 |
| mp_strike | 23 | arab, usmc / usmc, arab | 18 | none | 79.9 % / 18.3 % / 1.8 % | 88974 |
| mp_cluster | 8 | arab, usmc / usmc, arab | 16 | none | 77.0 % / 20.3 % / 2.7 % | 28950 |
| mp_crossfire | 5 | arab, usmc / usmc, arab | 17 | none | 77.0 % / 20.4 % / 2.5 % | 22477 |
| mp_citystreets | 5 | arab, usmc / usmc, arab | 16 | none | 76.7 % / 19.7 % / 3.6 % | 25574 |

## Player animations

The animation the viewer plays (`js/view3d/animator.js`) for every 8th transmitted sample of a living player: the game's own legs / torso animation of the sample (Phase 3), or the movement-based choice where the demo has none. Categories by animation name. Stance check: the stance in the name of the legs animation (prone / crouch / stand) against the stance flags of the sample, without jumps, mantles, deaths and hit reactions.

| Check | Result |
|---|---|
| Samples (69 demos) | 1589494 |
| Driven by the game's animation state | 100.0 % (recording player: 100.0 % of 278433) |
| Movement-based fallback | 0.0 % no animation state, 0.0 % animation not exported |
| Legs animation agrees with the stance flags | 99.9 % of 1421095 |
| Legs animations | sprint 26.4 %, run 23.1 %, idle / aim 19.4 %, walk 17.9 %, jump / land 9.0 %, crawl 1.1 %, grenade 0.9 %, mantle 0.8 %, bomb plant 0.7 %, hit / stumble 0.5 %, other 0.2 %, death 0.0 % |
| Torso animation over the upper body | 11.6 % of the samples: reload 43.7 %, fire 35.2 %, grenade 17.9 %, weapon raise 2.2 %, melee 1.0 % |
| Clip weights sum to 1 / clips missing | 100.0 % / 0 |
| Weapon in the hands drawn | 100.0 % of the samples with a firearm; 13 models |
| Weapons without a world model | none |
| Deaths animated | 11531 of 11532: 11348 with the corpse entity of the demo (the server's death animation), 183 with a clip chosen from the movement |
| Corpse entities | 11803, animation exported for 11803 (death stand 10497, death crouch 816, death prone 490) |
| Largest root motion of a corpse | 125 units |
| Bomb plants: legs animation of the planter 2.5 s before the plant | 520 plants: pb_prone_bombplant (bomb case) 264, pb_crouch_bombplant (bomb case) 178, pb_stand_alert (bomb case) 78 |

The angle controllers of the game (`js/view3d/controllers.js`) for the same samples:

| Check | Result |
|---|---|
| Samples / non-finite angles | 1589494 / 0 |
| Legs yaw off the view yaw (root yaw) | 0-5° 43.5 %, 5-20° 29.1 %, 20-45° 19.9 %, 45+° 7.5 % |
| Leaning | 13.7 % |
| Prone on a slope (fTorsoPitch / fWaistPitch) | 1.2 % |
| Largest spine pitch (back_low + back_mid) | 85° |

The model lighting of the game (`js/view3d/lighting.js`, the map light grid) at the lighting origins of the same samples:

| Check | Result |
|---|---|
| Lit from grid points / the default for open sky / the default below the grid | 98.2 % / 1.7 % / 0.1 % |
| In the sun (visibility > 0.5) | 51.6 % |
| Dark (no sun, upward light < 0.1) | 0.0 % |
| Positions with grid points that need a sight trace (the game's needsTrace) | 7.9 % |
| Sight traces against the collision model: blocked | 632287 traces, 55.0 % blocked |
| Lighting changed by the traces (vs. every flagged point blocked; > 0.02) | 3.2 % |
| Reflection probe (the game's rule): position inside a DPVS cell / the probe of the cell is visible from the player | 100.0 % / 52.5 % |
| Reflection probe: the same as the nearest probe a sight trace reaches | 52.6 % |
| Demos whose server sent fog (config string 9, setExpFog) | 0 of 69 |

## Effects of the demos

The effects the demos record (`js/view3d/fx.js` demoEffectList: detonations, bullet impacts on players, scripted effects) and the muzzle flashes of the shots seen, against the exported effect definitions (`maps3d/<map>/fx.json`, `maps3d/_fx/common.json`).

| Check | Result |
|---|---|
| Demos | 69 |
| Effects with a definition | 59318: blood 19127, playFx 18269, explosion 13728, smoke 7303, flash 891 |
| Effects without a definition | none |
| Scripted effects (EV_PLAY_FX) | 18269 |
| Impacts whose table entry is empty (the game plays nothing there: fatal headshots have only an exit effect) | 812 |
| Shots with a muzzle flash | 99.5 % of 245635 (without: unknown 1208) |
| Shots traced against the world (bullet weapons) / hitting it / with an impact effect | 243837 / 98.6 % / 84.4 % |
| Surfaces hit | concrete 76278, metal 38133, plaster 36320, default 35301, wood 19100, paintedmetal 8810, glass 7604, asphalt 6959, rock 5845, dirt 5764 |
| Shots through a wall (exit effects) | 3.4 % (10163 exits) |
| Bullet hits on props (their collision surfaces) | 16.1 % of 250903 |
| Bullet hits on script models (the cars where they stand at the shot: their collision surfaces) | 6.4 % of 250903 |
| Traced shots stopped by a player (fx.js shotTracer: the hit boxes in the animated pose) | 4.4 % of 243837 |
| The server's flesh impacts (EV_BULLET_HIT on a player) with a traced shot of the same shooter within 100 ms that a player stops | 28.5 % of 19939 |
| ... of the shots without one | 2.5 % of 206217 |
| The recorder's own shots (from its player state: spread, ADS, view height, lean) / the server's flesh impacts of them matched | 39272 / 42.3 % of 5448 |
| Other players' shots guessed as aimed down the sights (CG_IsPlayerADS: the legs animation) | 42.1 % |
| Projectiles with a smoke trail (rockets, launched grenades) | 0 |
| Debris models of the demo effects exported / missing | fx_wood_splinter01, fx_wood_splinter02, weapon_m84_flashbang_grenade_burnt, weapon_us_smoke_grenade_burnt / - |
| Trace time per shot / building the hierarchy | 0.190 ms / 151-339 ms |

## Issues per demo

**`FPS_324087_mp_backlot_x_BDaN.dm_1`**

- info · kills · 2 of 35 deaths seen in the positions have no killfeed entry within 1 s

**`FPS_324089_mp_crash_E6Hk.dm_1`**

- info · props · 1.65 % of the positions are inside a prop box (vehicle_ch46e_damaged_front_piece 165; vehicle_ch46e_damaged_rear_piece 132; me_antenna 20; me_antenna2 13; me_antenna3 9)

**`FPS_327111_mp_crash_bFjF.dm_1`**

- info · props · 1.51 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 163; vehicle_ch46e_damaged_front_piece 93; me_antenna 21; me_antenna3 11; me_antenna2 6)

**`Match_mp_cluster_HWybxCU0.dm_1`**

- info · stats · 2 player(s) whose scoreboard K/D differs from the killfeed count (ALPHA Shooter: scoreboard 22/11, killfeed 22/10; deox m1taR: scoreboard 14/17, killfeed 13/17)

**`Match_mp_cluster_jOZum75b.dm_1`**

- warn · parse · Map change at 13:23: the recording continues on mp_backlot_fix. Everything from then on belongs to that map and is not counted (phase aftermatch).
- warn · parse · Map change at 14:00: the recording continues on mp_backlot_x. Everything from then on belongs to that map and is not counted (phase aftermatch).
- warn · parse · No match round in this demo (warm-up only) - the scoreboard counts nothing.
- warn · timeline · 3 gap(s) > 1 s without any position sample, longest 134.1 s at 03:00 (warmup)
- info · animations · 1 of 8 deaths without a death animation
- info · 3d · only 0 live-phase position samples - the map checks are skipped

**`Match_mp_crash_5xynbeJD.dm_1`**

- info · props · 1.52 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 210; vehicle_ch46e_damaged_front_piece 67; me_antenna3 12; me_antenna 11; me_antenna2 8)

**`Match_mp_crash_W8hgKGr1.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)
- info · props · 2.05 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 377; me_antenna 58; vehicle_ch46e_damaged_front_piece 22; me_antenna3 12; me_antenna2 6)

**`Match_mp_crash_c5l9TsrJ.dm_1`**

- info · props · 0.90 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 83; vehicle_ch46e_damaged_front_piece 23; me_antenna 15; com_floodlight_on 7; me_antenna2 2)

**`Match_mp_crash_eCMiGVlm.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("None") 1)
- info · props · 1.78 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 217; vehicle_ch46e_damaged_front_piece 82; me_antenna 39; com_floodlight_on 12; me_antenna2 5)

**`Match_mp_crossfire_0JILLpdq.dm_1`**

- info · timeline · 1 gap(s) > 1 s without any position sample, longest 1.1 s at 07:43 (live)

**`Match_mp_crossfire_FXrJV0U6.dm_1`**

- info · props · 0.60 % of the positions are inside a prop box (com_floodlight_on 35; vehicle_bus_destructable 28)

**`Match_mp_crossfire_Q4yUjGvh.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("None") 1)
- info · stats · 1 player(s) whose scoreboard K/D differs from the killfeed count (deox reflex-: scoreboard 0/0, killfeed 0/1)
- info · props · 0.74 % of the positions are inside a prop box (vehicle_bus_destructable 122; com_floodlight_on 27)

**`Match_mp_strike_3A39ZNZr.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`Match_mp_strike_BpCHnb5O.dm_1`**

- info · kills · 1 of 31 deaths seen in the positions have no killfeed entry within 1 s

**`Match_mp_strike_JsjiwJTx.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("World entity (None)") 1)
- warn · parse · Map change at 29:50: the recording continues on mp_crash. Everything from then on belongs to that map and is not counted (phase aftermatch).

**`Match_mp_strike_TjLEPKo1.dm_1`**

- warn · parse · The recording starts in the middle of the match at 9:7 - the first 16 rounds are not in the demo.
- info · stats · 9 player(s) whose scoreboard K/D differs from the killfeed count (expected: the scoreboard includes the rounds before the recording started) ([SaG]BALDONERO: scoreboard 8/16, killfeed 1/4; [SaG]GALLO: scoreboard 9/15, killfeed 2/4; [SaG]Robewixz: scoreboard 17/19, killfeed 1/4; [SaG]GAROLLO: scoreboard 11/18, killfeed 0/4; RL ninja: scoreboard 9/15, killfeed 3/3; RL Vahz: scoreboard 25/11, killfeed 6/2)

**`Match_mp_strike_nxzWi1lO.dm_1`**

- info · timeline · 1 gap(s) > 1 s without any position sample, longest 1.9 s at 01:32 (timeout)

**`demo0024.dm_1`**

- info · props · 0.54 % of the positions are inside a prop box (vehicle_bmp_dsty_static 106; vehicle_bulldozer 3; me_antenna 3; me_canopy_folded_01 2; me_canopy_large1_dmgleft 1)

**`demo0025.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`dmglive_Match_mp_citystreets_EMrLg06G.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("World entity (None)") 2; unknown ("None") 1)

**`dmglive_Match_mp_crash_MagGPbhC.dm_1`**

- info · props · 1.86 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 186; vehicle_ch46e_damaged_front_piece 71; me_antenna 52; me_antenna3 35; com_restaurantkitchenvent 13)

**`infes/20260903_inf_vs_deox_backlot.dm_1`**

- info · props · 0.57 % of the positions are inside a prop box (vehicle_bmp_dsty_static 128; me_antenna 3; me_canopy_folded_01 1)

**`infes/20260916_inf_vs_revolt_backlot.dm_1`**

- warn · parse · Map change at 36:19: the recording continues on mp_strike. Everything from then on belongs to that map and is not counted (phase aftermatch).

**`infes/20260917_inf_vs_myquest_backlot.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`infes/20260920_inf_vs_cas1_citystreets.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("None") 1)

**`infes/20260920_inf_vs_cas1_crash.dm_1`**

- info · props · 0.90 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 83; vehicle_ch46e_damaged_front_piece 23; me_antenna 15; com_floodlight_on 7; me_antenna2 2)

**`infes/20260922_inf_vs_sag_backlot.dm_1`**

- info · timeline · 2 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)
- info · props · 0.61 % of the positions are inside a prop box (vehicle_bmp_dsty_static 172; vehicle_bulldozer 1; me_antenna 1)

**`infes/20260924_inf_vs_bravo_backlot.dm_1`**

- info · timeline · 2 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`infes/20260924_inf_vs_bravo_strike.dm_1`**

- info · timeline · 3 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`infes/20260927_inf_vs_nosweat_backlot.dm_1`**

- warn · parse · Map change at 20:05: the recording continues on mp_strike. Everything from then on belongs to that map and is not counted (phase aftermatch).

**`infes/20260927_inf_vs_nosweat_strike.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`infes/20260928_inf_vs_deox_citystreets.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("None") 1)

**`infes/20260928_inf_vs_deox_crash.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)
- info · props · 1.59 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 242; vehicle_ch46e_damaged_front_piece 58; me_antenna 43; com_floodlight_on 32; me_antenna2 8)

**`infes/20260928_inf_vs_deox_crossfire.dm_1`**

- warn · parse · Map change at 30:46: the recording continues on mp_citystreets. Everything from then on belongs to that map and is not counted (phase aftermatch).
- info · props · 0.73 % of the positions are inside a prop box (vehicle_bus_destructable 136; com_floodlight_on 30)

**`infes/20261001_inf_vs_bravo_citystreets.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("None") 1)

**`infes/20261001_inf_vs_bravo_crash.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)
- info · props · 1.82 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 274; vehicle_ch46e_damaged_front_piece 89; me_antenna 68; com_floodlight_on 21; me_antenna2 14)

**`infes/20261001_inf_vs_bravo_crossfire.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`infes/20261005_inf_vs_sag_citystreets.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("None") 2)
- warn · parse · The recording starts in the middle of the match at 1:1 - the first 2 rounds are not in the demo.
- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)
- info · stats · 10 player(s) whose scoreboard K/D differs from the killfeed count (expected: the scoreboard includes the rounds before the recording started) (inf.eS Basham: scoreboard 14/21, killfeed 14/20; inf.eS emoLODIE: scoreboard 30/20, killfeed 29/19; inf.eS TiPSY: scoreboard 19/23, killfeed 17/22; [SaG]BRAMBILLA: scoreboard 15/26, killfeed 14/25; inf.eS paramore: scoreboard 36/21, killfeed 33/20; [SaG]GARO: scoreboard 24/22, killfeed 24/20)

**`infes/20261005_inf_vs_sag_crash.dm_1`**

- info · killfeed · kills shown with the weapon name for want of an icon (unknown ("World entity (None)") 1)
- warn · parse · The recording starts in the middle of the match at 5:5 - the first 10 rounds are not in the demo.
- info · timeline · 2 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)
- info · stats · 10 player(s) whose scoreboard K/D differs from the killfeed count (expected: the scoreboard includes the rounds before the recording started) (inf.eS Basham: scoreboard 22/25, killfeed 15/18; inf.eS emoLODIE: scoreboard 39/19, killfeed 27/14; inf.eS TiPSY: scoreboard 9/26, killfeed 7/18; [SaG]BRAMBILLA: scoreboard 25/24, killfeed 18/17; inf.eS paramore: scoreboard 29/30, killfeed 20/20; [SaG]GARO: scoreboard 25/24, killfeed 16/16)
- info · props · 2.56 % of the positions are inside a prop box (vehicle_ch46e_damaged_rear_piece 286; vehicle_ch46e_damaged_front_piece 186; me_antenna3 113; me_antenna 53; com_floodlight_on 19)

**`myquest_maffia_backlot.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)

**`myquest_sleedy_backlot.dm_1`**

- info · timeline · 1 gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)


_Generated by `tools/validate/validate.html` on 2026-11-03 14:28 UTC, 69 demos parsed, 0 failed._

## Performance: before and after real props

Measured with headless Chrome on an NVIDIA T400 (4 GB), 1600 × 1000, the overview camera of
"Reset view", 20 frames each with `gl.finish()`. "Before" is the box version of the props.
Loading is from the local server; on GitHub Pages the download (size column, served gzipped)
dominates. Triangles / draw calls are what the renderer drew; the props count every placement.

| Map | World triangles | Size before | Size after | World load | Props load + build | No props | Boxes (before) | Models LOD 0 (after) | Models, low detail |
|---|---|---|---|---|---|---|---|---|---|
| mp_strike | 204,523 | 13.3 MB | 16.2 MB (props 3.1 MB) | 58 ms | 89 ms | 206k / 191 calls / 0.39 ms | 252k / 193 calls / 0.30 ms | 1129k / 378 calls / 0.67 ms | 527k / 375 calls / 0.52 ms |
| mp_backlot_x | 217,437 | 14.4 MB | 17.9 MB (props 3.8 MB) | 32 ms | 73 ms | 219k / 158 calls / 0.33 ms | 263k / 160 calls / 0.34 ms | 853k / 342 calls / 0.59 ms | 444k / 337 calls / 0.65 ms |
| mp_crash | 115,799 | 7.4 MB | 12.0 MB (props 4.9 MB) | 26 ms | 120 ms | 117k / 156 calls / 0.37 ms | 165k / 158 calls / 0.33 ms | 866k / 377 calls / 0.64 ms | 338k / 368 calls / 0.74 ms |
| mp_cluster | 178,016 | 10.4 MB | 16.1 MB (props 5.8 MB) | 49 ms | 112 ms | 176k / 229 calls / 0.42 ms | 202k / 231 calls / 0.42 ms | 1093k / 553 calls / 1.21 ms | 433k / 515 calls / 0.66 ms |
| mp_crossfire | 167,209 | 10.6 MB | 13.8 MB (props 3.5 MB) | 33 ms | 79 ms | 167k / 200 calls / 0.43 ms | 218k / 202 calls / 0.34 ms | 1044k / 442 calls / 1.02 ms | 409k / 430 calls / 0.65 ms |
| mp_citystreets | 224,320 | 14.4 MB | 17.5 MB (props 3.4 MB) | 39 ms | 78 ms | 228k / 179 calls / 0.33 ms | 276k / 181 calls / 0.27 ms | 1278k / 394 calls / 0.68 ms | 569k / 389 calls / 0.57 ms |

The real props cost about 3.5 MB of download per map and 0.3 to 0.8 ms per frame on this
low-end GPU. That is far from limiting: 1.1-1.3 million triangles in under 1.3 ms. *Models (low
detail)* halves the triangles; on a weak integrated GPU it is the option to pick.

## cod2-demo port (2026-11)

The changes: [changes-cod2-port.md](changes-cod2-port.md). Headless Edge with the GPU (NVIDIA T400), the sample
demos, forced frames (`renderFrame(0, 0, true)`: the view and the shadow passes); 0 console errors in every run.

| Check | Before | After |
|---|---|---|
| Shader programs re-derived per frame (strike / backlot) | 627 / 1 023 | 0 / 0 |
| Forced frame, strike / backlot | 24.9 / 34 ms | 17.2 / 18.9 ms |
| Strike, one moment in first person: draw calls / triangles | 2 214 / 1.53 M | 1 503 / 0.63 M |
| Transparent double-sided materials drawn twice (strike) | 16 | 0 |
| Drawer kill feed: clicks highlighting the clicked entry | 0 / 6 | 6 / 6 |
| First-person weapon zig-zags (strike / crash; the recorder's) | 39 / 54 (0) | 2 / 4 (0) |
| Hit marker at the recorder's hits (strike, 5 hits x 80 / 600 / 1 300 ms) | not drawn | alpha 228 / 99-136 / 0, on the crosshair |
| Canvas pixels below alpha 255 (with alpha to coverage) | 0 | 0 |
| Heap after strike -> crash -> strike -> crash -> strike | - | 266 / 307 / 264 / 433 / 262 MB, GPU objects equal |
| maps3d size | 915.6 MB | 946.3 MB (textures 86 -> 103 MB, colour maps up to 1024 px) |

- Start state (a profile with the old keys `view` 2d, `camera` orbit, `killIcons` on, `killfeed` off): 3D, first
  person, no selection, trails off; the three old keys dropped, `killfeed` kept, migration version 1.
- `Tab`: the scoreboard shown and hidden on release in 3D orbit, first person and 2D; in a dropdown not taken.
- Display switches: crash, 8 players - names 8 / lines 8 / rings 8 on, 4 / 0 / 0 off (enemy names, view lines,
  rings), X-Ray "Players + names" 8 with enemy names off.
- Prop LODs (strike, orbit): 1 087 placements at LOD 0, 1 408 at the coarse LOD, the rest beyond their cull
  distance; first person 957 / 1 346.
- Player models: every body / head with its 4 LODs (300 / 500 / 1 200 units); 7 demos on 6 maps with no player
  surface without a colour map except `head_mp_arab_regular_sadiq`'s 4-triangle `,mc/lambert1`. The material
  resolver over the 22 zones: unresolved references 2 551 -> 1 241, contradictions between zones 29 -> 3; against
  the export before, 14 models gained materials (the arab bodies and heads, opforce sniper urban / justin, a humvee,
  the briefcase bomb's view model), none lost one. Still without one (as before): some weapon and view model
  surfaces (silencers, launchers, pistols: `weapon_usp`, `weapon_beretta`, `viewmodel_usp_*` ...), the projectiles,
  the ghillie heads, `head_mp_usmc_tactical_baseball_cap`'s third surface.
- Follow-up (resolver step 4 refined, all maps and the view models re-exported): against the export before, 42
  models gained their materials and none lost one - the USP, Beretta, M1911, Desert Eagle (world and view models),
  C4, claymore, RPG-7, the grenades and their projectiles, the benelli's view model parts, fx debris; left: one
  surface on each silenced / grenadier weapon (the suppressors, the M203 / GP-25), the world knife, the ghillie
  heads, `head_mp_usmc_tactical_baseball_cap`'s third surface, `body_mp_opforce_sniper`'s third. maps3d 945.9 MB.
  Sweep (strike, crash, citystreets) and the frame checks unchanged, 0 console errors.

## First-person crosshair and damage indicator (2026-11)

Strike, crash, backlot_x demos, the real code path (`ViewAnimator.state` + `ViewModel.renderHud`) at 60 fps steps, the
recorder and another player (up to 57 000 frames per client): 0 frames with a crosshair at full ADS, sprinting or with
a scoped rifle; 360 seeks and 240 re-ordered times identical; live 1x / 4x no step over 40 px; 0 console errors.
AK-47 at rest, player state: 3 / 2.5 / 2 degrees standing / crouched / prone, 7 running. Images on whole device pixels at
1280 x 720, 2560 x 1440, 1005 x 603 and a 2x display. `povDamage` and the health rows byte-identical to the code before on
two demos; the HUD canvas at 36 probes after the POV's hits per demo: red only in the low ammo counter and the
minimap's enemy pings.

## Gap analysis items 1 - 6 (2026-11)

First person 64.4 degrees vertical; AK-47 at full ADS 38.6 (cg 50); at ADS 0.6 58.97 aiming in, 64.39 aiming out (the game's
fractions 0.5 / 0.4). Lean: the eye 14.0 - 14.7 units aside at lean 0.47 - 0.5, at most 0.71 units per 60 fps frame. The AK-47's
reload, raise and quick raise at half their weapon time exactly at half the clip. `?demo=` with another origin or
`//host`: refused, no request sent. CSP: no violation over loading, 2D, 3D, playback and MP4 / GIF exports from both views
(GIFs 4.2 MB and 0.76 MB; MP4s 2.0 MB, 3.5 MB). Crosshair scan as before; the gap about a third larger, as the narrower
fov asks; 360 seeks identical; live 1x / 4x no step over 40 px; 0 console errors.

## Gap analysis items 7 - 12 (2026-11)

Four demos (strike, crash, backlot x 2; `demo0024` and `Match_mp_crash` for the HUD; 0 console errors on all). Map names
`constructor`, `__proto__`, `toString`: null. Invalid and empty files: the message on the page, one `console.warn`, no stack.
HUD elements on three demos: text, value, timer and image elements seen in place (round messages, Promod's banner and
team icons); all 15 localized references the four demos' elements use resolve to English, the rest being the scripts' own
texts; the video frame path draws them (`drawHud`, 0.075 ms per frame
at 1280 x 720). Scoreboard: 108 / 223 / 131 `b` commands, at most 53 - 95 s apart; team scores equal to the score pill; shown
in 3D and 2D. Timeline: 17 labels without overlap at 1600 px, thinned to numbers at 390 px, none past the bar, no page
scroll; a click jumps to the round's start and lights it, the old replay's observer is gone after opening another demo.
Fullscreen: first tested with `fullscreenElement` stubbed; since items 13 - 18 by the suite's `timebar`: real fullscreen in
Chrome and Edge, emulated in Firefox (headless Firefox has no window focus).

## Gap analysis items 13 - 18 (2026-11)

`node tools/audit/browser/run.mjs` against `tools/serve.py`, Chrome, Edge and Firefox, all suites passed, no console errors.
Three demos (strike, backlot `demo0024`, crash). Real fullscreen by real key and mouse input in Chrome and Edge, emulated in
Firefox. A first-person MP4 with sound exported in Chrome. `leak`: heap 245 - 265 MB, the second round at most 2 MB above the first, one live view, replay and renderer. Reload notes on the strike demo: 413 notes for
all players, 198 event sounds for the others only; heard only by resolving the cues, not by ear. Steps on `demo0024`: 504 steps,
offset at most 16 units, the frames' height change on the densest stairs spread 1.33 -> 0.98 units. Allocation sampled over 300
first-person frames (strike, 8 KB sampling): 545 -> 333 MB (the rest mostly three.js's uniforms); the effects' vertex hashes at 24
moments identical before and after. Seek median 46 ms cold, 21 - 28 ms warm; the first seek up to 0.9 s as before.
A caching lesson: the suite first ran against a server without `no-store` and a reused profile, and old modules were served;
the driver now disables the cache and the numbers above come from `tools/serve.py`.

## Gap analysis items 19 - 24 (2026-11)

The suite on three browsers, all passing, with the new `extras` suite on `demo0024`: 4 rules listed, faction icons OpFor and
Marines, loaded and swapped after half time, ping sparkline, a dropped weapon drawn in 2D, the switches, an obituary lower left,
the viewer's kill feed hidden only in first person. The game messages seen: bomb planted, dropped, recovered, defused. Checked by
eye on one screenshot each: "You killed", the planted message, the 2D icons; the obituary line only by its pixels.

## Gap analysis items 25 - 30 (2026-11)

The suite on three browsers, all passing, with the new `polish` suite (Chrome). Hints on `demo0024`: "Hold USE [F] to plant explosives",
"Press F to use:", weapon pickups by icon; 331 rows with the mantle hint. The first version read the hint strings at the wrong
config string base (it showed MP_OVERTIME's text): found by printing the strings, fixed; the suite now checks for raw references.
Flinch: 28 hits of the recorder, gone 500 ms after each. Sound hint: shown with no click, gone after one. Bob: only run with the
maximum forced to 8 on a Promod demo (0.71 up, 5.73 right at a sprint); no stock demo here. Hurt triggers: the first export wrote
none (a wrong key) and then bounds without the entity's origin: both caught by comparing with the zone's entity strings.
`demo_audit.mjs` over the 39 demos: no critical or major issue; server and counted scores agree. `site_audit.py`: 0 problems in
34,200 data references, 8,505 files, 971 MB. `map_audit.py`: 26 maps, 0 issues. `leftovers.py`: no code left from CoD2.

## First-person fov (2026-11-04)

demo0024 and Match_mp_crash, canvas at exactly 4:3, 16:9, 16:10, 21:9: 73.74° vertical at all four, horizontal 90 / 106.26 / 100.39 / 120.51,
square pixels. Full ADS: AK-74u 48.41, AK-47 43.69, Desert Eagle 58.17, M40A3 and R700 12.70 (vertical), each the file's `adsZoomFov` x 1.125.
Every 16 ms frame of one transition per weapon against the formula: 0 mismatches. `tools/audit/browser/scenarios/pov.js` keeps these
checks. No in-game screenshot was available.

