# Findings: reference projects

> **Note (2026-11-17).** Sections 1 - 4 are the first survey of the reference projects and keep its wording: "cod4-demo"
> there is the 2D viewer this project began as. Its `source/`, `python/` and `geometry/` folders and its
> `docs/ANALYSIS.md` are not in this repository; its parser, analysis and UI are `js/c4/` here. The counts are those of
> that time (23 maps, 35 + 34 demos): today 26 maps are exported and `demos/` holds 67 demos in one folder.

This is what the four reference projects contain and what cod4-demo can take from each.
All four are read-only. Code and assets are copied into this project and adapted here.

| Project | What it is | What we take from it |
|---|---|---|
| the first cod4-demo (then `C:\Claude\cod4-demo\source`) | Full 2D viewer: classic scripts, `C4` namespace, Blob worker, GPL-3.0. Verified on 53+ demos and cross-checked against its own Python extractor. | The parser and analysis (as they are), the 2D map renderer, heatmap and playback logic, the map images and calibration (`assets/maps`), the killfeed icons and the semantics in `docs/ANALYSIS.md`. |
| `C:\Claude\cod4-demo-inspector-main` | Fork of an older version of the same parser, plus a full three.js 3D viewer (textured maps, props, skinned and animated soldiers, six cameras). Its asset pipeline uses **Node and a patched OpenAssetTools (C++)**. | Ideas and verified facts: coordinate transforms, winding, camera designs, stance from the entity flags, interpolation, and "hollow when stale". Its code and assets serve as reference only (see the decision in section 6). |
| `C:\Claude\cod4-ff` | Python 3 (stdlib, Pillow for PNG) fast file extractor. `--geometry` exports GfxWorld, clipmap and entities for all 23 MP maps. | The base of our Python export pipeline (`gfxworld.py`, `clipmap.py`, `geometry.py`, `images.py`, `iwd.py`, `dds.py`). |
| `C:\Claude\cod4` | The game install (German): `zone\german\mp_*.ff` (21 stock maps), `usermaps\mp_backlot_x`, `usermaps\mp_cluster`, `main\iw_*.iwd` (textures). | The source data for the export. |

Test demos (at the time): `C:\Claude\cod4-demo\demos\` (35) and `demos\infes\` (34). All are CoD4X protocol 21, Promod, S&D.
There are about 15 on mp_strike (for example `20260903_inf_vs_deox_strike.dm_1`).

---

## 1. How demos are parsed

The source is the 2D viewer's `js/parser/*` and `js/analysis/*` (here: `js/c4/parser/*`, `js/c4/analysis/*`). The format is documented in the 2D viewer's `ANALYSIS.md` §1–2 (not in this repository).

1. **Container** (`parser/demo.js`). A `.dm_1` file is a sequence of records:
   - type 2: protocol (CoD4X)
   - type 0: server message (sequence, length, Huffman payload)
   - type 1: client archive frame (the recorder's own origin, velocity and angles at about 125 Hz)
   - type 3: reliable message
2. **Huffman** (`huffman.js`). A static table with a lookup decoder. Bits are read LSB first.
3. **Bit reader** (`msg.js`). Byte reads and bit reads use separate cursors, which is a CoD4 quirk.
4. **Messages** (`demo.js`):
   - op 1 gamestate: config strings, entity baselines, recorder client number
   - op 4 serverCommand: deduplicated per sequence
   - op 6 snapshot
   - op 11 configclient (CoD4X names and clan tags)
5. **Snapshots** (`delta.js`, `tables.js`). Each snapshot is delta-coded against an earlier one. It holds the playerState of the recorder or the player they follow, the entities in the recorder's PVS, and the client states. The field tables have 18 encodings and 1,047 fields. One misread bit breaks everything after it, so the decoder checks itself.
6. **Analysis** (`collect.js`, then `teams`, `rounds`, `events`, `weapons`, `povDamage`, `ownKills`, then `build.js`). It makes one pass over all snapshots and commands and produces **`DemoData`** (`format: 'cod4-demo-viewer/1'`). It runs in a Web Worker built from a Blob of the registered `C4.define` modules. The typed arrays are transferred, not copied.
7. **Protocols**:
   - Stock (map-centre-relative positions): untested for S&D.
   - CoD4X 17: tested on a fixture.
   - CoD4X 18 and later (raw float positions; 19 and 21 seen): 21 is tested on every sample.
8. **Damaged files.** The reader resynchronises at the next valid record and reports how many bytes it skipped.

Parse time is about 0.4–0.5 s for a 15 MB demo.

---

## 2. Per-tick data available (`DemoData`)

### Positions: `DemoData.positions[clientNum]` (typed arrays, one sample per snapshot, 50 ms)

| Field | Type | Source |
|---|---|---|
| `t` | Int32 ms, relative to the first snapshot | snapshot server time |
| `x`, `y`, `z` | Float32, world units | entity `pos` (others), playerState and archive frames (recorder) |
| `yaw`, `pitch` | Float32, degrees | entity `apos` (16-bit, 0.0055°) or playerState view angles |
| `flags` | Uint8 bitfield `PF` | `1` TRANSMITTED, `2` CROUCH, `4` PRONE, `8` FIRING, `16` DEAD, `32` FROM_PS (from entity flags `EF` crouch 0x4, prone 0x8, firing 0x40, dead 0x20000) |
| `weapon` | Uint8 weapon index | resolve per map load via `weaponLists` (CS 2258) |
| `legs`, `torso` | Uint16 anim tree index (cod4-demo) | entity `legsAnim` / `torsoAnim` (10 bits), playerState for the recorder; `& 0x1ff` = animation, bit `0x200` toggles when the same animation restarts; see "Animations (Phase 3)" |

`DemoData.corpses` (cod4-demo): every player corpse entity (entity type 2) as
`{client, t0, t1, x, y, z, yaw, legs, torso}` - the dead player's body with the death animation the
server chose (`legs`), from its first to its last snapshot.

**Stance** for every player is reliable. Without the TRANSMITTED bit, the sample is a carried-over value: the server did not send the player.

**Other players exist only while they are in the recorder's snapshots.** The median coverage while alive is 99%, the 5th percentile 93%. The inspector draws a player hollow when the last sample is older than 0.35 s, and skips a player with no sample in the current life. We do the same.

### Events and derived data

| Data | Where | Reliability |
|---|---|---|
| Kills (attacker, victim, weapon, headshot, MOD, teamkill, suicide, positions, distance, round) | `kills[]`, from the obituary (broadcast, so complete) | reliable. The weapon of a headshot kill is ≈ (from the lethal impact or the held weapon) |
| Health and damage | `povDamage` and `states` | **recorder only**. Other players' health is **not in the demo** |
| Weapon held | `positions[].weapon` | reliable while sent |
| Team and side | `teams`, `players[]`, side-at-time functions (halftime swap normalised to team keys A/B) | reliable |
| Scoreboard (score, K, A, D, ping) | `players[]` (server `b` command), plus HS%, TK, nade K/D, plants, defuses from the killfeed and messages | reliable. Assists come from the scoreboard |
| Damage dealt per player | **not in the demo** (only the recorder's hit-marker count) | n/a |
| Rounds, phases (warm-up, knife, live, halftime, timeout, after) | `rounds[]`, `phases`, `match` | reliable for Promod S&D, ≈ for the reason without status lines |
| Bomb (base, carried + carrier, dropped, planted + site, defused, exploded, unknown) | `bombTrack` (S&D only) | reliable for an attacking POV, partial for a defending POV |
| Grenades (kind, launch, trajectory segments, detonation) | `grenades[]` | trajectory and detonation reliable, thrower ≈ |
| Shots | `shotsSeen` (fire events) | only while in the snapshots |
| Chat, console, events (connect, leave, ready, timeout, …) | `chat`, `console`, `events` | reliable (what the POV received) |

**Sabotage:** no sample demo exists, and the bomb logic is only enabled for `sd`. We will show "bomb events not supported for this mode" instead of guessing.

---

## 3. 2D map coordinates ↔ world coordinates

- **World:** CoD units (1 unit = 1 inch), right-handed, **+Z up**. Demo positions, cod4-ff geometry and the inspector's assets all use the same untransformed coordinates. This is verified: 87–92% of player positions stand within 2 units of a collision floor.
- **Compass image:** `assets/maps/mp_<map>.png` (1024², cluster 512²) covers the rectangle from **config string 823**, `"compass_map_<map>" x1 y1 x2 y2`. The image is axis-aligned, north-up, with no mirroring (`northyaw` CS 822 = 0 in every sample):
  ```
  u = (x - minX) / (maxX - minX) * imgW
  v = (maxY - y) / (maxY - minY) * imgH
  ```
  `maps.js` holds fallback rectangles for the 6 verified maps:

  | Map | Rectangle |
  |---|---|
  | backlot | 2896 2616 / −2400 −2680 |
  | strike | 3304 2904 / −3128 −3528 |
  | crash | 2735 2528 / −1959 −2166 |
  | crossfire | 8288 1280 / 640 −6368 |
  | citystreets | 7712 2816 / 1376 −3520 |
  | cluster | 448 5952 / −4672 832 |

  Aliases: `mp_backlot_x` → `mp_backlot`, plus a longest-prefix match.
- **Renderer** (`ui/map/renderer.js`): one affine world→screen matrix with zoom, pan and quarter-turn rotation. The image, players, trails and heatmap are all drawn through it.
- **3D:** CoD is Z-up and three.js is Y-up. Either rotate the world group −90° about X, or keep the data Z-up with `camera.up = (0,0,1)`. We plan to keep Z-up, so demo positions go in unchanged. Yaw is degrees CCW from +X, and pitch is positive looking **down**. View heights are 60 standing, 40 crouched and 11 prone (or the playerState `viewHeightCurrent` for the recorder).

---

## 4. Map geometry from the fast files

### cod4-ff (Python, our base)

**The parser today (phase 7).** `tools/export/cod4ff` is a generated copy of cod4-ff's package `python/cod4ff`, byte for byte (`tools/export/vendor_cod4ff.py update` makes it and records the hashes in `cod4ff/VENDORED.json`; `check` compares copy, record and source). It was a fork before: 16 of the 26 shared modules differed. What this project had added to its copy - the state bits, constants and surface type bits of the materials, the image fields as reference targets, the GfxWorld's sky / probes / cells / light grid offsets, the clip map's partitions / AABB trees / dynamic entities, more than 64 surfaces per model, the loaded sounds' data slot and info, the wavelet decoder - is now part of cod4-ff, and cod4-ff's later work (the fixed reference calibration, name-reference tables, chain links) is part of the copy. The two things only this project had, its readers for effects and models, were passed to the parser as hooks (`tools/export/parser_hooks.py`) so that the parser no longer imported `fx_export` or `xmodel` (until cod4-ff 0.3.0, which reads them itself: see the next paragraph). Sentences below that say "the copy keeps ..." or "cod4ff now ..." describe when a thing was first added here; the code is cod4-ff's now. The forced full export with the generated copy gives the shipped `maps3d` byte for byte.

**The sequential pass of cod4-ff 0.3.0 (phase 10).** The parser now reads the whole asset list of a fast file in sequence: every asset type the game loads has a reader that follows the game's loader (`database/db_load.cpp`), effects, animations, weapons and the map among them. That it reads exactly is checked on the 148 fast files of the install (`cod4-ff/tools/stream_check.py`): every read ends where the next asset begins (276,758 assets), the five memory blocks come out at the sizes the zone header gives, and each of 12.4 million references lands on the data it refers to. Two of this project's stream readers became wrappers over the parser's: `fx_export.read_fx_def` builds its definition from `cod4ff.fx.read_fx_record` (the same result for all 6,774 effect definitions of the install) and `xanim.read_xanim` decodes its tracks from the offsets of `cod4ff.xanim.read_xanim_record` (the same decoder inputs for all 20,928 animations). The hooks are gone; `tools/export/parser_hooks.py` is only the one place where the exporters open a fast file.

**The exporters on the pass (item 4, 30 November 2026; cod4-ff 0.4.0).** Until this step the exporters still found most of what they export themselves, with code written before the pass existed: pattern scans for the XModel, effect, weapon, material, animation and sound structs and for the map's GfxWorld and clip map, calibrations by voting (chains of models for the material handles, chains of materials for the image references, chains of effect definitions, the runs of sound lists, the lowest reference as the start of an array), guesses by name (a colour map, an effect's debris models, a runner's effect) and passes that filled what one map's zone left open from another map's (`share_materials`, `share_textures`, `share_image_refs`, `share_variant_materials`, `share_dyn_materials`). All of it is replaced by lookups in the pass's result (`tools/export/parser_hooks.py`): the structs are the allocations the pass tagged with their asset type, the map is the GfxWorld / clip map record, a handle stands for the asset loaded through the field, insert slot or asset list entry it points to (`DB_ConvertOffsetToAlias`, `database/db_stream_load.cpp:39`: the reference is the block offset of the pointer that loaded the asset), a pointer to data for the zone offset the pass placed there (`DB_ConvertOffsetToPointer`, `:48`). A fast file is opened once per run. Where the old code had found the same thing the data did not change (the forced full export stayed byte-identical through that part, and got about three times faster); where the pass knows more or the old code was wrong, the data changed, in five kinds:

- *Image references* (138 files): 59 texture slots that the material chains' calibration had put on another material's image now name their own - e.g. mp_bloc's `wc/me_door_08` was drawn with `barrel_fire_col` and has `me_door_08_col`, the effect material `cloud_spark_rndhit_64` had the M40A3 scope's image and has `sparks_rndhit_64` - and about 2,000 slots that were open are named (mostly normal and specular maps); no material's texture is taken from another map or guessed by name any more (`textureFrom`, `textureGuess` are gone from the data).
- *Material handles* (43 files): all 36,574 handles resolve (235 were open, 17 were wrong: mp_broadcast's two ceiling rails get `mc/mtl_news_ticker_chain`, the humvee of mp_shipment the grey `,mc/lambert1` of `code_post_gfx_mp.ff` where it had a concrete wall, mp_showdown's orange its `mc/mtl_orange` without the correction by other maps); the eleven cargo hold panels of mp_cargoship, which had no material, have theirs. `props.json` → `stats.materialHandles` no longer holds the calibration's record.
- *Sounds* (9 files, 5 new audio files, 1.08 MB): two alias lists whose name is a reference had been left out (`weap_m249saw_turret_fire_plr` in 7 maps, `tv_shot_burst` in 2).
- *Effects* (28 files, 10 new model files, 15.5 KB): the 202 model references of effects that the map zones store as references to their asset list - the car glass pieces (`props/car_glass_*` → `fx_glass_piece_*`), the Christmas cluster bomb's gift boxes and others - are named, and the six watermelon chunks no longer carry `"guess": "name"` (the guess had been right).
- *Bone and skin arrays* (261 files; 15 geometry files fewer, 1.4 MB less): a model's bone names, parents and bind matrices and its surfaces' rigid vertex lists are often references - the zone stores an array of the same bytes once (1,348 of the 7,655 models of the 26 map zones and `common_mp.ff` have their bone arrays this way, 9,772 of 36,569 surfaces their vertex lists; `Load_XModel`, `db_load.cpp:3164` ff., `Load_XSurface`, `:2049`). The exporter could not follow them: 214 script models, one effect model and the M84 flashbang had stand-in bones at the origin (`tag_origin`, `bone1` ...), three view models and the camouflaged weapons took the skeleton of the exported model with the most similar name, and the vertices of such a surface all went on the root bone. Each array is now read at the place its reference names (`xmodel.link_shared_arrays`): the bones have their names and places (`vehicle_80s_hatch1_silv_door_lf`: `tag_door_left_front`, `tag_glass_left_front` ...), `viewmodel_usp` and `viewmodel_m16m203` have their vertices on the bones that move them, and models whose geometry is now the same byte for byte share one file. 165 model names have their own arrays in one zone and references in another: both give the same skeleton in every case.

Left as it was: `_characters/<model>.json` is one file per model for all maps, written by the last zone that holds the model. With the arrays read by their references the file no longer depends on that zone for its skeleton and skin; it still does where zones define a material of the same model differently - mp_manorhouse's `mc/com_glass_shattered_inside` (the engine's flat normal map, another specular map and environment map parameters, double sided) on the 25 glass models of the wagon and the hatchback: a texture slot the last zone leaves empty keeps the earlier zone's value, the other fields are the last zone's. A forced export of one map alone (`export_maps.py --map X --force-models`) leaves every file as the full export does for 19 of the 26 maps; on mp_backlot, mp_backlot_x, mp_carentan, mp_citystreets, mp_coastal, mp_convoy and mp_manorhouse it changes those three fields in up to 15 of the 25 files, and the next full export puts them back.

The exporters use the complete pass since 25 November 2026. Until then they ran the pass with the readers of cod4-ff 0.2.0 (a switch in `parser_hooks.py`, `SEQUENTIAL_0_2`), which gave the data shipped before, byte for byte. The switch to the complete pass changed 15 files of the forced full export and added 8 (no texture, model, animation, `world.json`, `props.json` or binary changed), because the parser now knows the name of every asset list entry and the place of every string, and references that this project's own layout of the effects left open resolve (`fx_export.read_zone_fx`, 24 references in six zones). "Today" in the list below means the data before the switch:

- `_fx/common.json`: `muzzleflashes/beretta_flash_wv`, the third-person muzzle flash of 12 weapons (`beretta_mp`, `usp_mp`, the M40A3, Dragunov, M14 and M21 variants), is one runner element whose three effects were unresolved, so those weapons have no muzzle flash in the 3D view today; it gets `beretta_flash_wv_a` / `_b` / `_c` (three definitions added). `explosions/clusterbomb` (the airstrike): the bomblet element starts `explosions/clusterbomb_exp` where it hits the ground (unresolved before: no explosion on impact). `explosions/aerial_explosion_large`: its debris models emit `fire/fire_smoke_trail_m` (one definition added). `explosions/helicopter_explosion_cobra`: the runner's effect, guessed by name, is confirmed (`guess` goes).
- `mp_showdown/fx.json`: the dust spirals (`dust/dust_spiral01`, `dust_spiral02`, placed four times through `dust_spiral_runner`) and `dust/dust_wind_slow_yel_loop` (placed three times) each get the smoke sprite `gfx_smk_white_atlas` on an element that had no material and was not drawn; `fire/firelp_med_pm_nodistort` (not placed) gets `gfx_fire_roar_pm` on two elements.
- `mp_crash/fx.json`: `smoke/car_damage_blacksmoke_fire` (a burning car) gets the glow `gfx_spotlight_lensflare_glwz20` on one element. `mp_bog/fx.json`: `misc/lighthaze_bog_a` (not placed) gets two materials; three materials guessed from a copied element are confirmed.
- `mp_farm/fx.json`, `mp_cargoship/fx.json`: the lightning effects name their thunder (`elm_thunder_distant`, `elm_thunder_strike`), so the two aliases enter the maps' `sounds.json` and eight sound files `_sound/amb_elements/elm_thunder_*.flac` (2.6 MB) are exported; the 3D view does not play an effect's sound elements, so nothing is heard. `weather/rain_mp_farm` names `weather/rain_splash` as its effect on impact; the element has no collision flag, so nothing is drawn for it.
- `fx.json` of mp_backlot, mp_backlot_x, mp_bloc, mp_cargoship, mp_countdown, mp_crash, mp_crossfire, mp_farm: `impacts` is the map zone's own impact effect table instead of `null`. The eight tables equal the one of `_fx/common.json`, which the 3D view used for these maps anyway.
- `mp_citystreets/audit.json`: two colour maps (`ch_sign_taxi`, `me_sign_shakar`) are named by the zone itself instead of through a resolved image reference (9 values); `manifest.json` follows all of it.

Every new value is the string or material the pointer in the zone refers to (`Load_FxEffectDefRef`, `Load_XString`, `Load_MaterialHandle` of the engine's `db_load.cpp` turn such a pointer into the address of data loaded before; the parser's layout of that data is the one the checks above prove). Because part of it changes what the 3D view draws, the switch was the owner's decision (made 25 November 2026).

GfxWorld and the clipmap are found by their field pattern and read in stream order. The read must end exactly at the next asset, which validates it. Output per map in `cod4-ff/geometry/<map>/` (all 23 maps, 251 MB):

| File | Content |
|---|---|
| `world.bin` + `world.json` | Render geometry. float32 xyz, uint8 RGBA vertex colour, uint32 indices. Groups per material `{material, decal, start, count}`. The sky is omitted. mp_strike has 310,723 vertices and 204,523 triangles (7.1 MB). |
| `world.json → staticModels` | 3,848 instances on strike (151 distinct models) as `{model, origin, axis[3][3], scale}`. **Placement only, no model geometry.** |
| `collision.bin` + `.json` | Triangulated brushes and terrain, grouped by contents: solid, glass, playerclip, weaponclip, water, sky, mantle, nonsolid, terrain, trigger, brushmodel. |
| `entities.json` | Every entity, with spawns (mode, team, start) and objectives (bomb sites, etc.). |
| `meta.json` | Bounds, counts, stream offsets, preview mapping. |

**Not exported yet, but readable with little work:** `GfxWorldVertex` is 44 bytes and the parser already walks it:

| Field | Size |
|---|---|
| xyz | 12 |
| binormalSign | 4 |
| colour | 4 |
| **texCoord** | 8 |
| **lmapCoord** | 8 |
| packed normal | 4 |
| packed tangent | 4 |

Each surface also has a `lightmapIndex`. Lightmaps are embedded in the FF (`_lightmapN_primary/secondary.dds`, already extractable). Material → colour map image names are in `info.json → extraction.materials`, and the images are read from `main/*.iwd` (`iwd.py` + `dds.py`). Everything needed for a **textured, lightmapped world in Python** is therefore available.

**Not available in Python** (at that time): XModel geometry (props such as trees, cars and crates). `xmodelstream.py` only stepped over models to find their names. It reads a model's stream completely now (`read_xmodel_record`: surfaces with their vertex and triangle offsets, material handles, LODs), see "Stream order" below.

### cod4-demo (2D viewer)

`geometry/<map>/sight.bvh` (C4BV v1) holds sight-blocking collision triangles with a BVH, built from cod4-ff `collision.bin` by `python/tools/build_sight_bvh.py`. It is useful for 3D ray tests, for example a follow camera that stops at walls or a "visible" check.

### Inspector (Node + patched OAT, reference only)

`maps3d/<map>/geometry.bin` holds position, Int8 normal, uv, lightmap uv (uv1) and indices. It comes with ranges per material, WebP textures, lightmaps, sky cube, sun parameters, `props/*.glb`, plus player GLBs and animations. It covers 21 maps (not `mp_backlot_x` or `mp_cluster`).

Its lessons for our exporter:

- Reverse the triangle winding (D3D is CW).
- Indices are relative to the surface's `firstVertex`.
- Use only the lit-pass state bits for blending.
- Water's colour slot is a placeholder.
- Use WebP for colour maps (5× smaller than PNG).

### What the export (`tools/export/export_maps.py`) found while being built

- **Vertex** (KisakCOD `r_gfx.h`, 44 bytes):

  | Offset | Field |
  |---|---|
  | 0 | xyz |
  | 12 | binormalSign |
  | 16 | colour (D3DCOLOR: B G R A) |
  | 20 | texCoord |
  | 28 | lmapCoord |
  | 36 | packed normal |
  | 40 | packed tangent |

  Normal unpack (`Vec3UnpackUnitVec`): `s = (b3 + 192) / 32385`, `n = (b0..2 − 127) · s`.
- **Material state bits.** The bits of the *lit* pass (technique 7, then 8, 4, 5) say how a surface is drawn: alpha test (`0x800` disable, `0x3000` GT0 / LT128 / GE128), blend (src `0xF`, dst `0xF0`, op `0x700`), cull (`0xC000`, `0x4000` = none). cod4-ff skipped the state bits table at first; `cod4ff/images.py` keeps it (added in this project's copy, part of cod4-ff since phase 7).
- **Colour maps.** A material's image is often a *reference* to an image stored earlier in the zone, which cod4-ff cannot resolve (`image: null`). The exporter then takes the colour map of the model material with the same base name (`mc/me_metal_rust_02` for `wc/me_metal_rust_02`), else `<name>_col` if the `.iwd` has it. On mp_strike this covers 169 of 174 draw groups; the rest are a water placeholder, an HDR portal, two signs and one dirt decal, which are not drawn.
- **Lightmaps** (KisakCOD `R_LoadLightmaps`). Per 512² BSP tile a bank holds:
  - an L8 *primary* at 1024²
  - two RGBA layers in the *secondary*, layer A in the upper half and layer B in the lower half

  Sampled on mp_strike surfaces:
  - open asphalt: primary 109, A ≈ (20, 19, 15), B ≈ (133, 128, 110)
  - indoor concrete: primary 22

  So A is the shadow / ambient light, B the sunlit light and the primary the sun visibility. The exported lightmap is `lerp(A, B, primary)` at primary resolution. The viewer draws `albedo × lightmap × 2` unlit and in gamma space, like the game. Averaging A and B (the inspector's approach) gives a uniformly dark map.
- **three.js pitfall.** A lightmap must have `texture.channel = 1` to be sampled with `uv1`. With the default channel 0 it uses the tiling colour-map coordinates and shows as streaks.
- **Props.** `XModel.mins / maxs` sit at `0xAC / 0xB8` of the 220-byte struct. All 151 models placed on mp_strike have bounds. The first version drew them as instanced boxes; real geometry follows below.

### Prop models (`tools/export/xmodel.py`, `props_export.py`)

Structures (KisakCOD `xanim/xmodel.h`, `xanim/xanim.h`, `gfx_d3d/r_gfx.h`):

- **XModel** (220 bytes):

  | Offset | Field |
  |---|---|
  | 0x04 | numBones, numRootBones, numsurfs |
  | 0x20 | `surfs` |
  | 0x24 | `materialHandles` |
  | 0x28 | `lodInfo[4]` (28 bytes each: dist, numsurfs, surfIndex) |
  | 0xAC / 0xB8 | mins / maxs |
  | 0xC4 | numLods |

  LOD *k* = `surfs[surfIndex … + numsurfs]` with `materialHandles[same range]` (`XModelGetSurfaces`, `XModelGetSkins`).
- **XSurface** (56 bytes):

  | Offset | Field |
  |---|---|
  | 0x02 | vertCount, triCount |
  | 0x0C | `triIndices` u16[3] (relative to the surface) |
  | 0x10 | `vertInfo.vertCount[4]` (skinning) |
  | 0x1C | `verts0` |

- **GfxPackedVertex** (32 bytes):

  | Offset | Field |
  |---|---|
  | 0 | xyz |
  | 12 | binormalSign |
  | 16 | colour |
  | 20 | texCoord (two 16-bit values) |
  | 24 | normal |
  | 28 | tangent |

  `Vec2UnpackTexCoords`: u = high word, v = low word, each a custom 16-bit float (decoded with a 65,536-entry table).
- **Space.** Static models are drawn from `verts0` with only the placement matrix (`r_draw_staticmodel.cpp`). Rigid and skinned surfaces of props are therefore both in model space (bind pose), and no bone transform is needed.
- **Stream order** is cod4-ff's `xmodelstream.read_xmodel_record` (validated there by reaching the next asset exactly; it is the one reader of a model's stream, and the parser's sequential pass reads the XModel entries of the asset list with it). It records the offsets of vertices, indices and material handles; `xmodel.read_xmodel_full` adds the inline materials' records and this project's layout of the model.
- **Where the model data is.** On mp_strike, all 151 placed models are in the map zone. Some maps place models stored in `common_mp.ff` (`fx_me_brick_01`, `prop_flag_opfor`, `projectile_cbu97_clusterbomb`), so the exporter reads that zone too.
- **Shared buffers.** `verts0` goes to block 7 and `triIndices` to block 8 (`Load_XSurface`). A model can reference another model's buffers. With the models' arrays laid out in stream order (16-byte aligned), every reference lands on the start of an array of exactly the right size:
  - mp_strike: 261 vertex and 398 index references, base 0
  - mp_creek: two groups with different bases, because other data sits between them
- **Material handles.** On mp_strike 183 handles are inline materials. The other 899 are references to the virtual-block position of the handle field that first loaded the material: LOD1/2 reusing LOD0's material, or models sharing a material.

  Until item 4 (30 November 2026) these were resolved with a layout of this project's own (asset structs to the temp block, vertices/indices to blocks 7/8, everything else to the virtual block in stream order; a measured alignment rule; each chain segment of 16 models placed by voting - 711 of 899 references on mp_strike). Now the layout is the parser's: the sequential pass placed every handle field, insert slot and asset list entry with the engine's own alignment, so `xmodel.zone_handles` looks each reference up (`parser_hooks.asset_name`) and every one of the 36,574 handles of the 26 map zones and `common_mp.ff` resolves; the shared buffers are the vertex and index arrays at the block offsets the pass gave them (`parser_hooks.buffer_places`). See "The exporters on the pass" above.

  Spot checks fit, e.g. `com_airduct_*` → `mc/mtl_air_duct1/2`, `foliage_tree_palm_bushy_2` → `mc/mtl_palmtree_fronds`.
- **Not supported.** Bones and animations (not needed for static models). Props are lit by the map's light grid like the game's static models, with their normal / specular maps and the reflection probe of each placement (see "Model lighting" below).
- **Image references** (`tools/export/image_refs.py`; the asset audit, [asset-audit.md](asset-audit.md)). A material
  whose image an earlier material loaded holds a reference (`Load_GfxImagePtr` → `DB_ConvertOffsetToAlias`:
  the image struct and pixels are pushed to the temp block, the name to the virtual block): the virtual
  offset of the pointer that loaded it - the earlier texture table's image field (+ 8 of the 12-byte
  `MaterialTextureDef`) or the 4-byte insert slot (`DB_InsertPointer`, before the image's name). Trees share
  one atlas between bark and leaves, so the second material of a tree is the typical reference. Until item 4
  these targets were placed with the material handles' layout and, for the map's materials, by voting (55 of
  64 on mp_strike); now each is the image the parser's pass recorded at that offset (`image_refs.image_name`:
  every reference of every zone names its image).
- **Technique classes.** `stateBitsEntry[t] = 255` when the technique set lacks technique *t*
  (`MaterialTechniqueType`): lit 7-20, emissive 5, unlit 4, shadow map 2 / 3. A set with only the shadow
  map passes (`mc/mtl_tree_shadow_caster`) is never drawn in the colour pass.
- **Vertex colours and alpha.** The model shaders multiply the colour map by the vertex colour (`lp_*_t0c0`:
  `mul_pp r1, r1, v0`, alpha too). The world's alpha-tested shaders (`lm_*_t0*`) write
  `colour × vertex colour` with alpha 1 where `colour.a × vertex.a − 0.5 ≥ 0`, else (0, 0) (`cmp`), blended
  one / invsrcalpha - a hard cut at 0.5 that the ground decals paint with the vertex alpha; the opaque
  `lm_*_r0*` write alpha 1. Multiply decals (`zero/srccolor`) use the unlit `colour × vertex colour` and
  ignore alpha: their textures are white where nothing should change. In three.js the blend must keep the
  framebuffer's alpha: the canvas always has an alpha channel and is composited with it (r170).
- **Local shifts inside a chain.** A model whose targets no reference hits at its chain's base is often off by
  a few bytes - an array whose alignment the rule guesses wrong before the handle array, made up by the
  next 16-byte alignment (mp_backlot_x's yellow sedan door: +4, the next model hits again). Such a model
  takes the one shift within ±16 bytes that explains its references, for its own targets only: +74 to +250
  resolved handles per map (mp_backlot_x 1,003 → 1,253), none of the earlier resolutions changes.
- **Chains between their neighbours.** A chain with one target and one reference can't be placed by votes
  (every reference gives one vote). But the block is filled in stream order: such a chain lies after its
  placed predecessor and before its placed successor, at most the stream bytes in between (plus alignment
  padding) away. In that window - at most 32 KB wide - a single reference that fits, and is the only one,
  places it: 2-5 chains per map, +5 to +48 resolved handles, none of the earlier resolutions changes, and
  where another zone resolves the same model independently the result is the same
  (`me_mosque_tower02`'s `mc/me_cargocontainergreen_roof`). Before the first placed chain the zone's data
  start is the predecessor (stream `dataOffset`, block `AssetSlots.data_start`): mp_citystreets' first
  chain, `com_barrel_piece` and `com_barrel_piece2`, which share `mc/mtl_barrel_d`, lies at 32,736 - the
  one base in its window [14,836, ~38,900].
- **Image names by reference.** An image loaded inline can have its *name* as a reference: the same string
  was stored before - the name of the model that uses it (`me_sign_shakar`, `facade_building_02`,
  `ch_sign_taxi`). The model layout places the models' and materials' strings as targets too.
- **Wavelet-compressed IWIs** (formats 6-10; `r_image_wavelet.cpp`): decoded level by level from the
  smallest mip - per 2 × 2 block and channel a parity bit and three Huffman-coded coefficients of a
  Haar-like transform added to the level before (blue table for channel 0, red-green tables as deltas to
  the blue coefficients for channels 1 and 2, the alpha table for the last channel and for a level's
  optional delta), levels 1 pixel wide or high stored raw. The three 4,096-entry decode tables are static
  data of the game's executable: `cod4ff/wavelet.py` finds them in iw3mp.exe (or iw3sp.exe) by their first
  entries and checks them by SHA-1. The perk icons and some effect sprites (`spotlight_beam`) use it.
- **Unresolved handles across zones** (until item 4, 30 November 2026). The same XModel is in several map
  zones; a handle unresolved in one was often resolved in another (464 of 686 such surfaces over the 23 maps
  got their material that way, `props_export.share_materials`), and a surface still without one took the
  material of a geometric twin (7 surfaces, e.g. `me_roof_sign_03`, the bare I-beam frame of
  `me_roof_sign_01`). With the handles looked up in the parser's pass no handle is unresolved, and these
  passes (and `share_textures`, `share_image_refs`, `share_variant_materials`, `share_dyn_materials`) are gone.

---

## 5. Constraints and risks noted

- **ES modules and import map** (required for three.js) do not work on `file://`. The app needs `python -m http.server` locally, or GitHub Pages. cod4-demo deliberately avoided ES modules, so we change that.
- **Licence:** both viewers are GPL-3.0, so copying their code makes cod4-demo GPL-3.0.
- **Game assets on GitHub Pages:** extracted geometry and textures are Activision's. cod4-demo gitignores `geometry/`, while the inspector publishes it with a takedown notice. The compass PNGs are game assets too, and cod4-demo ships them.
- **Size:** strike is about 7 MB of positions and colours. With UVs and Int8 normals it is about 12 MB, plus 5–15 MB of textures. Pages serves `.bin` gzipped.
- **Per-player health** is only known for the recorder. The stats panel cannot show damage per player (only the recorder's hit markers).

---

## 6. Open decisions (see the plan)

1. **3D asset source.** Our own Python pipeline (from cod4-ff) or copies of the inspector's prebuilt `maps3d` assets.
2. **Props.** Skip them, draw placements as proxies, or reuse the inspector's GLBs where present.
3. **Publishing.** Commit the map geometry and textures to the Pages repo, or keep them gitignored with the 2D image and ground-plane fallback online.

### Player characters (`tools/export/characters_export.py`, `js/view3d/characters.js`)

- **Which model a player wears.** The client state has `modelindex` (body) and
  `attachModelIndex[0..5]` (head, bomb case …), indices into the model config strings (830 +).
  `collect.js` records them over time and `DemoData.playerModels[client]` lists
  `{t, body, attach}`. The body slot can briefly hold view hands, a head or `prop_suitcase_bomb`,
  so only `body_*` / `head_*` names are used.
- **Where the models are.** In every map zone: the map's two factions (desert maps: USMC +
  Arab OpFor, 10 bodies + 10 heads; urban / woodland maps: SAS, OpForce). Not in `common_mp.ff`.
- **Skeleton.** `XModel.boneNames` (u16 script-string indices into the zone's script strings),
  `parentList` (parent = bone − parentList[bone − numRootBones]) and `baseMat` (`DObjAnimMat`,
  32 bytes: quaternion xyzw + translation + transWeight, the bind pose in model space).
  - Body: X forward, feet at z 0, `j_head` at 63.5, arms hanging (no T-pose).
  - Head: its own space with root `j_spine4` at the origin. It shares the body's bones by name and
    adds face and finger bones (the hands belong to the head model). Its binds of the shared bones
    equal the body's transformed by the body's `j_spine4`.
- **Skin weights** (`r_model_skin.cpp`):
  - deformed surfaces: `vertInfo.vertCount[4]` vertices with 1-4 bones, `vertsBlend` u16
    groups `b0 | b0 b1 w1 | b0 b1 w1 b2 w2 | …`, bone = value / 64 (byte offset into 64-byte
    matrices), weight = value / 65536, the first bone gets the rest
  - rigid surfaces: `vertList` runs (boneOffset / 64, vertCount)

  Skinning is inverse(baseMat) × pose, as three.js's `boneInverses`. Pitfall: pass an explicit
  bind matrix to `SkinnedMesh.bind`; otherwise three.js recomputes the inverses from the current
  bones.
- **Poses (Phase 1).** From the bind pose:
  - crouch: pelvis down 19
  - prone: whole body turned 90° about the lateral axis
  - torso rotations for lean, head up
  - two-bone IK: hands to rifle positions, feet back on the ground, elbow and knee pole
    directions
  - ground offsets: stand 0 / 72, crouch 0 / 55, prone 0 / 27 (lowest / highest vertex)
  - the view pitch is spread over spinelower 20 %, spineupper 25 %, spine4 25 %, neck 15 %,
    head 15 %
- **Animations (Phase 2).** `tools/export/xanim.py`, `anims_export.py`, `js/view3d/animator.js`.
  - `common_mp.ff` holds 1,042 `XAnimParts` (found by their inline name 88 bytes after a struct
    whose name pointer is FFFFFFFF), 372 of them player-body clips (`pb_*`). Phase 2 exported 37 of them, Phase 3 every animation of the player anim tree that the zone holds (242).
  - Struct (88 bytes, KisakCOD `xanim.h`): stream counts, `numframes`, `bLoop`, `bDelta`,
    `boneCount[10]`, `notifyCount`, `randomDataShortCount`, `indexCount`, `framerate`, then ten
    pointers. The stream follows in load order: name, bone names (u16 script strings), notifies
    (8 bytes each), `deltaPart`, `dataByte`, `dataShort`, `dataInt`, `randomDataShort`,
    `randomDataByte`, `randomDataInt`, `indices` (u8 when `numframes` < 256, else u16).
  - `boneCount[]` per part type, in this order over the bone names: 0 no rotation, 1 animated
    rotation stored as (z, w), 2 animated full quaternion, 3 / 4 the same static; translations
    name their bone in `dataByte`: 5 animated with u8 keys (`randomDataByte`), 6 with u16 keys
    (`randomDataShort`), 7 static (`dataInt`), 8 none; 9 = number of bones.
  - An animated part starts with a key table: `tableSize` in `dataShort`, then tableSize + 1 frame
    numbers - u8 in `dataByte`, or for long clips u16 (tableSize >= 64: a coarse table of
    ((tableSize - 1) >> 8) + 2 shorts in `dataShort`, the frames in `indices`). Quantised
    translations are `mins + size × key` with mins / size (6 floats) in `dataInt`.
  - Rotations are the bone's local rotation (absolute); translations are offsets added to the
    model's rest translation (`dobj_skel.cpp`). Bones a clip does not name keep their rest pose.
  - `deltaPart` = root motion (`XAnim_CalcDeltaForTime`): translation (`XAnimPartTrans`: size,
    smallTrans, then mins / size / frames pointer + inline indices, u8 or u16 triplets) and yaw
    (`XAnimDeltaPartQuat`: (z, w) shorts). It gives each clip's stride - run 184-189 u/s, sprint
    281, crouch 91-126, crawl 22-27 - which drives the cycle phase in the viewer.
  - Phase 2 derived the clip from the demo samples (speed, direction, stance, kills, "planted the
    bomb" events). This is now the fallback for samples without animation state.
  - World weapon models are in `common_mp.ff` too (`weapon_ak47` …, root bone `tag_weapon` at the
    origin) and are attached to the body's `tag_weapon_right`. The weapon name → model mapping is
    a table (`weapons_export.py`), not read from the WeaponDefs.
- **Animations (Phase 3): the game's own animation state.** `tools/export/animtree.py`,
  `js/c4/analysis/collect.js`, `js/view3d/animator.js`.
  - Every player entity state carries `legsAnim` and `torsoAnim` (10 bits each, field indices 51 /
    52; the recorder's own in the playerState). They index `bgs->animScriptData.animations[]`,
    which `BG_FinalizePlayerAnims` fills **in the order of the "multiplayer" anim tree**: index 0
    is the tree's root, bit 0x200 toggles when `BG_PlayAnim` restarts the same animation
    (`animNum | (old & 0x200) ^ 0x200`). A "both" animation sets legs and torso to the same index;
    a torso index of 0 means no separate torso animation.
  - The tree is compiled at load time from two rawfiles of `common_mp.ff` (rawfile asset: name
    pointer -1, length, buffer pointer -1, name, data): `animtrees/multiplayer.atr` (blocks of
    names, `: complete / loopsync / additive` properties) and `mp/playeranim.script`.
  - Only animations a script references stay in the tree (`AnimTreeParseInternal`: `bIgnore`),
    except inside blocks marked `complete`; a block stays when something in it stays. The
    references are every animation after `both / legs / torso` in `playeranim.script` (parsed by
    `BG_ParseCommands`) plus `torso`, `legs` and `turning` (`BG_FindAnims`); no GSC script of the
    game uses the multiplayer tree.
  - Numbering (`Scr_CreateAnimationTree`): root 0, then the children of each block get consecutive
    indices and each block's own children the next free range, depth first. The children are
    visited in the order of the script VM's child list, which is **the reverse of the file
    order**: `GetVariable` inserts a new child at the front (`GetNewVariableIndexInternal2`).
    Non-additive children come first, additive blocks after them. Result: 303 entries (root 0,
    `turning` 1, `main` 2, `legs` 5, `torso` 6, the legs animations 7-186, the turret sub-blocks,
    then the torso animations).
  - **Checked against the demos.** With the reversed order the legs animation's stance matches
    the stance flags in 96 % of the samples (file order: 43 %). Sprint samples move at 270 u/s,
    run at 191, the "idle" and "ads" animations at 1-12 u/s, prone / crouch animations carry the
    prone / crouch flags in 99-100 %, the bomb plant animations play while the player stands still
    with the bomb case (plants and defuses; 850-1,180 samples per demo, < 1 % of them moving). The torso indices were 15 off: compared with the player events (fire,
    reload, melee, jump) of three demos from different servers, fire events land on
    `pt_stand_shoot_ads` / `pt_crouch_shoot_ads` (with `pb_stand_ads` / `pb_crouch_ads` legs),
    reloads on `pt_reload_stand_auto / _rifle / _pistol` by weapon, melee on `pt_melee_*` (100 %),
    jumps on `pb_*jump_takeoff` (98 %). Every remaining mismatch is a torso index 0 (the torso
    animation already over or not yet started). The 15 entries lie in the turret blocks numbered
    between the legs and the torso animations (mounted SAW gunner, 15 = the leaves of the three
    prone sub-blocks); `animtree.py` leaves them out. Which turret entries the game really omits is
    not known - the turret animations are not in `common_mp.ff` and none of the sample maps has
    turrets.
  - Torso animations (`pt_*`) animate the upper body only (82 bones: `j_spinelower` and above,
    arms, head, `tag_weapon_*`), `pb_*` animations the whole body incl. `j_mainroot` and the legs.
    During stance changes the torso index can be a full-body animation; the viewer applies only
    its upper-body tracks.
  - A legs animation starts with the first sample of its run of equal values (incl. the toggle
    bit); looping locomotion uses the distance-based phase (stride), everything else runs from its
    start. The server can switch the legs animation every snapshot (crouch-strafing alternates
    `pb_crouch_ads` / `pb_crouch_shoot_run_*` every 50 ms), so a change fades in from the blended
    state at its moment (chained cross-fades, 180 ms legs / 120 ms torso).
  - **Corpses**: a killed player's entity turns into a separate corpse entity (type 2) with the
    death animation in `legsAnim`; it appears in the same snapshot as the obituary (every kill of
    two checked demos, 339 kills), a median 1.5 units (at most 18) from the death position, with
    the player's yaw. The viewer shows it until the round ends; the death
    clip's root motion moves the body up to 125 units, as in the game.
  - 286 animation names are referenced; 242 are in `common_mp.ff` (the 42 mounted-SAW animations
    and two pull-out poses are not).
- **The game's blending and angle controllers.** `animtree.script_meta`, `js/view3d/animator.js`,
  `js/view3d/controllers.js`.
  - Blend time of a new legs / torso animation (`BG_SetNewAnimation`): its `initialLerp` - the last
    `blendtime N` of a command that plays it, 30 ms for animations of the `fireweapon` event; when
    unset, 120 ms into a moving animation, 170 ms between standing ones, 250 ms from a moving to a
    standing one; at least 400 ms while a stance transition runs (a legs change between crouch /
    prone / stand animations, `BG_IsCrouchingAnim` / `BG_IsProneAnim` by movetype bits); a torso
    animation that ends fades out over 200 / 250 ms. XAnim goal weights move linearly. A
    looping moving animation that follows another one starts at its normalised time, otherwise at
    `(time % cycle) / cycle + clientNum * 0.36`. "Moving" = move speed (root motion length /
    duration, `BG_FinalizePlayerAnims`) > 0; death, reload and mantle animations count as 0.
  - Death animations (flag 0x40) play from the start only for a new corpse (entity flag 0x80000),
    a body already lying when it enters the view shows the end pose.
  - Angles (`BG_PlayerAngles`, `BG_SwingAngles`, every client frame): legs yaw swings towards view
    yaw + `movementDir` (entity field, signed 8 bit) once they differ by more than
    `bg_legYawTolerance` 20° or while the legs animation is not an idle one (clamp 150°, speed
    `bg_swingSpeed` 0.2 × max(0.5, |difference| × 0.05) per ms); strafing animations follow the
    view itself; prone legs = view. Torso yaw swings to the view (clamp 45° while firing, 90°
    otherwise), torso pitch to 2 × view pitch (clamp 45°, speed 0.15).
  - Controllers (`BG_Player_DoControllersInternal`): `tag_origin` gets the legs yaw relative to the
    view (plus lean roll and a sideways shift, prone the slope pitch `fTorsoPitch` and a shift;
    the entity state carries `fTorsoPitch` / `fWaistPitch` only while prone, in -180..180 - the
    player state of the recorder keeps the last values after standing up, so the collector zeroes
    them there, as `BG_PlayerStateToEntityState` does),
    the controller bones `back_low` / `back_mid` / `back_up` take 0.2 / 0.3 / 0.5 of the torso
    pitch and 0.4 / 0.4 / 0.2 of the torso yaw relative to the legs, `neck` / `head` 0.3 / 0.7 of
    the view relative to the torso; `pelvis` the waist pitch. Lean: `leanf` →
    `(2 - |l|) · l`, torso roll 46° × that × 1-1.25, root shift 2.5-13 units. The angles follow
    their goals at most 0.36° per ms (`BG_LerpAngles`).
  - Applied in the skeleton (`dobj_skel.cpp`, the quaternion helpers are Hamilton products): a
    control bone's rotation replaces its local rotation and is expressed in the root's frame:
    world = root · C · root⁻¹ · parent, C = yaw (Z) · pitch (Y) · roll (X) (`DObjSetAngles`). The
    controller bones sit on their joints with identity bind rotation (`back_low` = `j_spinelower`,
    `head` = `j_head`). **No MP body or head model has a `back_up` bone**, so the game skips its
    share: the back takes 1 × the view pitch (the gun follows the view) and neck + head -1 ×, the
    head stays level.
  - Playback rate of moving animations (`BG_RunLerpFrameRate`): per snapshot the speed since the
    previous one (3D; vertical for climbing) / the animation's move speed, at least 0.1, above 2
    limited to 3 for slow animations (move speed < 20), falling linearly to 2 at 150, 2 for faster
    ones (climbing up to 4); the phase is integrated with that rate.
  - Weapon attachments: `common_mp.ff` and the map zones hold no ACOG / red dot / grip world
    models and the world weapon models have no hidden attachment parts (only `tag_weapon`,
    `tag_brass`, `tag_clip`, `tag_flash`); the third-person model shows the plain weapon. Silenced
    and grenade-launcher variants have their own world models (drawn).
- **Model lighting: the light grid.** `tools/export/light_grid.py`, `js/view3d/lighting.js`.
  - `GfxWorld.lightGrid` (56 bytes at GfxWorld + 0x110): `hasLightRegions`, `sunPrimaryLightIndex`,
    u16 `mins[3]` / `maxs[3]` (grid units), `rowAxis` / `colAxis` (0 / 1 or 1 / 0), `rowDataStart`
    (u16 per row, × 4 = offset into `rawRowData`, 0xFFFF = empty), `rawRowData`, `entries` (4 bytes:
    u16 `colorsIndex`, u8 `primaryLightIndex`, u8 `needsTrace`), `colors` (168 bytes: rgb[56][3]).
  - Grid points every 32 units in x / y, 64 in z: point = (floor(coord) + 0x20000) >> 5 (z >> 6). A
    row (`GfxLightGridRow`, 12 bytes: colStart, colCount, zStart, zCount, firstEntry) is followed by
    run-length blocks: columns (u8), zCount (u8; 0 = an empty run of 2 bytes), baseZ (u8, u16 when
    the row's zCount > 255); each column of a run holds zCount entries. Decoded, every entry of all
    23 maps is reached exactly once (e.g. strike 55,151 points, crash 30,087).
  - The 56 colours are the surface texels of a 4 × 4 × 4 cube (64 - 8 inner) that the model shader
    samples with the vertex normal (`R_SetLightGridColors` writes the block: slice 0 = colours
    0-15, slices 1 / 2 = the rings 16-27 / 28-39, slice 3 = 40-55). Axes, measured: the slice is z
    (slice 3, up, is brighter on every map - sky), the row y and the column x, index 3 the positive
    side (the side towards the sun is brighter on 5 of 6 maps for y and 4 of 5 for x).
  - Lookup (`R_LightGridLookup` / `R_GetLightingAtPoint`): trilinear over the 8 surrounding points;
    a point whose `needsTrace` bit for that corner is set is used only when a sight trace from the
    sample to it is free; if no point is found, colour set 1 (open sky, with full sun) or colour
    set 0 (below the grid). The sun visibility is the weight of the corners whose primary light is
    the sun. Lighting origins: players origin + 32 / 20 / 12 (stand / crouch / prone,
    `cg_players_mp.cpp`), static models the centre of their bounds.
  - The viewer reduces each cube to six faces (+X, -X, +Y, -Y, +Z, -Z), blends them by the squared
    normal (the game's colours × 2, as its lp_* shaders) and adds sunDiffuse × visibility × N·L (see
    "The game's shaders" below).
    Flagged corners are traced against the collision model like in the game (below).
- **Light grid: the sight traces.** `tools/export/sight.py` → `maps3d/<map>/sight.bin`,
  `SightModel` in `js/view3d/lighting.js`.
  - `R_IsValidLightGridSample` (rb_light.cpp): grid point of corner c = pos × (32, 32, 64) −
    131072, plus 32 on the row / column axis and 64 in z by the corner bits; moved 0.01 towards
    the sample; `CM_BoxSightTrace(0, sample, point, 0, 0, 0, 8193)` - a point trace of the world
    model with the mask `CONTENTS_SOLID | 0x2000`; blocked = suppressed.
  - `CM_BoxSightTrace` of model 0 walks the BSP and tests per leaf the brushes whose contents match
    (`CM_SightTraceThroughBrush`: the segment clipped against the brush box and its extra side
    planes; a start inside counts as hit) and the leaf's collision AABB trees whose material
    contents match (`CM_SightTraceThroughAabbTree` → `CM_TracePointThroughTriangle`: one-sided,
    hit only from the front). Brushes of brush entities (submodels) are not in the world tree.
  - Export: the world brushes with contents & 0x2001 (box + side planes from the clip map's brush
    sides; planes shared with the GfxWorld) and the triangles of the partitions under every leaf's
    AABB trees whose material (`dmaterial_t.contentFlags`) matches. `CollisionAabbTree` (32 bytes:
    origin, halfSize, u16 materialIndex, u16 childCount, u32 firstChild / partition),
    `CollisionPartition` (12 bytes: u8 triCount, u8 borderCount, int firstTri). 2,043-27,797
    brushes and 1,587-62,291 triangles per map, 34 MB for all 23.
  - The viewer indexes them in a uniform grid of 128-unit cells (10-15 ms to build) and traces the
    corners whose `needsTrace` bit is set. Of those traces, 56-68 % are blocked (mp_showdown,
    mp_carentan, mp_crash, mp_strike); about 4-7 % of the positions change their lighting against
    "every flagged point blocked"; 1-2 µs per lookup.
- **Reflection probes.** `GfxWorld.reflectionProbes` (16 bytes: origin, `GfxImage*`), 13 on
  mp_strike; probe 0 is a solid red placeholder (the game's "no probe").
  - Images `*reflection_probe<N>`: 64 × 64 cube maps, A8R8G8B8 with 7 mips (131,064 bytes); in the
    zone in DDS order (face by face, mips after each face). The game builds them from the map's raw
    probe data (`R_GenerateReflectionImageFromRawData`, there the six level-0 faces come first).
  - Pixels are RGBM (`R_ColorCorrectBGRAPixel`): colour = rgb × (alpha / 255 × 4); the maximum
    channel is stored in alpha, up to 4. The export stores colour / 2 (`probes.webp`).
  - Faces: shots +X, -X, +Y, -Y, +Z, -Z of the world (`R_CalcCubeMapViewValues`), read with the
    D3D cube face conventions and the world direction. Measured by rendering the world from each
    probe origin along the six axes and correlating the luminance against all 48 axis
    permutations / mirrorings: the identity wins on every probe with structure (r = 0.61-0.86;
    `tools/probes/orient.html`).
  - Surfaces carry `reflectionProbeIndex` (GfxSurface + 0x15, exported per vertex), static models
    too (`GfxStaticModelDrawInst` + 0x44, per placement). Moving models get the nearest probe of
    their DPVS cell (`R_CalcReflectionProbeIndex`), outside every cell the nearest probe from
    probe 1 on (`R_FindNearestReflectionProbe`).
  - The cell of a point (`R_CellForPoint`): `GfxWorldDpvsPlanes` (GfxWorld + 0xF0: cellCount,
    planes, nodes u16[nodeCount]); a node is (cellIndex, rightChildOffset): a value ≤ cellCount is
    the leaf cell + 1 (0 = outside), above it the plane `planes[value − cellCount − 1]`; on the back
    side (d ≤ 0) the walk goes to node + rightChildOffset (in u16), else to node + 2. `GfxCell`
    (56 bytes) + 48: u8 reflectionProbeCount, + 52: the u8 probe list. Checked on mp_strike: every
    probe origin lands in a cell whose list holds it. Exported as `cells.bin` (the nodes, the 759 of
    10,084 planes the tree uses on mp_strike, the lists; 27 KB). Over the 69 demos every player
    position is inside a cell; the game's pick equals the nearest probe a sight trace reaches at
    only 52.6 % of them.
- **Normal and specular maps.** Material texture semantics 5 (`normalMap`) and 8 (`specularMap`).
  - Normal maps: DXT5 with x in alpha and y in green (red = blue = green). Signs measured against
    the brightness gradient of the colour maps (mortar is darker): x along +u, y along +v of the
    D3D texture coordinates (rows down). Exported as R = x, G = y; decoded like the game (below).
    The tangent frame comes from the screen-space derivatives (no tangents exported).
  - Specular maps: the generated `~…` images (e.g. `~me_trim_metal01_spec-rgb&me_~b8a3caad`), DXT5:
    rgb = specular colour, alpha = glossiness.
  - Material constants (`MaterialConstantDef`, 32 bytes: nameHash, name[12], float[4]) - now read:
    `envMapParms` = (min, max, exponent, sun intensity), e.g. (0.8, 2.0, 1.0, 0.625); the dvars
    `r_envMapMinIntensity` / `MaxIntensity` / `Exponent` / `SunIntensity` (0.2 / 0.5 / 5 / 2)
    replace them only with `r_envMapOverride`; also `colorTint`.
  - Viewer: the game's own formulas, read from its compiled shaders (next point).
  - The lightmap's directional part: the alpha channels of the two secondary layers are the
    direction of the light in the texture's tangent space (x = layer A alpha along +u, y = layer B
    alpha along +v; first found by correlation - sunlit walls r = 0.84-0.89 - then confirmed and made
    exact by the game's shader below).
- **The game's shaders.** The fast files hold the compiled D3D9 shaders (`MaterialPixelShader` /
  `MaterialVertexShader`: name, then `GfxPixelShaderLoadDef {u32 *program; u16 programSize; u16
  loadForRenderer}` with the name string and the program dwords following in the stream). mp_strike:
  614 pixel and 236 vertex shaders, named after their HLSL sources (`lm_r0c0n0s0_sm3.hlsl`: world
  (lightmap), reflection, colour, normal and specular map; `lm_sun_*`: the sun's surfaces;
  `lm_sm_sun_*` / `lm_hsm_sun_*`: with the sun shadow map; `lp_*`: models lit by the light grid;
  `lp_i_*`: static models; `l_spot_*`, `lm_omni_*`, `lm_spot_*`: other primary lights; `d0`: detail
  map). The bytecode is the documented token format with a constant table (CTAB) naming every
  constant and sampler; `tools/export/d3dshader.py` lists and disassembles them
  (`py tools/export/d3dshader.py mp_strike lm_sun_r0c0n0s0 --game "C:/Games/Call of Duty 4"`). What they compute:
  - Tangent-space vectors (normal maps: alpha / green; the lightmap direction: the alpha channels of
    layers A / B): `v × (4.08, 4.06452) − (2.08, 2.06452)`, z = 1, normalised - not × 2 − 1.
  - World normal: `normalize(normal + n.x × tangent + n.y × binormal)`.
  - World (`lm_*`): `light = A.rgb × N'.z + B.rgb × sat(N'·L')` (N', L' the normalised tangent-space
    normal and light direction; without normal map `A.rgb + B.rgb × L'.z`). No × 2, no primary
    lightmap - the earlier `lerp(A, B, primary) × 2` was a fit, not the game's formula.
  - Sun surfaces (`lm_sun_*`, the surface's primaryLightIndex = the sun, GfxSurface + 0x16 - about a
    third of the world's triangles): `+ primary × sunDiffuse × sat(N·sunPosition)`; the primary
    lightmap (L8) is the sun's baked visibility. Lamps (`lm_spot_*`, `lm_omni_*`, the surfaces of a
    primary light that is not the sun) the same way: `+ primary × lightDiffuse × falloff ×
    spot × sat(N·L)` with L towards `lightPosition`, `falloff` the light def's ramp at `t =
    sat(distance × lightPosition.w)` (w = 1 / radius), `spot = sat(L·lightSpotDir × scale + bias) ^
    exponent` (`R_SetLightProperties`: scale = 1 / (cosHalfFovInner − cosHalfFovOuter), bias =
    −scale × cosHalfFovOuter, the light's exponent), lightDiffuse = lightSpecular = the light's colour.
  - Colour: `colour map × vertex colour × light + specular`, then fog.
  - Specular: `(probe(R, mip 6 − 8 × gloss) × probe alpha + sunVis × sunSpecular × envMapParms.w ×
    exp((R·sun − 0.99925) × (2^(9.37752 × gloss) + 7))) × specular colour × lrp(pow(1 − |N·V|,
    envMapParms.z), envMapParms.y, envMapParms.x)`, R the reflected view ray. The probe's RGBM texels
    are used as rgb × alpha: a quarter of the decoded colour (the earlier reflections were 4 × too
    strong).
  - Models (`lp_*`): `light = 2 × grid(N) + grid.a × primary light × sat(N·L)`, the same specular
    with `grid.a` as the primary light's visibility. `grid(N)`: a 4 × 4 × 4 volume texel block per
    model (`modelLightingSampler`; `R_SetLightGridColors` writes the 56 colours on its shell - slice 0
    = colours 0-15, slices 1 / 2 the rings 16-27 / 28-39, slice 3 = 40-55; x / y / z = world x / y / z
    - and fills the inner texels with copies, the visibility in every alpha), looked up at the block
    centre + 1.5 texels × `N / max(|N|)` (`lightingLookupScale`) with trilinear filtering: always on
    the outer shell, the inner texels are never read. The viewer does the same: the 56 colours of the
    corners blended by weight (`R_BlendAndSetLightGridColors`), a 3D texture per player and one atlas
    for all props (64 blocks per row).
  - The primary light of a model (`R_GetLightGridSampleEntryQuad`): the first usable corner's light,
    then any corner with a light and a larger weight (255 = "several" gives way); its visibility
    (`R_LightGridLookup`) = the weight of the corners with that light / (that + the weight of the
    corners without light that the light could reach - `Com_CanPrimaryLightAffectPoint`: within
    the radius and the cone; the sun always), 1 if no such corner. `lightgrid.bin` (format 2) keeps
    each point's primary light index (format 1 had only "sun or not").
  - The primary lights (`ComWorld`: name, isInUse, primaryLightCount, primaryLights - found by its
    header pattern before the GfxWorld; `ComPrimaryLight`, 68 bytes: type (1 sun, 2 spot, 3 omni),
    canUseShadowMap, exponent, colour, dir (towards the light), origin, radius, cosHalfFovOuter /
    Inner / Expanded, rotationLimit, translationLimit, defName). The def names are references into
    the stream (block offsets, calibrated with the GfxWorld's reference to the ComWorld's name);
    `light_point_<x>` → `images/falloff_<x>.iwi` (32 × 1, L8; `light_no_falloff` → `falloff_none`).
    Index 0 is empty, 1 the sun. 159 lamps on 11 of the 23 maps (mp_carentan 48, mp_crossfire 38,
    mp_strike 7). The ComWorld's sun colour (0.73 on mp_strike) is the one the map was baked with;
    the GfxWorld's own sun light (0.49) is the game's sunDiffuse.
  - Sun constants (`R_SetSunConstants`, `R_InterpretSunLightParseParamsIntoLights`): sunPosition =
    AngleVectors(sun angles); sunDiffuse = sunColor × (sunLight − ambientScale) × (1 −
    diffuseFraction), e.g. mp_strike (0.49, 0.46, 0.39); sunSpecular = the same × r_specularColorScale
    (1). The viewer had used sunColor × sunLight (twice as bright).
  - Sun shadow map (`lm_sm_sun_*`, `lp_sm_sun_*`): 4 taps half a texel apart (`step(depth, map)`,
    averaged), two partitions (near / far) with a blend. World: where the primary lightmap is exactly
    0 the sun stays off, else the shadow map replaces it, fading back to it at the map's edge
    (`shadowmapScale`). Models: the shadow map replaces the grid's sun visibility. The game's
    partitions: 1024² each, fitted to the view frustum (`R_SetupSunShadowMapProjection`), the far
    one with 4 × the sample size (`sunShadowPartitionRatio` = 4 / `sm_sunShadowScale`), the near one
    fading into the far one. The viewer renders two square maps around the view (2048², 2,400 and
    9,600 units), each as a static map (world, props; rendered only when the map moves) plus a map of
    the moving casters with the same projection (players, weapons, corpses; every frame; the lookup
    takes the nearer depth); near → far → baked at the edges. The primary lightmap is exported
    lossless: lossy WebP turned exact zeros into 1-3 / 255.
  - Lamp shadow maps (`lm_sm_spot_*`, `lp_sm_spot_*`, `r_primarylights.cpp`, `r_spotshadow.cpp`): the
    visible spot lights with `canUseShadowMap` are scored (`R_ShadowedSpotLightScore`: radius ×
    intensity (0.2989 / 0.587 / 0.114) / (1 + distance from the point 64 units ahead of the eye to
    the point radius × 0.125 down the cone)), the best `sm_maxLights` = 4 get a map; a history fades
    them in / out over `sm_spotShadowFadeTime` = 1 s. The map: a perspective view from the light
    along −dir, fov = 2 × acos(cosHalfFovOuter), near 1, far = radius; 512² (the 1024² "quality"
    maps only when the sun has no shadow map). The lookup: 4 projected taps (`spotShadowmapPixelAdjust`),
    visibility = lrp(fade, shadow, baked visibility) on the world, lrp(fade, shadow, grid.a) on
    models. The viewer: 4 tiles of 512² in one atlas, the static casters per light when it gets its
    slot, the moving casters when a player is within the light's radius.
  - Detail maps (`d0`): `colour + detail − 0.5` at `uv × detailScale` (sampler `d..p`, semantic
    colorMap - the colour map lookup now prefers sampler `c..p`), before the vertex colour. 26 world
    materials and 24 prop materials over the 23 maps.
  - Fog (vertex shaders: `fog = exp_sat(dist × fogConsts.z + fogConsts.w)`, `R_SetFrameFog`:
    fogConsts = (0, 1, −density, start × density); pixel shaders: `mix(fogColor, colour, fog)`): the
    server sends it as config string 9 (`setExpFog`: "start density r g b transitionTime", density =
    ln 2 / halfway distance); "0" = no fog. All 69 sample demos send "0"; the viewer draws the demo's
    fog with the game's formula (three.js's fog chunks replaced) and none otherwise.
  - Kept simpler than the game: the sun's partitions are fixed squares around the view, not fitted
    to the view frustum.
  - A pitfall on ANGLE / Direct3D: texture reads with implicit derivatives (`texture2D`) inside
    divergent branches - the shadow lookup in `if (isSun)` with early returns - gave the weapons a
    pure black colour although every value up to the output was right (debug outputs changed the
    compiled code and hid it). All lookups in branches use `textureLod`; branches select results.

## 7. The sky and the ambient effects

- **Sky** (`tools/export/export_maps.py export_sky`, `js/view3d/sky.js`). The GfxWorld names its
  sky image (`skyImage`, a reference to a `GfxImage` such as `,sky_strike`); the image is a cube map
  in the `.iwd` (`images/<name>.iwi`, cube flag, six faces). The sky surfaces (`skyStartSurfs`,
  `skySurfCount`: the box around the map) are drawn by the sky shader as `texCUBE(skyMap, world
  direction)`, unlit, so the export leaves them out of `world.bin` (as before) and writes the six
  faces side by side as `sky.webp` (D3D face order +X, −X, +Y, −Y, +Z, −Z, up to 1024² per face).
  The viewer draws a box around the camera at the far plane and looks the faces up with the D3D
  cube conventions and the world direction - the same mapping as the reflection probes.
- **Which effects a map plays.** Not the server: the client reads the map's createfx file itself
  (`cg_client_side_effects_mp.cpp CG_StartClientSideEffects`, dvar `clientSideEffects`): the names
  from `maps/mp/<map>_fx.gsc` (`level._effect["id"] = loadfx("path")`) and the placements from
  `maps/createfx/<map>_fx.gsc` (`createOneshotEffect`: origin, angles, fxid, delay; `createLoopSound`
  entries are sounds only), both rawfiles in the map zone. Each placement is spawned when the map
  loads with `FX_SpawnOrientedEffect(def, delay × 1000, origin, AnglesToAxis(angles))` - the start
  time is `delay` seconds of the client's clock, −15 s by default (`createOneshotEffect`). The
  script path (`maps\createfx\<map>_fx::main` in `/# #/`) only runs in developer mode.
- **FxEffectDef** (32 bytes: name, flags, totalSize, msecLoopingLife (0x7FFFFFFF = for ever),
  elemDefCountLooping, elemDefCountOneShot, elemDefCountEmission, elemDefs) and **FxElemDef** (252
  bytes: flags, spawn (looping: interval, count; one-shot: count range), spawnRange, fadeIn / fadeOut
  range, spawnDelayMsec, lifeSpanMsec, spawnOrigin, spawnOffsetRadius / Height, spawnAngles,
  angularVelocity, initialRotation, gravity, reflectionFactor, atlas, elemType, visualCount,
  velIntervalCount, visStateIntervalCount, velSamples (96 bytes: local and world velocity and its
  running integral `totalDelta`, base + amplitude each), visSamples (48 bytes: colour, rotation,
  size, scale, two values to pick between), visuals, collision bounds, effectOnImpact / OnDeath /
  Emitted, emitDist, trailDef, sortOrder, lightingFrac). Stream order (`Load_FxEffectDef`): the struct
  (temp block), its name and the element array (virtual block), then per element its samples, its
  visuals (materials; XModels; effect or sound names), the three effect names and the trail. The
  stream has no padding; the alignment applies only inside the block.
- **Finding them.** Asset names are lower case in the zones (`loadfx("smoke/battlefield_smokebank_S")`
  is `smoke/battlefield_smokebank_s`); cod4ff's header check rejected every effect that loops for
  ever (`msecLoopingLife < 1 << 24`), so `fx_export.py` has its own. Effects of the shared effect
  library are placeholders (`,fire/firelp_small_pm`) in the map zone and complete in
  `common_mp.ff`, which the exporter reads too (281 definitions there).
- **Materials of effects.** A material loaded inline (handle −1 / −2) keeps its 80-byte struct in
  the temp block and its name and tables in the virtual block; −2 also takes a 4-byte pointer slot
  there. Later effects refer to it with a block offset: to that slot, or - for −1 - to the handle
  field that loaded it (as XModel material handles do). Most handles are such references, often
  into effects stored earlier. The exporter lays out the virtual block of each gap-free run of
  effect definitions (inline XModels of debris effects with the layout measured for the props) and
  places the runs by the references they explain, the surest first and the others between their
  neighbours (as `cod4ff/refs.py` does for strings). On mp_strike that resolves every material
  reference (37 of 49 references; the rest are XModel assets and one effect name). The materials
  themselves (colour map, blend, `colorTint`) mostly come from `common_mp.ff` (`,gfx_mist`).
- **The effect shaders** (compiled pixel shaders in `common_mp.ff`, the ones with `featherParms`):
  `colour = texture × vertex colour` (then fog); the additive variant writes `rgb × a` and is blended
  one / one; `featherParms` fades the sprite where it nears the depth buffer (soft particles - not
  done in the viewer).
- **Runners fire and forget** (`fx_system.cpp FX_SpawnRunner`): a runner element spawns its effect with
  `FX_SpawnEffect` and drops the reference at once - the effect runs its own course. A looping runner that
  fired an effect looping forever would pile them up, so a guess for an unresolved runner effect may not
  be one (dust/dust_wind_fast's wrong guess made a growing grey cloud); a zone's definition that nothing
  places or refers to is there for one of its runners - the better fallback (dust/dust_ground_gust).
- **The update is integrable.** The game advances its elements per frame (`FX_UpdateElement`), but
  each step only adds the integral of the element's piecewise-linear velocity curve over the step
  (`FX_IntegrateVelocity`: `totalDelta` + the two samples' velocities weighted by the time in the
  segment) and gravity (`800 × gravity` units/s², exact for constant acceleration), and every random
  value comes from `fx_randomTable` (507 floats) at `seed + key`, with the element's seed `(msecBegin
  + effect seed + 296 × sequence) % 479`. So an element's state at time t is a closed function of
  (t, spawn time, sequence, effect seed): looping elements spawn at `begin + k × interval`
  (`FX_SpawnLoopingElems`), one-shot elements `count + rand(amplitude)` times at the start, runners
  spawn whole effects (`FX_SpawnRunner`, also nested: ambient runners of 32 one-shot runners, each
  starting a looping rain or insect effect). Integer randoms take the low 16 bits of the table's float
  (`LOWORD(fx_randomTable[i])`). The visual state (`FX_EvaluateVisualState`): colour, size and
  rotation lerped between the two samples around `visStateIntervalCount × age / life`, each picked
  between its two values by the element's random; the colour bytes are B, G, R, A (`D3DCOLOR`:
  `FX_EvaluateVisualState_DoLighting` maps light channel 0 to colour byte 2); atlas frames by start
  index (fixed, random, sequence), fps or life fraction; distance fade; effects with flag 1 take
  `lightingFrac` of the light at their origin (`R_GetAverageLightingAtPoint`: the grid colour plus the
  sun × its visibility). Sprites (`FX_GenSpriteVerts`): half-size × the camera's right / up turned by
  the rotation (billboards), the effect's axes (oriented), along the velocity (tails).
- **Culling the game does when spawning** (`FX_CullElemForSpawn`): an element with a spawn range is
  only spawned while the camera is within `[base, base + amplitude]` of the effect - effects come in
  near and far versions (`dust_wind_fast`: mist within 1,000 units, a coarser one 1,000-1,500 away).
  The viewer applies it with the current camera.
- **Not drawn:** sounds, trails, emitted elements (decals, debris models and bouncing: below). The
  effect's own seed is
  `rand()` in the game; the viewer derives it from the placement or event (runner effects: the
  game's own formula for effects that affect gameplay, from the start time). Heat distortion
  materials are skipped.
- **The effects a demo records** (`cgame/cg_event.cpp CG_EntityEvent`, `cg_weapons.cpp`; `js/view3d/fx.js`
  demoEffectList). The client plays them from entity events; the parser (`js/c4/analysis/collect.js`)
  now keeps what they need:
  - Explosions (`EV_GRENADE_EXPLODE`, `EV_ROCKET_EXPLODE`, `EV_CUSTOM_EXPLODE` for smoke grenades):
    `CG_ImpactEffectForWeapon(weapon, surfType)` - the impact table's effect for the weapon's
    `impactType` row and the surface hit (`surfType` of the entity) - plus the weapon's
    `projExplosionEffect`, oriented by the surface normal (`eventParm` = DirToByte, the 162 `bytedirs`;
    `Vec3Basis_RightHanded` for the other axes). A smoke grenade's effect starts at
    `customExplode.startTime` (lerp union word 0), so a late viewer still sees the cloud at its age.
    Flashbangs (`EV_FLASHBANG_EXPLODE`): only `projExplosionEffect`.
  - The impact table (`FxImpactTable`, asset type 26; `cgMedia.fx`): 12 rows (bullet small / large /
    AP / shotgun, each with an exit-wound row, grenade bounce, grenade / rocket explosion, dud) of 29
    surface types + 4 flesh kinds (`impactFlags`: bit 1 lethal, bit 0 head). Its handles refer to the
    asset list entries of the impact effects (placeholders of `common_mp.ff`); on mp_strike 350
    entries, identical to `common_mp.ff`'s own table. Where the map's asset names are not known
    (mp_crash) the viewer uses the shared table.
  - Bullet impacts (`EV_BULLET_HIT`): with `sv_clientSideBullets` each client traces its own bullets
    against the world, so the demo holds only the impacts on players (144 in a 13-round demo, all
    `surfType` 7 = flesh): the impact table's flesh effect (blood). The world's bullet holes are not
    in the demo.
  - Scripted effects (`EV_PLAY_FX`, `es.eventParm` = effect id, angles in `apos`): the name is config
    string `CS_EFFECT_NAMES` (1598) + id (`loadfx` in the map's and the gametype's scripts: the S&D
    bomb `explosions/tanker_explosion`, the destructible cars' fires, mp_citystreets' burning
    barrels: 18,269 events over the 69 demos, most of them `props/barrel_fire_top` - which the
    validation does not yet match to the map's exported definition: open).
  - Muzzle flashes (`EV_FIRE_WEAPON`, `CG_FireWeapon`): the weapon's `worldFlashEffect` bolted to the
    weapon model's `tag_flash` (the exported weapon models carry it). The flash sprites live 5 ms -
    the game draws them in the frame of the shot; the shots are known to the snapshot (50 ms), so the
    viewer shows each flash for its first 30 ms.
  - The weapons' effects (`worldFlashEffect`, `projExplosionEffect`, `impactType`, `projExplosion`)
    come from the weapon files of `common_mp.ff` (cod4ff's weapon reader); `frag_grenade_mp` has no
    `projExplosionEffect` - its explosion is the impact table's (`explosions/grenadeexp_<surface>`).
  - A smoke grenade (`props/american_smoke_grenade_mp` → `smoke/smoke_grenade_11sec_mp`): visible from
    about 1 s to 12 s after the detonation, densest at 6 s, about 350 units across at 6 s. The 2D
    view's display constant (10 s) is close.
- **The effects' lights** (`FX_DrawElem_Light` → `R_AddOmniLightToScene`): an `omniLight` element adds a
  dynamic omni light at its position, radius = its size, colour = its colour (B, G, R bytes), with the
  light def `light_dynamic` (its falloff image is `falloff_linear`, `code_post_gfx_mp.ff`), no shadow.
  Fires and explosions have one. The viewer adds the 4 strongest (by brightness × radius / distance)
  to the world's and the models' light: colour × falloff(distance / radius) × sat(N·L).
- **Colliding elements** (flag 0x100: falling paper, leaves, debris): the game traces them against the
  world and lets them bounce and come to rest. The viewer stops them on the ground straight below
  their effect's origin (the first blocking point of the map's sight model).
- **Resolving the effects' materials, second round.** In `common_mp.ff` most effects are stored inside
  weapon definitions (their muzzle flashes, explosions) or as short runs between other assets, so the
  runs of effect definitions alone could be placed for only part of their references (69 %):
  - cod4ff's weapon walker stopped at the first effect or model stored inside a weapon; it now steps
    through them with the effect reader (`fx_export.read_fx_def`) and the props' model layout
    (`xmodel.py`), so the weapons' layouts are complete (111 of 111) and their nested effects are
    reference targets of cod4ff's own calibration (`refs.py`, which now also takes the effect
    definitions as records); the effect export asks that lookup for what its own calibration leaves.
    (In phase 7 the parser got the two readers and the effect records as arguments -
    `parser_hooks.py`: `inline_readers`, `extra_records` - instead of importing `fx_export` and
    `xmodel` itself, which made its results depend on the import path. Since cod4-ff 0.3.0 it reads
    effects and what a weapon holds with its own readers, and `fx_export.read_fx_def` is a wrapper
    over `cod4ff.fx.read_fx_record`.)
  - A run is placed only between its placed neighbours and at most the stream bytes in between away
    from them (the temp-block data in between takes stream bytes but no block space).
  - Votes of references that fit several bases (repeating material arrays - the decals' model /
    world material pairs) count less when two bases tie.
  - Together: 1,122 of 1,391 references of `common_mp.ff`'s effects (81 %); in the exported shared
    effects 70 sprite materials stay unresolved (were 190).
  - Then, as marked guesses (`"guess"` in the JSON): a sprite takes the material of an identical
    element (same type, atlas and visual state curves) of another effect when all copies agree (38),
    and a runner whose effect name stays unresolved takes the effect sharing the most name words that
    does not lead back to it (3: the smoke grenade's `smoke/smoke_grenade_11sec_mp`,
    `props/crateexp_dust`, `explosions/helicopter_explosion`).
- **The bullets' impacts on the world** (`cg_weapons.cpp CG_DrawBulletImpacts`, `CG_BulletEndpos`,
  `bullet.cpp G_GoodRandomFloat`; `js/view3d/trace.js`, fx.js traceShot). With client-side bullets
  every client traces every shot it sees itself; for other players it guesses: the spread of the
  weapon for the stance (`CG_GuessSpreadForWeapon`: `hipSpread<Stance>Min` .. `Max`, scaled by the
  speed / 255), the direction of the player's angles, the start at the weapon's `tag_flash`, the
  random of `RandomBulletDir` seeded with the shot index + the recorder's own command time, range
  8192 (shotguns: `shotCount` pellets over `minDamageRange`), then `FireBulletPenetrate` against the
  world; the hit surface's type picks the impact table's effect. The viewer does the same (first
  from the eye, seeded with the shot's time; now as the client: "The client's view of the shot" in
  section 8), against the render world's
  triangles (a bounding volume hierarchy, 178,356 triangles on mp_strike) with each material's
  surface type: `MaterialInfo.surfaceTypeBits` (offset 16) = 1 << (type − 1) (concrete: bit 4 = type
  5; cod4ff skipped it). Surfaces without a type (surface 0, "default") have no effect in the table,
  as in the game. On mp_strike 80 % of the shots hit a surface with an effect; a trace takes 0.02-0.07
  ms. Penetration: below. Not done: props as obstacles.
- **Marks** (`fx_marks.cpp FX_CreateImpactMark`): a `decal` element leaves a mark - one pair of
  materials picked at random (model, world: the viewer uses the world one), the size, colour and
  rotation of the element's first visual state - on the plane of the effect's frame (axis 0 = the
  surface normal). The game keeps marks in a pool until they are recycled or the map restarts; the
  viewer keeps every mark of the round (up to the round's map restart, the 400 newest) - bullet holes
  of all traced shots, the explosions' craters, blood. The game draws marks with the light of the
  surface (they take its lightmap); the viewer multiplies them by the light at the point (2 × the
  light grid's colour, as for models).
- **Bullets through walls** (`cg_weapons.cpp FireBulletPenetrate`, `bg_weapons.cpp
  BG_GetSurfacePenetrationDepth`, `BG_AdvanceTrace`). The weapon's `penetrateType` (small / medium /
  large) picks a row of the rawfile `info/bullet_penetration_mp` (`<type>_<surface>`: the depth a
  bullet passes, e.g. medium: brick 20, concrete 20, cloth 72, glass 72, dirt 0). For up to 5
  surfaces: from the hit 0.135 / cos on along the shot, the next surface ahead, then a trace back from
  just before it to the hit gives the exit point; depth = their distance (at least 1), the allowed
  depth is the smaller of the two surfaces', the bullet's damage left drops by depth / allowed and
  ends at 0. When the exit point lies more than `bullet_penetrationMinFxDist` (30) before the next
  surface, the exit effect (the impact table's exit row, oriented along the shot) and the next
  surface's entry effect play. Grazing hits (cos < 0.125) stop. The viewer traces the render world:
  where the reverse trace returns the entry triangle itself there is no inner face (the ground,
  solid brushes): the bullet stops, except on surface types drawn as single sheets (cloth, foliage,
  glass, paper, plastic: passed at depth 1). Over the 69 demos 1.3 % of the traced shots pass a
  wall (3,576 exit effects); on mp_citystreets mostly glass and cloth, a few metal and wooden walls.
- **The impact flags** of `EV_BULLET_HIT` (`bullet.cpp Bullet_Process`): 1 head, 2 the hit killed
  (target alive before, not after), 4 exit (the row after the impact type's). The impact table's
  entry for a fatal headshot (`flesh_head_fatal`) is empty in every entry row - only the exit row has
  `impacts/flesh_hit_head_fatal_exit` -, so the game plays nothing there; these are the "blood: no
  effect" impacts of the earlier validation (812), now counted apart.
- **Debris models** (`fx_draw.cpp FX_DrawElem_Model`, `FX_SetPlacement`, `fx_update_util.cpp
  FX_GetElemAxis`). A `model` element's visual is a reference to an XModel asset: not an offset in a
  calibrated chain but the header field of the zone's asset list entry (`XAsset {type, header}`, 8
  bytes each, at the start of the virtual block). With the list's start in the block (the offset that
  puts every reference on an XModel entry: all 40 in `common_mp.ff`) the k-th XModel entry is the k-th
  XModel of the stream: `fx_glass_piece01/02` (glass impacts), `fx_wood_splinter01/02`,
  `fx_watermelonmeat_01..04` (the fatal headshot's exit), `weapon_us_smoke_grenade_burnt`,
  `weapon_m84_flashbang_grenade_burnt` (flashbang and concussion), `com_cinderblock`, the shell
  casings and magazines of the view effects. Only valid when the scan finds as many XModels as the
  list holds (597 in `common_mp.ff`; the map zones miss a few placeholders, so their model references
  stay unresolved). Placement: the element's position, axis = spawn angles + angular velocity x ms
  (radians; slowing down within 300 ms of coming to rest), scale from the visual state curve; lit
  like the players by the light grid at the origin. The smoke grenade's canister lies 60 s and shrinks
  to nothing over that time (its scale curve).
- **Colliding elements** (`fx_update.cpp FX_UpdateElementPosition_Colliding`, `FX_CollisionResponse`):
  the game moves them in steps of at most 50 ms, each traced (a box of `collMins` / `collMaxs`); on a
  hit the velocity (curve + the element's base velocity, gravity added back for the part of the step
  after the hit) is scaled by the reflection factor (`elasticity`) and mirrored at the normal; an
  element hitting a floor (normal z > 0.7) at the very start of a step with a scaled speed <= 1 comes
  to rest; `dieOnTouch` elements end at the first hit; `effectOnImpact` spawns an effect at the hit
  (the flashbang canister's `smoke/flashbang_smoke`, rain splashes, watermelon splats). The viewer
  simulates each element once from its spawn (ray traces against the render world, lifted 0.1 off a
  surface after a hit; a hit within 0.2 counts as at the step's start) and evaluates the stored
  segments at any time (position = segment start + the curve's displacement + base velocity x t −
  gravity). Glass shards bounce once or twice and rest after 0.6-1.1 s. 25 elements use the game's
  physics engine instead (`0x8000000`, ODE rigid bodies); they bounce like the others here.
- **mp_citystreets / mp_overgrown lights:** the ComWorld header search (name, isInUse, the light
  count, the lights' pointer) also matched float data on these two maps (2 lights each), so
  `world.json` held garbage lights with `NaN` - invalid JSON: the 3D view and the validation could not
  load these maps since the lighting export. The header must be followed by `maps/....d3dbsp`.
- **Map scripts' effects:** `maps/mp/_explosive_barrels.gsc` (in the map zones) loads the burning
  barrels' effects (`props/barrel_fire_top`, `barrel_ignite`, `barrelexp`; 18,000 `EV_PLAY_FX` on
  mp_citystreets); `fx.json` now holds every effect a script of the map zone loads, also those of
  `common_mp.ff` that `_fx/common.json` does not.
- **The asset list as reference target** (generalised): besides the debris models, a WeaponDef's
  effect fields that the weapon files leave out (`projTrailEffect` at 1704, `projIgnitionEffect`
  1732, `worldShellEjectEffect` 528, ...) are references to earlier assets, i.e. asset list entries.
  With the list's start calibrated by the XModel references, the FX entries between two XModels
  (whose stream offsets are known) are the effect definitions found in that stretch of the stream, in
  order, where the counts agree: all 281 FX entries of `common_mp.ff`. Result: `rpg_mp` →
  `smoke/smoke_geotrail_rpg`, the grenade launchers (`gl_*_mp`) → `smoke/smoke_geotrail_m203`, the
  helicopters' rockets → `smoke/smoke_geotrail_hellfire`; every firearm's world shell eject effect.
  The list start must be a clear winner of the vote: on mp_showdown six references to neighbouring
  models (the watermelon chunks) fit many starts equally and gave palm trees and signs - now such a
  zone stays unresolved. There, an element whose visuals all stay unresolved takes the zone's `fx_`
  models that share a word with the effect's name when their number matches (`props/watermelon`:
  `fx_watermelonchunk_01` .. `06`, marked `"guess": "name"`; 6 maps).
- **Trails** (`fx_update.cpp FX_SpawnTrailLoopingElems`, `fx_system.cpp FX_SpawnTrailElem_NoCull`,
  `fx_draw.cpp FX_DrawTrail`, `FX_GenTrail_VertsForSegment` / `IndsForSegment`). A trail element
  (`FxTrailDef`: scrollTimeMsec, repeatDist, splitDist, the cross-section's vertices `{pos[2],
  normal[2], texCoord}` and index pairs) spawns a trail element where its effect starts and every
  splitDist units the effect moves; each keeps its spawn time, distance and the effect frame's axes
  1 / 2 as its basis, and moves and changes like a world-space element. Drawn: every element whose
  life is not over is a section - the vertices at pos[0] x size0 along cos(rot) b0 + sin(rot) b1 and
  pos[1] x size1 along sin(rot) b0 - cos(rot) b1; consecutive sections are joined by the index pairs
  (two triangles per pair); u = spawn distance / repeatDist (- the first section's whole repeats,
  + the scroll), v = the vertex's texCoord; the first section of a trail is transparent, and a
  section that just died leaves a tail interpolated to the age 1. The RPG's trail: splitDist 100,
  repeatDist 128, a star of four crossed quads, 8 s. Only effects that move have trails: the
  weapons' `projTrailEffect` on their projectiles (`cg_ents.cpp`: `CG_PlayBoltedEffect` at `tag_fx`,
  stopped at the detonation), evaluated along the projectile's trajectory (TR_LINEAR for rockets,
  TR_GRAVITY for launched grenades). The 69 sample demos are Promod matches without launchers, so
  no demo has one; checked with a synthetic rocket.
- **Emitted effects** (`fx_update.cpp FX_ProcessEmitting`): an element with `effectEmitted` spawns that
  effect every emitDist + random x emitDistVariance units of its path (the game uses `rand()`; the
  viewer a sequence seeded by the element), oriented along the movement. The large brick, rock,
  plaster, gravel and dirt impacts emit dust puffs from their flying debris this way. The elements
  of the third class ("emission", 14 elements) are not spawned by `FX_SpawnEffect`,
  `FX_RetriggerEffect` or the emission above; they stay undrawn.
- **Shell casings** (`CG_EjectWeaponBrass`): every shot plays the weapon's `worldShellEjectEffect` at
  the weapon model's `tag_brass` (capsules: beside the eye); the casing models (`fx_rifle_shell`,
  `fx_pistol_shell`, `fx_shotgun_shell`) fly, bounce and lie for 5 s. The effects have a spawn range
  of 100 units: the game creates casings only near the camera (first person, close follow).
- **Prop collision** (`xanim/xmodel.cpp XModelTraceLine`): the game's traces hit a static model's
  collision surfaces (`XModelCollSurf_s`, 44 bytes: tris, numTris, bounds, boneIdx, contents,
  surfFlags), not its render geometry. A collision triangle (`XModelCollTri_s`, 48 bytes) is stored as
  its plane (n, d) and two barycentric planes svec, tvec (s = svec.p - svec.w, t = tvec.p - tvec.w);
  its corners are the points of the plane with (s, t) = (0, 0), (1, 0), (0, 1) - solved per triangle.
  The surface type is the collision surface's surfFlags >> 20. Checked against the model bounds (equal
  on cars, dumpsters, tables); a palm tree collides with its trunk (wood) only, grass and shrubs have
  no collision surfaces (bullets pass, as in the game). `props_coll.bin`: 27k-73k triangles per map
  in model space (1-2.6 MB); placed: 476k on mp_strike (hierarchy 0.74 s instead of 0.26 s, a trace
  0.087 ms instead of 0.064 ms); 10 % of the bullets hit a prop there, 15.3 % over all 69 demos.
- **A bug found on the way:** `axisFromDir` (fx.js) took a direction of any length as the first axis
  without normalising it; the projectile's velocity (1000 units/s) put the elements of run-relative
  effects 10^10 units away. It normalises now (also for the emissions' directions).

## 8. Script entities

- **What the demo holds.** The server sends the map's script entities (eType 6 `ET_SCRIPTMOVER`; also
  0 and 11-16) like the players: model (`index`, config string 830 + index), the position and angle
  trajectories (`pos` / `apos`: trType, trTime, trDuration, base, delta), eFlags and solid. 83 script
  entities on mp_strike: the destructible cars (`vehicle_*_destructible_mp` → `*_destroyed`), the
  bomb sites' objects, the flag, and what Promod's scripts spawn (mirrors, corkboards, corrugated
  metal, sandbags). `collect.js onScriptEntity` keeps one record per appearance with a state at
  every change; `build.js` makes the times relative (trTime too).
- **Trajectories** (`bg_misc.cpp BG_EvaluateTrajectory`): 0 / 1 stationary, 2 linear, 3 linear stop
  (clamped at trDuration), 4 sine, 5 gravity (z - 400 dt²: the game's `0.5 * 800`), 6 accelerate, 7
  decelerate. An exploding car (mp_strike, 695.75 s): the model is swapped, then four trajectories
  in 1.2 s (types 3, 7, 6, 3) lift it 15 units and tilt it 9.6° before it settles.
- **The map's entities** (clip map `MapEnts`): `script_model` spawns with model, origin, angles,
  `targetname`, `destructible_type`; `script_brushmodel` (`*N`) are brush models of the clip map and
  are not exported. The gametype scripts delete some (S&D: the headquarters' laptops).
- **Linking** (`js/view3d/scriptModels.js`): a demo entity belongs to the map entity it starts as -
  the same model, or for a destructible any model that starts with its `destructible_type` (a car the
  recorder first sees destroyed) - within 8 units of the first position. Its state at t: the last
  state known (the demo records every change while the entity is sent), unless a round started
  while it was not sent (`map_restart` restores everything): then the first state in that round, or
  the map's own if that comes later. Map entities the demo never shows are drawn only when they are
  destructibles; entities the scripts spawn only while the demo has them (+100 ms). `EF_NODRAW`
  (0x20) and brush models (`*`) are not drawn. A first version took the round's first state at every
  time - cars were shown destroyed before they exploded.
- **Models.** Exported as kind `script` (rigid, like the effects' models) into `_characters/`: the map
  zone's other models, the script models' own (zone first, then `common_mp.ff`) and those the scripts
  precache (`precacheModel("prop_suitcase_bomb")` in the gametype scripts). Script models that are
  also props (corrugated metal, corkboards, sandbags) use the props' geometry
  (`Props.modelFor`). 445 models, 7.7 MB, 147k triangles; 27-120 script models per map. 11 part models
  of mp_pipeline's red hatchback (bumpers, doors, hood, lights, mirrors: its debris when destroyed)
  fail ("surface 0: geometry"): their index buffers are references into block 8 that fit no base of
  the layout - they point at arrays of the two XModels of the zone the reader cannot parse (225 in the
  asset list, 223 read). Found: the two are the zone's destructible cars
  (`vehicle_80s_sedan1_green_destructible_mp`, `vehicle_80s_hatch1_red_destructible_mp`, 135 / 123
  surfaces: all their parts and LODs) - cod4ff's XModel header check rejected more than 64 surfaces
  (`assetnames.read_xmodel_header`; the count is a u8). With the limit lifted every map zone reads all
  the XModels of its asset list (mp_pipeline 225 of 225, mp_strike 260 of 260; mp_crash 298 for 297
  in the list, one loaded inside another asset), the destructible cars' index arrays join the layout
  of the index block, and the hatchback's parts (which share them) export: 459 script models (8.0 MB). The
  effects export (which aligns the XModels with the asset list) gives the same `fx.json` as before on
  mp_strike and mp_pipeline.
- **Brush models** (`script_brushmodel`, `*N`): 14-56 per map, most of them gametype objects (`bombzone`, `sab`,
  `hq`; S&D keeps `bombzone` and deletes the others: `_gameobjects.gsc main(allowed)`). The gametype objects
  have no render geometry (`GfxBrushModel.surfaceCount` 0: collision only, nothing to draw) - on 17 of the
  26 maps that is every brush model (mp_strike 36, mp_pipeline 39). **On 9 maps 103 brush models do have
  render surfaces** (4,547 triangles: mp_countdown 21 models / 2,036 triangles - the missile `missile06` and
  the gate of exploder 500 -, mp_bog 18 / 1,355 - `arch_before`, eight `glass` panes and their shattered
  twins -, mp_cargoship 42 / 916 - the hold's `cargohold_debri` panels, `radar`, `pipe_shootable` -, mp_farm
  11 / 128, mp_showdown 4 / 48, mp_killhouse 3 / 36, mp_vacant 2 / 24, mp_backlot and mp_backlot_x 1 / 2
  each): single player leftovers and exploders. Their surfaces follow the static ones
  (`startSurfIndex >= staticSurfaceCount`) and their vertices are in the model's own space, around
  (0, 0, 0) - the game draws them at the entity's origin (none has angles). An earlier export wrote them
  into the world as they are, so they stood at the world origin (a missile in the middle of mp_countdown)
  and were missing at their place. Now `export_maps.py` gives them draw groups of their own
  (`"brushModel": N`, behind the world's groups in the same buffers; `world.json` `brushModels`: entity
  origin, angles, targetname, keys, groups, bounds; `--brush-models` updates maps already exported) and
  `mapLoader.js placeBrushModels` moves their vertices to the entity when the map loads. Shown is the
  state at the map's start: `maps/mp/_load.gsc setupExploders` (the same in Promod) hides a brush model
  with `script_exploder` / `script_prefab_exploder` and the targetname `exploder` or `exploderchunk`
  (mp_backlot's `*25`); no other multiplayer script names these entities, so the rest is drawn - also the
  shattered glass twins of mp_bog, which lie in the panes. What a script does later (an exploder firing)
  is not followed. The demos do send some
  (the bombzones', 2 per map, 14 on mp_citystreets): an entity with `solid` 0xFFFFFF (`SOLID_BMODEL`)
  is a brush model and its model index is the inline model's (`CG_ScriptMover`: `R_GetBrushModel`).
  `collect.js` first looked that index up among the config-string XModels, so bombsite A of mp_strike
  showed a `prop_flag_neutral` and B a `mil_tntbomb_mp`; now such an entity is named `*index` and not
  drawn (docs/asset-audit.md, section 14).
- **Collision** (`script_coll.bin`): the game traces bullets against a script model's XModel collision
  surfaces in the entity's frame (as for the props). The models a script entity can show - its spawn
  model, the destructible's other states and parts (`vehicle_..._destroyed`, doors, hood), the
  precached ones - are exported with their triangles; a car has 3,889 (destroyed 2,140). The 3D view
  traces a shot against the world and, at the shot's time, against every drawn script model (its
  placement inverted, a box test, then the triangles): the burnt-out car where it stands after the
  explosion. The entity state's `solid` field is 0 for the cars - it is the client's prediction box,
  not the server's collision - so every drawn script model counts as solid. 4.5 % of the bullet hits
  of `20260903_inf_vs_deox_strike` are on cars.
- **Players as obstacles** (`cg_weapons.cpp BulletTrace`: `CG_LocationalTrace` with `MASK_SHOT`): the
  client's trace of another player's shot stops at the players' hit boxes (bones' boxes of the
  character; not corpses: `MASK_SHOT` has no `CONTENTS_CORPSE`); with `sv_clientSideBullets` it plays nothing there (the server's
  `EV_BULLET_HIT` brings the flesh impact) and the bullet goes on through the body with the flesh
  depth of the penetration table (24 / 34 / 40 units for small / medium / large). The viewer uses one
  capsule per living player at the shot (standing radius 11 up to 72 units, crouched 12 up to 52, prone
  radius 10 along the body), the victim of a killing shot still alive (its state 50 ms before). Over
  all 69 demos 4.3 % of the traced shots stop at a player. Only 24.8 % of the server's 19,939 flesh
  impacts have a traced shot of the same shooter within 100 ms that a player stops: the shooter's view
  is known from the 50 ms snapshots and the spread is guessed - the server's hits lie a median 1.1°
  (19 units at 900) off the traced line. The game's client traces from the same snapshot angles and
  guesses the spread too, so it also draws wall impacts behind players the server says were hit.
- **Hit boxes** (`xanim/dobj.cpp DObjTraceline`): every bone of every model of the player's DObj (body,
  head) whose `XBoneInfo.radiusSquared` is not 0: the sphere around the bone's centre (the info's
  offset, transformed by the bone's matrix) first, then the box `bounds[2][3]` in the bone's own frame
  (slab test, the nearest entry; hit locations by `partClassification` and a priority map, not needed
  here). The XModel's `boneInfo` array (40 bytes per bone, at 0xA4) is exported with the body and head
  models (`hitBoxes`): 21 bones of a body (pelvis, hips, knees, ankles, spine, clavicles, shoulders,
  elbows, wrists, neck, head ...), 49 of a head model (its face bones, the helmet, the fingers). The head
  model's own bones are in the head model's space (its root `j_spine4` at the origin): each is placed by
  its nearest ancestor the body has (`j_head`, the wrists) - the body's posed ancestor times the bone's
  bind transform relative to that ancestor. The 3D view places the boxes with the character's stance
  pose (characters.js) and the player's yaw at the shot; the head's helmet box tops out at 69 units
  standing, 51 crouched, 24 prone. With the bone boxes 3.6 % of the traced shots stop at a player
  (capsule: 4.3 %) and 22.2 % of the server's flesh impacts match (capsule: 24.8 %) - the boxes are
  thinner than the capsule (a torso 13 units wide), and the aim error dominates; 0.18 ms per traced shot.
- **Hit boxes in the animated pose**: the game places the boxes with the DObj's current bone matrices.
  The 3D view poses a skeleton without geometry (`characters.js rigModel` + `Character`: the drawn
  model's bones, its own mixer) exactly as the drawn players: the animation layers at the shot
  (`animator.js alive`: the game's legs / torso animations of the demo, the game's blending), the
  angle controllers (`controllers.js`), the player's position and yaw - then reads the bones' world
  matrices. Only players within 80 units of the traced line are posed, the result is kept per client
  and time. The bones of the posed rig and of the drawn model agree exactly (head, pelvis, wrist,
  knee: 0 units). The animations load in any player mode now (the traces' first pass waits for them).
  Over the 69 demos: 3.7 % of the traced shots stop at a player, 22.9 % of the server's flesh impacts
  match (stance pose: 3.6 % / 22.2 %); 0.175 ms per traced shot.
- **The client's view of the shot** (`cg_snapshot_mp.cpp CG_SetNextSnap`, `cg_event.cpp`,
  `cg_weapons.cpp DrawBulletImpacts`, `CG_IsPlayerADS`): the client guesses a shot when the shot's
  snapshot is read as the *next* one - `CG_SetNextSnap` checks the entities' events right away, and in
  a demo the player state's too - while its frame still shows the snapshot before. The shooter's angles
  (`ci->playerAngles`), its pose (the `tag_flash` the trace starts at), its speed (the position change
  between the two snapshots) and the recorder's predicted player state (in a demo a copy of the next
  snapshot's: `CG_BulletEndpos` is seeded with its `commandTime` + the shot index) are those of that
  frame, 50 ms before the shot's snapshot. The spread aims down the sights when `CG_IsPlayerADS`: the
  legs animation's move type is a walk (`BG_IsAds`: move type & 0x3F0 - walk, walk back, crouched and
  prone walks); then it runs from `adsSpread` up to the stance's maximum by the speed. The 3D view
  does the same: the frame 50 ms before the shot, the recorder's `commandTime` per snapshot
  (`psCommandTime`, kept by the parser), the `tag_flash` of the held weapon in the posed skeleton
  (the drawn weapon's muzzle-flash point, 0 units apart: 24-28 units ahead of the eye, 0-26 below), ADS
  from the legs animation (42.6 % of the shots). On three demos (FPS_324087 / 89 / 92, 568 flesh
  impacts) the matched impacts were: snapshot view with hip spread 91; with ADS 104; plus the 50 ms
  and the seed 115 (a lag of 0 ms: 107, 25 ms: 112, 100 ms: 118); plus the muzzle 110 (within the noise; the game's
  start point, kept). Over the 69 demos (the recorder's shots guessed the same way): 4.0 % of the
  traced shots stop at a player and 24.3 % of the server's flesh impacts match (before: 3.7 % /
  22.9 %). The muzzle sits lower than the eye, so low cover catches more shots: 16.2 % of the bullet
  hits are on props (14.6 %) and 6.9 % on cars (5.1 %).
- **The recorder's own shots** (`DrawBulletImpacts` for `nextSnap->ps.clientNum`, `cg_event.cpp`: the
  same `CG_SetNextSnap` pass in a demo, `&predictedPlayerState`): the client does not guess them. The
  spread is `BG_GetSpreadForWeapon` of the player state - by `viewHeightCurrent` (prone 11 → crouched
  40 → standing 60, interpolated between the stances' min and max), `spreadOverride` (state 2 enabled,
  1 resetting the max), × `perk_weapSpreadMultiplier` 0.65 with `specialty_bulletaccuracy` (perk bit
  1; Promod has no perks) - from `adsSpread` when `fWeaponPosFrac` is 1, scaled by the player state's
  `aimSpreadScale` / 255 (the last frame's, between the two snapshots: ADS only when both are fully
  aimed). It starts at the view origin (`BG_GetPlayerViewOrigin`: the origin + `viewHeightCurrent`,
  the lean - `AddLeanToPosition`: (2 − |f|)·f × 20 units to the right, rolled 16° - at least 8 units
  above the origin; the bob is left out), along the gun angles (the viewer: the view angles). The parser
  keeps these fields per snapshot (`psAim`). On FPS_324087 / 89 / 92 the recorder's 1,022 shots match
  53 of the server's 121 flesh impacts of them (guessed: 16 fewer); all 568: 126 (110). Over the 69
  demos: 39,272 own shots, 41.5 % of their 5,448 flesh impacts match (the other players' 23.3 %);
  4.4 % of all traced shots stop at a player, 28.3 % of the server's flesh impacts match; 0.20 ms per
  traced shot. The rest is not the viewer's: the server seeds `Bullet_Endpos` with
  `client->lastServerTime` (`g_active_mp.cpp HandleClientEvent`, with `g_antilag`), the client with
  its `commandTime` - even the recorder's own client draws its bullets elsewhere than the server hits.
- **The recorder's gun angles** (`CalculateWeaponPosition_SaveOffsetAngles`, `BG_CalculateWeaponAngles`): the
  client fires along `gunPitch` / `gunYaw`, which are the view angles (`refdefViewAngles`) unless the weapon
  aims down the sights without a zoomed scope. Then they are the view model's axis: the view angles plus
  the ADS pitch (`fAdsAimPitch × fWeaponPosFrac`), the base-position, idle (breathing) and bob angles, the
  damage kick, the gun's recoil and minus the sway - a `DiffTrack` of the view's angular velocity, frame by
  frame (`BG_CalculateWeaponPosition_Sway`). The recoil and the sway are the recorder's client state,
  integrated per frame, that the demo does not carry; from 50 ms snapshots they would be a guess. The
  viewer keeps the view angles: exact for hip fire and scoped weapons.
- **Ending a shot at the server's hit** (`?shots=server`, off by default): the client's guess and the
  server's hit can disagree (different seeds), so the game's client also draws wall impacts behind a
  victim the server says was hit. With the option a traced shot of a shooter whose flesh impact the server
  sent within 100 ms ends at that point: no impacts, exits or impact sounds beyond it (FPS_324092: 284 of
  1,713 shots, 227 → 108 impact effects).

## 9. Sound

- **Where the sounds are.** CoD4's PC fast files do contain audio: a *loaded* sound
  (`LoadedSound`, 44 bytes: name, `AILSOUNDINFO` - format, data pointer, data length, rate, bits,
  channels, samples, block size, initial pointer - and the data pointer) is followed by its PCM data
  in the stream (16-bit, mostly mono 44.1 kHz); a *streamed* one names `sound/<dir>/<name>` in the
  `.iwd` archives (16,992 WAV, all 16-bit PCM, and 119 MP3). The MP aliases are in
  `localized_common_mp.ff` (2,769 `snd_alias_list_t`, 8,076 aliases; 715 loaded, 69 MB) - not in
  `common_mp.ff`; each map zone adds 146-200 (its vehicles', ambient's and destructibles' sounds).
  `code_post_gfx_mp.ff` holds the channel table (`soundaliases/channels.def`, a rawfile: name,
  priority, 2d / 3d, restricted, pause, voices).
- **Finding the run.** The asset before the sounds has no parser (a font in the localized zone, a
  rawfile in the map zones), so the sequential pass cannot reach them. The sound assets are one run
  in the asset list; its start is found by the alias list's signature (two inline pointers -1, a
  count 1..255, the name) and the run is read in sequence (`cod4ff.sounds.read_alias_list`); the
  start is the match from which all n lists read.
- **Shared parts.** An alias whose `SoundFile`, string or falloff curve the linker stored before
  refers to it with a virtual-block reference. The run's virtual block is laid out like
  `cod4ff.refs` does it (structs aligned to 4, strings to 1; the alias list struct, the `LoadedSound`
  struct, the `SndCurve` and the PCM data are in the temp block; the alias array, the `SoundFile`,
  the speaker map and the strings in the virtual block). Two details were needed: the `LoadedSound`'s
  data pointer is an *insert* pointer (-2), so the loader keeps a 4-byte slot in the virtual block for
  it; and the block's start is not 4-aligned (phase 1 on mp_strike: the run follows strings). The
  base is calibrated with the aliases' names, which refer to their list's name 12 bytes after the
  list struct; tried for the four phases, the right one explains every name. A falloff curve is
  referred to through the pointer field of the alias that loaded it (alias array + 92 i + 0x48), as
  `cod4ff.refs` describes for pointer fields. Result on `localized_common_mp.ff`: 23,822 references
  resolved, 63 not (voice lines whose `SoundFile` is outside the run; they play nothing).
- **Silent aliases.** 275 aliases play `,null.wav` (a placeholder for the game's silent sound, e.g.
  every `bullet_ap_exit_*` and most `bullet_large_exit_*`): `SND_IsNullSoundFile` skips them, the
  export drops them.
- **What the client plays** (`cg_event.cpp CG_EntityEvent`, `cg_weapons.cpp`, `cg_main_mp.cpp
  CG_RegisterSounds`): the surface tables `<prefix>_<surface>` (else `<prefix>_default`) for impacts
  (`bullet_small`, `bullet_large`, `bullet_ap`, `bulletspray_small` by the weapon's impact type, `_exit`
  for an exit), explosions (`grenade_explode`, `rocket_explode`), footsteps (`step_sprint` / `run` /
  `walk` / `prone`; the event's parameter is the surface), jumps (`step_run`), landings (`land`, event
  77 + surface; 106 + surface also `land_damage`); `q` in front with *specialty_quieter* (perk
  0x100); the gear rattle with every step; `_plr` for the player whose eyes the camera is. The
  WeaponDef's sound fields for shots (`fireSound` / `fireLastSound`, `fireSoundPlayer` in first
  person), reload, raise, put away, rechamber, melee, `projExplosionSound`, the grenades' bounce table.
  The weapon files of `common_mp.ff` leave out the fields stored as references; the attachment
  variants (`m4_acog_mp`) refer to their base weapon's sound structs, which the zone's lookup does
  not hold - the base weapon's value is taken; the grenades' bounce prefix is `grenade_bounce`.
  The server's sounds: `EV_SOUND_ALIAS` (3) / `_AS_MASTER` (4) with the alias in config string 1342
  + eventParm (bomb plant / defuse / ticking, quick chat, car explosions), an entity's `loopSound`
  (1342 + index: the burning cars' `fire_vehicle_med`), the server command `s <index>` (the
  recorder's local sounds: announcer, hit marker, breathing; `playLocalSound`), and `CS_AMBIENT` (821,
  `n\<alias>\t\<time>`, set by `ambientPlay` in the map's script - empty in the sample demos: their
  Promod servers stop it). The client plays the createfx loop sounds itself (`CG_AddClientEntSound`).
- **Playback** (`snd.cpp SND_PlaySoundAlias_Internal`, `com_sndalias.cpp`): an alias of the list by
  probability (`Com_PickSoundAliasFromList`: the reservoir rule with the msvcrt generator, here seeded
  per event), volume and pitch at random in their ranges, a 3D sound beyond `distMax` is not started,
  `SND_Attenuate`: 1 up to `distMin`, then the falloff curve over (d - min) / (max - min) (the
  default curve is linear; `weapon1`, `weapon2`, `weapon4`, `reaction`, `weapon_grenadebounce`,
  `helicopter1` are the others, 5-7 knots), a restricted channel (`body`, `reload`, `item`, `weapon`,
  `voice` ...) stops the entity's previous sound on it, the secondary alias plays along.
- **The scripts' aliases.** Which aliases the server can name is found in the scripts: every string
  literal of the gsc files of `common_mp.ff` and the map zone that is an alias name, and the composed
  ones (a literal ending in `_` + a literal: `game["voice"]["allies"]` = `US_` + `1mc_lastalive`,
  `mp_cmd_followme`). All 66 aliases the 39 sample demos' config strings name are found this way
  except `explo_metal_rand` (named by the map zone's car explosion effect: the map zone's aliases
  that the zone names outside its sound run are added too) and Promod's own three.
- **Whizby** (`cg_weapons.cpp WhizbySound`, from `BulletTrajectoryEffects` for every pellet of
  another player's shot): the muzzle → impact line; if the view origin projects onto it at least 64
  units after the muzzle and 64 before the end, and lies within 140 units of it, `whizby` plays 16
  units before that point. The 3D view uses the traced shot's first bullet and decides per listener
  (the live camera, the export's camera of that frame); never for the first-person camera's own shots.
- **Ducking** (`snd.cpp SND_UpdateSlaveLerp`, `snd_driver.cpp`): while any sound of a *master* alias
  plays (flag 2: the announcer, quick chat, the breathing when hurt; 450 aliases), a lerp moves to 1
  over `snd_slaveFadeTime` (500 ms), else back to 0; the sounds of *slave* aliases (flag 4: impacts,
  footsteps, gear; 606) play at 1 - (1 - slavePercentage) x lerp (0.5-0.85). Flag 0x20: the sound
  starts at a random point (`random() x length`, in 128 ms steps) - the looping fires and ambiences.
- **3D positioning**: the game hands the position and `distMin` / `distMax` to Miles
  (`AIL_set_sample_3D_position`, `AIL_set_sample_3D_distances`) after its own attenuation; Miles'
  speaker mixing is not public. The viewer pans in stereo by the sine of the direction (equal power).
- **Reverb**: none in multiplayer - the server commands for it (`r` reverb, `D` deactivate) occur in
  no sample demo, and the MP scripts set none.
- **WebM fallback**: `MediaRecorder` with a `MediaStreamAudioDestinationNode`'s track writes nothing
  at all (1 kB file) while the `AudioContext` is suspended (no user gesture, e.g. a headless test):
  the export adds the audio track only when the context runs.
- **Size.** 137 MB of PCM for one map's set; IMA ADPCM (4:1; 22 dB SNR on a mortar hit, 33 dB on an
  engine loop) and the copied MP3s bring all 23 maps to 101 MB, 55 MB of it the ambient MP3s.
