# Asset audit: trees, bushes and the other map assets

Some trees and bushes in the 3D view were drawn wrongly: solid grey blocks instead of leaves (the river
birches), flat brown trunks (the palms), black cards next to them, foliage without its shading. This
audit looks at every asset of the maps the sample demos play on (mp_strike, mp_backlot_x, mp_crash,
mp_cluster, mp_crossfire, mp_citystreets), finds the root causes and fixes them in the export and the
renderer. The fixes apply to every exported map (23 at the time, all exported again; 26 today).

**Tools**

- `tools/audit/asset_audit.py --game <CoD4 folder> [--map ...] [--md <file>]` compares what the map's
  fast file holds (materials with their textures, techniques and state bits, the XModels with their
  LODs, surfaces and vertex colours, the image references) with what the export wrote, per static
  model, script model and world material. It writes `maps3d/<map>/audit.json` and the report (the
  generated part below).
- **Audit mode** of the 3D view: `index.html?demo=...&view=3d&audit=1` colours the assets by their
  status - green ok, orange missing texture, magenta no material, red box fallback, purple a
  shadow-only material drawn, yellow data the viewer does not use - over their own colour map, and a
  click names the asset under the cursor with its status and issues (`js/view3d/audit.js`).
- **Camera deep link**: `&cam=x,y,z,yaw,pitch` opens the 3D view with the free camera there (degrees);
  the screenshots below were taken with it.

## Results

| Map | Static models: before | after | World materials: before | after | Script models: before | after |
|---|---|---|---|---|---|---|
| mp_strike | ok 97, unsupported 42, missing texture 10, no material 2 | ok 151 | ok 137, unsupported 13, missing texture 4 | ok 153, missing texture 1 | ok 29, no material 12, missing texture 6, unsupported 4 | ok 51 |
| mp_backlot_x | ok 98, unsupported 44, missing texture 9, no material 2 | ok 153 | ok 117, unsupported 12, missing texture 8 | ok 135, missing texture 2 | ok 28, no material 33, missing texture 4, unsupported 4 | ok 69 |
| mp_crash | ok 100, unsupported 43, missing texture 12, no material 10 | ok 165 | ok 116, unsupported 12, missing texture 5 | ok 132, missing texture 1 | ok 36, no material 25, missing texture 7, unsupported 4 | ok 72 |
| mp_cluster | ok 111, unsupported 51, missing texture 22, no material 6 | ok 190 | ok 194, unsupported 11, missing texture 2 | ok 207 | ok 21, no material 23, missing texture 5 | ok 49 |
| mp_crossfire | ok 120, unsupported 54, missing texture 14, no material 3 | ok 191 | ok 123, unsupported 13, missing texture 5, shadow-only 1 | ok 141, missing texture 1 | ok 51, no material 13, missing texture 7, unsupported 8 | ok 79 |
| mp_citystreets | ok 99, unsupported 43, missing texture 14, no material 12 | ok 168 | ok 131, unsupported 12, missing texture 5 | ok 146, missing texture 2 | ok 36, no material 47, missing texture 7, unsupported 5 | ok 94, missing texture 1 |

No asset on these maps is drawn as a box (every static model has geometry), no placement is mirrored
or skewed (all 21,840 placements have orthonormal axes with a positive determinant; scales 0.1 - 4),
and no static model needs a LOD the export does not have (LOD 0 for "Models", the last LOD for "Low
detail").

## Screenshots

The same camera before (the export and renderer of the previous round) and after, taken headless with the `?cam=` link (`docs/screenshots/`). The cameras stand where players stood in the demo, looking at a tree, a bush, a problem model or a decal (mp_strike: two earlier camera positions).

| What | Before | After |
|---|---|---|
| mp_strike: a river birch in front of a palm - grey canopy blocks / the birch's leaves | ![](screenshots/mp_strike_1_foliage_tree_palm_bushy_2_before.jpg) | ![](screenshots/mp_strike_1_foliage_tree_palm_bushy_2_after.jpg) |
| mp_strike: birch, ground decals, dark bands on the wall (camera under a roof: the beige plane) | ![](screenshots/mp_strike_2_foliage_tree_river_birch_xl_a_before.jpg) | ![](screenshots/mp_strike_2_foliage_tree_river_birch_xl_a_after.jpg) |
| mp_backlot_x: river birch | ![](screenshots/mp_backlot_x_1_foliage_tree_river_birch_xl_a_before.jpg) | ![](screenshots/mp_backlot_x_1_foliage_tree_river_birch_xl_a_after.jpg) |
| mp_backlot_x: shrubs, ground decals, wall bands, the yellow car | ![](screenshots/mp_backlot_x_2_foliage_shrub_brownmid_before.jpg) | ![](screenshots/mp_backlot_x_2_foliage_shrub_brownmid_after.jpg) |
| mp_backlot_x: the dirt decal along the bottom of the walls | ![](screenshots/mp_backlot_x_3_wc_me_decal_adobe_bottom_01_before.jpg) | ![](screenshots/mp_backlot_x_3_wc_me_decal_adobe_bottom_01_after.jpg) |
| mp_crash: palms (bark) | ![](screenshots/mp_crash_1_foliage_tree_palm_bushy_3_static_before.jpg) | ![](screenshots/mp_crash_1_foliage_tree_palm_bushy_3_static_after.jpg) |
| mp_crash: birch behind the wall, palm trunks | ![](screenshots/mp_crash_2_foliage_tree_river_birch_med_a_before.jpg) | ![](screenshots/mp_crash_2_foliage_tree_river_birch_med_a_after.jpg) |
| mp_crash: dry grass | ![](screenshots/mp_crash_3_foliage_drygrass_squareclump_mp_before.jpg) | ![](screenshots/mp_crash_3_foliage_drygrass_squareclump_mp_after.jpg) |
| mp_crash: corrugated metal (no material), wall bands | ![](screenshots/mp_crash_4_me_corrugated_metal2x8_before.jpg) | ![](screenshots/mp_crash_4_me_corrugated_metal2x8_after.jpg) |
| mp_crash: dirt decals | ![](screenshots/mp_crash_5_wc_me_ground_dirt03_decal_before.jpg) | ![](screenshots/mp_crash_5_wc_me_ground_dirt03_decal_after.jpg) |
| mp_cluster: palm | ![](screenshots/mp_cluster_1_foliage_tree_palm_bushy_2_before.jpg) | ![](screenshots/mp_cluster_1_foliage_tree_palm_bushy_2_after.jpg) |
| mp_cluster: balcony (image reference) | ![](screenshots/mp_cluster_2_me_balcony_01_before.jpg) | ![](screenshots/mp_cluster_2_me_balcony_01_after.jpg) |
| mp_crossfire: palm | ![](screenshots/mp_crossfire_1_foliage_tree_palm_bushy_1_before.jpg) | ![](screenshots/mp_crossfire_1_foliage_tree_palm_bushy_1_after.jpg) |
| mp_crossfire: tall palm | ![](screenshots/mp_crossfire_2_foliage_tree_palm_tall_1_before.jpg) | ![](screenshots/mp_crossfire_2_foliage_tree_palm_tall_1_after.jpg) |
| mp_crossfire: dry grass clumps | ![](screenshots/mp_crossfire_3_foliage_drygrass_triangularclump_before.jpg) | ![](screenshots/mp_crossfire_3_foliage_drygrass_triangularclump_after.jpg) |
| mp_citystreets: palm | ![](screenshots/mp_citystreets_1_foliage_tree_palm_bushy_1_before.jpg) | ![](screenshots/mp_citystreets_1_foliage_tree_palm_bushy_1_after.jpg) |
| mp_citystreets: palm | ![](screenshots/mp_citystreets_2_foliage_tree_palm_med_1_before.jpg) | ![](screenshots/mp_citystreets_2_foliage_tree_palm_med_1_after.jpg) |
| mp_citystreets: dirt decals | ![](screenshots/mp_citystreets_3_wc_me_ground_dirt02_decal_before.jpg) | ![](screenshots/mp_citystreets_3_wc_me_ground_dirt02_decal_after.jpg) |
| mp_citystreets, the mosque at bombsite B (`20260920_inf_vs_cas1_citystreets`, 00:00, `&cam=3150,190,420,180,-12`): black panels in front of the facade - the floodlights' beams with an unmapped blend (section 16) | ![](screenshots/mp_citystreets_floodlight_beams_before.jpg) | ![](screenshots/mp_citystreets_floodlight_beams_after.jpg) |
| mp_strike, bombsite A (`20260903_inf_vs_deox_strike`, 00:00, `&cam=-648,1250,140,90,-5`): the "flag" in the archway - the site's brush model drawn as an XModel (section 14) | ![](screenshots/mp_strike_site_a_brushmodel_before.jpg) | ![](screenshots/mp_strike_site_a_brushmodel_after.jpg) |

## Performance

The same cameras, headless Chrome on the GPU (D3D11, NVIDIA T400), the whole frame: triangles and draw calls of the main pass, and the time of 20-60 forced frames with `gl.finish`. The fixes add 0.0-0.5 % triangles (the shadow casters are now drawn into the shadow maps only, the vertex colours and the decal cut cost no geometry) and 2-6 draw calls. The frame times are not comparable between runs: the same build gives about 9 or about 19 ms for the same view from one run to the next (repeated runs of the final build on mp_crash: 8.2-16.1 ms, mp_citystreets 23.9-25.5 ms; before: 8.0-16.8 ms on mp_crash) - there is no systematic change.

| Map | View | Triangles | Draw calls | ms per frame (noisy) |
|---|---|---|---|---|
| mp_strike | foliage_tree_palm_bushy_2 | 998805 → 1000071 (+0.1 %) | 793 → 795 | 18.7 → 8.1 |
| mp_strike | foliage_tree_river_birch_xl_a | 1112253 → 1113519 (+0.1 %) | 833 → 835 | 18.7 → 8.3 |
| mp_backlot_x | foliage_tree_river_birch_xl_a | 821246 → 822839 (+0.2 %) | 1134 → 1139 | 16.1 → 28.2 |
| mp_backlot_x | foliage_shrub_brownmid | 886114 → 887707 (+0.2 %) | 1192 → 1197 | 27.7 → 29.2 |
| mp_backlot_x | wc_me_decal_adobe_bottom_01 | 779602 → 781275 (+0.2 %) | 1131 → 1137 | 25.8 → 25.9 |
| mp_crash | foliage_tree_palm_bushy_3_static | 736830 → 739170 (+0.3 %) | 808 → 810 | 10.7 → 19.5 |
| mp_crash | foliage_tree_river_birch_med_a | 590176 → 592766 (+0.4 %) | 754 → 758 | 14.5 → 28.2 |
| mp_crash | foliage_drygrass_squareclump_mp | 730034 → 732374 (+0.3 %) | 796 → 798 | 8.0 → 19.3 |
| mp_crash | me_corrugated_metal2x8 | 863624 → 866054 (+0.3 %) | 854 → 857 | 16.8 → 32.4 |
| mp_crash | wc_me_ground_dirt03_decal | 739800 → 742140 (+0.3 %) | 811 → 813 | 14.1 → 19.6 |
| mp_cluster | foliage_tree_palm_bushy_2 | 958870 → 963540 (+0.5 %) | 967 → 969 | 20.1 → 8.7 |
| mp_cluster | me_balcony_01 | 1063382 → 1068052 (+0.4 %) | 1042 → 1044 | 22.0 → 8.8 |
| mp_crossfire | foliage_tree_palm_bushy_1 | 968103 → 968478 (+0.0 %) | 1478 → 1480 | 34.4 → 14.7 |
| mp_crossfire | foliage_tree_palm_tall_1 | 970365 → 970740 (+0.0 %) | 1480 → 1482 | 36.1 → 14.5 |
| mp_crossfire | foliage_drygrass_triangularclump | 1117861 → 1118236 (+0.0 %) | 1531 → 1533 | 42.9 → 16.0 |
| mp_citystreets | foliage_tree_palm_bushy_1 | 1230391 → 1232440 (+0.2 %) | 2206 → 2208 | 53.1 → 23.1 |
| mp_citystreets | foliage_tree_palm_med_1 | 1281699 → 1283748 (+0.2 %) | 2232 → 2234 | 54.4 → 23.2 |
| mp_citystreets | wc_me_ground_dirt02_decal | 1369857 → 1371906 (+0.1 %) | 2293 → 2295 | 51.2 → 23.7 |

## Root causes and fixes

The sections below tell how each problem was found and first fixed. The mechanisms many of them name -
`xmodel.py resolve_handles` (chains of models placed by voting, local shifts, windows, the order pass),
`image_refs.py`'s chains of materials, `props_export.share_materials` / `share_textures` /
`share_variant_materials`, `export_maps.share_image_refs`, the geometric twins, `fx_export.guess_references` -
were replaced on 30 November 2026 (item 4): the exporters look every material handle and image reference up in
the parser's sequential pass, which placed each of them exactly, so nothing is calibrated, guessed or taken from
another map any more (`docs/findings.md`, "The exporters on the pass"). The problems stay fixed; the numbers in
the sections are those of their time.

### 1. Image references: the second material of a tree had no texture

**What was wrong.** The linker stores every image once. A material that uses an image an earlier
material already loaded holds a *reference* - the virtual block offset of the pointer that loaded it
(`db_load.cpp Load_GfxImagePtr` → `DB_ConvertOffsetToAlias`): the image field of the earlier material's
texture table (`MaterialTextureDef.u.image`, + 8 in the 12-byte def) or the 4-byte slot of an insert
pointer (`DB_InsertPointer`). The extraction left such images unnamed, so the material had no colour
map and was drawn as a solid surface. A tree is the typical case: its leaves and its bark share one
texture atlas, the second material refers to the first one's image. `mc/mtl_river_birch_canopy` (the
birch's leaves) and `mc/mtl_palmtree_bark` had no texture - the canopy became grey blocks, the palm
trunks flat brown; the cars' paint and glass, chairs, tables, balconies and 15 world materials too
(85 assets on the 6 maps, 28-41 colour maps per map).

**Fix** (`tools/export/image_refs.py`, `cod4ff/images.py`, `xmodel.py`): the material reader records the
image fields and insert slots as reference targets (with the image) and keeps each unresolved pointer;
the targets are placed in the virtual block like the models' material handles - the materials inside
the models with the base their model chain was calibrated with (`resolve_handles`), the map's own
materials by voting with the references. A reference only counts for an image of the same semantic
(colour, normal, specular map) as the slot that refers to it: that check removed the one implausible
match of the first version (a car's inner glass on a flower pot's texture; now `ch_gas_pump_glass_col`)
and leaves 0-2 semantic mismatches (rejected). 55 of 64 references resolve on mp_strike, 59-86 per map; the null
colour maps of mp_strike's materials went from 33 to 9 (the rest: below). `export_maps.open_zone` does
this for every zone the export opens.

### 2. Shadow-caster materials were drawn as black cards

**What was wrong.** `mc/mtl_tree_shadow_caster` (on the birches and other trees) has a technique set
with only the shadow map passes (`TECHNIQUE_BUILD_SHADOWMAP_DEPTH` / `COLOR`, no lit or emissive
technique): the game draws it only into the sun's shadow map. The export took the unlit pass's state
bits instead, and the viewer drew its alpha-tested black texture as visible cards.

**Fix**: the export classifies each material by the techniques its set has (`technique_class`: lit,
emissive, shadowcaster, unlit) and marks shadow casters `shadowOnly`; the viewer hides them in the
colour pass (props, world, characters) while the shadow pass, which swaps every material for a depth
material, still lets them cast - the tree's canopy shadow, as in the game.

### 3. Model vertex colours were not exported

**What was wrong.** The game's model shaders (`lp_*`) multiply the colour map by the vertex colour
(`mul_pp r1, r1, v0`). Foliage uses it for tint and baked shading - shrubs darkened down to 81/255
towards their base, the palm's fronds to 128 - and 71 of mp_strike's 260 models have non-white vertex
colours (154 assets on the 6 maps). The export dropped them: foliage looked flat and too bright.

**Fix**: `props.bin` has a `color` section (RGBA per vertex) and the character / script / effect models
a `color` section; the props and character materials use them (`vertexColors`; the alpha too).

### 4. World decals whose alpha is the vertex colour's

**What was wrong.** The alpha-tested world shaders (`lm_*_t0*`; the opaque `lm_*_r0*` write alpha 1)
compute `colour map alpha × vertex alpha − 0.5` and write the colour with alpha 1 where that is ≥ 0, else
nothing. Ground decals (dirt, gravel, dry grass, trash, the dirt along the bottom of walls) are painted
with the vertex alpha: their colour maps are DXT1 without alpha. The viewer ignored the vertex alpha
and drew them as whole patches (40 world materials on the 6 maps; a known issue in validation.md).

**Fix**: world groups with an alpha test are exported with `vertexAlpha`, the world shader
(`lighting.js gameWorld`, and `mapLoader.js` for surfaces without the game's shading) discards where
colour alpha × vertex alpha < 0.5 and draws the rest opaque, like the game.

### 5. The texture cache: normal maps without their swizzle, colour maps at a quarter of their size

**What was wrong.** `TextureCache.get` unpacked the IWI with `fmt, w, h, depth, kind, surfaces = ...`,
overwriting its own `kind` parameter (colour / normal / specular) with the image's kind ("2d"). The
normal maps were therefore written as read - x in the alpha channel, where the shader reads red - and
every texture written that way got the normal maps' size limit (256 px): 817 normal maps, 889
specular maps and 182 colour maps.

**Fix**: the variable is renamed; cache entries written with the wrong kind are written again. The
normal maps now hold x in red and y in green as the shaders expect (the game's shaders read `.wy`).

### 6. Transparent texels lost their colour (black decals, dark fringes, lightmaps)

**What was wrong.** Two steps of the texture export replaced the colour of texels whose alpha is 0:
Pillow resamples RGBA premultiplied (their colour comes back black), and lossy WebP changes it to
compress better unless `exact` is set. The multiply decals (`zero/srccolor`: the game multiplies by the
colour only - `me_decal_adobe_top_01`, the stains) then darkened walls in black bands where the source
is white, and alpha-tested leaves got dark fringes from filtering. The secondary lightmaps had the
same WebP problem: 40 % of mp_strike's texels have alpha (the light direction) 0, and their light
colour was altered.

**Fix**: colour and alpha are resized apart, textures with alpha and the secondary lightmaps are
written with `exact` (1,936 textures written again).

### 7. Surfaces without a material

**What was wrong.** A model's material handle is a reference when another model loaded the material
first; where the target lies in a stretch of the zone whose layout is not calibrated, it stays
unresolved and the surface had no material (grey). On the 6 maps: 91 assets - canopies, corrugated
metal, the cars' parts (destroyed, doors, lights).

**Fix**: the same XModel is in several map zones, often resolved in another one. After the export,
`props_export.share_materials` gives a surface without material the material of the same model (same
LOD, same surfaces) from another map's zone (first 464 surfaces on 22 maps; after the local shifts of
section 9 resolve most handles in their own zone, 237 on 20 maps; `materialFrom` names the map); the
character / script models, shared by all maps, keep the materials another map's zone resolved when a
later one cannot. Left: 3 assets.

### 8. Multiply decals made the canvas transparent (black bands on walls)

**What was wrong.** The black bands along walls (on every map: `me_decal_adobe_top_01`, the stains)
were not in the textures. three.js always creates its WebGL canvas with an alpha channel (r170:
`contextAttributes.alpha: true`, whatever the renderer's `alpha` option) and the page composites the
canvas with it. A multiply blend (`zero/srccolor`) multiplies the framebuffer's alpha too - to 99 / 255
under the decal's alpha - so the dark page behind the canvas showed through. The colour itself was
right (the decal darkens a wall from 130 to 129). Screenshots and the video export flattened it to
black the same way.

**Fix**: the multiply blends (world, props, the effects' multiply sprites) leave the framebuffer's
alpha as it is (`blendSrcAlpha` zero, `blendDstAlpha` one). The other blends (alpha, premultiplied,
additive) already keep it at 1.

### Checked and found right

- **Alpha testing and DXT1 1-bit alpha**: Pillow decodes DXT1's punch-through alpha; the alpha-tested
  foliage textures are DXT3 / DXT5 (palms, birches) or DXT1 with alpha (shrubs, grass). Alpha-tested
  materials whose texture has no alpha are opaque in the game too (the `lp_*_t0*` shaders test colour
  alpha × vertex alpha, both 255 there).
- **Double-sided surfaces**: taken from the cull bits of the lit pass's state bits (`CULL_NONE`) - the
  leaf, frond, shrub and grass materials are double-sided, the bark is not, as in the game.
- **Transparency / depth**: the foliage is alpha-tested with depth write, not blended; no sorting issue.
- **Several surfaces per model**: all surfaces of LOD 0 and of the last LOD are exported and placed
  (the palm has fronds, frond stems and bark; the birch bark, canopy and its shadow caster).
- **UVs**: the packed texture coordinates match the game's `Vec2UnpackTexCoords`; the palm's frond
  stems that sample a 14-texel column of the atlas (u 0.507 - 0.521) are the stems' strip, not an error.
- **Placement**: no mirrored or non-uniform placement on any of the 6 maps; static models are always
  static models (the destructible cars are script entities, drawn by `scriptModels.js`).
- **Skinned static models** (5 on the 6 maps, e.g. the palms' fronds): the game draws static models in
  their bind pose too.

### 9. The second round: local shifts, image names by reference, wavelet images

The first fixes left the yellow sedan's parts, some lamps and the perk icons. Three more causes:

- **Local shifts inside a model chain** (`xmodel.py resolve_handles`): a model whose targets no
  reference hits at its chain's base is often off by a few bytes - an alignment the layout rule guesses
  wrong before the handle array, made up by the next 16-byte alignment (the yellow sedan's front door:
  +4, so every reference to `mc/mtl_80s_econ_yel` was missed). Such a model takes the one shift within
  ±16 bytes that explains its references, for its own targets: +74 to +250 resolved handles per map
  (mp_backlot_x 1,003 → 1,253), no earlier resolution changes.
- **Image names by reference** (`image_refs.py`): an image loaded inline can have a *name* that is a
  reference to a string stored before - the name of the model using it (`me_sign_shakar`,
  `facade_building_02`, `ch_sign_taxi`). The model layout now places the models' and materials'
  strings as targets too; the sign on all 6 maps is textured.
- **Wavelet-compressed IWIs** (formats 6 - 10; `cod4ff/wavelet.py`): ported from the game's decoder,
  with the three Huffman decode tables read from the user's own `iw3mp.exe` (found by their first
  entries, checked by SHA-1) - the perk icons (`perc_*` script models) and effect sprites such as
  `spotlight_beam` decode.

### 10. A grey cloud with debris around a telegraph pole (mp_strike, mp_crash, mp_showdown, mp_convoy)

**What it looked like.** Next to the deox spawn on mp_strike a telegraph pole (`me_telegraphpole`) stood in
a large grey-white haze, with dark specks scattered on the ground around it - it looked like a tree whose
leaves had fallen off. It was neither a tree nor model geometry (every prop's vertices lie within its
bounds, the trees' canopies at their tops) but the map's ambient effect `dust/dust_wind_fast`, placed 65
units from the pole.

**What was wrong.** That effect has a *runner* element: every 500 ms it fires an effect, and lets it go
(`FX_SpawnRunner`). Which effect is a string reference whose target lies in a stretch of the zone the
layout does not calibrate; the export guessed it by name and picked `dust/dust_wind_slow_yel_loop`, an
effect that loops forever (mist, white smoke and `gfx_fallout_trash` specks). So every 500 ms another
endless dust effect was added: about 30 by 00:00 (the effects start 15 s before), 2,400 after twenty
minutes - the haze, and the trash specks lying on the ground.

**Fix** (`tools/export/fx_export.py guess_references`): a looping runner never gets an effect that loops
forever (a one-shot runner may: `fire/firelp_small_pm_spawner`); when no name shares two words, the effect
is the definition of the map's zone that nothing places or refers to (the zone holds it for this runner)
sharing a word of the effect's own name. `dust/dust_wind_fast` now fires `dust/dust_ground_gust` - a
one-shot streak of wind-blown dust, the only dust definition of these zones nothing else uses. The audit
lists every runner with a guessed or unresolved effect (none fires an endless effect any more).

| Before (00:00) | After (00:00) | After (10:00) |
|---|---|---|
| ![](screenshots/mp_strike_pole_dust_before.jpg) | ![](screenshots/mp_strike_pole_dust_after.jpg) | ![](screenshots/mp_strike_pole_dust_after_10min.jpg) |

Same camera (`&cam=-1650,-2500,750,30,-32`, demo 20260903_inf_vs_deox_strike, 00:00): 1,144,499 →
1,128,289 triangles (16,210 fewer: the haze's sprites at 00:00 - before the fix their number grew all
match long), 835 draw calls both; the frame time is too noisy headless to compare (31 → 15 ms in this run).

**Models with several bones.** Checked as part of this: the game draws static models straight from
`verts0` with only the placement (`r_draw_staticmodel.cpp R_SetStaticModelVertexBuffer`) - the vertices
of rigid vertex lists and skinned surfaces are in model space, no bone transform applies. The 31 static
models with more than one bone on the six maps (palms with 4 bones, razor wire, doors, chairs, light
boxes, the cars and the BMP with up to 60 bones) and all models with several rigid vertex lists have
every LOD 0 vertex within their bounds; the trees' canopies sit at their tops (palm fronds 301 - 591
units, birch canopy 141 - 663).

### 11. Textures from other maps

A material is the same asset in every zone: where one zone leaves its colour map unresolved, or only
guessed by name, another often resolved it (`props_export.share_textures`, after the export and with
`--share-materials`). It fills 19 materials over the 23 maps (`textureFrom` names the source; e.g. the river
birch's canopy on mp_creek) and confirms 24 name guesses - every guess that another zone
can check is the same image (the name rule is right where it applies). Since the exporters use the
parser's sequential pass of cod4-ff 0.2.0 (24 November 2026), the zones name 28 more colour maps
themselves: `textureFrom` is left on 15 materials over the 26 maps (before: 19), and no prop material's
colour map is a name guess any more (before: 4). The textures are the same files. Since 30 November 2026
(item 4) every zone names all its image references itself: no `textureFrom` and no `textureGuess` is left in
the data, `share_textures` and `--share-materials` are gone.

### 12. Chains between their neighbours

A chain of models with one inline material that one other model refers to can't be placed by votes. But
the block is filled in stream order: the chain lies between its placed neighbours - or after the zone's
data start -, at most the stream bytes in between away (plus alignment padding). Inside that window (at
most 32 KB) a single reference that fits, and is the only one, places it (`xmodel.py resolve_handles`,
step 2): 2-5 chains per map, +5 to +48 resolved handles, none of the earlier resolutions changes. It
resolves `cargocontainer_20ft_green` (mp_cluster: its roof `mc/me_cargocontainergreen_roof` - the
material `me_mosque_tower02` has on every map that resolves it independently) and `com_barrel_piece2`
(mp_citystreets: `mc/mtl_barrel_d`, like its sibling piece).

### 13. Geometric twins

A surface whose material handle no chain explains (and no other zone resolves for the same model) can
still have a twin: a surface of another model with the same triangles - the same positions and UVs.
`props_export.share_materials` hashes each such surface (order-independent: triangles sorted, corners
rotated, positions to 1/100 unit, UVs to 1/4096) and gives it the material of its twin, when every
twin over the 23 maps agrees and the surface has at least 24 triangles (a quad or a box matches too
easily). The surface records its twin (`materialTwin`: `<map>/<model>`). It fills 7 surfaces:

| Map | Model (surface) | Triangles | Twin | Material |
|---|---|---|---|---|
| mp_citystreets | `me_roof_sign_03` (LOD 0, 0) | 816 | mp_citystreets/`me_roof_sign_01` | `mc/me_i_beam` |
| mp_bloc | `mil_razorwire_long` (LOD 3, 0) | 296 | mp_cluster/`mil_razorwire_long_static` | `mc/mtl_razor_wire` |
| mp_showdown | `vehicle_80s_sedan1_silv` (LOD 0, 7-11) | 110-136 | mp_cluster/`vehicle_80s_sedan1_red` | `mc/mtl_80s_econ_green_rubber` |

`me_roof_sign_03` is the bare I-beam frame of `me_roof_sign_01` (all 2,448 triangle corners the same);
the sedans' colour variants share the tyres' rubber material. 34 surfaces on the other maps stay
without a material (no twin, or below 24 triangles); none is on the six demo maps.

### 14. A beige surface floating in the archway at bombsite A (mp_strike): brush models drawn as XModels

**What it was.** A raycast from the reported camera (`20260903_inf_vs_deox_strike.dm_1`, 00:00, free
camera at (-648, 1250, 140)) hits the script model `prop_flag_neutral` at (-612, 1672, 99): demo entity
108, an `ET_SCRIPTMOVER` the server sends for the whole recording at (-647, 1672, 28), on the x / y of
bombsite A. The model itself is exported correctly (`common_mp.ff`: 1 LOD, 1 surface, 305 vertices,
520 triangles, 1 bone; the colour map `flag_neutral` - an atlas with the cloth at the top and the
pole's parts at the bottom - alpha-tested at 128): what floated was its torn cloth, 54-95 units above
the origin; the pole is thin and dark against the gate. Not a texture, alpha, bone or LOD problem.

**Root cause: the entity is not a flag.** Its `solid` field is 0xFFFFFF (`SOLID_BMODEL`): for such an
entity the model index is the map's inline **brush model** (`*N`), not a config-string model -
`CG_ScriptMover` (KisakCOD cg_ents.cpp) draws `R_GetBrushModel(index)` then, an XModel (DObj) only
otherwise. The map's entity string has a `script_brushmodel` of bombzone A at exactly (-647, 1672, 28),
and every mp_strike demo (5 checked, different mods) has entity 108 there and entity 114 at bombsite B
(1514, 440, 44) - read as `mil_tntbomb_mp`. `collect.js` looked every script entity's index up in the
model config strings, so the two bombzones' brush models became a neutral flag and a TNT bomb (whatever
XModels those indices name), drawn and - through the script models' collision - stopping traced
bullets. The maps' brush models have no render surfaces (`GfxBrushModel.surfaceCount` 0, section
"Brush models" of docs/findings.md): in the game nothing is drawn there.

**Fix** (`js/c4/analysis/collect.js`): an entity with `solid` 0xFFFFFF is named `*index`, like the
map's entities; the 3D view draws no `*` model (`scriptModels.js` already skipped them), and the bomb
detection skips brush models too. **Sweep of the six demo maps** (one demo each): the server sends 2
brush models on mp_strike, mp_backlot_x, mp_crash, mp_cluster and mp_crossfire (the bombzones) and 14
on mp_citystreets (bombzones and destructible parts) - every one was drawn as an unrelated XModel
before. Script models drawn without a floor below them (a vertical trace from the origin): besides
these, only Promod's server-spawned corkboards / corrugated metal (wall and roof panels placed by a
corner, or 8-10 units into the floor), car mirrors on their cars and one map-placed car on mp_crash
(58, 2112, 309: the map's own origin, which the server confirms) - all where the game puts them.
Before / after: the screenshots above (the same `&cam=` link). No re-export: the export was right; the
demo parser named the entity wrong.

### 15. Materials the game never draws (no lit or emissive technique)

The sweep for non-render materials (clip, caulk, nodraw, shadow, portal) found one more kind: world
surfaces whose material has a technique set without a lit and without the emissive technique - only
`TECHNIQUE_UNLIT`, which the game uses for `r_fullbright` alone (`R_InitDrawMethod`, KisakCOD
r_draw_method.cpp); the standard scene draws the lit techniques and the emissive one. The export drew
them opaque: `wc/caulk_shadow` (mp_bloc, mp_broadcast, mp_cargoship, mp_cluster: 34 triangles on
mp_cluster) and `wc/aa_default` (mp_showdown). Now `material_style` marks a known technique set without
a lit, emissive or shadow-map technique `noDraw`: the world, the props and the script models hide it and
the shadow pass skips it (`shadows.js`); the audit gives such a material the status `non-render` while
the viewer still draws it (all 23 maps checked; the five maps re-exported). Materials of class `none`
only because the zone's extraction does not have them (e.g. `mc/mtl_flag_neutral`, from `common_mp.ff`)
are not affected. The other hits of the sweep are right as they are: the HDR portals (no colour map,
skipped by the loader), opaque materials whose colour map has transparent texels the triangles do not
use (palm bark, trash, cattails: no triangle centroid on a texel with alpha < 128) and the door handle
`mc/mtl_com_door_01_handleright`, whose DXT5 alpha is not transparency (every triangle on alpha < 128,
opaque in the game's state bits).

### 16. Black panels in front of the mosque (mp_citystreets): blend modes the renderers did not map

**What they were.** From the reported camera (`20260920_inf_vs_cas1_citystreets.dm_1`, 00:00, the
mosque at bombsite B) a scan of 150 views from player positions, raycasting every near-black pixel,
pointed at the effects; hiding the batch of one effect material, `gfx_spotlight_beam`, removed every
panel. They are the beams of the map's six floodlights (createfx `misc/floodlight_white` at x 2304,
y -318 / -179 / 564 / 703, `misc/floodlight_yellow` at x 2212, y 60 / 303): large sprites with the
colour map `spotlight_beam` - RGB without alpha, a light cone on black - and the blend
`invdestcolor/one` from the material's state bits (src x (1 - dst) + dst: black adds nothing, the cone
brightens). Not a missing texture, not lighting or vertex colours (the fog wisps the scan also hit are
light grey at 1-22 % alpha: a raycast stops at a transparent quad), not a tool surface.

**Root cause.** The effect shader (`fx.js`) knew `one/one` and the multiplies only; every other blend
was drawn with normal alpha blending, so the beam's black texels (alpha 1) covered the scene. The same
blend draws the fire-ball atlases (`gfx_fire_ball_atlas_sa`, `_z60`: explosions) - black boxes too -, and
`srcalpha/one` (dust motes) was drawn as normal alpha instead of adding. The other renderers
approximated: the world and the props drew every `.../one` as `srcalpha/one` (invdestcolor/one too
bright), the 2x multiply decals `destcolor/srccolor` (2 x src x dst) as a plain multiply (half as
bright as in the game), and the script models drew any blend as normal alpha.

**Fix** (`js/view3d/blend.js`, used by `mapLoader.js`, `props.js`, `characters.js`, `fx.js`): the
game's factors exactly (zero, one, srccolor, invsrccolor, srcalpha, invsrcalpha, destalpha,
invdestalpha, destcolor, invdestcolor - the export's names), the framebuffer's alpha kept; normal
alpha and the premultiplied `one/invsrcalpha` as before; the additive ones without an alpha factor
(`one/one`, `invdestcolor/one`) fade by alpha in the shader. The blend pairs of the six demo maps
(world / props / script models / effects): none, `srcalpha/invsrcalpha`, `one/invsrcalpha`,
`zero/srccolor`, `destcolor/srccolor`, `one/one`, `invdestcolor/one`, `srcalpha/one` - all mapped now.
No re-export: the export had the blend; the renderers did not use it.

**Sweep** (the six demo maps, all categories): no unknown blend pair; no material without a colour map
draws black - the world, props and script models fall back to the material's average colour or a
neutral grey (the audit lists them: `mc/mtl_flag_opfor`, the bomb case's plexi parts, `,mc/lambert1`,
`mc/mtl_mig29_desert` ...), effects without one to a soft round sprite; the only near-black colour maps
under alpha blending are meant to be dark (`wc/me_decal_burned`, `wc/gfx_impact_metal02`). A colour map
that fails to load at run time is now drawn neutral grey with a console warning (`mapLoader.js
loadTexture`; three draws a texture without an image black). With the fix the effects add no black
pixel: 150 views of mp_citystreets have 581 near-black pixels with the effects and 598 without them
(of 2.4 million; dark corners and lamp posts). Shared root cause with sections 14 and 15? No: those
were a misnamed demo entity and materials without a colour pass; this is a drawn material whose blend
was ignored.

**Debug view.** The audit mode (`?audit=1`) colours the effects' sprites too (half transparent, by the
status of their material: `fxMaterials` in `audit.json` - colour map, blend), next to the world, props
and script models; a click names the effect material with its blend.

### 17. Three new custom maps: mp_coastal, mp_manorhouse, mp_marketcenter

Exported from `<game>/usermaps/<map>/` (their own `.ff` and `.iwd`, stock assets as the fallback) with
`export_maps.py --usermaps`; audited with `asset_audit.py --map ...`:

| Map | World | Props (models) | Prop triangles (LOD 0) | Script models | Statuses (props / world / script) |
|---|---|---|---|---|---|
| mp_coastal | 267k triangles, 117 materials | 3,155 (222) | 3.06 M | 109 | ok 220, no-material 2 / ok 116, missing-texture 1 / ok 109 |
| mp_manorhouse | 381k triangles, 230 materials | 5,806 (470) | 2.21 M | 145 | ok 468, missing-texture 2 / ok 229, missing-texture 1 / ok 145 |
| mp_marketcenter | 78k triangles, 168 materials | 1,248 (214) | 0.51 M | 91 | ok 214 / ok 168 / ok 91 |

No asset is a box, every model has geometry, every texture the maps name was found (their `.iwd` first,
then `main/*.iwd`). What is left: `wc/water_chechnya_puddle` (mp_coastal: an image reference no chain
explains - a blended decal without a colour map, not drawn), `wc/hdrportal_lighten` (mp_manorhouse: draws
nothing, as on the stock maps), two lamp props of mp_manorhouse (`bi_command_center_panel_1_a`,
`lights_tinhatlamp_on`: their lit material's image reference unresolved - drawn in the material's colour)
and the brick pieces `fx_me_brick_01_piece01 / 02` (mp_coastal, as on mp_overgrown).

**The cars' colours.** The destructible cars of these maps come in colours the stock maps do not have
(`vehicle_80s_wagon1_green / _red / _silv`, `vehicle_80s_hatch1_silv`, `vehicle_80s_sedan1_tan`, with all
their parts): their material handles stayed unresolved - 90 script models without a material at first.
Every colour of a part has the same surfaces, and the materials differ only by the colour in the name
(`mc/mtl_80s_econ_brn` / `_green` / `_red`; `mtl_engine`, the glass and the `…_green_metal / _rubber`
parts are shared). `props_export.share_variant_materials` gives a surface without a material the
material of the same surface of another colour of the same part, the colour swapped - only when a
material of that name is exported somewhere with its texture; the surface records the sibling
(`materialVariant`). 153 surfaces of 77 models, none left.

**Found on the way.** `mc/mtl_flammable_liquid`, the label of `com_barrel_benzin` (mp_citystreets: the last
open asset of the demo maps, section "Not supported / left"), is resolved in mp_manorhouse's zone - its
colour map is the barrel's own `55_gallon_drum_red`; `share_textures` carries it over to the barrel of
every map (`textureFrom: mp_manorhouse`).

### 18. The export audit of 2026-11-11: water, a shrub group, the ghillie suits, a rule that matched too much

An integrity check of every exported file (sizes against the headers, every reference, index ranges, placements,
windings, images, audio) found the data consistent on all 26 maps; four things were wrong or missing, each fixed in
the exporter and re-exported (29 map files and 4 character files changed, every other file byte-identical).

| What | Where | Cause | Fix |
|---|---|---|---|
| Water not drawn: the bog's flooded middle (1,524 triangles), the sea around mp_coastal (96 triangles, to the horizon) | mp_bog `wc/night_water_mud`, mp_coastal `wc/water_chechnya_puddle` | the water materials' placeholder colour image (`case64blue`) is an image reference no chain resolved; without the name the group was "blended, no texture" - which the viewer skips | `export_maps.is_water`: a material with a `waterMap` sampler whose colour slot is unresolved is water (drawn like the other maps' water) |
| One placement drawn as nothing | mp_creek, a shrub group at -1264, 3488, 300 | the XModel's name is a reference to a string stored before (its material's image is named the same): the chain reader left the asset slot unnamed, the model reader dropped the model | `xmodel.collect_models` keeps such a model, `resolve_handles` names it from the strings it places (`jeepride_shrubgroup_02`), `export_maps.name_slots` names the slot between its named neighbours |
| Surfaces without a material: every coarser LOD of the ghillie suits (16 surfaces of 4 player models), `foliage_red_pine_log_lg` (mp_farm), `ch_hayroll_02` LOD 1 (mp_overgrown); 5 prop surfaces in all | `_characters`, mp_farm, mp_overgrown | a coarser LOD refers to the slot of the model's own handle array that loaded the material; the layout puts that slot 20 - 336 bytes off (more than `LOCAL_SHIFT`) | `resolve_handles` step 6: a model's own reference from a later surface, inside the model's span, within 512 bytes of its ONE inline slot, with no other model's inline slot within 2,048 bytes. Measured on every zone before it was switched on: it takes only cases whose names agree (shaved head, sadiq, suren, the pine logs, the hay roll, the ghillie mesh); mp_strike's pictures, whose references lie 300 bytes from a barrel's slot, are not the barrel's own and stay open |
| A wrecked tanker textured with a light bulb's image | mp_countdown `vehicle_tanker_truck_d` (3 materials) | image references placed on another model's images | already fixed in the exporter (`image_refs.py` step 3, a model's references into its own materials) but the maps had not been exported again |

**The rule that matched too much.** `image_refs.py` step 3 took any base that put two of a model's image references
on its own images. One material's references alone prove nothing: the colour, normal and specular image of a
material's texture table lie at a fixed spacing, so the three references of one material fit the three images of any
other material at some base. A re-export would have drawn four office wall materials of mp_broadcast with a black
floor trim (the references of `tvs_table_1`'s second material point at images stored 34,660 bytes earlier), a sign of
mp_carentan with another sign's image, and a trim and a flower pot of mp_manorhouse with a canopy's and a plant's.
Now the base must put the model where its chain does (the real placements are within 56 bytes; tolerance 256) unless
two or more of the model's materials agree on it (the bomb, whose chain's own place was the wrong guess). The four
false placements are rejected, every other one is unchanged (`ownRejected` in the zone's statistics).

Checked the same day, and right: the static models' placement (`GfxPackedPlacement`: origin, axis rows, scale -
KisakCOD r_gfx.h) and the viewer's matrix; `AnglesToAxis` in the three places that build one; the triangle winding
against the vertex normals (world 100 %, props 99 %: the rest are double-sided foliage cards and one custom model
with bent normals); the attachment tags of all bodies, heads, weapon and view models; every spawn point and bomb site
of all 26 maps inside the minimap rectangle and over a floor of the 3D world (`tools/validate/mapcheck.html`); all
4,215 images and 1,260 audio files decode.

### Not supported / left

On the 6 maps 7 of 2,354 asset entries are not ok, all of them the HDR portals:

- **`com_barrel_benzin`** (mp_citystreets): resolved since the custom maps were added (section 17).
- **`wc/hdrportal_lighten` / `_darken`**: the game's HDR portal surfaces have no colour map; not drawn.
- **Technique set names**: the material's technique set is a reference to an asset whose name the zone
  does not store with it; the audit classifies each material by the techniques its set has instead.
- **Skinned foliage**: the palms' fronds are skinned surfaces (bones); the viewer draws the static
  models in their bind pose, as the game does for static models.

## Generated report (after the fixes)

Generated by `tools/audit/asset_audit.py` from the game's fast files and the exported `maps3d/` files; the 3D view's audit mode (`?audit=1`) colours the assets by the same statuses. Statuses: `fallback` (a box), `no-material`, `missing-texture`, `shadow-only` (a shadow-caster material in the colour pass), `non-render` (a material the game never draws - no lit or emissive technique - drawn), `unsupported` (data the viewer does not use: vertex colours, vertex alpha, mirrored placements), `ok`.

| Map | Props (models) | Prop triangles (LOD 0) | World triangles | World materials | Script models | Colour maps as image references (unresolved) | Image references resolved | Normal maps unswizzled | Statuses (props / world / script) |
|---|---|---|---|---|---|---|---|---|---|
| mp_strike | 3848 (151) | 922580 | 204523 | 154 | 51 | 28 (2) | 59 of 64 | 0 | ok 151 / missing-texture 1, ok 153 / ok 51 |
| mp_backlot_x | 3600 (153) | 633758 | 217437 | 137 | 69 | 31 (2) | 63 of 72 | 0 | ok 153 / missing-texture 2, ok 135 / ok 69 |
| mp_crash | 4038 (165) | 754548 | 115799 | 133 | 72 | 36 (5) | 67 of 78 | 0 | ok 165 / missing-texture 1, ok 132 / ok 72 |
| mp_cluster | 2209 (190) | 918462 | 178016 | 207 | 49 | 32 (1) | 89 of 92 | 0 | ok 190 / ok 207 / ok 49 |
| mp_crossfire | 4194 (191) | 875990 | 167209 | 142 | 79 | 32 (1) | 69 of 74 | 0 | ok 191 / missing-texture 1, ok 141 / ok 79 |
| mp_citystreets | 3951 (168) | 1049690 | 224320 | 148 | 95 | 41 (4) | 90 of 101 | 0 | ok 168 / missing-texture 2, ok 146 / ok 95 |

## Findings by root cause

### Colour maps that are image references (100 assets)

- Static models: `com_barrel_biohazard_rust` (mp_crash); `com_barrel_corrosive_rust` (mp_backlot_x, mp_citystreets); `com_blackhawk_spotlight_on_mg_setup` (mp_citystreets); `com_cafe_chair2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_cafe_light_part1_on` (mp_backlot_x, mp_cluster, mp_crossfire, mp_strike); `com_cafe_table1` (mp_crossfire); `com_cafe_table2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_floodlight_on` (mp_cluster, mp_crash, mp_crossfire); `com_folding_table` (mp_cluster, mp_crossfire, mp_strike); `com_lightbox_on` (mp_citystreets, mp_crossfire, mp_strike); `com_pot_metal` (mp_citystreets, mp_crossfire); `com_restaurantceilinglamp_on` (mp_cluster); `com_utility_light_off` (mp_cluster); `com_utility_light_on` (mp_cluster); `com_vending_can_new1_lit` (mp_citystreets); `com_vending_can_old2_lit` (mp_citystreets); `com_wagon_donkey_nohandle` (mp_citystreets); `foliage_ivy_tree` (mp_cluster); `foliage_riverreeds_group` (mp_crossfire); `foliage_tree_palm_bushy_1` (mp_citystreets, mp_cluster, mp_crossfire); `foliage_tree_palm_bushy_2` (mp_cluster, mp_strike); `foliage_tree_palm_bushy_3` (mp_cluster); `foliage_tree_palm_bushy_3_static` (mp_backlot_x, mp_cluster, mp_crash); `foliage_tree_palm_med_1` (mp_citystreets); `foliage_tree_palm_tall_1` (mp_crossfire); `foliage_tree_river_birch_lg_b` (mp_crash); `foliage_tree_river_birch_med_a` (mp_crash); `foliage_tree_river_birch_xl_a` (mp_backlot_x, mp_cluster, mp_crash, mp_strike); `me_balcony_01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_lightfluohang_on` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green` (mp_cluster); `vehicle_80s_sedan1_green_door_lf` (mp_cluster); `vehicle_80s_sedan1_red` (mp_cluster); `vehicle_bus_destructable` (mp_crossfire); `vehicle_delivery_truck` (mp_citystreets); `vehicle_humvee_camo_static` (mp_cluster); `vehicle_pickup_technical_destroyed` (mp_cluster, mp_crash); `vehicle_pickup_technical_destroyed_static` (mp_cluster)
- Script models: `com_barrel_benzin` (mp_citystreets); `com_laptop_2_open` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_brn_destroyed` (mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_brn_destructible_mp` (mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_destroyed` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_destructible_mp` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_door_lb` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_door_lf` (mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_door_rb` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_door_rf` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_hood` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_light_lb` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_light_lf` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_light_rb` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_light_rf` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_mirror_l` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_mirror_r` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_trunk` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_red_destroyed` (mp_citystreets, mp_cluster, mp_crash); `vehicle_80s_sedan1_red_destructible_mp` (mp_citystreets, mp_cluster, mp_crash); `vehicle_80s_sedan1_silv_destroyed` (mp_backlot_x, mp_citystreets, mp_crossfire); `vehicle_80s_sedan1_silv_destructible_mp` (mp_backlot_x, mp_citystreets, mp_crossfire); `vehicle_80s_sedan1_yel_destroyed` (mp_backlot_x, mp_citystreets); `vehicle_80s_sedan1_yel_destructible_mp` (mp_backlot_x, mp_citystreets); `vehicle_80s_wagon1_brn_bumper_f` (mp_backlot_x, mp_citystreets); `vehicle_80s_wagon1_brn_destroyed` (mp_backlot_x, mp_citystreets); `vehicle_80s_wagon1_brn_destructible_mp` (mp_backlot_x, mp_citystreets)
- World materials: `wc/ch_concrete_strips01` (mp_strike); `wc/ch_grass_01_decal` (mp_backlot_x); `wc/ch_grass_02_decal` (mp_strike); `wc/ch_ground_mud03_decal` (mp_citystreets); `wc/ch_rubble01` (mp_backlot_x, mp_crash, mp_crossfire); `wc/ch_rubble01_decal` (mp_backlot_x, mp_cluster, mp_crash, mp_crossfire); `wc/ch_rubble_conc01_decal` (mp_crossfire); `wc/ch_wallpaintchipped_5dark` (mp_cluster); `wc/hdrportal_lighten` (mp_backlot_x, mp_citystreets); `wc/me_asphalt_01` (mp_citystreets, mp_cluster, mp_crash); `wc/me_cargocontainerwhite_ext_wall` (mp_cluster); `wc/me_cinderblock_wall2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `wc/me_concrete_dest1` (mp_crash, mp_crossfire); `wc/me_corrugated_metal01` (mp_backlot_x, mp_citystreets, mp_crash); `wc/me_graphitti_3` (mp_crash); `wc/me_graphitti_4` (mp_backlot_x, mp_crossfire); `wc/me_ground_dirt02_decal` (mp_citystreets, mp_crossfire); `wc/me_ground_dirt03_decal` (mp_backlot_x, mp_cluster, mp_crash, mp_strike); `wc/me_ground_drygrass_dec` (mp_backlot_x, mp_crash); `wc/me_i_beam` (mp_crash); `wc/me_metal_grey_01` (mp_citystreets); `wc/me_metal_rust_02` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_strike); `wc/me_metal_rust_03` (mp_backlot_x, mp_citystreets); `wc/me_pinewood` (mp_citystreets, mp_crash); `wc/me_plaster_01` (mp_citystreets, mp_cluster, mp_strike); `wc/me_plaster_01_blend` (mp_crossfire); `wc/me_plaster_02_blend` (mp_backlot_x, mp_crash); `wc/me_poster_missile_multiply` (mp_crossfire); `wc/me_sidewalk_01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `wc/me_sign_hairsalon` (mp_citystreets, mp_crash); `wc/me_sign_martyrsquare` (mp_strike); `wc/me_sign_roseshop` (mp_citystreets, mp_crash); `wc/me_sign_zayed_street` (mp_strike); `wc/me_stone_road01_blend` (mp_citystreets); `wc/me_windowfence` (mp_citystreets, mp_cluster, mp_crash, mp_strike)

### Shadow-caster materials drawn in the colour pass (0 assets)

None.

### Model vertex colours not exported (0 assets)

None.

### World decals whose alpha is the vertex colour's (0 assets)

None.

### Surfaces without a material (unresolved material handles) (0 assets)

None.

### No colour map exported (2 assets)

- World materials: `wc/hdrportal_darken` (mp_backlot_x, mp_citystreets); `wc/hdrportal_lighten` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire, mp_strike)

### Colour map guessed by name (0 assets)

None.

### Technique sets the viewer draws differently (emissive / unlit) (17 assets)

- Static models: `cargocontainer_20ft_green` (mp_cluster); `cargocontainer_20ft_red` (mp_cluster); `cargocontainer_20ft_white` (mp_cluster); `com_floodlight_on` (mp_cluster, mp_crash, mp_crossfire); `com_lightbox_on` (mp_citystreets, mp_crossfire, mp_strike); `fx_me_brick_01` (mp_backlot_x, mp_cluster, mp_crash); `prop_flag_opfor` (mp_citystreets); `vehicle_bus` (mp_cluster)
- Script models: `mil_tntbomb_mp` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `prop_flag_neutral` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_brn_destructible_mp` (mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_green_destructible_mp` (mp_cluster, mp_crash, mp_crossfire, mp_strike); `vehicle_80s_sedan1_red_destructible_mp` (mp_citystreets, mp_cluster, mp_crash); `vehicle_80s_sedan1_silv_destructible_mp` (mp_backlot_x, mp_citystreets, mp_crossfire); `vehicle_80s_sedan1_yel_destructible_mp` (mp_backlot_x, mp_citystreets); `vehicle_80s_wagon1_brn_destructible_mp` (mp_backlot_x, mp_citystreets)
- World materials: `wc/caulk_shadow` (mp_cluster)

### Blend modes other than alpha (additive, multiply) (41 assets)

- Static models: `com_floodlight_on` (mp_cluster, mp_crash, mp_crossfire); `com_lightbox_on` (mp_citystreets, mp_crossfire, mp_strike)
- World materials: `wc/ch_dec_burnt_middle01` (mp_crossfire); `wc/ch_dec_darkstain_01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `wc/ch_dec_darkstain_02` (mp_crossfire, mp_strike); `wc/ch_godray01` (mp_crash); `wc/com_stain_01` (mp_backlot_x, mp_cluster, mp_crossfire); `wc/day_water_mud` (mp_backlot_x); `wc/hdrportal_darken` (mp_backlot_x, mp_citystreets); `wc/hdrportal_lighten` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire, mp_strike); `wc/light_hotspot_warm` (mp_strike); `wc/me_dec_wall_stain_1` (mp_cluster); `wc/me_decal_adobe_top_01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `wc/me_decal_cargocontainernumbers_03` (mp_backlot_x); `wc/me_decal_cargocontainertext_01` (mp_backlot_x); `wc/me_decal_darkstain_01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `wc/me_decal_darkstain_02` (mp_backlot_x, mp_crossfire, mp_strike); `wc/me_decal_darkstain_03` (mp_strike); `wc/me_decal_darkstain_04` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire, mp_strike); `wc/me_decal_darkstain_05` (mp_crossfire, mp_strike); `wc/me_graffiti01` (mp_backlot_x); `wc/me_graffiti05` (mp_backlot_x, mp_cluster); `wc/me_graffiti06` (mp_backlot_x, mp_cluster); `wc/me_graffiti13` (mp_backlot_x, mp_cluster); `wc/me_graffiti16` (mp_cluster); `wc/me_graffiti19` (mp_cluster); `wc/me_graffiti22` (mp_crash, mp_crossfire); `wc/me_graffiti23` (mp_backlot_x, mp_cluster, mp_strike); `wc/me_graffiti24` (mp_citystreets, mp_crash, mp_strike); `wc/me_graffiti30` (mp_crossfire); `wc/me_graffiti31` (mp_cluster, mp_crossfire); `wc/me_graphitti_1` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire); `wc/me_graphitti_2` (mp_crash); `wc/me_graphitti_3` (mp_crash, mp_strike); `wc/me_graphitti_4` (mp_backlot_x, mp_crossfire); `wc/me_poster_deathblow2` (mp_cluster); `wc/me_poster_missile_multiply` (mp_citystreets, mp_cluster, mp_crossfire, mp_strike); `wc/ship_wall_stain5` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `wc/temp_muddy_water` (mp_strike); `wc/utility_light_godray` (mp_cluster, mp_crash, mp_crossfire); `wc/utility_light_hotspot` (mp_cluster, mp_crash, mp_crossfire)

### Skinned / deformed static models (5 assets)

- Static models: `foliage_tree_palm_bushy_1` (mp_citystreets, mp_cluster, mp_crossfire); `foliage_tree_palm_bushy_2` (mp_cluster, mp_strike); `foliage_tree_palm_bushy_3` (mp_cluster); `foliage_tree_palm_med_1` (mp_citystreets); `foliage_tree_palm_tall_1` (mp_crossfire)

### Static models with several bones or rigid vertex lists (drawn from model-space vertices, as the game does) (301 assets)

- Static models: `bc_hesco_barrier_med` (mp_backlot_x, mp_cluster, mp_crash, mp_strike); `bc_militarytent_wood_table` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `bc_militarytentceilinglight_on` (mp_citystreets); `cargocontainer_20ft_green` (mp_cluster); `cargocontainer_20ft_red` (mp_cluster); `cargocontainer_20ft_white` (mp_cluster); `ch_bedframemetal_dark` (mp_cluster, mp_crossfire); `ch_bedframemetal_gray` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire, mp_strike); `ch_corkboard_metaltrim_4x8` (mp_crash, mp_strike); `ch_crate32x48` (mp_citystreets); `ch_dinerboothchair` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire); `ch_dinerboothtable` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire); `ch_dinerboothtable_2` (mp_citystreets, mp_crash); `ch_dinercounterchair` (mp_backlot_x); `ch_furniture_couch01` (mp_backlot_x, mp_cluster, mp_crossfire, mp_strike); `ch_furniture_couch02` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire); `ch_gas_pump` (mp_cluster, mp_strike); `ch_industrial_lamp_wall_off` (mp_backlot_x); `ch_mailboxes` (mp_cluster, mp_crash, mp_strike); `ch_mattress_2` (mp_backlot_x, mp_cluster, mp_crash, mp_crossfire, mp_strike); `ch_mattress_3` (mp_citystreets, mp_cluster, mp_crossfire); `ch_mattress_bent_1` (mp_cluster, mp_crossfire); `ch_mattress_bent_2` (mp_crossfire); `ch_mattress_boxspring` (mp_backlot_x, mp_cluster, mp_crossfire, mp_strike); `ch_pillow_1` (mp_crossfire); `ch_pillow_2` (mp_crossfire); `ch_rubble_chunk01` (mp_backlot_x, mp_cluster, mp_crossfire); `ch_rubble_chunk02` (mp_backlot_x, mp_cluster, mp_crash, mp_crossfire); `ch_russian_table` (mp_backlot_x, mp_crossfire); `ch_russian_table_cloth1` (mp_crossfire); `ch_russian_table_no_top` (mp_crossfire); `ch_street_wall_light_01_on` (mp_crash); `ch_washer_01` (mp_backlot_x, mp_cluster, mp_crossfire, mp_strike); `cobra_town_2story_house` (mp_crash); `cobra_town_2story_house_01` (mp_backlot_x, mp_crash, mp_strike); `cobra_town_2story_motel` (mp_backlot_x); `cobra_town_antenna_02` (mp_cluster); `cobra_town_residential_6s` (mp_crash, mp_strike); `com_airduct_c_90` (mp_cluster, mp_crash, mp_strike); `com_airduct_circle` (mp_cluster, mp_crash, mp_strike); `com_barrel_biohazard_rust` (mp_crash); `com_barrel_black` (mp_crossfire); `com_barrel_black_rust` (mp_cluster, mp_crossfire); `com_barrel_blue_rust` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire); `com_barrel_corrosive_rust` (mp_backlot_x, mp_citystreets); `com_barrel_green` (mp_crash); `com_barrel_piece2` (mp_backlot_x); `com_barrel_white_rust` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash); `com_bike` (mp_backlot_x, mp_cluster, mp_crossfire); `com_bike_destroyed` (mp_backlot_x, mp_cluster); `com_blackhawk_spotlight_on_mg_setup` (mp_citystreets); `com_bottle1` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire); `com_bottle2` (mp_crossfire, mp_strike); `com_bottle3` (mp_crossfire); `com_cafe_chair` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_cafe_chair2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_cafe_light_part1_on` (mp_backlot_x, mp_cluster, mp_crossfire, mp_strike); `com_cafe_table1` (mp_crossfire); `com_cafe_table2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_cafe_wall_light_on` (mp_citystreets, mp_cluster, mp_strike); `com_cardboardbox01` (mp_citystreets, mp_crossfire); `com_cardboardbox02` (mp_citystreets, mp_crossfire); `com_cardboardbox03` (mp_citystreets, mp_crossfire); `com_cardboardbox04` (mp_citystreets, mp_crossfire); `com_cardboardboxshortclosed_1` (mp_citystreets, mp_crossfire); `com_cardboardboxshortclosed_2` (mp_citystreets, mp_crossfire); `com_cardboardboxshortopen_1` (mp_citystreets); `com_cardboardboxshortopen_3` (mp_citystreets); `com_cash_register` (mp_cluster); `com_clothing_rack_1` (mp_citystreets, mp_crossfire); `com_coffee_machine` (mp_strike); `com_constructionrailingcornerbendout` (mp_backlot_x); `com_constructionrailingendleft` (mp_backlot_x); `com_constructionrailingendright` (mp_backlot_x); `com_constructionrailinglong` (mp_backlot_x); `com_constructionrailingmedium` (mp_backlot_x); `com_constructionrailingshort` (mp_backlot_x); `com_door_01_handleleft` (mp_backlot_x, mp_cluster, mp_crossfire); `com_electrical_pipe` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_electrical_pipe_elbow` (mp_backlot_x, mp_strike); `com_electrical_pipe_short` (mp_crossfire); `com_ex_airconditioner` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_fire_light` (mp_backlot_x); `com_flashlight_off` (mp_crash); `com_floodlight` (mp_backlot_x, mp_cluster, mp_crash); `com_floodlight_on` (mp_cluster, mp_crash, mp_crossfire); `com_flower_pot01` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_flower_pot02` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_flower_pot03` (mp_cluster, mp_strike); `com_folding_chair` (mp_backlot_x, mp_crossfire); `com_folding_table` (mp_cluster, mp_crossfire, mp_strike); `com_french_bath_faucet` (mp_cluster, mp_strike); `com_gas_pipes01` (mp_cluster, mp_crash, mp_strike); `com_gas_pipes02` (mp_cluster, mp_strike); `com_industrialtrashbin` (mp_cluster); `com_junktire` (mp_backlot_x, mp_strike); `com_junktire2` (mp_backlot_x, mp_citystreets); `com_lamp_ornate_off` (mp_crash); `com_lightbox` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_lightbox_on` (mp_citystreets, mp_crossfire, mp_strike); `com_locker_double` (mp_crossfire); `com_locker_open` (mp_crossfire); `com_milk_carton` (mp_crash, mp_crossfire); `com_outdoor_switch` (mp_crossfire); `com_pail_metal1` (mp_citystreets, mp_crash, mp_crossfire, mp_strike); `com_pallet` (mp_backlot_x, mp_cluster); `com_pallet_2` (mp_backlot_x, mp_citystreets, mp_crash); `com_pallet_destroyed` (mp_citystreets, mp_cluster); `com_pallet_stack` (mp_backlot_x, mp_citystreets, mp_crash); `com_pipe_4_coupling_metal` (mp_crash); `com_plastic_bucket` (mp_backlot_x, mp_cluster); `com_plate_round1` (mp_citystreets, mp_cluster, mp_crossfire); `com_plate_round2` (mp_citystreets, mp_crossfire); `com_pot_metal` (mp_citystreets, mp_crossfire); `com_potted_plant01` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_potted_plant02` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_potted_plant03` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_propane_tank` (mp_cluster); `com_propane_tank02` (mp_cluster); `com_restaurantceilinglamp_off` (mp_backlot_x); `com_restaurantceilinglamp_on` (mp_cluster); `com_restaurantchair_1` (mp_crash); `com_restaurantchair_2` (mp_crash); `com_restaurantkitchentable_1` (mp_crash); `com_restaurantkitchentable_4` (mp_crash); `com_restaurantsink_2comps` (mp_citystreets, mp_cluster, mp_crossfire, mp_strike); `com_restaurantstainlessteelshelf_01` (mp_citystreets, mp_cluster, mp_crossfire, mp_strike); `com_restaurantstainlessteelshelf_02` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_restaurantstove` (mp_crash); `com_restaurantstovewithburner` (mp_citystreets, mp_crash, mp_crossfire, mp_strike); `com_roofvent1` (mp_citystreets, mp_crash, mp_crossfire); `com_signal_light_pole` (mp_crash); `com_soup_can` (mp_backlot_x, mp_crash); `com_steel_ladder` (mp_backlot_x, mp_crash, mp_crossfire); `com_steel_ladder_top` (mp_backlot_x, mp_crash, mp_crossfire); `com_steel_ladder_v2` (mp_backlot_x); `com_stepladder_closed` (mp_cluster); `com_teddy_bear` (mp_crossfire); `com_transistor_radio` (mp_crossfire); `com_trashbag` (mp_citystreets, mp_crossfire, mp_strike); `com_trashbag1_black` (mp_cluster, mp_crossfire); `com_trashbag1_green` (mp_citystreets); `com_trashbag1_white` (mp_crossfire); `com_trashbag2_black` (mp_cluster); `com_trashbag2_green` (mp_backlot_x, mp_crossfire); `com_trashcan_metal` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_trashcan_metal_with_trash` (mp_cluster, mp_crossfire); `com_trashcan_metallid` (mp_cluster); `com_tv1` (mp_crash, mp_crossfire); `com_tv2` (mp_crossfire); `com_utility_light_off` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash); `com_utility_light_on` (mp_cluster); `com_vending_can_new1_lit` (mp_citystreets); `com_vending_can_old1` (mp_cluster, mp_strike); `com_vending_can_old2` (mp_cluster, mp_strike); `com_vending_can_old2_lit` (mp_citystreets); `com_wagon_donkey_nohandle` (mp_citystreets); `com_water_heater` (mp_backlot_x, mp_cluster, mp_crossfire, mp_strike); `com_water_tank1` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_water_tank1_ladder` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_water_tank1_stand` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `com_water_tank2` (mp_citystreets, mp_crash, mp_strike); `com_water_tank2_ladder` (mp_citystreets, mp_crash, mp_crossfire, mp_strike); `com_water_tank2_stand` (mp_citystreets, mp_crash, mp_strike); `com_water_tower` (mp_crash); `com_wheelbarrow` (mp_backlot_x); `foliage_bush_big` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire); `foliage_bush_big_mp` (mp_crash); `foliage_hedge_wall_1` (mp_crash); `foliage_ivy_corner01` (mp_cluster); `foliage_ivy_corner02` (mp_cluster); `foliage_ivy_tree` (mp_cluster); `foliage_riverreeds_group` (mp_crossfire); `foliage_shrub_group01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash); `foliage_tree_palm_bushy_1` (mp_citystreets, mp_cluster, mp_crossfire); `foliage_tree_palm_bushy_2` (mp_cluster, mp_strike); `foliage_tree_palm_bushy_3` (mp_cluster); `foliage_tree_palm_bushy_3_static` (mp_backlot_x, mp_cluster, mp_crash); `foliage_tree_palm_med_1` (mp_citystreets); `foliage_tree_palm_tall_1` (mp_crossfire); `foliage_tree_river_birch_lg_b` (mp_crash); `foliage_tree_river_birch_med_a` (mp_crash); `foliage_tree_river_birch_xl_a` (mp_backlot_x, mp_cluster, mp_crash, mp_strike); `me_ac_big` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_ac_window` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_antenna` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_antenna2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_antenna3` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_balcony_01` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_basket_rattan01` (mp_cluster, mp_crossfire); `me_basket_wicker01` (mp_crossfire); `me_basket_wicker04` (mp_citystreets); `me_basket_wicker05` (mp_citystreets, mp_strike); `me_basket_wicker07` (mp_citystreets); `me_box_citrusfruitopen_1` (mp_citystreets); `me_box_citrusfruitopen_2` (mp_citystreets); `me_box_citrusfruitopenshort_1` (mp_citystreets, mp_crossfire); `me_box_citrusfruitopenshort_2` (mp_citystreets); `me_canopy_01` (mp_crossfire); `me_canopy_04` (mp_backlot_x, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_canopy_05` (mp_crossfire); `me_canopy_2x4_1` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_canopy_2x4_2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_canopy_2x4_3` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_strike); `me_canopy_2x4_4` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash); `me_canopy_2x4_5` (mp_citystreets, mp_cluster, mp_strike); `me_canopy_5x11` (mp_citystreets, mp_cluster, mp_crossfire, mp_strike); `me_canopy_folded_01` (mp_backlot_x, mp_cluster, mp_crossfire); `me_canopy_large1` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_canopy_large1_dmgleft` (mp_backlot_x, mp_cluster, mp_crossfire); `me_canopy_large2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crossfire, mp_strike); `me_canopy_large3` (mp_backlot_x, mp_cluster, mp_crossfire); `me_canopy_large4` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_canopy_large5` (mp_backlot_x, mp_crossfire, mp_strike); `me_cargocontainersingleface` (mp_backlot_x); `me_chainlink_fence_pole` (mp_backlot_x, mp_crash, mp_crossfire, mp_strike); `me_concrete_barrier` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_strike); `me_corrugated_metal2x4` (mp_backlot_x, mp_citystreets, mp_crossfire); `me_corrugated_metal2x8` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_corrugated_metal4x4` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crossfire, mp_strike); `me_corrugated_metal4x8` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_corrugated_metal8x8` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_dumpster` (mp_crossfire); `me_dumpster_close` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_electricbox1` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_electricbox2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_electricbox3` (mp_backlot_x, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_electricbox4` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_fanceil1` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_gas_pump` (mp_backlot_x, mp_citystreets); `me_hanging_clothes_sheet_white` (mp_citystreets, mp_crash, mp_strike); `me_hanging_clothes_sweater_brown` (mp_citystreets, mp_crash, mp_strike); `me_hanging_clothes_tank_pink` (mp_citystreets, mp_crash, mp_strike); `me_hanging_clothes_tshirt_striped` (mp_citystreets, mp_crash, mp_strike); `me_lightfluohang` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_lightfluohang_on` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_market_canopy11` (mp_citystreets, mp_cluster); `me_market_canopy3` (mp_backlot_x, mp_citystreets, mp_cluster, mp_strike); `me_market_canopy7` (mp_backlot_x, mp_citystreets, mp_cluster); `me_market_umbrella_3` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash); `me_market_umbrella_5` (mp_citystreets); `me_market_umbrella_6` (mp_backlot_x, mp_cluster); `me_mosque_tower02` (mp_citystreets, mp_cluster, mp_crash, mp_strike); `me_phonebooth` (mp_crash, mp_strike); `me_phonebooth_phone` (mp_crash, mp_strike); `me_picture11` (mp_cluster); `me_picture2` (mp_cluster); `me_picture20` (mp_crossfire); `me_picture21` (mp_crossfire); `me_picture24` (mp_cluster); `me_refrigerator` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_refrigerator2` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crossfire); `me_roof_sign_01` (mp_citystreets, mp_crash); `me_roof_sign_02` (mp_citystreets, mp_crash); `me_satellitedish` (mp_backlot_x, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_statue` (mp_cluster, mp_strike); `me_streetlight` (mp_backlot_x, mp_citystreets, mp_crash, mp_crossfire); `me_streetlightdual` (mp_crash, mp_strike); `me_streetlightlone_on` (mp_crash); `me_telegraphpole` (mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike); `me_telegraphpole2` (mp_crossfire); `me_tomato_crate1` (mp_citystreets); `me_transmitting_tower` (mp_crash); `me_wood_cage_large` (mp_citystreets, mp_crossfire); `me_wood_cage_small` (mp_citystreets, mp_crossfire); `me_woodcrateclosed` (mp_citystreets, mp_crossfire); `me_woodcrateopen` (mp_citystreets, mp_cluster, mp_crossfire); `mil_razorwire_long_static` (mp_cluster, mp_crossfire); `mil_sandbag_desert_corner` (mp_strike); `mil_sandbag_desert_curved` (mp_crash); `mil_sandbag_desert_end_left` (mp_cluster, mp_crash, mp_strike); `mil_sandbag_desert_end_right` (mp_cluster, mp_crash, mp_strike); `mil_sandbag_desert_long` (mp_citystreets); `mil_sandbag_desert_short` (mp_citystreets, mp_cluster, mp_crash, mp_strike); `mil_sandbag_desert_single_bent` (mp_crash, mp_strike); `mil_sandbag_desert_single_flat` (mp_cluster, mp_crash, mp_strike); `prop_misc_rock_large_02_ch_ground_dirt_02` (mp_backlot_x); `vehicle_80s_sedan1_brndest` (mp_strike); `vehicle_80s_sedan1_green` (mp_cluster); `vehicle_80s_sedan1_green_door_lf` (mp_cluster); `vehicle_80s_sedan1_greendest` (mp_cluster, mp_crash, mp_strike); `vehicle_80s_sedan1_red` (mp_cluster); `vehicle_80s_sedan1_red_door_lf` (mp_cluster); `vehicle_80s_sedan1_reddest` (mp_backlot_x, mp_citystreets, mp_cluster, mp_strike); `vehicle_80s_sedan1_silv_door_lf` (mp_backlot_x); `vehicle_80s_sedan1_silvdest` (mp_backlot_x); `vehicle_80s_sedan1_tandest` (mp_crossfire); `vehicle_80s_sedan1_yel_door_lf` (mp_backlot_x); `vehicle_80s_sedan1_yeldest` (mp_backlot_x); `vehicle_80s_wagon1_brndest` (mp_citystreets); `vehicle_80s_wagon1_tan_door_rf` (mp_backlot_x, mp_cluster); `vehicle_bmp_dsty_static` (mp_backlot_x); `vehicle_bulldozer` (mp_backlot_x, mp_cluster); `vehicle_bus` (mp_cluster); `vehicle_bus_destructable` (mp_crossfire); `vehicle_ch46e_damaged_front_piece` (mp_crash); `vehicle_ch46e_damaged_rear_piece` (mp_crash); `vehicle_delivery_truck` (mp_citystreets); `vehicle_humvee_camo_static` (mp_cluster); `vehicle_pickup_technical_destroyed` (mp_cluster, mp_crash); `vehicle_pickup_technical_destroyed_static` (mp_cluster)

### Vertices outside the model's bounds (0 assets)

None.

### Textures with alpha whose transparent texels lost their colour (0 textures)

None.

### Normal maps without the game's swizzle (0 textures)

None.

### Effect runners with a guessed or unresolved effect

| Map | Effect | Runner | Effect it fires | Status | Issues |
|---|---|---|---|---|---|

## Inventory per map

<details><summary>mp_strike: 151 static models, 154 world materials, 51 script models</summary>

Static models:

| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |
|---|---|---|---|---|---|---|---|---|---|
| bc_hesco_barrier_med | 48 | 3 / 0,2 | 2 | 301 | 336 | 1.00-1.00 | mc/mtl_hesco_barrier (lit, DXT1 512x512), mc/me_ground_sand1 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| bc_militarytent_wood_table | 13 | 2 / 0,1 | 1 | 248 | 124 | 1.00-1.00 | mc/mtl_outhouse (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (96 of 368 not white, rgb down to 197, alpha down to 255) |
| bog_b_cinderblock_clutter | 9 | 1 / 0 | 1 | 120 | 84 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512) | ok | vertex colours (64 of 120 not white, rgb down to 157, alpha down to 255) |
| ch_bedframemetal_gray | 6 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_bulletinpaperdecals_1 | 2 | 1 / 0 | 1 | 4 | 2 | 1.00-1.00 | mc/ch_bulletinboardpaperdecals_2 (lit, DXT5 512x512) | ok | - |
| ch_corkboard_metaltrim_4x8 | 2 | 3 / 0,2 | 1 | 86 | 40 | 1.00-1.00 | mc/mtl_corkboards (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_furniture_couch01 | 3 | 4 / 0,3 | 1 | 490 | 386 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (433 of 1228 not white, rgb down to 170, alpha down to 255) |
| ch_gas_pump | 4 | 3 / 0,2 | 2 | 542 | 448 | 1.00-1.00 | mc/mtl_ch_gas_pump (lit, DXT1 512x512), mc/mtl_ch_gas_pump_glass (lit, DXT5 64x64) | ok | 1 bones, 5 rigid vertex lists |
| ch_mailboxes | 6 | 3 / 0,2 | 1 | 174 | 126 | 1.00-1.00 | mc/mtl_mailbox (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_2 | 6 | 3 / 0,2 | 1 | 506 | 500 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_boxspring | 3 | 3 / 0,2 | 1 | 254 | 284 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_washer_01 | 14 | 2 / 0,1 | 1 | 250 | 174 | 1.00-1.00 | mc/mtl_ch_washer_01 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| cobra_town_2story_house_01 | 31 | 2 / 0,1 | 1 | 186 | 122 | 1.00-1.00 | mc/mtl_cobra_town_2story_house_01 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| cobra_town_residential_6s | 11 | 3 / 0,2 | 1 | 5399 | 3356 | 0.80-1.00 | mc/mtl_cobra_town_residential_6s (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| com_airduct_c_90 | 38 | 1 / 0 | 2 | 182 | 192 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512), mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_c_scale | 32 | 1 / 0 | 1 | 28 | 24 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_c_t | 16 | 1 / 0 | 1 | 106 | 86 | 1.00-1.00 | mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | - |
| com_airduct_c_vent | 45 | 1 / 0 | 1 | 270 | 332 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (117 of 270 not white, rgb down to 170, alpha down to 255) |
| com_airduct_circle | 28 | 1 / 0 | 2 | 234 | 200 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512), mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_s_90 | 33 | 1 / 0 | 1 | 48 | 40 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_s_holder | 11 | 1 / 0 | 1 | 44 | 22 | 1.00-1.00 | mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | vertex colours (16 of 44 not white, rgb down to 149, alpha down to 255) |
| com_airduct_s_short | 45 | 1 / 0 | 1 | 64 | 32 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (12 of 64 not white, rgb down to 149, alpha down to 255) |
| com_airduct_s_tran_c | 57 | 1 / 0 | 1 | 24 | 16 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_square | 54 | 1 / 0 | 1 | 64 | 32 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (14 of 64 not white, rgb down to 149, alpha down to 255) |
| com_bottle2 | 2 | 2 / 0,1 | 1 | 154 | 156 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_cafe_chair | 1 | 3 / 0,2 | 1 | 288 | 160 | 1.00-1.00 | mc/mtl_cafe_chair (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_cafe_chair2 | 38 | 3 / 0,2 | 2 | 488 | 332 | 1.00-1.00 | mc/mtl_cafe_chair2 (lit, DXT1 256x256), mc/mtl_cafe_chair2_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_cafe_chair2_metal: image reference resolved; vertex colours (2 of 975 not white, rgb down to 224, alpha down to 255) |
| com_cafe_light_part1_off | 1 | 1 / 0 | 1 | 373 | 318 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256) | ok | vertex colours (93 of 373 not white, rgb down to 165, alpha down to 255) |
| com_cafe_light_part1_on | 5 | 1 / 0 | 2 | 381 | 318 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256), mc/mtl_cafe_light_on (lit, -) | ok | 1 bones, 2 rigid vertex lists; mc/mtl_cafe_light_on: image reference resolved; vertex colours (95 of 381 not white, rgb down to 165, alpha down to 255) |
| com_cafe_light_part2 | 4 | 1 / 0 | 1 | 70 | 88 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256) | ok | vertex colours (10 of 70 not white, rgb down to 216, alpha down to 255) |
| com_cafe_table2 | 43 | 2 / 0,1 | 2 | 217 | 226 | 1.00-1.00 | mc/mtl_cafe_table2 (lit, DXT1 512x512), mc/mtl_cafe_table2_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table2_base: image reference resolved; vertex colours (201 of 366 not white, rgb down to 165, alpha down to 255) |
| com_cafe_wall_light_off | 50 | 1 / 0 | 1 | 202 | 166 | 1.00-2.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128) | ok | vertex colours (48 of 202 not white, rgb down to 191, alpha down to 255) |
| com_cafe_wall_light_on | 24 | 1 / 0 | 2 | 234 | 166 | 1.00-1.50 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128), mc/mtl_cafe_wall_light_on (lit, DXT1 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (48 of 234 not white, rgb down to 191, alpha down to 255) |
| com_coffee_machine | 3 | 3 / 0,2 | 1 | 772 | 564 | 1.00-1.00 | mc/mtl_coffee_machine (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_dresser | 3 | 1 / 0 | 1 | 234 | 128 | 1.00-1.00 | mc/mtl_furniture_piano01 (lit, DXT1 512x512) | ok | - |
| com_electrical_pipe | 53 | 2 / 0,1 | 1 | 156 | 104 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (84 of 240 not white, rgb down to 0, alpha down to 255) |
| com_electrical_pipe_elbow | 1 | 2 / 0,1 | 1 | 99 | 76 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (43 of 142 not white, rgb down to 0, alpha down to 255) |
| com_ex_airconditioner | 53 | 2 / 0,1 | 1 | 611 | 396 | 1.00-1.20 | mc/mtl_ex_airconditioner (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (124 of 981 not white, rgb down to 197, alpha down to 255) |
| com_flower_pot01 | 19 | 3 / 0,2 | 2 | 286 | 284 | 1.00-1.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_large (lit, DXT1 512x128) | ok | 1 bones, 6 rigid vertex lists |
| com_flower_pot02 | 27 | 4 / 0,3 | 2 | 304 | 444 | 1.00-1.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_medium (lit, DXT1 512x128) | ok | 1 bones, 8 rigid vertex lists |
| com_flower_pot03 | 23 | 3 / 0,2 | 2 | 304 | 284 | 1.00-1.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_small (lit, DXT1 256x128) | ok | 1 bones, 6 rigid vertex lists |
| com_folding_table | 5 | 4 / 0,3 | 2 | 694 | 568 | 1.00-1.00 | mc/mtl_folding_table (lit, DXT1 512x256), mc/mtl_folding_table_metal (lit, -) | ok | 1 bones, 7 rigid vertex lists; mc/mtl_folding_table_metal: image reference resolved |
| com_french_bath_faucet | 12 | 3 / 0,2 | 1 | 340 | 338 | 1.00-1.00 | mc/mtl_frenchbathshowerhead (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (651 of 651 not white, rgb down to 46, alpha down to 255) |
| com_gas_pipes01 | 10 | 4 / 0,3 | 1 | 1065 | 1088 | 1.00-1.00 | mc/mtl_gas_pipes (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_gas_pipes02 | 5 | 4 / 0,3 | 1 | 741 | 694 | 1.00-1.00 | mc/mtl_gas_pipes (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_junktire | 45 | 3 / 0,2 | 1 | 692 | 512 | 1.00-1.00 | mc/mtl_tire (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (438 of 1110 not white, rgb down to 181, alpha down to 255) |
| com_lightbox | 25 | 3 / 0,2 | 1 | 1112 | 910 | 1.00-1.00 | mc/mtl_lightbox_off (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_lightbox_on | 1 | 3 / 0,2 | 4 | 1141 | 930 | 1.00-1.00 | mc/mtl_lightbox_on (lit, DXT1 512x512), mc/gfx_floodlight_beam_godray75 (emissive, R8G8B8 128x128), mc/gfx_spotlight_lensflare_godray80 (emissive, DXT1 256x256), mc/gfx_floodlight_beam_godray85 (emissive, -) | ok | 2 bones, 12 rigid vertex lists; mc/gfx_floodlight_beam_godray75: blend invdestcolor/one; mc/gfx_floodlight_beam_godray75: technique set: emissive; mc/gfx_floodlight_beam_godray85: blend invdestcolor/one; mc/gfx_floodlight_beam_godray85: image reference resolved; mc/gfx_floodlight_beam_godray85: technique set: emissive; mc/gfx_spotlight_lensflare_godray80: blend one/one; mc/gfx_spotlight_lensflare_godray80: technique set: emissive; vertex colours (48 of 1856 not white, rgb down to 61, alpha down to 255) |
| com_pail_metal1 | 1 | 3 / 0,2 | 1 | 418 | 344 | 1.00-1.00 | mc/mtl_metal_pail (lit, DXT1 128x128) | ok | 1 bones, 3 rigid vertex lists; vertex colours (52 of 596 not white, rgb down to 117, alpha down to 255) |
| com_potted_plant01 | 19 | 3 / 0,2 | 1 | 418 | 374 | 1.00-1.00 | mc/mtl_potted_plant01 (lit, DXT5 256x512) | ok | 1 bones, 3 rigid vertex lists |
| com_potted_plant02 | 26 | 4 / 0,3 | 1 | 277 | 294 | 1.00-1.00 | mc/mtl_potted_plant02 (lit, DXT3 128x512) | ok | 1 bones, 4 rigid vertex lists |
| com_potted_plant03 | 23 | 3 / 0,2 | 1 | 237 | 264 | 1.00-1.00 | mc/mtl_potted_plant03 (lit, DXT3 128x256) | ok | 1 bones, 3 rigid vertex lists |
| com_restaurantkitchenvent | 1 | 1 / 0 | 1 | 38 | 22 | 1.00-1.00 | mc/mtl_restaurantkitchenvent (lit, DXT1 512x512) | ok | - |
| com_restaurantsink_2comps | 1 | 4 / 0,3 | 1 | 1843 | 1692 | 1.00-1.00 | mc/mtl_restaurant_sink (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_restaurantstainlessteelshelf_01 | 4 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstainlessteelshelf_02 | 19 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstovewithburner | 3 | 4 / 0,3 | 1 | 2044 | 1422 | 1.00-1.00 | mc/mtl_restaurantstove (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (100 of 3679 not white, rgb down to 51, alpha down to 255) |
| com_trashbag | 3 | 3 / 0,2 | 1 | 154 | 224 | 1.00-1.00 | mc/mtl_trashbag (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_trashcan_metal | 24 | 2 / 0,1 | 1 | 429 | 452 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (88 of 497 not white, rgb down to 92, alpha down to 255) |
| com_vending_can_old1 | 2 | 3 / 0,2 | 2 | 948 | 624 | 1.00-1.00 | mc/mtl_can_machine1 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| com_vending_can_old2 | 2 | 3 / 0,2 | 2 | 1247 | 866 | 1.00-1.00 | mc/mtl_can_machine2 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| com_water_heater | 6 | 3 / 0,2 | 1 | 990 | 650 | 1.00-1.00 | mc/mtl_com_water_heater (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank1 | 2 | 3 / 0,2 | 1 | 267 | 234 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (68 of 510 not white, rgb down to 194, alpha down to 255) |
| com_water_tank1_ladder | 1 | 2 / 0,1 | 1 | 240 | 120 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank1_stand | 1 | 3 / 0,2 | 1 | 672 | 320 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (257 of 1224 not white, rgb down to 175, alpha down to 255) |
| com_water_tank2 | 3 | 3 / 0,2 | 1 | 367 | 302 | 0.75-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank2_ladder | 1 | 2 / 0,1 | 1 | 192 | 96 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank2_stand | 1 | 2 / 0,1 | 1 | 720 | 344 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| facade_building_01 | 2 | 1 / 0 | 1 | 16 | 8 | 1.00-1.00 | mc/mtl_facade_building_01 (lit, DXT5 256x512) | ok | - |
| facade_building_02 | 4 | 1 / 0 | 1 | 16 | 8 | 0.70-1.00 | mc/mtl_facade_building_02 (lit, DXT5 256x512) | ok | - |
| facade_building_03 | 4 | 1 / 0 | 1 | 4 | 2 | 1.00-1.20 | mc/mtl_facade_building_03 (lit, DXT5 512x256) | ok | - |
| foliage_drygrass_squareclump | 676 | 1 / 0 | 1 | 30 | 10 | 0.70-1.30 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_drygrass_squareclump_mp | 29 | 1 / 0 | 1 | 30 | 10 | 0.60-1.00 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_grass_short_squareclump | 12 | 1 / 0 | 1 | 30 | 10 | 1.00-1.00 | mc/mtl_newgrassgreen (lit, DXT3 256x256) | ok | - |
| foliage_grass_triangularclump | 21 | 1 / 0 | 1 | 27 | 10 | 1.00-1.00 | mc/mtl_newgrassgreen (lit, DXT3 256x256) | ok | - |
| foliage_litegrass_squareclump | 235 | 1 / 0 | 1 | 30 | 10 | 0.70-1.30 | mc/mtl_lightgrass (lit, DXT3 256x256) | ok | - |
| foliage_shrub_brownmid | 351 | 1 / 0 | 1 | 24 | 12 | 0.70-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (24 of 24 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_brownshort | 310 | 1 / 0 | 1 | 12 | 6 | 0.70-1.27 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (12 of 12 not white, rgb down to 86, alpha down to 255) |
| foliage_shrub_browntall | 1 | 1 / 0 | 1 | 32 | 16 | 1.30-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_graytall | 1 | 1 / 0 | 1 | 32 | 16 | 1.30-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 173, alpha down to 255) |
| foliage_shrub_greenfan | 2 | 1 / 0 | 1 | 32 | 20 | 1.00-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 136, alpha down to 255) |
| foliage_tree_palm_bushy_2 | 40 | 4 / 0,3 | 3 | 2899 | 2984 | 0.60-1.00 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4599 of 5912 not white, rgb down to 128, alpha down to 255) |
| foliage_tree_river_birch_xl_a | 39 | 4 / 0,3 | 3 | 3367 | 1990 | 0.20-1.00 | mc/mtl_river_birch (lit, DXT3 1024x512), mc/mtl_river_birch_canopy (lit, -), mc/mtl_tree_shadow_caster (shadowcaster, DXT3 256x512) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_river_birch_canopy: image reference resolved; mc/mtl_tree_shadow_caster: shadow caster only (no colour pass); hidden |
| me_ac_big | 37 | 2 / 0,1 | 1 | 72 | 66 | 1.00-2.00 | mc/mtl_ac_big (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_ac_window | 96 | 3 / 0,2 | 1 | 92 | 56 | 1.00-1.40 | mc/mtl_ac_window (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists |
| me_antenna | 39 | 2 / 0,1 | 1 | 656 | 318 | 0.50-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (60 of 1016 not white, rgb down to 161, alpha down to 255) |
| me_antenna2 | 42 | 2 / 0,1 | 1 | 696 | 350 | 0.70-1.01 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| me_antenna3 | 37 | 2 / 0,1 | 1 | 684 | 324 | 0.99-1.07 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (40 of 1076 not white, rgb down to 179, alpha down to 255) |
| me_balcony_01 | 52 | 3 / 0,2 | 2 | 1289 | 1000 | 1.00-1.00 | mc/mtl_balcony_01 (lit, DXT1 512x256), mc/mtl_balcony_01_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_balcony_01_metal: image reference resolved |
| me_balcony_railing_02 | 34 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/me_corrugated_metal01 (lit, DXT1 256x256) | ok | - |
| me_banana_box1 | 12 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_banana_box (lit, DXT1 256x512) | ok | - |
| me_basket_wicker05 | 29 | 4 / 0,3 | 1 | 382 | 492 | 1.00-1.00 | mc/mtl_basket_wicker (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_cafesign | 4 | 1 / 0 | 1 | 227 | 150 | 1.00-1.00 | mc/mtl_me_cafesign (lit, DXT1 256x512) | ok | vertex colours (32 of 227 not white, rgb down to 166, alpha down to 255) |
| me_canopy_04 | 10 | 2 / 0,1 | 2 | 256 | 180 | 0.80-1.05 | mc/mtl_canopy03 (lit, DXT5 256x256), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 4 rigid vertex lists; vertex colours (120 of 380 not white, rgb down to 189, alpha down to 255) |
| me_canopy_2x4_1 | 4 | 2 / 0,1 | 1 | 276 | 218 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_2 | 29 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_3 | 2 | 2 / 0,1 | 1 | 468 | 376 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_5 | 6 | 2 / 0,1 | 1 | 290 | 236 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_5x11 | 10 | 3 / 0,2 | 1 | 432 | 290 | 1.00-1.30 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large1 | 23 | 3 / 0,2 | 1 | 360 | 304 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large2 | 1 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large4 | 2 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large5 | 2 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_chainlink_fence_pole | 61 | 3 / 0,2 | 1 | 239 | 226 | 1.00-1.00 | mc/mtl_chainlink_fence_pole (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| me_concrete_barrier | 15 | 3 / 0,2 | 1 | 222 | 204 | 1.00-1.00 | mc/mtl_barrier (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8 | 1 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x4 | 13 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8 | 2 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal8x8 | 3 | 3 / 0,2 | 1 | 432 | 420 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_dumpster_close | 20 | 4 / 0,3 | 2 | 1100 | 658 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 2208 not white, rgb down to 80, alpha down to 255) |
| me_electricbox1 | 45 | 2 / 0,1 | 1 | 191 | 114 | 1.00-1.00 | mc/mtl_electric_box1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (132 of 261 not white, rgb down to 227, alpha down to 255) |
| me_electricbox2 | 15 | 3 / 0,2 | 1 | 166 | 128 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (100 of 352 not white, rgb down to 210, alpha down to 255) |
| me_electricbox3 | 4 | 2 / 0,1 | 1 | 126 | 104 | 0.75-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (68 of 174 not white, rgb down to 210, alpha down to 255) |
| me_electricbox4 | 26 | 3 / 0,2 | 1 | 180 | 96 | 0.50-1.00 | mc/mtl_electric_box3 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (126 of 306 not white, rgb down to 212, alpha down to 255) |
| me_fanceil1 | 16 | 3 / 0,2 | 1 | 246 | 212 | 1.00-1.00 | mc/mtl_fanceil (lit, DXT1 128x256) | ok | 1 bones, 3 rigid vertex lists |
| me_hanging_clothes_sheet_white | 3 | 2 / 0,1 | 1 | 160 | 200 | 1.00-1.30 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_sweater_brown | 3 | 2 / 0,1 | 1 | 168 | 150 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_tank_pink | 3 | 2 / 0,1 | 1 | 166 | 148 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_tshirt_striped | 3 | 2 / 0,1 | 1 | 157 | 156 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_lightfluohang | 7 | 3 / 0,2 | 1 | 554 | 592 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang_on | 43 | 3 / 0,2 | 2 | 396 | 396 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512), mc/mtl_lightfluohang_on (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_lightfluohang_on: image reference resolved |
| me_market_canopy3 | 1 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_mosque_tower02 | 6 | 2 / 0,1 | 5 | 1060 | 672 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512), mc/ch_concrete_strips01 (lit, DXT1 512x512), mc/me_windowfence (lit, DXT3 256x512), mc/me_cargocontainergreen_roof (lit, DXT1 512x512), mc/me_plaster_01 (lit, DXT1 512x512) | ok | 1 bones, 10 rigid vertex lists |
| me_phonebooth | 5 | 2 / 0,1 | 1 | 330 | 260 | 1.00-1.00 | mc/mtl_phonebooth (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_phonebooth_phone | 10 | 3 / 0,2 | 1 | 325 | 308 | 1.00-1.00 | mc/mtl_phonebooth_phone (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| me_refrigerator | 6 | 3 / 0,2 | 1 | 591 | 466 | 1.00-1.00 | mc/mtl_refrigerator (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (540 of 1078 not white, rgb down to 205, alpha down to 255) |
| me_satellitedish | 32 | 3 / 0,2 | 1 | 1141 | 826 | 0.75-2.20 | mc/mtl_satellitedish (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_sign_crosswalk | 1 | 1 / 0 | 1 | 38 | 18 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_hotelkashmir | 1 | 1 / 0 | 1 | 2268 | 2270 | 3.00-3.00 | mc/mtl_hotelkashmir (lit, DXT1 1024x1024) | ok | - |
| me_sign_locksmith1 | 1 | 1 / 0 | 1 | 336 | 212 | 1.00-1.00 | mc/mtl_me_locksmith (lit, DXT1 256x256) | ok | - |
| me_sign_magazinestand | 1 | 1 / 0 | 1 | 136 | 80 | 1.00-1.00 | mc/mtl_me_magazinestand (lit, DXT1 128x256) | ok | - |
| me_sign_miscshopsign | 2 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/mtl_me_orangesign (lit, DXT1 512x128) | ok | - |
| me_sign_parking | 1 | 1 / 0 | 1 | 40 | 20 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_pastryshop | 4 | 1 / 0 | 1 | 312 | 156 | 1.00-1.00 | mc/mtl_me_pastryshop (lit, DXT1 256x128) | ok | vertex colours (32 of 312 not white, rgb down to 207, alpha down to 255) |
| me_sign_shakar | 2 | 1 / 0 | 1 | 136 | 68 | 1.00-1.00 | mc/mtl_sign_shakar (lit, DXT1 512x128) | ok | - |
| me_sign_stop | 6 | 1 / 0 | 1 | 40 | 20 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_statue | 1 | 4 / 0,3 | 2 | 3947 | 5062 | 2.50-2.50 | mc/mtl_me_statue (lit, DXT1 1024x1024), mc/mtl_me_statue_gun (lit, DXT1 256x256) | ok | 1 bones, 8 rigid vertex lists |
| me_streetlightdual | 1 | 3 / 0,2 | 1 | 345 | 348 | 1.00-1.00 | mc/mtl_streetlight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_supermarket_sign | 6 | 1 / 0 | 1 | 64 | 32 | 0.60-1.30 | mc/mtl_supermarket_sign (lit, DXT1 256x256) | ok | - |
| me_telegraphpole | 35 | 3 / 0,2 | 1 | 772 | 506 | 1.00-1.00 | mc/mtl_telegraph_pole (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (818 of 1662 not white, rgb down to 161, alpha down to 255) |
| mil_sandbag_desert_corner | 4 | 3 / 0,2 | 1 | 800 | 1074 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_end_left | 6 | 3 / 0,2 | 1 | 478 | 594 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_end_right | 6 | 3 / 0,2 | 1 | 517 | 580 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_short | 8 | 3 / 0,2 | 1 | 373 | 528 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_single_bent | 2 | 3 / 0,2 | 1 | 237 | 354 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_single_flat | 65 | 3 / 0,2 | 1 | 157 | 236 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| vehicle_80s_sedan1_brndest | 10 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_brn (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_sedan1_greendest | 8 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_green (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_sedan1_reddest | 11 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_red (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| wetwork_iron_gate | 4 | 1 / 0 | 1 | 2184 | 1888 | 0.50-0.50 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| wetwork_iron_gate_hinge | 8 | 1 / 0 | 1 | 96 | 52 | 0.60-0.60 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |

World materials:

| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |
|---|---|---|---|---|---|---|---|
| wc/me_plaster_brown | 21440 | - | lit | me_brown_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_metal_rust_02 | 18346 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_trim_metal_01 | 17346 | - | lit | me_trim_metal01_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_metal_rust_03 | 14546 | - | lit | me_metal_rusty03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_adobe_top_01 | 9919 | - | lit | me_adobe_top (DXT5 1024x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_woodplanks01 | 9859 | - | lit | me_wood_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_woodboard_01 | 9657 | - | lit | me_woodboard_01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall02 | 8389 | - | lit | ch_concretewall02_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster01 | 6476 | - | lit | plaster01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brick_02 | 6220 | - | lit | me_brick_col.02 (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_02 | 5631 | - | lit | me_plaster_02 (DXT1 512x512) | - / - | ok | - |
| wc/me_wire_black | 4714 | - | lit | me_wire_black (DXT1 256x32) | - / - | ok | - |
| wc/me_plaster_03 | 4372 | - | lit | me_plaster_03 (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_darkstain_01 | 4152 | yes | lit | me_decal_darkstain_01 (DXT1 512x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_cinderblock_wall2 | 3675 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodbeam_01 | 3059 | - | lit | me_wood_beam (DXT1 1024x64) | - / - | ok | - |
| wc/me_pinewood | 2924 | - | lit | me_pinewood_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_5 | 2779 | - | lit | ch_wallpaintchipped_5_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trash01 | 2613 | - | lit | trash01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); alpha from the vertex colours (down to 237) |
| wc/me_plaster_01 | 2478 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_roof_01 | 2202 | - | lit | me_roof (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall03 | 2038 | - | lit | ch_concretewall03_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster04 | 2020 | - | lit | ch_plaster04_col (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_dirt03_decal | 2006 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_brickwall_01 | 1921 | - | lit | me_brickwall_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_marketstall_canopy3_v02 | 1864 | - | lit | me_marketstall_canopy3_v02_col (DXT1 512x256) | - / - | ok | - |
| wc/me_sidewalk_dogbone | 1729 | - | lit | me_dogbone_walk (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_papers | 1625 | yes | lit | me_paper_debris_c (DXT5 512x512) | ge128 / - | ok | alpha from the vertex colours (down to 0) |
| wc/me_ground_dirt03 | 1499 | - | lit | me_ground_sand03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_conduit | 1454 | - | lit | me_trim_metal_conduit_col (DXT1 128x1024) | - / - | ok | - |
| wc/ch_asphalt01 | 1393 | - | lit | ch_asphalt01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_trim_stainlessteel_1 | 1391 | - | lit | ch_trim_stainlessteel_1_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall01 | 1261 | - | lit | ch_concretewall01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_white | 1237 | - | lit | me_white_plaster (DXT1 512x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_4 | 1015 | - | lit | ch_wallpaintchipped_4_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_tile_floor03 | 973 | - | lit | ch_tile_floor03_col (DXT1 256x256) | - / - | ok | - |
| wc/me_window_04 | 926 | - | lit | me_window4 (DXT1 256x256) | - / - | ok | - |
| wc/ch_wallpaintchipped_1 | 909 | - | lit | ch_wallpaintchipped_1_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brick_01 | 899 | - | lit | ,me_brick_01 (DXT1 256x256) | - / - | ok | - |
| wc/ch_concrete_01 | 893 | - | lit | ch_concrete01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_shutters_01 | 863 | - | lit | me_window_shutters_01_col (DXT1 256x512) | - / - | ok | - |
| wc/me_sidewalk_curb_whiteorange | 805 | - | lit | me_sidewalk_curb_whiteorange_color (DXT1 512x64) | - / - | ok | - |
| wc/me_toptrim | 798 | yes | lit | me_toptrim (DXT5 256x32) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sidewalk_01 | 711 | - | lit | me_sidewalk1 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_decal_adobe_bottom_01 | 664 | yes | lit | me_adobe_bottom (DXT5 1024x256) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_floor_02 | 647 | - | lit | me_floor_tile3 (DXT1 128x128) | - / - | ok | - |
| wc/me_door_11 | 587 | - | lit | me_door_11_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_asphaltcracks01_dec | 536 | yes | lit | ch_asphaltcracks01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_trim_stone01 | 462 | - | lit | ch_trim_stone01_col (DXT1 512x64) | - / - | ok | - |
| wc/me_door_rollup1 | 441 | - | lit | me_garagedoor1 (DXT1 512x512) | - / - | ok | - |
| wc/ch_concrete_strips01 | 439 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/ch_dec_darkstain_01 | 432 | yes | lit | ch_dec_darkstain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_ground_drygrass_dec | 431 | yes | lit | me_grass_dry_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_grass_02 | 395 | - | lit | ch_grass_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_stripes | 367 | - | lit | me_plaster_05_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_dec_darkstain_02 | 357 | yes | lit | ch_dec_darkstain_02 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ship_wall_stain5 | 320 | yes | lit | wall_stain5_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_window_02 | 309 | yes | lit | me_window2_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_stonefloor01 | 307 | - | lit | me_stonefloor01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_corrugated_01 | 303 | - | lit | ch_corrugated_01_col (DXT1 512x512) | - / - | ok | - |
| wc/hdrportal_lighten | 258 | - | lit | ,$white (engine) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; no colour map exported |
| wc/ch_plasterwall_long | 256 | - | lit | ch_plasterwall_long_col (DXT1 512x256) | - / - | ok | - |
| wc/me_stonewall_03 | 253 | - | lit | me_stone_wall_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_tile_floor02 | 252 | - | lit | ch_tile_floor02_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_ground_gravel02_decal | 251 | yes | lit | ch_ground_gravel02_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_glassdirt | 242 | - | lit | me_dirty_glass (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_railing_plaster | 235 | - | lit | me_railing_plaster (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_cinderblock_wall2_top | 228 | - | lit | me_cinderblock_wall02_t_col (DXT1 128x32) | - / - | ok | - |
| wc/ch_woodplank02 | 214 | - | lit | ch_dec_wood01_col (DXT5 512x512) | - / - | ok | - |
| wc/me_window_06 | 190 | - | lit | me_window_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_window_greendirty | 188 | - | lit | me_window_greendirty (DXT1 256x256) | - / - | ok | - |
| wc/me_windowfence | 174 | - | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_woodbeam_end_01 | 170 | - | lit | me_wood_beam_end (DXT1 64x64) | - / - | ok | - |
| wc/ch_dec_fallendeadleaves | 168 | yes | lit | ch_dec_fallendeadleaves_col (DXT3 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_cafe_seat | 164 | - | lit | me_cafeseat_col (DXT1 128x128) | - / - | ok | - |
| wc/me_wallvent_01 | 162 | yes | lit | me_wallvent1_col (DXT5 128x64) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_shutters_02 | 161 | - | lit | me_window_shutters_02_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_factory_diamondplate2 | 138 | - | lit | ch_factory_diamondplate2 (DXT1 256x256) | - / - | ok | - |
| wc/me_cargocontainerwhite_ext_wall | 128 | - | lit | me_cargocontainerwhite_ext_wall_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_darkstain_04 | 128 | yes | lit | me_decal_darkstain_06 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/com_black | 127 | - | lit | com_black (DXT1 4x4) | - / - | ok | - |
| wc/ch_tile_floor01 | 123 | - | lit | ch_tile_floor01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_bullet_holes01 | 117 | yes | lit | me_decal_bullet_holes_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_sidewalk_curb | 110 | - | lit | me_sidewalk_curb_color (DXT1 512x64) | - / - | ok | - |
| wc/me_graffiti08 | 107 | yes | lit | me_graffiti08 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_concrete_riverwall_paint | 104 | yes | lit | me_concrete_riverwall_paint_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 203) |
| wc/me_decal_darkstain_02 | 90 | yes | lit | me_decal_darkstain_04 (DXT1 256x64) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_window_dirty1 | 86 | - | lit | me_dirtywindow1 (DXT1 256x256) | - / - | ok | - |
| wc/me_door_06 | 78 | - | lit | me_door_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_ground_dirt02_decal | 70 | yes | lit | me_ground_sand02_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_archtrim01 | 69 | - | lit | me_archtrim01_col (DXT1 128x16) | - / - | ok | - |
| wc/me_plaster_03_dec | 69 | yes | lit | me_plaster_broken (DXT5 256x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_decal_darkstain_03 | 68 | yes | lit | me_decal_darkstain_05 (DXT1 256x64) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_decal_wallcorner_01 | 68 | yes | lit | me_decal_wallcorner_col (DXT5 256x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_flag2 | 66 | yes | lit | me_poster_flag2 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_03 | 64 | - | lit | me_window6 (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_plasterwall_06 | 61 | yes | lit | me_decal_plasterwall06 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_05 | 60 | - | lit | me_window5 (DXT1 256x512) | - / - | ok | - |
| wc/me_door_02 | 59 | - | lit | me_door_mosque (DXT1 256x512) | - / - | ok | - |
| wc/me_tile1 | 58 | - | lit | me_tilefloor1_col (DXT1 256x256) | - / - | ok | - |
| wc/me_door_04 | 55 | - | lit | me_door_narrow05 (DXT1 256x512) | - / - | ok | - |
| wc/me_clothes1 | 44 | - | lit | me_clothes1_col (DXT3 256x256) | ge128 / - | ok | - |
| wc/me_poster_unity | 42 | yes | lit | me_poster_unity (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_darkstain_05 | 36 | yes | lit | me_decal_darkstain_07 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_door_03 | 34 | - | lit | me_door_narrow03 (DXT1 256x512) | - / - | ok | - |
| wc/me_signs_02 | 34 | yes | lit | me_signs2 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/$default3d | 32 | - | lit | ,default (R8G8B8 16x16) | - / - | ok | - |
| wc/light_hotspot_warm | 32 | - | lit | hotspot1 (DXT5 128x128) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/me_fence_chainlink | 32 | - | lit | me_chainlink_fence_color#0 (DXT5 256x256) | ge128 / - | ok | - |
| wc/ch_grass_02_decal | 31 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_floor_concrete | 26 | - | lit | me_floor_concrete_c (DXT1 512x512) | - / - | ok | - |
| wc/me_sign_martyrsquare | 26 | yes | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_poster_missile_multiply | 24 | yes | lit | me_poster_missile (DXT5 128x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_decal_brick | 23 | yes | lit | me_decal_brick (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_05 | 23 | yes | lit | me_decal_plasterwall05 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graphitti_3 | 22 | yes | lit | me_graphitti_1 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_deathblow1 | 22 | yes | lit | me_poster_deathblow1 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_hairsalon | 22 | yes | lit | me_hair_salon (DXT5 256x128) | ge128 / - | ok | - |
| wc/ch_door_07 | 21 | - | lit | ch_door_07_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_arabgraffiti1 | 20 | yes | lit | me_martyr_square (DXT5 256x64) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_05 | 19 | - | lit | me_door_wide05 (DXT1 512x512) | - / - | ok | - |
| wc/me_poster_deathblow3 | 17 | yes | lit | me_poster_deathblow3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_01 | 16 | yes | lit | me_signs1 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_10 | 14 | - | lit | me_door_10_col (DXT1 256x512) | - / - | ok | - |
| wc/me_sign_clothingstore2 | 14 | - | lit | me_sign_clothing_store2 (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_plasterwall_04 | 14 | yes | lit | me_decal_plasterwall04 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_zayed_street | 14 | yes | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_decal_plasterwall_02 | 13 | yes | lit | me_decal_plasterwall02 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_door_13 | 12 | - | lit | ch_door_13_col#0 (DXT1 256x512) | - / - | ok | - |
| wc/me_windowfence_02 | 12 | - | lit | me_window_fence_col (DXT1 256x128) | - / - | ok | - |
| wc/com_light_switch_home_02 | 12 | yes | lit | com_light_switch_home_02_col (DXT5 64x64) | ge128 / - | ok | - |
| wc/ch_factory_floorgrate | 10 | - | lit | ch_factory_floorgrate (DXT3 128x128) | ge128 / - | ok | - |
| wc/me_sign_misc_store | 10 | yes | lit | me_sign_misc_store (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_pharmacy | 8 | - | lit | me_sign_pharmacy (DXT1 512x128) | - / - | ok | - |
| wc/me_sign_store_misc3 | 8 | - | lit | me_sign_store_orange (DXT1 1024x128) | - / - | ok | - |
| wc/me_decal_plasterwall_01 | 8 | yes | lit | me_decal_plasterwall01 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_03 | 8 | yes | lit | me_decal_plasterwall03 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_oilstain | 8 | yes | lit | me_decal_oil_stain_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_01 | 8 | yes | lit | me_window1_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_roseshop | 6 | - | lit | me_roseshop (DXT1 256x128) | ge128 / - | ok | - |
| wc/ch_dec_concrete02 | 6 | yes | lit | ch_dec_concrete02_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_kleenexad | 6 | yes | lit | me_kleenex_ad (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti24 | 6 | yes | lit | me_graffiti24 (DXT1 256x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_sign_arabiagulf_street | 6 | yes | lit | me_arabian_gulf_street (DXT5 256x64) | ge128 / - | ok | - |
| wc/ch_ceiling01 | 4 | - | lit | ch_ceiling01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_graffiti12 | 4 | yes | lit | me_graffiti12 (DXT3 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_flag1 | 4 | yes | lit | me_poster_flag1 (DXT3 128x256) | ge128 / one/invsrcalpha | ok | - |
| wc/me_sign_pharmacy2 | 4 | yes | lit | me_sign_pharmacy2 (DXT5 64x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_door_12 | 3 | - | lit | ch_door_12_col (DXT1 256x512) | - / - | ok | - |
| wc/kitchen_cabinet_01 | 2 | - | lit | kitchen_cabinet01_col (DXT1 256x256) | - / - | ok | - |
| wc/temp_muddy_water | 2 | - | lit | case64blue (DXT1 64x64) | gt0 / srcalpha/invsrcalpha | ok | alpha from the vertex colours (down to 80); blend srcalpha/invsrcalpha; water (own shader) |
| wc/me_graffiti03 | 2 | yes | lit | me_graffiti03 (DXT5 512x128) | ge128 / - | ok | - |
| wc/me_graffiti23 | 2 | yes | lit | me_graffiti25 (DXT1 512x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_signs_03 | 2 | yes | lit | me_signs3 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |

Script models:

| Model | Vertices | Triangles | Surfaces | Status | Issues |
|---|---|---|---|---|---|
| com_bomb_objective | 7502 | 4628 | 5 | ok | - |
| com_bomb_objective_d | 5568 | 3758 | 3 | ok | - |
| com_cellphone_on | 191 | 204 | 1 | ok | - |
| com_laptop_2_open | 396 | 284 | 2 | ok | mc/mtl_laptop_envu_screen: image reference resolved |
| com_plasticcase_beige_big | 3032 | 2388 | 1 | ok | - |
| mil_tntbomb_mp | 672 | 572 | 1 | ok | mc/mtl_tntbomb: material not in the zone extraction; mc/mtl_tntbomb: technique set: none |
| perc_juggernaut | 4 | 2 | 1 | ok | - |
| perc_stoppingpower | 4 | 2 | 1 | ok | - |
| prop_flag_neutral | 305 | 520 | 1 | ok | mc/mtl_flag_neutral: material not in the zone extraction; mc/mtl_flag_neutral: technique set: none |
| vehicle_80s_sedan1_brn_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_brn_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_brn_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_brn_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_brn_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_brn_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_brn_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_brn_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_brn_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_brn_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_brn_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_brn_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_green_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_green_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; mc/mtl_80s_econ_green: image reference NOT resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_green_door_lb | 142 | 86 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved; vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_green_door_lf | 135 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved; vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_green_door_rb | 132 | 80 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved; vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_green_door_rf | 158 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved; vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_green_hood | 89 | 80 | 2 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_light_lb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_lf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_mirror_l | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_mirror_r | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_trunk | 188 | 110 | 1 | ok | mc/mtl_80s_econ_green: image reference NOT resolved |
| vehicle_80s_sedan1_green_wheel_lf | 118 | 136 | 1 | ok | - |

</details>

<details><summary>mp_backlot_x: 153 static models, 137 world materials, 69 script models</summary>

Static models:

| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |
|---|---|---|---|---|---|---|---|---|---|
| aftermath_rebar_group_02 | 2 | 1 / 0 | 1 | 468 | 358 | 0.80-0.80 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| aftermath_rebar_group_03 | 5 | 1 / 0 | 1 | 413 | 334 | 0.80-0.80 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| bc_hesco_barrier_med | 13 | 3 / 0,2 | 2 | 301 | 336 | 1.00-1.00 | mc/mtl_hesco_barrier (lit, DXT1 512x512), mc/me_ground_sand1 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| bog_b_cinderblock_clutter | 41 | 1 / 0 | 1 | 120 | 84 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512) | ok | vertex colours (64 of 120 not white, rgb down to 157, alpha down to 255) |
| ch_bedframemetal_gray | 3 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_dinerboothchair | 10 | 4 / 0,3 | 1 | 340 | 378 | 1.00-1.00 | mc/mtl_dinerboothchair (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinerboothtable | 5 | 4 / 0,3 | 1 | 385 | 328 | 1.00-1.00 | mc/mtl_dinerboothtable (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinercounterchair | 4 | 4 / 0,3 | 1 | 955 | 1216 | 1.00-1.00 | mc/mtl_dinercounterchair (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_furniture_couch01 | 1 | 4 / 0,3 | 1 | 490 | 386 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (433 of 1228 not white, rgb down to 170, alpha down to 255) |
| ch_furniture_couch02 | 2 | 4 / 0,3 | 1 | 638 | 796 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (325 of 1462 not white, rgb down to 170, alpha down to 255) |
| ch_industrial_lamp_wall_off | 2 | 3 / 0,2 | 1 | 363 | 364 | 1.00-1.50 | mc/mtl_industrial_lamp_off (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_2 | 1 | 3 / 0,2 | 1 | 506 | 500 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_boxspring | 2 | 3 / 0,2 | 1 | 254 | 284 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_rubble_chunk01 | 27 | 1 / 0 | 2 | 46 | 36 | 0.70-1.30 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_rubble_chunk02 | 90 | 1 / 0 | 2 | 47 | 42 | 0.71-1.30 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_rubble_particleboard01 | 8 | 1 / 0 | 1 | 54 | 32 | 0.92-1.25 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_rubble_woodplank01 | 33 | 1 / 0 | 1 | 38 | 24 | 0.70-1.29 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_russian_table | 1 | 3 / 0,2 | 1 | 531 | 620 | 1.00-1.00 | mc/mtl_russian_table (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_sign_noentry | 1 | 1 / 0 | 1 | 40 | 20 | 1.00-1.00 | mc/mtl_ch_streetsigns (lit, DXT5 256x256) | ok | - |
| ch_washer_01 | 4 | 2 / 0,1 | 1 | 250 | 174 | 1.00-1.00 | mc/mtl_ch_washer_01 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| cobra_town_2story_house_01 | 4 | 2 / 0,1 | 1 | 186 | 122 | 1.00-1.00 | mc/mtl_cobra_town_2story_house_01 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| cobra_town_2story_motel | 1 | 3 / 0,2 | 1 | 824 | 500 | 1.00-1.00 | mc/mtl_cobra_town_2story_motel (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| com_barrel_blue_rust | 2 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_blue_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_corrosive_rust | 11 | 4 / 0,3 | 2 | 420 | 516 | 1.00-1.00 | mc/mtl_barrel_blue_rust (lit, DXT1 512x512), mc/mtl_corrosive2 (lit, -) | ok | 1 bones, 8 rigid vertex lists; mc/mtl_corrosive2: image reference resolved |
| com_barrel_piece2 | 7 | 3 / 0,2 | 1 | 711 | 440 | 1.00-2.00 | mc/mtl_barrel_d (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_barrel_white_rust | 14 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_white_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_bike | 11 | 4 / 0,3 | 1 | 2331 | 2242 | 1.00-1.00 | mc/mtl_bike (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_bike_destroyed | 1 | 4 / 0,3 | 1 | 2375 | 2338 | 1.00-1.00 | mc/mtl_bike (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_bottle1 | 1 | 2 / 0,1 | 1 | 154 | 156 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_cafe_chair | 4 | 3 / 0,2 | 1 | 288 | 160 | 1.00-1.00 | mc/mtl_cafe_chair (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_cafe_chair2 | 1 | 3 / 0,2 | 2 | 488 | 332 | 1.00-1.00 | mc/mtl_cafe_chair2 (lit, DXT1 256x256), mc/mtl_cafe_chair2_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_cafe_chair2_metal: image reference resolved; vertex colours (2 of 975 not white, rgb down to 224, alpha down to 255) |
| com_cafe_light_part1_on | 1 | 1 / 0 | 2 | 381 | 318 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256), mc/mtl_cafe_light_on (lit, -) | ok | 1 bones, 2 rigid vertex lists; mc/mtl_cafe_light_on: image reference resolved; vertex colours (95 of 381 not white, rgb down to 165, alpha down to 255) |
| com_cafe_table2 | 2 | 2 / 0,1 | 2 | 217 | 226 | 1.00-1.00 | mc/mtl_cafe_table2 (lit, DXT1 512x512), mc/mtl_cafe_table2_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table2_base: image reference resolved; vertex colours (201 of 366 not white, rgb down to 165, alpha down to 255) |
| com_cafe_wall_light_off | 22 | 1 / 0 | 1 | 202 | 166 | 2.00-2.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128) | ok | vertex colours (48 of 202 not white, rgb down to 191, alpha down to 255) |
| com_constructionrailingcornerbendout | 1 | 2 / 0,1 | 1 | 135 | 208 | 1.00-1.00 | mc/mtl_constructionrailingyellow (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists |
| com_constructionrailingendleft | 4 | 2 / 0,1 | 1 | 90 | 144 | 1.00-1.00 | mc/mtl_constructionrailingyellow (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists |
| com_constructionrailingendright | 3 | 2 / 0,1 | 1 | 90 | 144 | 1.00-1.00 | mc/mtl_constructionrailingyellow (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists |
| com_constructionrailinglong | 3 | 2 / 0,1 | 1 | 234 | 336 | 1.00-1.00 | mc/mtl_constructionrailingyellow (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists |
| com_constructionrailingmedium | 2 | 2 / 0,1 | 1 | 126 | 176 | 1.00-1.00 | mc/mtl_constructionrailingyellow (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists |
| com_constructionrailingshort | 3 | 2 / 0,1 | 1 | 72 | 96 | 1.00-1.00 | mc/mtl_constructionrailingyellow (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists |
| com_door_01_handleleft | 1 | 1 / 0 | 1 | 106 | 92 | 1.00-1.00 | mc/mtl_com_door_01_handleright (lit, DXT5 512x256) | ok | 2 bones, 1 rigid vertex lists |
| com_dresser_d | 1 | 1 / 0 | 1 | 244 | 128 | 1.00-1.00 | mc/mtl_furniture_piano01_d (lit, DXT1 512x512) | ok | - |
| com_electrical_pipe | 48 | 2 / 0,1 | 1 | 156 | 104 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (84 of 240 not white, rgb down to 0, alpha down to 255) |
| com_electrical_pipe_elbow | 4 | 2 / 0,1 | 1 | 99 | 76 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (43 of 142 not white, rgb down to 0, alpha down to 255) |
| com_ex_airconditioner | 73 | 2 / 0,1 | 1 | 611 | 396 | 1.00-1.00 | mc/mtl_ex_airconditioner (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (124 of 981 not white, rgb down to 197, alpha down to 255) |
| com_fire_extinguisher | 2 | 1 / 0 | 1 | 554 | 548 | 1.00-1.00 | mc/mtl_fire_extinguisher (lit, DXT1 512x512) | ok | - |
| com_fire_light | 2 | 3 / 0,2 | 1 | 200 | 190 | 1.00-1.00 | mc/mtl_fire_light (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_floodlight | 3 | 4 / 0,3 | 1 | 2038 | 1980 | 1.00-1.00 | mc/mtl_floodlight (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_folding_chair | 1 | 3 / 0,2 | 3 | 574 | 510 | 1.00-1.00 | mc/mtl_folding_chair (lit, DXT1 256x256) | ok | 5 bones, 12 rigid vertex lists |
| com_junktire | 1 | 3 / 0,2 | 1 | 692 | 512 | 1.00-1.00 | mc/mtl_tire (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (438 of 1110 not white, rgb down to 181, alpha down to 255) |
| com_junktire2 | 10 | 3 / 0,2 | 1 | 692 | 512 | 1.00-1.00 | mc/mtl_tire2 (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (438 of 1110 not white, rgb down to 181, alpha down to 255) |
| com_lightbox | 10 | 3 / 0,2 | 1 | 1112 | 910 | 0.25-1.20 | mc/mtl_lightbox_off (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_pallet | 2 | 3 / 0,2 | 1 | 496 | 260 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (314 of 816 not white, rgb down to 189, alpha down to 255) |
| com_pallet_2 | 7 | 3 / 0,2 | 1 | 546 | 286 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (240 of 892 not white, rgb down to 179, alpha down to 255) |
| com_pallet_stack | 1 | 3 / 0,2 | 1 | 1920 | 960 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (3086 of 5195 not white, rgb down to 177, alpha down to 255) |
| com_plastic_bucket | 13 | 4 / 0,3 | 2 | 495 | 394 | 1.50-1.50 | mc/mtl_plastic_bucket (lit, DXT1 256x256), mc/mtl_plastic_bucket_dirt (lit, DXT5 128x128) | ok | 1 bones, 8 rigid vertex lists; vertex colours (151 of 1000 not white, rgb down to 31, alpha down to 255) |
| com_restaurantceilinglamp_off | 3 | 4 / 0,3 | 1 | 499 | 708 | 1.00-1.00 | mc/mtl_restaurantceilinglamp_off (lit, DXT1 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_restaurantstainlessteelshelf_02 | 3 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_soup_can | 2 | 2 / 0,1 | 1 | 69 | 58 | 1.00-1.00 | mc/mtl_soup_can (lit, DXT1 256x128) | ok | 1 bones, 2 rigid vertex lists |
| com_steel_ladder | 2 | 3 / 0,2 | 1 | 422 | 296 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_steel_ladder_top | 3 | 4 / 0,3 | 1 | 324 | 228 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (7 of 660 not white, rgb down to 124, alpha down to 255) |
| com_steel_ladder_v2 | 1 | 3 / 0,2 | 1 | 315 | 228 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_trashbag2_green | 2 | 3 / 0,2 | 1 | 267 | 412 | 1.00-1.00 | mc/mtl_trashbag_green (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (67 of 889 not white, rgb down to 165, alpha down to 255) |
| com_trashcan_metal | 8 | 2 / 0,1 | 1 | 429 | 452 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (88 of 497 not white, rgb down to 92, alpha down to 255) |
| com_utility_light_off | 21 | 4 / 0,3 | 1 | 478 | 752 | 1.00-1.15 | mc/mtl_utility_light_off (lit, DXT1 128x256) | ok | 1 bones, 4 rigid vertex lists |
| com_water_heater | 3 | 3 / 0,2 | 1 | 990 | 650 | 1.00-1.00 | mc/mtl_com_water_heater (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank1 | 3 | 3 / 0,2 | 1 | 267 | 234 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (68 of 510 not white, rgb down to 194, alpha down to 255) |
| com_water_tank1_ladder | 3 | 2 / 0,1 | 1 | 240 | 120 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank1_stand | 3 | 3 / 0,2 | 1 | 672 | 320 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (257 of 1224 not white, rgb down to 175, alpha down to 255) |
| com_wheelbarrow | 1 | 4 / 0,3 | 1 | 762 | 820 | 1.00-1.00 | mc/mtl_wheelbarrow (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (471 of 2088 not white, rgb down to 144, alpha down to 255) |
| foliage_bush_big | 29 | 3 / 0,2 | 1 | 528 | 286 | 0.72-1.50 | mc/mtl_brush_toujanebigbushy (lit, DXT3 512x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_drygrass_squareclump | 258 | 1 / 0 | 1 | 30 | 10 | 0.70-1.30 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_grass_short_squareclumpshort | 42 | 1 / 0 | 1 | 30 | 10 | 0.71-1.27 | mc/mtl_newgrassgreen (lit, DXT3 256x256) | ok | vertex colours (30 of 30 not white, rgb down to 230, alpha down to 255) |
| foliage_litegrass_squareclump | 587 | 1 / 0 | 1 | 30 | 10 | 0.50-1.30 | mc/mtl_lightgrass (lit, DXT3 256x256) | ok | - |
| foliage_shrub_brownmid | 923 | 1 / 0 | 1 | 24 | 12 | 0.70-1.29 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (24 of 24 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_browntall | 6 | 1 / 0 | 1 | 32 | 16 | 1.00-1.00 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_group01 | 223 | 2 / 0,1 | 1 | 204 | 102 | 0.70-1.29 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (271 of 306 not white, rgb down to 118, alpha down to 255) |
| foliage_tree_palm_bushy_3_static | 50 | 4 / 0,3 | 3 | 2578 | 2692 | 0.25-1.00 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 12 rigid vertex lists; mc/mtl_palmtree_bark: image reference resolved; vertex colours (3980 of 5174 not white, rgb down to 133, alpha down to 255) |
| foliage_tree_river_birch_xl_a | 4 | 4 / 0,3 | 3 | 3367 | 1990 | 1.00-1.00 | mc/mtl_river_birch (lit, DXT3 1024x512), mc/mtl_river_birch_canopy (lit, -), mc/mtl_tree_shadow_caster (shadowcaster, DXT3 256x512) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_river_birch_canopy: image reference resolved; mc/mtl_tree_shadow_caster: shadow caster only (no colour pass); hidden |
| fx_me_brick_01 | 80 | None / 0,2 | 1 | 48 | 44 | 0.71-1.29 | mc/me_brick_01 (none, -) | ok | mc/me_brick_01: material not in the zone extraction; mc/me_brick_01: technique set: none |
| me_ac_big | 11 | 2 / 0,1 | 1 | 72 | 66 | 1.00-1.50 | mc/mtl_ac_big (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_ac_window | 41 | 3 / 0,2 | 1 | 92 | 56 | 0.75-1.00 | mc/mtl_ac_window (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists |
| me_antenna | 18 | 2 / 0,1 | 1 | 656 | 318 | 0.75-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (60 of 1016 not white, rgb down to 161, alpha down to 255) |
| me_antenna2 | 4 | 2 / 0,1 | 1 | 696 | 350 | 0.99-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| me_antenna3 | 10 | 2 / 0,1 | 1 | 684 | 324 | 0.80-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (40 of 1076 not white, rgb down to 179, alpha down to 255) |
| me_balcony_01 | 19 | 3 / 0,2 | 2 | 1289 | 1000 | 1.00-1.00 | mc/mtl_balcony_01 (lit, DXT1 512x256), mc/mtl_balcony_01_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_balcony_01_metal: image reference resolved |
| me_brick_wall_dest | 2 | 1 / 0 | 1 | 316 | 204 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (316 of 316 not white, rgb down to 227, alpha down to 255) |
| me_brick_wall_dest2 | 1 | 1 / 0 | 1 | 314 | 224 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (314 of 314 not white, rgb down to 227, alpha down to 255) |
| me_brickwallvert_dest2 | 1 | 1 / 0 | 1 | 287 | 188 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_cafesign | 1 | 1 / 0 | 1 | 227 | 150 | 1.00-1.00 | mc/mtl_me_cafesign (lit, DXT1 256x512) | ok | vertex colours (32 of 227 not white, rgb down to 166, alpha down to 255) |
| me_canopy_04 | 4 | 2 / 0,1 | 2 | 256 | 180 | 1.00-1.00 | mc/mtl_canopy03 (lit, DXT5 256x256), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 4 rigid vertex lists; vertex colours (120 of 380 not white, rgb down to 189, alpha down to 255) |
| me_canopy_2x4_1 | 10 | 2 / 0,1 | 1 | 276 | 218 | 1.00-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_2 | 21 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_3 | 9 | 2 / 0,1 | 1 | 468 | 376 | 1.00-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_4 | 8 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x5_1 | 1 | 1 / 0 | 1 | 292 | 234 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_1 | 13 | 1 / 0 | 1 | 264 | 176 | 1.00-1.50 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_2 | 24 | 1 / 0 | 1 | 208 | 148 | 1.20-1.20 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_folded_01 | 4 | 4 / 0,3 | 1 | 487 | 478 | 1.00-1.70 | mc/mtl_canopy_folded_01 (lit, DXT5 512x256) | ok | 1 bones, 4 rigid vertex lists |
| me_canopy_large1 | 3 | 3 / 0,2 | 1 | 360 | 304 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large1_dmgleft | 1 | 3 / 0,2 | 1 | 358 | 316 | 1.10-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large2 | 6 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large3 | 1 | 3 / 0,2 | 1 | 672 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large4 | 1 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large5 | 2 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_cargocontainersingleface | 2 | 4 / 0,3 | 2 | 5832 | 5120 | 1.00-1.00 | mc/mtl_cargocontainerlockingbar (lit, DXT1 128x512), mc/mtl_cargocontainerdoorhinge (lit, DXT1 64x64) | ok | 1 bones, 8 rigid vertex lists |
| me_chainlink_fence_pole | 16 | 3 / 0,2 | 1 | 239 | 226 | 1.00-1.00 | mc/mtl_chainlink_fence_pole (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| me_concrete_barrier | 3 | 3 / 0,2 | 1 | 222 | 204 | 1.00-1.00 | mc/mtl_barrier (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x4 | 16 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8 | 17 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8_v2 | 3 | 1 / 0 | 1 | 112 | 104 | 1.08-1.09 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | - |
| me_corrugated_metal4x4 | 12 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8 | 39 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.08 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8_v2 | 9 | 1 / 0 | 1 | 220 | 208 | 1.00-1.08 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | - |
| me_corrugated_metal4x8_v3 | 1 | 1 / 0 | 1 | 334 | 252 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | - |
| me_corrugated_metal4x8_v4 | 1 | 1 / 0 | 1 | 244 | 186 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | - |
| me_corrugated_metal8x8 | 25 | 3 / 0,2 | 1 | 432 | 420 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal8x8_v2 | 45 | 1 / 0 | 1 | 424 | 416 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | - |
| me_dumpster_close | 6 | 4 / 0,3 | 2 | 1100 | 658 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 2208 not white, rgb down to 80, alpha down to 255) |
| me_electricbox1 | 21 | 2 / 0,1 | 1 | 191 | 114 | 1.00-1.50 | mc/mtl_electric_box1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (132 of 261 not white, rgb down to 227, alpha down to 255) |
| me_electricbox2 | 13 | 3 / 0,2 | 1 | 166 | 128 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (100 of 352 not white, rgb down to 210, alpha down to 255) |
| me_electricbox3 | 1 | 2 / 0,1 | 1 | 126 | 104 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (68 of 174 not white, rgb down to 210, alpha down to 255) |
| me_electricbox4 | 43 | 3 / 0,2 | 1 | 180 | 96 | 1.00-1.50 | mc/mtl_electric_box3 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (126 of 306 not white, rgb down to 212, alpha down to 255) |
| me_fanceil1 | 7 | 3 / 0,2 | 1 | 246 | 212 | 1.00-1.00 | mc/mtl_fanceil (lit, DXT1 128x256) | ok | 1 bones, 3 rigid vertex lists |
| me_gas_pump | 1 | 3 / 0,2 | 1 | 1167 | 960 | 1.00-1.00 | mc/mtl_oil_pump (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (32 of 2477 not white, rgb down to 153, alpha down to 255) |
| me_iron_gate | 1 | 1 / 0 | 1 | 2520 | 1260 | 0.60-0.60 | mc/mtl_iron_gate (lit, DXT1 512x512) | ok | - |
| me_lightfluohang | 23 | 3 / 0,2 | 1 | 554 | 592 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang_on | 11 | 3 / 0,2 | 2 | 396 | 396 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512), mc/mtl_lightfluohang_on (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_lightfluohang_on: image reference resolved |
| me_market_canopy3 | 1 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_canopy7 | 4 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_umbrella_3 | 5 | 3 / 0,2 | 2 | 508 | 426 | 0.75-0.75 | mc/mtl_marketumbrella03 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_market_umbrella_6 | 2 | 3 / 0,2 | 2 | 508 | 426 | 0.75-1.00 | mc/mtl_marketumbrella06 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_plastic_crate1 | 1 | 1 / 0 | 1 | 104 | 60 | 1.00-1.00 | mc/mtl_plastic_crates (lit, DXT5 256x512) | ok | - |
| me_refrigerator2 | 4 | 3 / 0,2 | 1 | 587 | 448 | 1.00-1.00 | mc/mtl_refrigerator2 (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (620 of 1110 not white, rgb down to 205, alpha down to 255) |
| me_satellitedish | 20 | 3 / 0,2 | 1 | 1141 | 826 | 0.50-1.00 | mc/mtl_satellitedish (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_sign_deadend | 2 | 1 / 0 | 1 | 40 | 20 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_magazinestand | 1 | 1 / 0 | 1 | 136 | 80 | 1.43-1.43 | mc/mtl_me_magazinestand (lit, DXT1 128x256) | ok | - |
| me_sign_miscshopsign | 1 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/mtl_me_orangesign (lit, DXT1 512x128) | ok | - |
| me_sign_noentry | 1 | 1 / 0 | 1 | 41 | 22 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_shakar | 7 | 1 / 0 | 1 | 136 | 68 | 1.00-1.50 | mc/mtl_sign_shakar (lit, DXT1 512x128) | ok | - |
| me_stone_block01 | 123 | 1 / 0 | 1 | 30 | 16 | 0.92-1.00 | mc/mtl_stone_block01 (lit, DXT1 128x128) | ok | - |
| me_streetlight | 4 | 3 / 0,2 | 1 | 285 | 282 | 1.00-1.00 | mc/mtl_streetlight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_window_bars_02 | 66 | 1 / 0 | 1 | 384 | 200 | 1.00-1.00 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| me_window_bars_05 | 7 | 1 / 0 | 1 | 280 | 164 | 1.00-1.00 | mc/me_corrugated_metal01 (lit, DXT1 256x256) | ok | - |
| prop_misc_rock_large_02_ch_ground_dirt_02 | 4 | 4 / 0,3 | 1 | 118 | 206 | 0.40-0.77 | mc/mtl_misc_rock_large_02_ch_ground_dirt_02 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| vehicle_80s_sedan1_reddest | 6 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_red (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_sedan1_silv_door_lf | 1 | 3 / 0,2 | 1 | 135 | 94 | 1.00-1.00 | mc/mtl_80s_econ_silv (lit, DXT1 2048x1024) | ok | 4 bones, 3 rigid vertex lists; vertex colours (9 of 312 not white, rgb down to 184, alpha down to 255) |
| vehicle_80s_sedan1_silvdest | 4 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_silv (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_sedan1_yel_door_lf | 1 | 3 / 0,2 | 1 | 135 | 94 | 1.00-1.00 | mc/mtl_80s_econ_yel (lit, DXT1 2048x1024) | ok | 4 bones, 3 rigid vertex lists; vertex colours (9 of 312 not white, rgb down to 184, alpha down to 255) |
| vehicle_80s_sedan1_yeldest | 7 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_yel (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_wagon1_tan_door_rf | 1 | 3 / 0,2 | 1 | 155 | 108 | 1.00-1.00 | mc/mtl_80s_econ_tan (lit, DXT1 2048x1024) | ok | 4 bones, 3 rigid vertex lists; vertex colours (24 of 371 not white, rgb down to 184, alpha down to 255) |
| vehicle_bmp_dsty_static | 2 | 4 / 0,3 | 4 | 9575 | 6430 | 1.00-1.00 | mc/mtl_vehicle_bmp_dsty (lit, DXT1 2048x1024), mc/mtl_vehicle_bmp_track_dsty (lit, DXT5 256x128) | ok | 60 bones, 13 rigid vertex lists |
| vehicle_bulldozer | 1 | 4 / 0,3 | 3 | 7332 | 5800 | 1.00-1.00 | mc/mtl_bulldozer (lit, DXT1 1024x1024), mc/mtl_bulldozer_tread (lit, DXT1 256x256) | ok | 1 bones, 9 rigid vertex lists; vertex colours (8836 of 20258 not white, rgb down to 112, alpha down to 255) |

World materials:

| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |
|---|---|---|---|---|---|---|---|
| wc/me_metal_rust_02 | 24134 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodbeam_01 | 14546 | - | lit | me_wood_beam (DXT1 1024x64) | - / - | ok | - |
| wc/me_decal_adobe_top_01 | 12835 | - | lit | me_adobe_top (DXT5 1024x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_metal_rusty_02 | 12808 | - | lit | ch_metal_rusty_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_01 | 11095 | - | lit | me_trim_metal01_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_cinderblock_wall2 | 9904 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_corrugated_metal01 | 9000 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/ch_concretewall02 | 7982 | - | lit | ch_concretewall02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_wire_black | 7415 | - | lit | me_wire_black (DXT1 256x32) | - / - | ok | - |
| wc/me_pinewood | 6862 | - | lit | me_pinewood_col (DXT1 256x512) | - / - | ok | - |
| wc/me_woodboard_01 | 5878 | - | lit | me_woodboard_01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_dec_darkstain_01 | 5657 | yes | lit | ch_dec_darkstain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_woodplank02 | 5568 | - | lit | ch_dec_wood01_col (DXT5 512x512) | - / - | ok | - |
| wc/me_plaster_brown | 5362 | - | lit | me_brown_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_woodplanks01 | 4865 | - | lit | me_wood_01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster04 | 4811 | - | lit | ch_plaster04_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_adobe_bottom_01 | 4015 | - | lit | me_adobe_bottom (DXT5 1024x256) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_plaster_white | 3648 | - | lit | me_white_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_woodboard_02 | 3274 | - | lit | me_woodboard_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_i_beam | 3234 | - | lit | me_i_beam_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_floor_concrete | 3204 | - | lit | me_floor_concrete_c (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_03 | 3070 | - | lit | me_plaster_03 (DXT1 512x512) | - / - | ok | - |
| wc/me_door_rollup1 | 2972 | - | lit | me_garagedoor1 (DXT1 512x512) | - / - | ok | - |
| wc/me_stonewall_03 | 2951 | - | lit | me_stone_wall_col (DXT1 512x512) | - / - | ok | - |
| wc/me_woodbeam_end_01 | 2830 | - | lit | me_wood_beam_end (DXT1 64x64) | - / - | ok | - |
| wc/me_metal_rust_03 | 2701 | - | lit | - (-) | - / - | ok | image reference NOT resolved |
| wc/me_plaster_stripes | 2676 | - | lit | me_plaster_05_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/me_ground_dirt03 | 2407 | - | lit | me_ground_sand03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_asphalt_01 | 2370 | - | lit | me_asphalt_01 (DXT1 512x512) | - / - | ok | - |
| wc/com_stain_01 | 2148 | yes | lit | com_stain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_window_shutters_01 | 2103 | - | lit | me_window_shutters_01_col (DXT1 256x512) | - / - | ok | - |
| wc/me_plaster_02 | 1570 | - | lit | me_plaster_02 (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_papers | 1520 | yes | lit | me_paper_debris_c (DXT5 512x512) | ge128 / - | ok | alpha from the vertex colours (down to 0) |
| wc/me_decal_bullet_holes01 | 1507 | yes | lit | me_decal_bullet_holes_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_ground_dirt04_decal | 1486 | yes | lit | me_ground_sand04_col_decal (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_trim_metal_conduit | 1470 | - | lit | me_trim_metal_conduit_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_stonewall_01 | 1257 | - | lit | me_stonewall_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brickwall_01 | 961 | - | lit | me_brickwall_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_brick_01 | 851 | - | lit | ,me_brick_01 (DXT1 256x256) | - / - | ok | - |
| wc/ch_rubble01_decal | 818 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_roof_01 | 729 | - | lit | me_roof (DXT1 512x512) | - / - | ok | - |
| wc/ch_plasterwall_long | 717 | - | lit | ch_plasterwall_long_col (DXT1 512x256) | - / - | ok | - |
| wc/ch_grass_01_decal | 687 | - | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_cinderblock_wall2_top | 660 | - | lit | me_cinderblock_wall02_t_col (DXT1 128x32) | - / - | ok | - |
| wc/me_cargocontainer_exttrimtall | 570 | - | lit | me_cargocontainer_exttrimtall01_col (DXT1 64x512) | - / - | ok | - |
| wc/me_decal_darkstain_01 | 552 | yes | lit | me_decal_darkstain_01 (DXT1 512x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_ground_dirt03_decal | 471 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_ground_drygrass_dec | 470 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/ch_rubble_conc01_decal | 462 | yes | lit | ch_rubble_conc01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_trash01 | 417 | yes | lit | trash01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_tile_floor03 | 390 | - | lit | ch_tile_floor03_col (DXT1 256x256) | - / - | ok | - |
| wc/day_water_mud | 368 | - | lit | case64blue (DXT1 64x64) | gt0 / srcalpha/invsrcalpha | ok | alpha from the vertex colours (down to 18); blend srcalpha/invsrcalpha; water (own shader) |
| wc/me_plaster_03_dec | 334 | yes | lit | me_plaster_broken (DXT5 256x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_wallpaper_7 | 295 | - | lit | me_wallpaper_7_col (DXT1 512x512) | - / - | ok | - |
| wc/me_toptrim | 295 | yes | lit | me_toptrim (DXT5 256x32) | gt0 / one/invsrcalpha | ok | - |
| wc/me_cargocontainer_exteriorwall | 294 | - | lit | me_cargocontainerexteriorwall_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_shutters_02 | 290 | - | lit | me_window_shutters_02_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_wall_floor_destroyed | 285 | - | lit | ch_floor_broken02_col (DXT1 1024x64) | - / - | ok | - |
| wc/me_wallpaper1 | 250 | - | lit | me_wallpaper1_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_01 | 226 | - | lit | me_sidewalk1 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_ground_drygrass | 214 | - | lit | me_grass_dry_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_wallcorner_01 | 199 | yes | lit | me_decal_wallcorner_col (DXT5 256x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_03 | 194 | - | lit | me_window6 (DXT1 512x512) | - / - | ok | - |
| wc/me_clothes1 | 187 | - | lit | me_clothes1_col (DXT3 256x256) | ge128 / - | ok | - |
| wc/me_fence_chainlink | 186 | - | lit | me_chainlink_fence_color#0 (DXT5 256x256) | ge128 / - | ok | - |
| wc/me_railing_plaster | 186 | - | lit | me_railing_plaster (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_sidewalk_dogbone | 184 | - | lit | me_dogbone_walk (DXT1 512x512) | - / - | ok | - |
| wc/me_floor_02 | 168 | - | lit | me_floor_tile3 (DXT1 128x128) | - / - | ok | - |
| wc/ch_rubble01 | 144 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_window_greendirty | 144 | - | lit | me_window_greendirty (DXT1 256x256) | - / - | ok | - |
| wc/me_poster_deathblow3 | 144 | yes | lit | me_poster_deathblow3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_cargocontainer_exttrimcorner01 | 134 | - | lit | me_cargocontainer_exttrimcorner01_col (DXT1 64x64) | - / - | ok | - |
| wc/me_cargocontainer_exteriordoor | 128 | - | lit | me_cargocontainerexteriordoor_col (DXT1 512x512) | - / - | ok | - |
| wc/me_cargocontainer_top | 127 | - | lit | me_cargocontainertop_col (DXT1 512x512) | - / - | ok | - |
| wc/me_cargocontainer_exttrimcorner02 | 126 | - | lit | me_cargocontainer_exttrimcorner02_col (DXT1 64x64) | - / - | ok | - |
| wc/me_window_05 | 124 | - | lit | me_window5 (DXT1 256x512) | - / - | ok | - |
| wc/me_cargocontainerwhite_ext_wall | 118 | - | lit | me_cargocontainerwhite_ext_wall_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_woodpaint_white01 | 114 | - | lit | ch_woodpaint_white_col (DXT1 512x512) | - / - | ok | - |
| wc/hdrportal_lighten | 99 | - | lit | - (-) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; image reference resolved; no colour map exported |
| wc/me_window_06 | 98 | - | lit | me_window_06_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_wallwhitegreen01 | 91 | - | lit | ch_wallwhitegreen01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_windowfence | 89 | - | lit | me_windowfence (DXT3 256x512) | ge128 / - | ok | - |
| wc/com_black | 88 | - | lit | com_black (DXT1 4x4) | - / - | ok | - |
| wc/me_window_dirty1 | 87 | - | lit | me_dirtywindow1 (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_darkstain_02 | 84 | yes | lit | me_decal_darkstain_04 (DXT1 256x64) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_door_10 | 79 | - | lit | me_door_10_col (DXT1 256x512) | - / - | ok | - |
| wc/me_window_02 | 76 | yes | lit | me_window2_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_01 | 74 | - | lit | me_window1_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_04 | 74 | - | lit | me_window4 (DXT1 256x256) | - / - | ok | - |
| wc/me_door_06 | 71 | - | lit | me_door_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_door_07 | 62 | - | lit | me_door_07_col (DXT1 256x512) | - / - | ok | - |
| wc/me_poster_deathblow1 | 56 | yes | lit | me_poster_deathblow1 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_02 | 54 | yes | lit | me_decal_plasterwall02 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_windowslatbroke01_a | 48 | - | lit | ch_shutterbroke01_col (DXT5 256x512) | ge128 / - | ok | - |
| wc/ch_ground_gravel02_decal | 46 | yes | lit | ch_ground_gravel02_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_decal_plasterwall_01 | 44 | yes | lit | me_decal_plasterwall01 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_darkstain_04 | 40 | yes | lit | me_decal_darkstain_06 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_flag2 | 37 | yes | lit | me_poster_flag2 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_05 | 36 | yes | lit | me_decal_plasterwall05 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti12 | 35 | yes | lit | me_graffiti12 (DXT3 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_brick | 33 | yes | lit | me_decal_brick (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_01 | 30 | yes | lit | me_signs1 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_07 | 30 | yes | lit | me_window_07_col (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_windowfence_02 | 28 | - | lit | me_window_fence_col (DXT1 256x128) | - / - | ok | - |
| wc/me_graffiti02 | 28 | yes | lit | me_graffiti08 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_plaster_02_blend | 28 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/ch_wood01 | 26 | - | lit | ch_wood01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_graffiti05 | 26 | yes | lit | me_graffiti05 (DXT1 512x64) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_cargocontainer_exttrimwide | 24 | - | lit | me_cargocontainer_exttrimwide01_col (DXT1 512x64) | - / - | ok | - |
| wc/me_decal_radiator_fluid | 24 | yes | lit | me_decal_radiator_fluid_col (DXT3 256x256) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 54) |
| wc/me_graffiti13 | 22 | yes | lit | me_graffiti13 (DXT1 512x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ship_wall_stain5 | 22 | yes | lit | wall_stain5_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_door_04 | 20 | - | lit | me_door_narrow05 (DXT1 256x512) | - / - | ok | - |
| wc/me_graffiti06 | 20 | yes | lit | me_graffiti06 (DXT1 128x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graphitti_1 | 18 | yes | lit | me_graphitti_1 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_grass_01 | 17 | - | lit | ch_grass_col (DXT1 512x512) | - / - | ok | - |
| wc/me_graphitti_4 | 17 | yes | lit | - (-) | - / zero/srccolor | ok | blend zero/srccolor; image reference resolved |
| wc/$default3d | 16 | - | lit | ,default (R8G8B8 16x16) | - / - | ok | - |
| wc/me_decal_cargocontainersignage01 | 16 | yes | lit | me_cargocontainer_decalsignage01_col (DXT5 64x64) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 75) |
| wc/gfx_impact_concrete_rebar | 14 | yes | lit | impact_concrete_rebar_clr (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_misc_store | 14 | yes | lit | me_sign_misc_store (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_metal_garage_door_blue | 12 | - | lit | me_metal_garage_door_blue (DXT1 256x256) | - / - | ok | - |
| wc/me_tile2 | 12 | - | lit | me_tilefloor2_col (DXT1 256x256) | - / - | ok | - |
| wc/me_graffiti01 | 12 | yes | lit | me_graffiti16 (DXT1 128x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graffiti15 | 12 | yes | lit | me_graffiti15 (DXT3 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti23 | 12 | yes | lit | me_graffiti25 (DXT1 512x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_signs_03 | 12 | yes | lit | me_signs3 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_floor_metalgratingparallel | 11 | - | lit | me_floor_metalgratingparallel_col#0 (DXT3 512x512) | ge128 / - | ok | - |
| wc/me_signs_02 | 11 | yes | lit | me_signs2 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_store | 10 | - | lit | me_window_large (DXT1 128x256) | - / - | ok | - |
| wc/me_decal_cargocontainernumbers_03 | 8 | yes | lit | me_cargocontainer_decalnumbers03_col (DXT1 32x256) | - / one/one | ok | blend one/one |
| wc/me_decal_cargocontainertext_01 | 8 | yes | lit | me_cargocontainer_decal_text01_col (DXT1 64x512) | - / one/one | ok | blend one/one |
| wc/me_sign_pharmacy2 | 8 | yes | lit | me_sign_pharmacy2 (DXT5 64x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_06 | 7 | yes | lit | me_decal_plasterwall06 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_martyrsquare | 6 | yes | lit | me_martyr_square (DXT5 256x64) | ge128 / - | ok | - |
| wc/hdrportal_darken | 5 | - | lit | ,$white (engine) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; no colour map exported |
| wc/me_decal_plasterwall_04 | 2 | yes | lit | me_decal_plasterwall04 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |

Script models:

| Model | Vertices | Triangles | Surfaces | Status | Issues |
|---|---|---|---|---|---|
| com_bomb_objective | 7502 | 4628 | 5 | ok | - |
| com_bomb_objective_d | 5568 | 3758 | 3 | ok | - |
| com_cellphone_on | 191 | 204 | 1 | ok | - |
| com_laptop_2_open | 396 | 284 | 2 | ok | mc/mtl_laptop_envu_screen: image reference resolved |
| com_plasticcase_beige_big | 3032 | 2388 | 1 | ok | - |
| mil_tntbomb_mp | 672 | 572 | 1 | ok | mc/mtl_tntbomb: material not in the zone extraction; mc/mtl_tntbomb: technique set: none |
| perc_doubletap | 4 | 2 | 1 | ok | - |
| perc_slieghtofhand | 4 | 2 | 1 | ok | - |
| prop_flag_neutral | 305 | 520 | 1 | ok | mc/mtl_flag_neutral: material not in the zone extraction; mc/mtl_flag_neutral: technique set: none |
| vehicle_80s_sedan1_silv_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_silv_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_silv_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_silv_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_silv_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_silv_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_silv_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_silv_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_silv_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_silv_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_silv_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_yel_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_yel_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_yel_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_yel_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_yel_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_yel_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_yel_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_yel_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_yel_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_yel_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_yel_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_yel_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_yel_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_wagon1_brn_bumper_b | 125 | 110 | 1 | ok | - |
| vehicle_80s_wagon1_brn_bumper_f | 113 | 94 | 1 | ok | mc/mtl_80s_econdestroy_green_rubber: image reference resolved |
| vehicle_80s_wagon1_brn_destroyed | 3717 | 2820 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (6992 of 7408 not white) |
| vehicle_80s_wagon1_brn_destructible_mp | 5216 | 3800 | 47 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass: image reference resolved; vertex colours (3038 of 10287 not white) |
| vehicle_80s_wagon1_brn_door_lb | 141 | 88 | 1 | ok | vertex colours (141 of 318 not white) |
| vehicle_80s_wagon1_brn_door_lf | 155 | 108 | 1 | ok | vertex colours (27 of 391 not white) |
| vehicle_80s_wagon1_brn_door_rb | 143 | 88 | 1 | ok | vertex colours (135 of 308 not white) |
| vehicle_80s_wagon1_brn_door_rf | 155 | 108 | 1 | ok | vertex colours (24 of 371 not white) |
| vehicle_80s_wagon1_brn_hood | 93 | 86 | 2 | ok | - |
| vehicle_80s_wagon1_brn_light_lb | 13 | 8 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_lb_dam | 24 | 12 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_lf | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_lf_dam | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rb | 13 | 8 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rb_dam | 25 | 12 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rf | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rf_dam | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_mirror_l | 53 | 36 | 1 | ok | - |
| vehicle_80s_wagon1_brn_mirror_r | 53 | 36 | 1 | ok | - |
| vehicle_80s_wagon1_brndest | 3732 | 2952 | 2 | ok | vertex colours (7341 of 7640 not white) |

</details>

<details><summary>mp_crash: 165 static models, 133 world materials, 72 script models</summary>

Static models:

| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |
|---|---|---|---|---|---|---|---|---|---|
| aftermath_rebar_group_01 | 2 | 1 / 0 | 1 | 396 | 300 | 1.00-1.00 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| aftermath_rebar_group_02 | 2 | 1 / 0 | 1 | 468 | 358 | 1.00-1.00 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| bc_hesco_barrier_med | 11 | 3 / 0,2 | 2 | 301 | 336 | 1.00-1.00 | mc/mtl_hesco_barrier (lit, DXT1 512x512), mc/me_ground_sand1 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| bc_militarytent_wood_table | 3 | 2 / 0,1 | 1 | 248 | 124 | 1.00-1.00 | mc/mtl_outhouse (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (96 of 368 not white, rgb down to 197, alpha down to 255) |
| bog_b_cinderblock_clutter | 10 | 1 / 0 | 1 | 120 | 84 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512) | ok | vertex colours (64 of 120 not white, rgb down to 157, alpha down to 255) |
| ch_bedframemetal_gray | 1 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_bulletinpaperdecals_1 | 1 | 1 / 0 | 1 | 4 | 2 | 1.00-1.00 | mc/ch_bulletinboardpaperdecals_2 (lit, DXT5 512x512) | ok | - |
| ch_corkboard_metaltrim_4x8 | 1 | 3 / 0,2 | 1 | 86 | 40 | 1.00-1.00 | mc/mtl_corkboards (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_dinerboothchair | 6 | 4 / 0,3 | 1 | 340 | 378 | 1.00-1.00 | mc/mtl_dinerboothchair (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinerboothtable | 4 | 4 / 0,3 | 1 | 385 | 328 | 1.00-1.00 | mc/mtl_dinerboothtable (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinerboothtable_2 | 3 | 4 / 0,3 | 1 | 385 | 328 | 1.00-1.00 | mc/mtl_dinerboothtable (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_furniture_couch02 | 2 | 4 / 0,3 | 1 | 638 | 796 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (325 of 1462 not white, rgb down to 170, alpha down to 255) |
| ch_mailboxes | 2 | 3 / 0,2 | 1 | 174 | 126 | 1.00-1.00 | mc/mtl_mailbox (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_2 | 3 | 3 / 0,2 | 1 | 506 | 500 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_rubble_chunk02 | 561 | 1 / 0 | 2 | 47 | 42 | 0.70-1.30 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_street_wall_light_01_on | 1 | 3 / 0,2 | 2 | 385 | 276 | 1.00-1.00 | mc/mtl_street_light_02 (lit, DXT1 512x512), mc/mtl_street_light_bulb_02 (lit, DXT1 64x64) | ok | 1 bones, 6 rigid vertex lists |
| cobra_town_2story_house | 1 | 3 / 0,2 | 1 | 1332 | 834 | 1.00-1.00 | mc/mtl_cobra_town_2story_house (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| cobra_town_2story_house_01 | 18 | 2 / 0,1 | 1 | 186 | 122 | 1.00-1.00 | mc/mtl_cobra_town_2story_house_01 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| cobra_town_residential_6s | 16 | 3 / 0,2 | 1 | 5399 | 3356 | 0.50-0.50 | mc/mtl_cobra_town_residential_6s (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| com_airduct_c_90 | 21 | 1 / 0 | 2 | 182 | 192 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512), mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_c_scale | 18 | 1 / 0 | 1 | 28 | 24 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_c_t | 12 | 1 / 0 | 1 | 106 | 86 | 1.00-1.00 | mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | - |
| com_airduct_c_vent | 31 | 1 / 0 | 1 | 270 | 332 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (117 of 270 not white, rgb down to 170, alpha down to 255) |
| com_airduct_circle | 19 | 1 / 0 | 2 | 234 | 200 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512), mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_s_90 | 27 | 1 / 0 | 1 | 48 | 40 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_s_short | 33 | 1 / 0 | 1 | 64 | 32 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (12 of 64 not white, rgb down to 149, alpha down to 255) |
| com_airduct_s_tran_c | 32 | 1 / 0 | 1 | 24 | 16 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_square | 32 | 1 / 0 | 1 | 64 | 32 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (14 of 64 not white, rgb down to 149, alpha down to 255) |
| com_barrel_biohazard_rust | 3 | 4 / 0,3 | 2 | 420 | 516 | 1.00-1.00 | mc/mtl_barrel_white_rust (lit, DXT1 512x512), mc/mtl_biohazard2 (lit, -) | ok | 1 bones, 8 rigid vertex lists; mc/mtl_biohazard2: image reference resolved |
| com_barrel_blue_rust | 2 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_blue_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_green | 1 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_green (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_white_rust | 26 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_white_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_bottle1 | 1 | 2 / 0,1 | 1 | 154 | 156 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_cafe_chair | 1 | 3 / 0,2 | 1 | 288 | 160 | 1.00-1.00 | mc/mtl_cafe_chair (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_cafe_chair2 | 3 | 3 / 0,2 | 2 | 488 | 332 | 1.00-1.00 | mc/mtl_cafe_chair2 (lit, DXT1 256x256), mc/mtl_cafe_chair2_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_cafe_chair2_metal: image reference resolved; vertex colours (2 of 975 not white, rgb down to 224, alpha down to 255) |
| com_cafe_table2 | 1 | 2 / 0,1 | 2 | 217 | 226 | 1.00-1.00 | mc/mtl_cafe_table2 (lit, DXT1 512x512), mc/mtl_cafe_table2_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table2_base: image reference resolved; vertex colours (201 of 366 not white, rgb down to 165, alpha down to 255) |
| com_cafe_wall_light_off | 2 | 1 / 0 | 1 | 202 | 166 | 1.50-1.50 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128) | ok | vertex colours (48 of 202 not white, rgb down to 191, alpha down to 255) |
| com_dresser_d | 1 | 1 / 0 | 1 | 244 | 128 | 1.00-1.00 | mc/mtl_furniture_piano01_d (lit, DXT1 512x512) | ok | - |
| com_electrical_pipe | 6 | 2 / 0,1 | 1 | 156 | 104 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (84 of 240 not white, rgb down to 0, alpha down to 255) |
| com_ex_airconditioner | 56 | 2 / 0,1 | 1 | 611 | 396 | 1.00-1.20 | mc/mtl_ex_airconditioner (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (124 of 981 not white, rgb down to 197, alpha down to 255) |
| com_flashlight_off | 2 | 4 / 0,3 | 1 | 197 | 296 | 1.00-1.00 | mc/mtl_flashlight_off (lit, DXT1 256x256) | ok | 3 bones, 4 rigid vertex lists |
| com_floodlight | 20 | 4 / 0,3 | 1 | 2038 | 1980 | 1.00-1.00 | mc/mtl_floodlight (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_floodlight_on | 1 | 4 / 0,3 | 5 | 2074 | 2010 | 1.00-1.00 | mc/mtl_floodlight (lit, DXT1 512x512), mc/mtl_floodlight_on (lit, DXT1 64x64), mc/gfx_floodlight_beam_godray75 (emissive, R8G8B8 128x128), mc/gfx_spotlight_lenseflare_flare_a (emissive, DXT1 128x128), mc/gfx_floodlight_tightglow (emissive, -) | ok | 5 bones, 21 rigid vertex lists; mc/gfx_floodlight_beam_godray75: blend invdestcolor/one; mc/gfx_floodlight_beam_godray75: technique set: emissive; mc/gfx_floodlight_tightglow: blend invdestcolor/one; mc/gfx_floodlight_tightglow: image reference resolved; mc/gfx_floodlight_tightglow: technique set: emissive; mc/gfx_spotlight_lenseflare_flare_a: blend invdestcolor/one; mc/gfx_spotlight_lenseflare_flare_a: technique set: emissive; vertex colours (1135 of 3943 not white, rgb down to 36, alpha down to 255) |
| com_flower_pot01 | 18 | 3 / 0,2 | 2 | 286 | 284 | 1.00-1.50 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_large (lit, DXT1 512x128) | ok | 1 bones, 6 rigid vertex lists |
| com_flower_pot02 | 4 | 4 / 0,3 | 2 | 304 | 444 | 1.20-3.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_medium (lit, DXT1 512x128) | ok | 1 bones, 8 rigid vertex lists |
| com_gas_pipes01 | 2 | 4 / 0,3 | 1 | 1065 | 1088 | 1.00-1.00 | mc/mtl_gas_pipes (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_lamp_ornate_off | 4 | 2 / 0,1 | 1 | 418 | 306 | 1.00-1.00 | mc/mtl_lamp_ornate_off (lit, DXT5 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_lightbox | 14 | 3 / 0,2 | 1 | 1112 | 910 | 1.00-1.00 | mc/mtl_lightbox_off (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_milk_carton | 1 | 2 / 0,1 | 1 | 104 | 46 | 1.00-1.00 | mc/mtl_milk_carton (lit, DXT1 128x128) | ok | 1 bones, 2 rigid vertex lists |
| com_pail_metal1 | 1 | 3 / 0,2 | 1 | 418 | 344 | 1.00-1.00 | mc/mtl_metal_pail (lit, DXT1 128x128) | ok | 1 bones, 3 rigid vertex lists; vertex colours (52 of 596 not white, rgb down to 117, alpha down to 255) |
| com_pallet_2 | 2 | 3 / 0,2 | 1 | 546 | 286 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (240 of 892 not white, rgb down to 179, alpha down to 255) |
| com_pallet_stack | 4 | 3 / 0,2 | 1 | 1920 | 960 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (3086 of 5195 not white, rgb down to 177, alpha down to 255) |
| com_pipe_4_coupling_metal | 4 | 2 / 0,1 | 1 | 360 | 288 | 1.65-1.65 | mc/mtl_pipes (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_potted_plant01 | 8 | 3 / 0,2 | 1 | 418 | 374 | 1.00-1.50 | mc/mtl_potted_plant01 (lit, DXT5 256x512) | ok | 1 bones, 3 rigid vertex lists |
| com_potted_plant02 | 10 | 4 / 0,3 | 1 | 277 | 294 | 1.00-2.00 | mc/mtl_potted_plant02 (lit, DXT3 128x512) | ok | 1 bones, 4 rigid vertex lists |
| com_potted_plant03 | 2 | 3 / 0,2 | 1 | 237 | 264 | 2.00-2.50 | mc/mtl_potted_plant03 (lit, DXT3 128x256) | ok | 1 bones, 3 rigid vertex lists |
| com_restaurantchair_1 | 8 | 4 / 0,3 | 1 | 1180 | 1750 | 1.00-1.00 | mc/mtl_restaurant_chair (lit, DXT1 512x512) | ok | 2 bones, 4 rigid vertex lists |
| com_restaurantchair_2 | 5 | 4 / 0,3 | 1 | 1180 | 1750 | 1.00-1.00 | mc/mtl_restaurant_chair (lit, DXT1 512x512) | ok | 2 bones, 4 rigid vertex lists |
| com_restaurantkitchentable_1 | 1 | 3 / 0,2 | 1 | 432 | 320 | 1.00-1.00 | mc/mtl_restaurantkitchentables (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_restaurantkitchentable_4 | 1 | 3 / 0,2 | 1 | 432 | 320 | 1.00-1.00 | mc/mtl_restaurantkitchentables (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_restaurantkitchenvent | 1 | 1 / 0 | 1 | 38 | 22 | 1.00-1.00 | mc/mtl_restaurantkitchenvent (lit, DXT1 512x512) | ok | - |
| com_restaurantstainlessteelshelf_02 | 10 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstove | 2 | 3 / 0,2 | 1 | 662 | 576 | 1.00-1.00 | mc/mtl_restaurantstove (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (40 of 1400 not white, rgb down to 82, alpha down to 255) |
| com_restaurantstovewithburner | 1 | 4 / 0,3 | 1 | 2044 | 1422 | 1.00-1.00 | mc/mtl_restaurantstove (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (100 of 3679 not white, rgb down to 51, alpha down to 255) |
| com_roofvent1 | 1 | 3 / 0,2 | 1 | 176 | 164 | 1.00-1.00 | mc/mtl_roofvent (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_signal_light_pole | 2 | 1 / 0 | 5 | 625 | 586 | 1.00-1.00 | mc/mtl_signal_01 (lit, DXT1 256x256), mc/mtl_signal_02 (lit, DXT1 128x512), mc/mtl_signal_03 (lit, DXT1 256x256), mc/mtl_signal_05 (lit, DXT1 256x256), mc/mtl_signal_08 (lit, DXT5 256x256) | ok | 1 bones, 5 rigid vertex lists |
| com_soup_can | 2 | 2 / 0,1 | 1 | 69 | 58 | 1.00-1.00 | mc/mtl_soup_can (lit, DXT1 256x128) | ok | 1 bones, 2 rigid vertex lists |
| com_steel_ladder | 4 | 3 / 0,2 | 1 | 422 | 296 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_steel_ladder_top | 4 | 4 / 0,3 | 1 | 324 | 228 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (7 of 660 not white, rgb down to 124, alpha down to 255) |
| com_trashcan_metal | 12 | 2 / 0,1 | 1 | 429 | 452 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (88 of 497 not white, rgb down to 92, alpha down to 255) |
| com_tv1 | 10 | 3 / 0,2 | 1 | 287 | 240 | 1.00-1.00 | mc/mtl_television1 (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists; vertex colours (232 of 510 not white, rgb down to 191, alpha down to 255) |
| com_utility_light_off | 11 | 4 / 0,3 | 1 | 478 | 752 | 1.00-1.00 | mc/mtl_utility_light_off (lit, DXT1 128x256) | ok | 1 bones, 4 rigid vertex lists |
| com_water_tank1 | 2 | 3 / 0,2 | 1 | 267 | 234 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (68 of 510 not white, rgb down to 194, alpha down to 255) |
| com_water_tank1_ladder | 2 | 2 / 0,1 | 1 | 240 | 120 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank1_stand | 2 | 3 / 0,2 | 1 | 672 | 320 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (257 of 1224 not white, rgb down to 175, alpha down to 255) |
| com_water_tank2 | 3 | 3 / 0,2 | 1 | 367 | 302 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank2_ladder | 3 | 2 / 0,1 | 1 | 192 | 96 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank2_stand | 3 | 2 / 0,1 | 1 | 720 | 344 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tower | 1 | 3 / 0,2 | 2 | 4253 | 2310 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024), mc/mtl_water_tower2 (lit, DXT3 512x128) | ok | 1 bones, 6 rigid vertex lists |
| foliage_bush_big | 4 | 3 / 0,2 | 1 | 528 | 286 | 0.80-1.00 | mc/mtl_brush_toujanebigbushy (lit, DXT3 512x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_bush_big_mp | 22 | 3 / 0,2 | 1 | 528 | 286 | 0.79-1.24 | mc/mtl_brush_toujanebigbushy (lit, DXT3 512x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_drygrass_squareclump_mp | 1275 | 1 / 0 | 1 | 30 | 10 | 0.70-2.00 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_hedge_wall_1 | 2 | 3 / 0,2 | 1 | 121 | 46 | 1.00-1.00 | mc/mtl_hedgewall_all (lit, DXT3 1024x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_shrub_brownmid | 450 | 1 / 0 | 1 | 24 | 12 | 0.70-1.50 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (24 of 24 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_brownshort | 22 | 1 / 0 | 1 | 12 | 6 | 0.89-1.11 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (12 of 12 not white, rgb down to 86, alpha down to 255) |
| foliage_shrub_browntall | 20 | 1 / 0 | 1 | 32 | 16 | 0.94-1.00 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_group01 | 22 | 2 / 0,1 | 1 | 204 | 102 | 0.73-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (271 of 306 not white, rgb down to 118, alpha down to 255) |
| foliage_tree_palm_bushy_3_static | 42 | 4 / 0,3 | 3 | 2578 | 2692 | 0.70-1.00 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 12 rigid vertex lists; mc/mtl_palmtree_bark: image reference resolved; vertex colours (3980 of 5174 not white, rgb down to 133, alpha down to 255) |
| foliage_tree_river_birch_lg_b | 3 | 4 / 0,3 | 3 | 2832 | 1796 | 1.00-1.00 | mc/mtl_river_birch_canopy (lit, -), mc/mtl_river_birch (lit, DXT3 1024x512), mc/mtl_tree_shadow_caster (shadowcaster, DXT3 256x512) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_river_birch_canopy: image reference resolved; mc/mtl_tree_shadow_caster: shadow caster only (no colour pass); hidden |
| foliage_tree_river_birch_med_a | 10 | 4 / 0,3 | 3 | 1767 | 1110 | 0.70-1.00 | mc/mtl_river_birch (lit, DXT3 1024x512), mc/mtl_river_birch_canopy (lit, -), mc/mtl_tree_shadow_caster (shadowcaster, DXT3 256x512) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_river_birch_canopy: image reference resolved; mc/mtl_tree_shadow_caster: shadow caster only (no colour pass); hidden |
| foliage_tree_river_birch_xl_a | 8 | 4 / 0,3 | 3 | 3367 | 1990 | 0.98-1.30 | mc/mtl_river_birch (lit, DXT3 1024x512), mc/mtl_river_birch_canopy (lit, -), mc/mtl_tree_shadow_caster (shadowcaster, DXT3 256x512) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_river_birch_canopy: image reference resolved; mc/mtl_tree_shadow_caster: shadow caster only (no colour pass); hidden |
| fx_me_brick_01 | 219 | None / 0,2 | 1 | 48 | 44 | 0.70-1.29 | mc/me_brick_01 (none, -) | ok | mc/me_brick_01: material not in the zone extraction; mc/me_brick_01: technique set: none |
| me_ac_big | 41 | 2 / 0,1 | 1 | 72 | 66 | 1.00-2.00 | mc/mtl_ac_big (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_ac_window | 18 | 3 / 0,2 | 1 | 92 | 56 | 0.70-1.70 | mc/mtl_ac_window (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists |
| me_antenna | 31 | 2 / 0,1 | 1 | 656 | 318 | 0.73-1.15 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (60 of 1016 not white, rgb down to 161, alpha down to 255) |
| me_antenna2 | 28 | 2 / 0,1 | 1 | 696 | 350 | 0.70-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| me_antenna3 | 25 | 2 / 0,1 | 1 | 684 | 324 | 0.80-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (40 of 1076 not white, rgb down to 179, alpha down to 255) |
| me_balcony_01 | 19 | 3 / 0,2 | 2 | 1289 | 1000 | 0.75-1.00 | mc/mtl_balcony_01 (lit, DXT1 512x256), mc/mtl_balcony_01_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_balcony_01_metal: image reference resolved |
| me_balcony_railing_02 | 19 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/me_corrugated_metal01 (lit, DXT1 256x256) | ok | - |
| me_brick_wall_dest | 4 | 1 / 0 | 1 | 316 | 204 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (316 of 316 not white, rgb down to 227, alpha down to 255) |
| me_brick_wall_dest2 | 9 | 1 / 0 | 1 | 314 | 224 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (314 of 314 not white, rgb down to 227, alpha down to 255) |
| me_brickwallhorz_dest | 7 | 1 / 0 | 1 | 109 | 86 | 1.00-1.00 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (109 of 109 not white, rgb down to 207, alpha down to 255) |
| me_brickwallhorz_dest2 | 7 | 1 / 0 | 1 | 152 | 128 | 1.00-1.00 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (152 of 152 not white, rgb down to 207, alpha down to 255) |
| me_brickwallvert_dest | 5 | 1 / 0 | 1 | 342 | 236 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_brickwallvert_dest2 | 10 | 1 / 0 | 1 | 287 | 188 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_cafesign | 1 | 1 / 0 | 1 | 227 | 150 | 1.00-1.00 | mc/mtl_me_cafesign (lit, DXT1 256x512) | ok | vertex colours (32 of 227 not white, rgb down to 166, alpha down to 255) |
| me_canopy_04 | 4 | 2 / 0,1 | 2 | 256 | 180 | 1.00-1.00 | mc/mtl_canopy03 (lit, DXT5 256x256), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 4 rigid vertex lists; vertex colours (120 of 380 not white, rgb down to 189, alpha down to 255) |
| me_canopy_2x4_1 | 2 | 2 / 0,1 | 1 | 276 | 218 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_2 | 3 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_3 | 66 | 2 / 0,1 | 1 | 468 | 376 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_4 | 2 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x5_1 | 2 | 1 / 0 | 1 | 292 | 234 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_1 | 9 | 1 / 0 | 1 | 264 | 176 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_large1 | 9 | 3 / 0,2 | 1 | 360 | 304 | 1.00-1.20 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large4 | 1 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_chainlink_fence_pole | 41 | 3 / 0,2 | 1 | 239 | 226 | 1.00-1.00 | mc/mtl_chainlink_fence_pole (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| me_concrete_barrier | 15 | 3 / 0,2 | 1 | 222 | 204 | 1.00-1.00 | mc/mtl_barrier (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8 | 37 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8 | 21 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal8x8 | 30 | 3 / 0,2 | 1 | 432 | 420 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_dumpster_close | 7 | 4 / 0,3 | 2 | 1100 | 658 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 2208 not white, rgb down to 80, alpha down to 255) |
| me_electricbox1 | 6 | 2 / 0,1 | 1 | 191 | 114 | 1.00-1.50 | mc/mtl_electric_box1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (132 of 261 not white, rgb down to 227, alpha down to 255) |
| me_electricbox2 | 17 | 3 / 0,2 | 1 | 166 | 128 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (100 of 352 not white, rgb down to 210, alpha down to 255) |
| me_electricbox3 | 6 | 2 / 0,1 | 1 | 126 | 104 | 1.00-2.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (68 of 174 not white, rgb down to 210, alpha down to 255) |
| me_electricbox4 | 17 | 3 / 0,2 | 1 | 180 | 96 | 1.00-1.00 | mc/mtl_electric_box3 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (126 of 306 not white, rgb down to 212, alpha down to 255) |
| me_fanceil1 | 4 | 3 / 0,2 | 1 | 246 | 212 | 1.00-1.00 | mc/mtl_fanceil (lit, DXT1 128x256) | ok | 1 bones, 3 rigid vertex lists |
| me_hanging_clothes_sheet_white | 4 | 2 / 0,1 | 1 | 160 | 200 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_sweater_brown | 3 | 2 / 0,1 | 1 | 168 | 150 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_tank_pink | 3 | 2 / 0,1 | 1 | 166 | 148 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_tshirt_striped | 3 | 2 / 0,1 | 1 | 157 | 156 | 1.00-1.00 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_lightfluohang | 21 | 3 / 0,2 | 1 | 554 | 592 | 0.84-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang_on | 10 | 3 / 0,2 | 2 | 396 | 396 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512), mc/mtl_lightfluohang_on (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_lightfluohang_on: image reference resolved |
| me_market_umbrella_3 | 3 | 3 / 0,2 | 2 | 508 | 426 | 0.75-0.75 | mc/mtl_marketumbrella03 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_mosque_tower02 | 2 | 2 / 0,1 | 5 | 1060 | 672 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512), mc/ch_concrete_strips01 (lit, DXT1 512x512), mc/me_windowfence (lit, DXT3 256x512), mc/me_cargocontainergreen_roof (lit, DXT1 512x512), mc/me_plaster_01 (lit, DXT1 512x512) | ok | 1 bones, 10 rigid vertex lists |
| me_phonebooth | 4 | 2 / 0,1 | 1 | 330 | 260 | 1.00-1.00 | mc/mtl_phonebooth (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_phonebooth_phone | 8 | 3 / 0,2 | 1 | 325 | 308 | 1.00-1.00 | mc/mtl_phonebooth_phone (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| me_rebar01 | 5 | 1 / 0 | 1 | 314 | 240 | 1.00-1.00 | mc/mtl_rebar01 (lit, DXT1 16x128) | ok | vertex colours (160 of 314 not white, rgb down to 137, alpha down to 255) |
| me_rebar02 | 2 | 1 / 0 | 1 | 286 | 208 | 1.00-1.00 | mc/mtl_rebar01 (lit, DXT1 16x128) | ok | vertex colours (147 of 286 not white, rgb down to 137, alpha down to 255) |
| me_refrigerator | 11 | 3 / 0,2 | 1 | 591 | 466 | 1.00-1.00 | mc/mtl_refrigerator (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (540 of 1078 not white, rgb down to 205, alpha down to 255) |
| me_roof_sign_01 | 2 | 1 / 0 | 3 | 891 | 820 | 1.00-1.00 | mc/me_i_beam (lit, DXT1 128x1024), mc/me_pinewood (lit, DXT1 256x512), mc/me_sign_hairsalon (lit, DXT5 256x128) | ok | 1 bones, 3 rigid vertex lists |
| me_roof_sign_02 | 2 | 1 / 0 | 3 | 1043 | 524 | 1.00-1.00 | mc/me_metal_rust_02 (lit, DXT1 512x512), mc/me_pinewood (lit, DXT1 256x512), mc/me_sign_roseshop (lit, DXT1 256x128) | ok | 1 bones, 3 rigid vertex lists |
| me_satellitedish | 32 | 3 / 0,2 | 1 | 1141 | 826 | 0.70-1.50 | mc/mtl_satellitedish (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_sign_crosswalk | 2 | 1 / 0 | 1 | 38 | 18 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_locksmith2 | 1 | 1 / 0 | 1 | 100 | 76 | 1.50-1.50 | mc/mtl_me_locksmith (lit, DXT1 256x256) | ok | - |
| me_sign_pastryshop | 1 | 1 / 0 | 1 | 312 | 156 | 1.00-1.00 | mc/mtl_me_pastryshop (lit, DXT1 256x128) | ok | vertex colours (32 of 312 not white, rgb down to 207, alpha down to 255) |
| me_sign_shakar | 4 | 1 / 0 | 1 | 136 | 68 | 1.00-1.00 | mc/mtl_sign_shakar (lit, DXT1 512x128) | ok | - |
| me_sign_stop | 1 | 1 / 0 | 1 | 40 | 20 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_teeth1 | 1 | 1 / 0 | 1 | 104 | 52 | 1.00-1.00 | mc/mtl_me_sign_teeth (lit, DXT1 256x256) | ok | - |
| me_stone_block03 | 65 | 1 / 0 | 1 | 34 | 30 | 0.71-1.30 | mc/mtl_stone_block01 (lit, DXT1 128x128) | ok | - |
| me_streetlight | 2 | 3 / 0,2 | 1 | 285 | 282 | 1.00-1.00 | mc/mtl_streetlight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_streetlightdual | 3 | 3 / 0,2 | 1 | 345 | 348 | 1.00-1.00 | mc/mtl_streetlight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_streetlightlone_on | 2 | 3 / 0,2 | 2 | 107 | 90 | 0.60-0.60 | mc/mtl_streetlight (lit, DXT1 256x512), mc/mtl_streetlight_on (lit, DXT1 256x512) | ok | 1 bones, 6 rigid vertex lists |
| me_supermarket_sign | 1 | 1 / 0 | 1 | 64 | 32 | 1.50-1.50 | mc/mtl_supermarket_sign (lit, DXT1 256x256) | ok | - |
| me_telegraphpole | 16 | 3 / 0,2 | 1 | 772 | 506 | 1.00-1.00 | mc/mtl_telegraph_pole (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (818 of 1662 not white, rgb down to 161, alpha down to 255) |
| me_transmitting_tower | 1 | 3 / 0,2 | 3 | 9988 | 5398 | 0.90-0.90 | mc/mtl_transmitting_tower2 (lit, DXT5 1024x128), mc/mtl_transmitting_tower (lit, DXT1 512x512) | ok | 1 bones, 8 rigid vertex lists; vertex colours (7185 of 21075 not white, rgb down to 187, alpha down to 255) |
| mil_sandbag_desert_curved | 1 | 3 / 0,2 | 1 | 1374 | 1702 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_end_left | 7 | 3 / 0,2 | 1 | 478 | 594 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_end_right | 7 | 3 / 0,2 | 1 | 517 | 580 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_short | 7 | 3 / 0,2 | 1 | 373 | 528 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_single_bent | 2 | 3 / 0,2 | 1 | 237 | 354 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_single_flat | 5 | 3 / 0,2 | 1 | 157 | 236 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| vehicle_80s_sedan1_greendest | 3 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_green (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_ch46e_damaged_front_piece | 1 | 4 / 0,3 | 4 | 9247 | 7502 | 1.00-1.00 | mc/mtl_ch46e_damaged_glass (lit, DXT5 512x256), mc/mtl_ch46e_body_damaged (lit, DXT1 2048x2048), mc/mtl_ch46e_destroyed_decal (lit, DXT3 2048x512) | ok | 1 bones, 14 rigid vertex lists; vertex colours (303 of 22192 not white, rgb down to 0, alpha down to 255) |
| vehicle_ch46e_damaged_rear_piece | 1 | 4 / 0,3 | 5 | 12497 | 10110 | 1.00-1.00 | mc/mtl_ch46e_damaged_glass (lit, DXT5 512x256), mc/mtl_ch46e_body_damaged (lit, DXT1 2048x2048), mc/mtl_ch46e_destroyed_decal (lit, DXT3 2048x512) | ok | 1 bones, 14 rigid vertex lists; vertex colours (475 of 26423 not white, rgb down to 0, alpha down to 255) |
| vehicle_pickup_technical_destroyed | 3 | 4 / 0,3 | 7 | 8048 | 7286 | 1.00-1.00 | mc/mtl_vehicle_truck_destroyed (lit, DXT1 2048x1024), mc/mtl_vehicle_pickup_glass_destroyed (lit, DXT5 256x256), mc/mtl_vehicle_truck_destroyed_tyres (lit, -) | ok | 28 bones, 31 rigid vertex lists; mc/mtl_vehicle_truck_destroyed_tyres: image reference resolved |

World materials:

| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |
|---|---|---|---|---|---|---|---|
| wc/me_metal_rust_02 | 17439 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_corrugated_metal01 | 13038 | - | lit | - (-) | - / - | ok | image reference NOT resolved |
| wc/me_decal_adobe_top_01 | 6747 | - | lit | me_adobe_top (DXT5 1024x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_wire_black | 6504 | - | lit | me_wire_black (DXT1 256x32) | - / - | ok | - |
| wc/ch_concretewall02 | 6245 | - | lit | ch_concretewall02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_cinderblock_wall2 | 5178 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodboard_01 | 4251 | - | lit | me_woodboard_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_woodbeam_01 | 4182 | - | lit | me_wood_beam (DXT1 1024x64) | - / - | ok | - |
| wc/me_concrete_dest1 | 4005 | - | lit | - (-) | - / - | ok | image reference NOT resolved |
| wc/me_woodplanks01 | 3465 | - | lit | me_wood_01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster01 | 3325 | - | lit | plaster01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_brown | 3082 | - | lit | me_brown_plaster (DXT1 512x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_5 | 2438 | - | lit | ch_wallpaintchipped_5_col (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_dirt03_decal | 2111 | - | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/ch_woodplank02 | 1834 | - | lit | ch_dec_wood01_col (DXT5 512x512) | - / - | ok | - |
| wc/me_ground_dirt03 | 1692 | - | lit | me_ground_sand03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trash01 | 1599 | yes | lit | trash01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_plaster_white | 1536 | - | lit | me_white_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_01 | 1453 | - | lit | me_trim_metal01_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_plaster_02 | 1397 | - | lit | me_plaster_02 (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster04 | 1345 | - | lit | ch_plaster04_col (DXT1 512x512) | - / - | ok | - |
| wc/me_floor_concrete | 1163 | - | lit | me_floor_concrete_c (DXT1 512x512) | - / - | ok | - |
| wc/me_asphalt_01 | 1130 | - | lit | me_asphalt_01 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_roof_01 | 939 | - | lit | me_roof (DXT1 512x512) | - / - | ok | - |
| wc/me_brickwall_01 | 931 | - | lit | me_brickwall_01 (DXT1 512x512) | - / - | ok | - |
| wc/ch_plasterwall_long | 773 | - | lit | ch_plasterwall_long_col (DXT1 512x256) | - / - | ok | - |
| wc/ch_counterwall_1 | 715 | - | lit | ch_counterwall_1_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_wall_floor_destroyed | 709 | - | lit | ch_floor_broken02_col (DXT1 1024x64) | - / - | ok | - |
| wc/me_floor_02 | 643 | - | lit | me_floor_tile3 (DXT1 128x128) | - / - | ok | - |
| wc/me_ground_drygrass_dec | 628 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_brick_01 | 586 | - | lit | ,me_brick_01 (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_adobe_bottom_01 | 569 | - | lit | me_adobe_bottom (DXT5 1024x256) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_window_shutters_01 | 560 | - | lit | me_window_shutters_01_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_rubble01 | 520 | - | lit | - (-) | - / - | ok | image reference NOT resolved |
| wc/me_decal_bullet_holes01 | 505 | yes | lit | me_decal_bullet_holes_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_blue_wall_01 | 502 | - | lit | me_blue_wall (DXT5 512x512) | - / - | ok | - |
| wc/me_decal_cracks_01 | 482 | yes | lit | me_cracks01_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_tile_floor03 | 474 | - | lit | ch_tile_floor03_col (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_papers | 463 | yes | lit | me_paper_debris_c (DXT5 512x512) | ge128 / - | ok | alpha from the vertex colours (down to 0) |
| wc/me_decal_darkstain_01 | 418 | yes | lit | me_decal_darkstain_01 (DXT1 512x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_trim_stone01 | 414 | - | lit | ch_trim_stone01_col (DXT1 512x64) | - / - | ok | - |
| wc/me_cinderblock_wall2_top | 408 | - | lit | me_cinderblock_wall02_t_col (DXT1 128x32) | - / - | ok | - |
| wc/ch_concretewall09 | 404 | - | lit | ch_concretewall09_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_woodpaint_white01 | 364 | - | lit | ch_woodpaint_white_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_curb | 349 | - | lit | me_sidewalk_curb_color (DXT1 512x64) | - / - | ok | - |
| wc/ch_dec_darkstain_01 | 345 | yes | lit | ch_dec_darkstain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_ground_dirt02 | 320 | - | lit | ch_ground_dirt02_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concrete_04 | 318 | - | lit | ch_concrete04_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall01 | 311 | - | lit | ch_concretewall01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_pinewood | 296 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_ground_concrete01 | 286 | - | lit | me_ground_concrete_01_color (DXT1 512x512) | - / - | ok | - |
| wc/ch_brick_wall_07 | 280 | - | lit | ch_brickwall07_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_conduit | 230 | - | lit | me_trim_metal_conduit_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_window_02 | 224 | yes | lit | me_window2_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_i_beam | 212 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_decal_wallcorner_01 | 212 | yes | lit | me_decal_wallcorner_col (DXT5 256x512) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_asphaltcracks01_dec | 204 | yes | lit | ch_asphaltcracks01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_rubble01_decal | 198 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference NOT resolved |
| wc/me_asphalt_road1 | 195 | - | lit | me_asphalt_road1_color (DXT1 512x512) | - / - | ok | - |
| wc/me_metal_grey_02 | 194 | - | lit | me_metal_grey02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_01 | 194 | - | lit | me_sidewalk1 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/hdrportal_lighten | 187 | - | lit | ,$white (engine) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; no colour map exported |
| wc/me_gutter01 | 183 | - | lit | me_gutter1 (DXT1 1024x128) | - / - | ok | - |
| wc/me_stonewall_03 | 181 | - | lit | me_stone_wall_col (DXT1 512x512) | - / - | ok | - |
| wc/me_stonewall_01 | 177 | - | lit | me_stonewall_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_tile1 | 172 | - | lit | me_tilefloor1_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_wallpaintchipped_1 | 166 | - | lit | ch_wallpaintchipped_1_col (DXT1 512x512) | - / - | ok | - |
| wc/ship_wall_stain5 | 152 | yes | lit | wall_stain5_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_sidewalk_dogbone | 151 | - | lit | me_dogbone_walk (DXT1 512x512) | - / - | ok | - |
| wc/ch_tile_floor04 | 149 | - | lit | ch_tile_floor04_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_ground_gravel01_decal | 145 | yes | lit | ch_ground_gravel01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_woodbeam_end_01 | 131 | - | lit | me_wood_beam_end (DXT1 64x64) | - / - | ok | - |
| wc/me_sidewalk_curb_whiteorange | 130 | - | lit | me_sidewalk_curb_whiteorange_color (DXT1 512x64) | - / - | ok | - |
| wc/me_window_06 | 130 | - | lit | me_window_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_stonefloor01 | 125 | - | lit | me_stonefloor01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_rubble_conc01_decal | 119 | yes | lit | ch_rubble_conc01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_railing_plaster | 116 | - | lit | me_railing_plaster (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_window_shutters_02 | 116 | - | lit | me_window_shutters_02_col (DXT1 256x512) | - / - | ok | - |
| wc/me_decal_darkstain_04 | 114 | yes | lit | me_decal_darkstain_06 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_fence_chainlink | 108 | - | lit | me_chainlink_fence_color#0 (DXT5 256x256) | ge128 / - | ok | - |
| wc/ch_wall_cover_pink01 | 101 | - | lit | ch_wall_cover_pink01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_glassdirt | 100 | - | lit | me_dirty_glass (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_brick_02 | 94 | - | lit | me_brick_col.02 (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_dirt04_decal | 82 | yes | lit | me_ground_sand04_col_decal (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_window_greendirty | 78 | - | lit | me_window_greendirty (DXT1 256x256) | - / - | ok | - |
| wc/me_window_01 | 76 | yes | lit | me_window1_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_godray01 | 68 | - | lit | ch_godray01 (DXT1 128x512) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/me_door_rollup1 | 62 | - | lit | me_garagedoor1 (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_drygrass | 59 | - | lit | me_grass_dry_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_05 | 57 | - | lit | me_window5 (DXT1 256x512) | - / - | ok | - |
| wc/ch_trim_stainlessteel_1 | 56 | - | lit | ch_trim_stainlessteel_1_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_ceilingtiles_1 | 50 | - | lit | ch_ceilingtiles_1_col (DXT1 256x256) | - / - | ok | - |
| wc/me_window_03 | 48 | - | lit | me_window6 (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_02_blend | 45 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_door_04 | 43 | - | lit | me_door_narrow05 (DXT1 256x512) | - / - | ok | - |
| wc/me_door_10 | 42 | - | lit | me_door_10_col (DXT1 256x512) | - / - | ok | - |
| wc/me_sign_store_misc3 | 42 | - | lit | me_sign_store_orange (DXT1 1024x128) | - / - | ok | - |
| wc/ch_ground_gravel02 | 34 | - | lit | ch_ground_gravel02_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_door_12 | 30 | - | lit | ch_door_12_col (DXT1 256x512) | - / - | ok | - |
| wc/me_toptrim | 24 | yes | lit | me_toptrim (DXT5 256x32) | gt0 / one/invsrcalpha | ok | - |
| wc/me_windowfence | 23 | - | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_door_03 | 22 | - | lit | me_door_narrow03 (DXT1 256x512) | - / - | ok | - |
| wc/me_door_07 | 22 | - | lit | me_door_07_col (DXT1 256x512) | - / - | ok | - |
| wc/me_concrete_riverwall_paint | 22 | yes | lit | me_concrete_riverwall_paint_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 203) |
| wc/me_graffiti12 | 22 | yes | lit | me_graffiti12 (DXT3 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 187) |
| wc/me_trash_line01 | 15 | yes | lit | trash_line01_col (DXT5 128x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_metal_garage_door_red | 14 | - | lit | me_metal_garage_door_red (DXT1 256x256) | - / - | ok | - |
| wc/me_door_06 | 12 | - | lit | me_door_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_plaster_stripes | 12 | - | lit | me_plaster_05_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/utility_light_hotspot | 12 | - | lit | hotspot1 (DXT5 128x128) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/com_crater_blacktop | 12 | yes | lit | ,crater_blacktop (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graphitti_2 | 12 | yes | lit | me_graphitti_2 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_flag2 | 12 | yes | lit | me_poster_flag2 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_06 | 11 | yes | lit | me_decal_plasterwall06 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_brick | 10 | yes | lit | me_decal_brick (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_factory_windows1 | 9 | - | lit | ch_factory_windows1 (DXT1 512x256) | - / - | ok | - |
| wc/me_signs_02 | 8 | yes | lit | me_signs2 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti22 | 7 | yes | lit | me_graffiti22 (DXT1 256x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_ground_dirt1_decal | 7 | yes | lit | me_ground_dirt1_color (DXT1 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/utility_light_godray | 6 | - | lit | long_ray1 (DXT5 64x256) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/me_graffiti24 | 6 | yes | lit | me_graffiti24 (DXT1 256x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graphitti_3 | 6 | yes | lit | - (-) | - / zero/srccolor | ok | blend zero/srccolor; image reference resolved |
| wc/me_poster_unity | 6 | yes | lit | me_poster_unity (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_corrugated_01 | 4 | - | lit | ch_corrugated_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sign_pharmacy | 4 | - | lit | me_sign_pharmacy (DXT1 512x128) | - / - | ok | - |
| wc/me_decal_sign1 | 4 | yes | lit | me_decal_sign1 (DXT5 256x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_deathblow3 | 4 | yes | lit | me_poster_deathblow3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_hairsalon | 4 | yes | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_sign_misc_store | 4 | yes | lit | me_sign_misc_store (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_roseshop | 4 | yes | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_door_09 | 2 | - | lit | me_door_09_col (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_dirt02_decal | 2 | - | lit | me_ground_sand02_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graphitti_1 | 2 | yes | lit | me_graphitti_1 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |

Script models:

| Model | Vertices | Triangles | Surfaces | Status | Issues |
|---|---|---|---|---|---|
| com_bomb_objective | 7502 | 4628 | 5 | ok | - |
| com_bomb_objective_d | 5568 | 3758 | 3 | ok | - |
| com_cellphone_on | 191 | 204 | 1 | ok | - |
| com_laptop_2_open | 396 | 284 | 2 | ok | mc/mtl_laptop_envu_screen: image reference resolved |
| com_plasticcase_beige_big | 3032 | 2388 | 1 | ok | - |
| mil_tntbomb_mp | 672 | 572 | 1 | ok | mc/mtl_tntbomb: material not in the zone extraction; mc/mtl_tntbomb: technique set: none |
| perc_juggernaut | 4 | 2 | 1 | ok | - |
| perc_stoppingpower | 4 | 2 | 1 | ok | - |
| prop_flag_neutral | 305 | 520 | 1 | ok | mc/mtl_flag_neutral: material not in the zone extraction; mc/mtl_flag_neutral: technique set: none |
| vehicle_80s_sedan1_brn_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_brn_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_brn_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_brn_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_brn_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_brn_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_brn_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_brn_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_brn_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_brn_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_brn_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_brn_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_green_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_green_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; mc/mtl_80s_econ_green: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_green_door_lb | 142 | 86 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_green_door_lf | 135 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_green_door_rb | 132 | 80 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_green_door_rf | 158 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_green_hood | 89 | 80 | 2 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_lf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_mirror_l | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_mirror_r | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_trunk | 188 | 110 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_red_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_red_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_red_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_red_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_red_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_red_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_red_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_red_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_red_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_red_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_red_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_red_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_red_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_red_wheel_lf | 118 | 136 | 1 | ok | - |

</details>

<details><summary>mp_cluster: 190 static models, 207 world materials, 49 script models</summary>

Static models:

| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |
|---|---|---|---|---|---|---|---|---|---|
| bc_hesco_barrier_med | 42 | 3 / 0,2 | 2 | 301 | 336 | 1.00-1.20 | mc/mtl_hesco_barrier (lit, DXT1 512x512), mc/me_ground_sand1 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| bc_militarytent_wood_table | 4 | 2 / 0,1 | 1 | 248 | 124 | 1.00-1.00 | mc/mtl_outhouse (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (96 of 368 not white, rgb down to 197, alpha down to 255) |
| cargocontainer_20ft_green | 1 | 1 / 0 | 8 | 488 | 244 | 1.00-1.00 | ,mc/lambert1 (none, -), mc/me_cargocontainergreen_ext_wall (lit, DXT1 512x512), mc/me_cargocontainergreen_ext_door (lit, DXT1 512x512), mc/me_cargocontainergreen_roof (lit, DXT1 512x512), mc/me_cargocontainergreen_trimcorner2 (lit, DXT1 64x64), mc/me_cargocontainergreen_trimcorner1 (lit, DXT1 64x64), mc/me_cargocontainergreen_trimwide (lit, DXT1 512x64), mc/me_cargocontainergreen_trimtall (lit, DXT1 64x512) | ok | ,mc/lambert1: material not in the zone extraction; ,mc/lambert1: technique set: none; 1 bones, 8 rigid vertex lists |
| cargocontainer_20ft_red | 1 | 1 / 0 | 8 | 488 | 244 | 1.00-1.00 | ,mc/lambert1 (none, -), mc/me_cargocontainer_exteriorwall (lit, DXT1 512x512), mc/me_cargocontainer_exteriordoor (lit, DXT1 512x512), mc/me_cargocontainer_top (lit, DXT1 512x512), mc/me_cargocontainer_exttrimcorner02 (lit, DXT1 64x64), mc/me_cargocontainer_exttrimcorner01 (lit, DXT1 64x64), mc/me_cargocontainer_exttrimwide (lit, DXT1 512x64), mc/me_cargocontainer_exttrimtall (lit, DXT1 64x512) | ok | ,mc/lambert1: material not in the zone extraction; ,mc/lambert1: technique set: none; 1 bones, 8 rigid vertex lists |
| cargocontainer_20ft_white | 2 | 1 / 0 | 8 | 488 | 244 | 1.00-1.00 | ,mc/lambert1 (none, -), mc/me_cargocontainerwhite_ext_wall (lit, DXT1 512x512), mc/me_cargocontainerwhite_ext_door (lit, DXT1 512x512), mc/me_cargocontainerwhite_roof (lit, DXT1 512x512), mc/me_cargocontainerwhite_trimcorner2 (lit, DXT1 64x64), mc/me_cargocontainerwhite_trimcorner1 (lit, DXT1 64x64), mc/me_cargocontainerwhite_trimwide (lit, DXT1 512x64), mc/me_cargocontainerwhite_trimtall (lit, DXT1 64x512) | ok | ,mc/lambert1: material not in the zone extraction; ,mc/lambert1: technique set: none; 1 bones, 8 rigid vertex lists |
| ch_bedframemetal_dark | 2 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_furniture_couch01 | 2 | 4 / 0,3 | 1 | 490 | 386 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (433 of 1228 not white, rgb down to 170, alpha down to 255) |
| ch_gas_pump | 8 | 3 / 0,2 | 2 | 542 | 448 | 1.00-1.00 | mc/mtl_ch_gas_pump (lit, DXT1 512x512), mc/mtl_ch_gas_pump_glass (lit, DXT5 64x64) | ok | 1 bones, 5 rigid vertex lists |
| ch_mailboxes | 4 | 3 / 0,2 | 1 | 174 | 126 | 1.00-1.00 | mc/mtl_mailbox (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_2 | 5 | 3 / 0,2 | 1 | 506 | 500 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_3 | 2 | 3 / 0,2 | 1 | 388 | 452 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_bent_1 | 2 | 3 / 0,2 | 1 | 237 | 376 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_boxspring | 1 | 3 / 0,2 | 1 | 254 | 284 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_rubble_chunk01 | 6 | 1 / 0 | 2 | 46 | 36 | 0.73-1.11 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_rubble_chunk02 | 60 | 1 / 0 | 2 | 47 | 42 | 0.74-1.30 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_rubble_particleboard01 | 1 | 1 / 0 | 1 | 54 | 32 | 1.10-1.10 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_rubble_woodplank01 | 1 | 1 / 0 | 1 | 38 | 24 | 0.74-0.74 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_washer_01 | 21 | 2 / 0,1 | 1 | 250 | 174 | 1.00-1.00 | mc/mtl_ch_washer_01 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| cobra_town_antenna_02 | 5 | 2 / 0,1 | 1 | 696 | 350 | 1.00-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| com_airduct_c_90 | 7 | 1 / 0 | 2 | 182 | 192 | 0.80-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512), mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_c_scale | 6 | 1 / 0 | 1 | 28 | 24 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_c_t | 3 | 1 / 0 | 1 | 106 | 86 | 1.00-1.00 | mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | - |
| com_airduct_c_vent | 10 | 1 / 0 | 1 | 270 | 332 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (117 of 270 not white, rgb down to 170, alpha down to 255) |
| com_airduct_circle | 8 | 1 / 0 | 2 | 234 | 200 | 0.70-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512), mc/mtl_air_duct2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_s_90 | 9 | 1 / 0 | 1 | 48 | 40 | 0.60-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_s_short | 19 | 1 / 0 | 1 | 64 | 32 | 0.70-1.40 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (12 of 64 not white, rgb down to 149, alpha down to 255) |
| com_airduct_s_tran_c | 8 | 1 / 0 | 1 | 24 | 16 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_square | 14 | 1 / 0 | 1 | 64 | 32 | 0.80-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (14 of 64 not white, rgb down to 149, alpha down to 255) |
| com_barrel_black_rust | 1 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_black_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_white_rust | 4 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_white_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_bike | 2 | 4 / 0,3 | 1 | 2331 | 2242 | 1.00-1.00 | mc/mtl_bike (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_bike_destroyed | 1 | 4 / 0,3 | 1 | 2375 | 2338 | 1.00-1.00 | mc/mtl_bike (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_books1 | 2 | 1 / 0 | 1 | 96 | 48 | 1.00-1.00 | mc/mtl_books (lit, DXT1 256x256) | ok | - |
| com_books2 | 2 | 1 / 0 | 1 | 72 | 36 | 1.00-1.00 | mc/mtl_books (lit, DXT1 256x256) | ok | - |
| com_bookshelveswide | 1 | 1 / 0 | 1 | 132 | 66 | 1.00-1.00 | mc/mtl_furniture_piano01 (lit, DXT1 512x512) | ok | vertex colours (40 of 132 not white, rgb down to 212, alpha down to 255) |
| com_breakable_platestack_small | 1 | 1 / 0 | 1 | 1280 | 840 | 1.00-1.00 | mc/mtl_dining_plates (lit, DXT1 512x512) | ok | - |
| com_cafe_chair | 3 | 3 / 0,2 | 1 | 288 | 160 | 1.00-1.00 | mc/mtl_cafe_chair (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_cafe_chair2 | 40 | 3 / 0,2 | 2 | 488 | 332 | 0.82-1.00 | mc/mtl_cafe_chair2 (lit, DXT1 256x256), mc/mtl_cafe_chair2_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_cafe_chair2_metal: image reference resolved; vertex colours (2 of 975 not white, rgb down to 224, alpha down to 255) |
| com_cafe_light_part1_on | 1 | 1 / 0 | 2 | 381 | 318 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256), mc/mtl_cafe_light_on (lit, -) | ok | 1 bones, 2 rigid vertex lists; mc/mtl_cafe_light_on: image reference resolved; vertex colours (95 of 381 not white, rgb down to 165, alpha down to 255) |
| com_cafe_table2 | 20 | 2 / 0,1 | 2 | 217 | 226 | 1.00-1.00 | mc/mtl_cafe_table2 (lit, DXT1 512x512), mc/mtl_cafe_table2_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table2_base: image reference resolved; vertex colours (201 of 366 not white, rgb down to 165, alpha down to 255) |
| com_cafe_wall_light_off | 14 | 1 / 0 | 1 | 202 | 166 | 1.00-2.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128) | ok | vertex colours (48 of 202 not white, rgb down to 191, alpha down to 255) |
| com_cafe_wall_light_on | 4 | 1 / 0 | 2 | 234 | 166 | 1.00-1.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128), mc/mtl_cafe_wall_light_on (lit, DXT1 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (48 of 234 not white, rgb down to 191, alpha down to 255) |
| com_cash_register | 2 | 2 / 0,1 | 1 | 424 | 242 | 1.00-1.00 | mc/mtl_com_cash_register (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (500 of 500 not white, rgb down to 143, alpha down to 255) |
| com_door_01_handleleft | 1 | 1 / 0 | 1 | 106 | 92 | 1.06-1.06 | mc/mtl_com_door_01_handleright (lit, DXT5 512x256) | ok | 2 bones, 1 rigid vertex lists |
| com_dresser_d | 2 | 1 / 0 | 1 | 244 | 128 | 1.00-1.00 | mc/mtl_furniture_piano01_d (lit, DXT1 512x512) | ok | - |
| com_electrical_pipe | 15 | 2 / 0,1 | 1 | 156 | 104 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (84 of 240 not white, rgb down to 0, alpha down to 255) |
| com_ex_airconditioner | 34 | 2 / 0,1 | 1 | 611 | 396 | 0.60-1.00 | mc/mtl_ex_airconditioner (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (124 of 981 not white, rgb down to 197, alpha down to 255) |
| com_floodlight | 19 | 4 / 0,3 | 1 | 2038 | 1980 | 1.00-1.00 | mc/mtl_floodlight (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_floodlight_on | 1 | 4 / 0,3 | 5 | 2074 | 2010 | 1.00-1.00 | mc/mtl_floodlight (lit, DXT1 512x512), mc/mtl_floodlight_on (lit, DXT1 64x64), mc/gfx_floodlight_beam_godray75 (emissive, R8G8B8 128x128), mc/gfx_spotlight_lenseflare_flare_a (emissive, DXT1 128x128), mc/gfx_floodlight_tightglow (emissive, -) | ok | 5 bones, 21 rigid vertex lists; mc/gfx_floodlight_beam_godray75: blend invdestcolor/one; mc/gfx_floodlight_beam_godray75: technique set: emissive; mc/gfx_floodlight_tightglow: blend invdestcolor/one; mc/gfx_floodlight_tightglow: image reference resolved; mc/gfx_floodlight_tightglow: technique set: emissive; mc/gfx_spotlight_lenseflare_flare_a: blend invdestcolor/one; mc/gfx_spotlight_lenseflare_flare_a: technique set: emissive; vertex colours (1135 of 3943 not white, rgb down to 36, alpha down to 255) |
| com_flower_pot01 | 4 | 3 / 0,2 | 2 | 286 | 284 | 1.00-1.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_large (lit, DXT1 512x128) | ok | 1 bones, 6 rigid vertex lists |
| com_flower_pot02 | 6 | 4 / 0,3 | 2 | 304 | 444 | 1.00-1.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_medium (lit, DXT1 512x128) | ok | 1 bones, 8 rigid vertex lists |
| com_flower_pot03 | 4 | 3 / 0,2 | 2 | 304 | 284 | 1.00-1.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_small (lit, DXT1 256x128) | ok | 1 bones, 6 rigid vertex lists |
| com_folding_table | 3 | 4 / 0,3 | 2 | 694 | 568 | 1.00-1.00 | mc/mtl_folding_table (lit, DXT1 512x256), mc/mtl_folding_table_metal (lit, -) | ok | 1 bones, 7 rigid vertex lists; mc/mtl_folding_table_metal: image reference resolved |
| com_french_bath_faucet | 5 | 3 / 0,2 | 1 | 340 | 338 | 1.00-1.00 | mc/mtl_frenchbathshowerhead (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (651 of 651 not white, rgb down to 46, alpha down to 255) |
| com_gas_pipes01 | 3 | 4 / 0,3 | 1 | 1065 | 1088 | 1.00-1.20 | mc/mtl_gas_pipes (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_gas_pipes02 | 3 | 4 / 0,3 | 1 | 741 | 694 | 1.00-1.20 | mc/mtl_gas_pipes (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_industrialtrashbin | 1 | 4 / 0,3 | 1 | 2238 | 1816 | 1.00-1.00 | mc/mtl_industrialtrashbin (lit, DXT1 1024x1024) | ok | 1 bones, 4 rigid vertex lists |
| com_lightbox | 20 | 3 / 0,2 | 1 | 1112 | 910 | 1.00-1.00 | mc/mtl_lightbox_off (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_pallet | 3 | 3 / 0,2 | 1 | 496 | 260 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (314 of 816 not white, rgb down to 189, alpha down to 255) |
| com_pallet_destroyed | 2 | 3 / 0,2 | 1 | 554 | 290 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_plastic_bucket | 12 | 4 / 0,3 | 2 | 495 | 394 | 1.00-1.50 | mc/mtl_plastic_bucket (lit, DXT1 256x256), mc/mtl_plastic_bucket_dirt (lit, DXT5 128x128) | ok | 1 bones, 8 rigid vertex lists; vertex colours (151 of 1000 not white, rgb down to 31, alpha down to 255) |
| com_plate_round1 | 2 | 2 / 0,1 | 1 | 122 | 168 | 1.00-1.00 | mc/mtl_dining_plates (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_potted_plant01 | 5 | 3 / 0,2 | 1 | 418 | 374 | 0.60-1.00 | mc/mtl_potted_plant01 (lit, DXT5 256x512) | ok | 1 bones, 3 rigid vertex lists |
| com_potted_plant02 | 6 | 4 / 0,3 | 1 | 277 | 294 | 1.00-1.00 | mc/mtl_potted_plant02 (lit, DXT3 128x512) | ok | 1 bones, 4 rigid vertex lists |
| com_potted_plant03 | 3 | 3 / 0,2 | 1 | 237 | 264 | 1.00-1.00 | mc/mtl_potted_plant03 (lit, DXT3 128x256) | ok | 1 bones, 3 rigid vertex lists |
| com_propane_tank | 10 | 4 / 0,3 | 1 | 1017 | 992 | 1.20-1.20 | mc/mtl_propane_tank (lit, DXT1 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_propane_tank02 | 1 | 2 / 0,1 | 1 | 1908 | 1682 | 1.00-1.00 | mc/mtl_propane_tank02 (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantceilinglamp_on | 1 | 4 / 0,3 | 2 | 499 | 708 | 1.00-1.00 | mc/mtl_restaurantceilinglamp_off (lit, DXT1 256x256), mc/mtl_restaurantceilinglamp_on (lit, -) | ok | 1 bones, 8 rigid vertex lists; mc/mtl_restaurantceilinglamp_on: image reference resolved |
| com_restaurantsink_2comps | 1 | 4 / 0,3 | 1 | 1843 | 1692 | 1.00-1.00 | mc/mtl_restaurant_sink (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_restaurantstainlessteelshelf_01 | 10 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstainlessteelshelf_02 | 2 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_stepladder_closed | 1 | 3 / 0,2 | 1 | 593 | 302 | 1.00-1.00 | mc/mtl_stepladder (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| com_trashbag1_black | 4 | 3 / 0,2 | 1 | 241 | 340 | 0.90-1.00 | mc/mtl_trashbag_black (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (167 of 479 not white, rgb down to 159, alpha down to 255) |
| com_trashbag2_black | 2 | 3 / 0,2 | 1 | 267 | 412 | 0.90-1.00 | mc/mtl_trashbag_black (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (67 of 889 not white, rgb down to 165, alpha down to 255) |
| com_trashcan_metal | 6 | 2 / 0,1 | 1 | 429 | 452 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (88 of 497 not white, rgb down to 92, alpha down to 255) |
| com_trashcan_metal_with_trash | 3 | 2 / 0,1 | 2 | 515 | 516 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512), mc/mtl_trash (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists; vertex colours (86 of 675 not white, rgb down to 166, alpha down to 255) |
| com_trashcan_metallid | 2 | 2 / 0,1 | 1 | 376 | 284 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_utility_light_off | 4 | 4 / 0,3 | 1 | 478 | 752 | 1.00-1.00 | mc/mtl_utility_light_off (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_utility_light_off: image reference resolved |
| com_utility_light_on | 13 | 4 / 0,3 | 2 | 478 | 752 | 1.00-1.00 | mc/mtl_utility_light_on (lit, DXT1 128x256), mc/mtl_utility_light_off (lit, -) | ok | 1 bones, 8 rigid vertex lists; mc/mtl_utility_light_off: image reference resolved |
| com_vending_can_old1 | 3 | 3 / 0,2 | 2 | 948 | 624 | 1.00-1.00 | mc/mtl_can_machine1 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| com_vending_can_old2 | 2 | 3 / 0,2 | 2 | 1247 | 866 | 1.00-1.00 | mc/mtl_can_machine2 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| com_water_heater | 3 | 3 / 0,2 | 1 | 990 | 650 | 1.00-1.00 | mc/mtl_com_water_heater (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank1 | 5 | 3 / 0,2 | 1 | 267 | 234 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (68 of 510 not white, rgb down to 194, alpha down to 255) |
| com_water_tank1_ladder | 5 | 2 / 0,1 | 1 | 240 | 120 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank1_stand | 5 | 3 / 0,2 | 1 | 672 | 320 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (257 of 1224 not white, rgb down to 175, alpha down to 255) |
| facade_lowres_building_02 | 3 | 1 / 0 | 1 | 725 | 426 | 0.80-1.00 | mc/mtl_facade_04 (lit, DXT1 256x1024) | ok | - |
| facade_lowres_building_05 | 8 | 1 / 0 | 1 | 222 | 148 | 1.00-1.00 | mc/mtl_facade_04 (lit, DXT1 256x1024) | ok | - |
| facade_lowres_building_09 | 2 | 1 / 0 | 1 | 262 | 156 | 1.00-1.00 | mc/mtl_facade_04 (lit, DXT1 256x1024) | ok | - |
| foliage_bush_big | 16 | 3 / 0,2 | 1 | 528 | 286 | 0.60-1.27 | mc/mtl_brush_toujanebigbushy (lit, DXT3 512x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_ivy_corner01 | 2 | 2 / 0,1 | 1 | 359 | 148 | 1.50-1.50 | mc/mtl_ivy (lit, DXT3 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| foliage_ivy_corner02 | 1 | 2 / 0,1 | 1 | 228 | 90 | 1.50-1.50 | mc/mtl_ivy (lit, DXT3 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| foliage_ivy_tree | 1 | 2 / 0,1 | 1 | 164 | 76 | 1.50-1.50 | mc/mtl_ivy_tree (lit, -) | ok | 1 bones, 2 rigid vertex lists; mc/mtl_ivy_tree: image reference resolved |
| foliage_litegrass_squareclump | 99 | 1 / 0 | 1 | 30 | 10 | 0.71-1.28 | mc/mtl_lightgrass (lit, DXT3 256x256) | ok | - |
| foliage_shrub_brownmid | 37 | 1 / 0 | 1 | 24 | 12 | 0.78-1.18 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (24 of 24 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_group01 | 212 | 2 / 0,1 | 1 | 204 | 102 | 0.70-1.29 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (271 of 306 not white, rgb down to 118, alpha down to 255) |
| foliage_tree_palm_bushy_1 | 22 | 4 / 0,3 | 3 | 2885 | 2960 | 0.70-1.10 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4608 of 5853 not white, rgb down to 128, alpha down to 255) |
| foliage_tree_palm_bushy_2 | 13 | 4 / 0,3 | 3 | 2899 | 2984 | 0.76-1.10 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4599 of 5912 not white, rgb down to 128, alpha down to 255) |
| foliage_tree_palm_bushy_3 | 2 | 4 / 0,3 | 3 | 2578 | 2692 | 0.80-0.80 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (3980 of 5174 not white, rgb down to 133, alpha down to 255) |
| foliage_tree_palm_bushy_3_static | 5 | 4 / 0,3 | 3 | 2578 | 2692 | 0.25-1.00 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 12 rigid vertex lists; mc/mtl_palmtree_bark: image reference resolved; vertex colours (3980 of 5174 not white, rgb down to 133, alpha down to 255) |
| foliage_tree_river_birch_xl_a | 2 | 4 / 0,3 | 3 | 3367 | 1990 | 1.00-1.00 | mc/mtl_river_birch (lit, DXT3 1024x512), mc/mtl_river_birch_canopy (lit, -), mc/mtl_tree_shadow_caster (shadowcaster, DXT3 256x512) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_river_birch_canopy: image reference resolved; mc/mtl_tree_shadow_caster: shadow caster only (no colour pass); hidden |
| fx_me_brick_01 | 81 | None / 0,2 | 1 | 48 | 44 | 0.71-1.29 | mc/me_brick_01 (none, -) | ok | mc/me_brick_01: material not in the zone extraction; mc/me_brick_01: technique set: none |
| industrial_pipe_support | 1 | 1 / 0 | 1 | 576 | 288 | 1.00-1.00 | mc/me_i_beam (lit, DXT1 128x1024) | ok | - |
| me_ac_big | 40 | 2 / 0,1 | 1 | 72 | 66 | 0.80-1.80 | mc/mtl_ac_big (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_ac_window | 44 | 3 / 0,2 | 1 | 92 | 56 | 0.70-1.00 | mc/mtl_ac_window (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists |
| me_antenna | 54 | 2 / 0,1 | 1 | 656 | 318 | 0.74-1.28 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (60 of 1016 not white, rgb down to 161, alpha down to 255) |
| me_antenna2 | 13 | 2 / 0,1 | 1 | 696 | 350 | 0.99-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| me_antenna3 | 10 | 2 / 0,1 | 1 | 684 | 324 | 0.99-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (40 of 1076 not white, rgb down to 179, alpha down to 255) |
| me_balcony_01 | 96 | 3 / 0,2 | 2 | 1289 | 1000 | 1.00-1.20 | mc/mtl_balcony_01 (lit, DXT1 512x256), mc/mtl_balcony_01_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_balcony_01_metal: image reference resolved |
| me_banner_large | 1 | 1 / 0 | 1 | 273 | 480 | 1.50-1.50 | mc/mtl_me_banner_large (lit, DXT1 512x1024) | ok | vertex colours (273 of 273 not white, rgb down to 255, alpha down to 0) |
| me_basket_rattan01 | 4 | 4 / 0,3 | 1 | 423 | 492 | 1.00-1.00 | mc/mtl_basket_rattan (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_brick_wall_dest | 17 | 1 / 0 | 1 | 316 | 204 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (316 of 316 not white, rgb down to 227, alpha down to 255) |
| me_brick_wall_dest2 | 19 | 1 / 0 | 1 | 314 | 224 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (314 of 314 not white, rgb down to 227, alpha down to 255) |
| me_brick_wall_dest2. | 2 | 1 / 0 | 1 | 314 | 224 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (314 of 314 not white, rgb down to 227, alpha down to 255) |
| me_brickwalldest_brick1 | 63 | 1 / 0 | 1 | 32 | 20 | 0.84-1.00 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (32 of 32 not white, rgb down to 207, alpha down to 255) |
| me_brickwalldest_brick2 | 43 | 1 / 0 | 1 | 32 | 18 | 0.89-1.27 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (32 of 32 not white, rgb down to 207, alpha down to 255) |
| me_brickwallhorz_dest | 13 | 1 / 0 | 1 | 109 | 86 | 1.00-1.00 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (109 of 109 not white, rgb down to 207, alpha down to 255) |
| me_brickwallhorz_dest2 | 9 | 1 / 0 | 1 | 152 | 128 | 1.00-1.00 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (152 of 152 not white, rgb down to 207, alpha down to 255) |
| me_brickwallvert_dest | 10 | 1 / 0 | 1 | 342 | 236 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_brickwallvert_dest2 | 11 | 1 / 0 | 1 | 287 | 188 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_cafesign | 1 | 1 / 0 | 1 | 227 | 150 | 1.00-1.00 | mc/mtl_me_cafesign (lit, DXT1 256x512) | ok | vertex colours (32 of 227 not white, rgb down to 166, alpha down to 255) |
| me_canopy_04 | 2 | 2 / 0,1 | 2 | 256 | 180 | 1.00-1.00 | mc/mtl_canopy03 (lit, DXT5 256x256), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 4 rigid vertex lists; vertex colours (120 of 380 not white, rgb down to 189, alpha down to 255) |
| me_canopy_2x4_1 | 88 | 2 / 0,1 | 1 | 276 | 218 | 1.00-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_2 | 37 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_3 | 7 | 2 / 0,1 | 1 | 468 | 376 | 1.10-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_4 | 22 | 2 / 0,1 | 1 | 288 | 234 | 1.10-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_5 | 9 | 2 / 0,1 | 1 | 290 | 236 | 1.10-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_3x4_1 | 5 | 1 / 0 | 1 | 264 | 176 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_2 | 13 | 1 / 0 | 1 | 208 | 148 | 1.10-1.20 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_3 | 4 | 1 / 0 | 1 | 234 | 164 | 1.30-1.50 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_4 | 12 | 1 / 0 | 1 | 336 | 232 | 1.10-1.10 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_5x11 | 2 | 3 / 0,2 | 1 | 432 | 290 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_folded_01 | 10 | 4 / 0,3 | 1 | 487 | 478 | 1.20-1.70 | mc/mtl_canopy_folded_01 (lit, DXT5 512x256) | ok | 1 bones, 4 rigid vertex lists |
| me_canopy_large1 | 19 | 3 / 0,2 | 1 | 360 | 304 | 0.70-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large1_dmgleft | 2 | 3 / 0,2 | 1 | 358 | 316 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large2 | 5 | 3 / 0,2 | 1 | 660 | 570 | 0.80-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large3 | 1 | 3 / 0,2 | 1 | 672 | 570 | 0.80-0.80 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large4 | 3 | 3 / 0,2 | 1 | 660 | 570 | 0.95-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_concrete_barrier | 31 | 3 / 0,2 | 1 | 222 | 204 | 1.00-1.90 | mc/mtl_barrier (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8 | 1 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x4 | 28 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8 | 16 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal8x8 | 27 | 3 / 0,2 | 1 | 432 | 420 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_dumpster_close | 2 | 4 / 0,3 | 2 | 1100 | 658 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 2208 not white, rgb down to 80, alpha down to 255) |
| me_electricbox1 | 9 | 2 / 0,1 | 1 | 191 | 114 | 1.00-1.50 | mc/mtl_electric_box1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (132 of 261 not white, rgb down to 227, alpha down to 255) |
| me_electricbox2 | 7 | 3 / 0,2 | 1 | 166 | 128 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (100 of 352 not white, rgb down to 210, alpha down to 255) |
| me_electricbox3 | 2 | 2 / 0,1 | 1 | 126 | 104 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (68 of 174 not white, rgb down to 210, alpha down to 255) |
| me_electricbox4 | 23 | 3 / 0,2 | 1 | 180 | 96 | 1.00-1.50 | mc/mtl_electric_box3 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (126 of 306 not white, rgb down to 212, alpha down to 255) |
| me_fanceil1 | 5 | 3 / 0,2 | 1 | 246 | 212 | 1.00-1.00 | mc/mtl_fanceil (lit, DXT1 128x256) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang | 17 | 3 / 0,2 | 1 | 554 | 592 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang_on | 29 | 3 / 0,2 | 2 | 396 | 396 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512), mc/mtl_lightfluohang_on (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_lightfluohang_on: image reference resolved |
| me_market_canopy11 | 4 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy3 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_canopy3 | 4 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_canopy7 | 12 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_umbrella_3 | 5 | 3 / 0,2 | 2 | 508 | 426 | 0.75-0.75 | mc/mtl_marketumbrella03 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_market_umbrella_6 | 4 | 3 / 0,2 | 2 | 508 | 426 | 0.75-0.75 | mc/mtl_marketumbrella06 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_mosque_tower02 | 5 | 2 / 0,1 | 5 | 1060 | 672 | 0.70-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512), mc/ch_concrete_strips01 (lit, DXT1 512x512), mc/me_windowfence (lit, DXT3 256x512), mc/me_cargocontainergreen_roof (lit, DXT1 512x512), mc/me_plaster_01 (lit, DXT1 512x512) | ok | 1 bones, 10 rigid vertex lists |
| me_picture11 | 1 | 1 / 0 | 2 | 72 | 36 | 1.00-1.00 | mc/mtl_me_pictureframes (lit, DXT1 256x128), mc/mtl_me_paintings2 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_picture2 | 1 | 1 / 0 | 2 | 72 | 36 | 1.00-1.00 | mc/mtl_me_pictureframes (lit, DXT1 256x128), mc/mtl_me_paintings3 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_picture24 | 1 | 1 / 0 | 2 | 72 | 36 | 1.00-1.00 | mc/mtl_me_pictureframes (lit, DXT1 256x128), mc/mtl_me_paintings (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_rebar01 | 15 | 1 / 0 | 1 | 314 | 240 | 1.00-1.00 | mc/mtl_rebar01 (lit, DXT1 16x128) | ok | vertex colours (160 of 314 not white, rgb down to 137, alpha down to 255) |
| me_rebar02 | 12 | 1 / 0 | 1 | 286 | 208 | 1.00-1.00 | mc/mtl_rebar01 (lit, DXT1 16x128) | ok | vertex colours (147 of 286 not white, rgb down to 137, alpha down to 255) |
| me_refrigerator | 5 | 3 / 0,2 | 1 | 591 | 466 | 0.98-1.00 | mc/mtl_refrigerator (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (540 of 1078 not white, rgb down to 205, alpha down to 255) |
| me_refrigerator2 | 1 | 3 / 0,2 | 1 | 587 | 448 | 1.00-1.00 | mc/mtl_refrigerator2 (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (620 of 1110 not white, rgb down to 205, alpha down to 255) |
| me_satellitedish | 30 | 3 / 0,2 | 1 | 1141 | 826 | 0.75-2.00 | mc/mtl_satellitedish (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_sign_magazinestand | 1 | 1 / 0 | 1 | 136 | 80 | 1.00-1.00 | mc/mtl_me_magazinestand (lit, DXT1 128x256) | ok | - |
| me_sign_miscshopsign | 1 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/mtl_me_orangesign (lit, DXT1 512x128) | ok | - |
| me_sign_noentry | 2 | 1 / 0 | 1 | 41 | 22 | 0.90-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_shakar | 2 | 1 / 0 | 1 | 136 | 68 | 1.50-1.80 | mc/mtl_sign_shakar (lit, DXT1 512x128) | ok | - |
| me_sign_teeth2 | 1 | 1 / 0 | 1 | 104 | 52 | 1.50-1.50 | mc/mtl_me_sign_teeth (lit, DXT1 256x256) | ok | - |
| me_statue | 3 | 4 / 0,3 | 2 | 3947 | 5062 | 0.10-0.10 | mc/mtl_me_statue (lit, DXT1 1024x1024), mc/mtl_me_statue_gun (lit, DXT1 256x256) | ok | 1 bones, 8 rigid vertex lists |
| me_telegraphpole | 20 | 3 / 0,2 | 1 | 772 | 506 | 1.00-1.00 | mc/mtl_telegraph_pole (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (818 of 1662 not white, rgb down to 161, alpha down to 255) |
| me_window_bars_02 | 3 | 1 / 0 | 1 | 384 | 200 | 1.00-1.00 | mc/me_metal_rust_02 (lit, DXT1 512x512) | ok | - |
| me_woodcrateopen | 1 | 3 / 0,2 | 1 | 504 | 252 | 1.00-1.00 | mc/mtl_wood_crate (lit, DXT5 512x512) | ok | 1 bones, 3 rigid vertex lists |
| mil_razorwire_long_static | 3 | 4 / 0,3 | 1 | 2408 | 2400 | 0.50-0.50 | mc/mtl_razor_wire (lit, DXT5 512x64) | ok | 6 bones, 4 rigid vertex lists |
| mil_sandbag_desert_end_left | 3 | 3 / 0,2 | 1 | 478 | 594 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_end_right | 4 | 3 / 0,2 | 1 | 517 | 580 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_short | 5 | 3 / 0,2 | 1 | 373 | 528 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_single_flat | 41 | 3 / 0,2 | 1 | 157 | 236 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| vehicle_80s_sedan1_green | 2 | 3 / 0,2 | 12 | 4604 | 3682 | 0.10-0.10 | mc/mtl_80s_econ_green (lit, -), mc/mtl_80s_econ_glass_outside (lit, DXT5 256x256), mc/mtl_80s_econdestroy_green (lit, DXT1 2048x1024), mc/mtl_80s_econ_glass_inside (lit, -), mc/mtl_80s_econ_green_rubber (lit, DXT1 2048x1024) | ok | 37 bones, 68 rigid vertex lists; mc/mtl_80s_econ_glass_inside: image reference resolved; mc/mtl_80s_econ_green: image reference resolved; vertex colours (1101 of 8369 not white, rgb down to 0, alpha down to 255) |
| vehicle_80s_sedan1_green_door_lf | 1 | 3 / 0,2 | 1 | 135 | 94 | 1.00-1.00 | mc/mtl_80s_econ_green (lit, -) | ok | 4 bones, 3 rigid vertex lists; mc/mtl_80s_econ_green: image reference resolved; vertex colours (9 of 312 not white, rgb down to 184, alpha down to 255) |
| vehicle_80s_sedan1_greendest | 5 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_green (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_sedan1_red | 2 | 3 / 0,2 | 12 | 4604 | 3682 | 0.10-0.10 | mc/mtl_80s_econ_red (lit, DXT1 2048x1024), mc/mtl_80s_econ_glass_outside (lit, DXT5 256x256), mc/mtl_80s_econdestroy_green (lit, DXT1 2048x1024), mc/mtl_80s_econ_glass_inside (lit, -), mc/mtl_80s_econ_green_rubber (lit, DXT1 2048x1024) | ok | 37 bones, 68 rigid vertex lists; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1101 of 8369 not white, rgb down to 0, alpha down to 255) |
| vehicle_80s_sedan1_red_door_lf | 1 | 3 / 0,2 | 1 | 135 | 94 | 1.00-1.00 | mc/mtl_80s_econ_red (lit, DXT1 2048x1024) | ok | 4 bones, 3 rigid vertex lists; vertex colours (9 of 312 not white, rgb down to 184, alpha down to 255) |
| vehicle_80s_sedan1_reddest | 7 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_red (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_wagon1_tan_door_rf | 1 | 3 / 0,2 | 1 | 155 | 108 | 1.00-1.00 | mc/mtl_80s_econ_tan (lit, DXT1 2048x1024) | ok | 4 bones, 3 rigid vertex lists; vertex colours (24 of 371 not white, rgb down to 184, alpha down to 255) |
| vehicle_bulldozer | 2 | 4 / 0,3 | 3 | 7332 | 5800 | 1.00-1.00 | mc/mtl_bulldozer (lit, DXT1 1024x1024), mc/mtl_bulldozer_tread (lit, DXT1 256x256) | ok | 1 bones, 9 rigid vertex lists; vertex colours (8836 of 20258 not white, rgb down to 112, alpha down to 255) |
| vehicle_bus | 2 | 4 / 0,3 | 10 | 11124 | 7764 | 1.00-1.00 | ,mc/lambert1 (none, -), mc/mtl_bus_c (lit, DXT1 2048x1024), mc/mtl_bus_window_c (lit, DXT5 512x512), mc/mtl_bus_bottom (lit, DXT1 256x512) | ok | ,mc/lambert1: material not in the zone extraction; ,mc/lambert1: technique set: none; 15 bones, 35 rigid vertex lists; vertex colours (2645 of 25364 not white, rgb down to 141, alpha down to 255) |
| vehicle_humvee_camo_static | 9 | 4 / 0,3 | 14 | 10147 | 9596 | 0.10-1.00 | mc/mtl_american_humvee (lit, DXT1 2048x1024), mc/mtl_american_humvee_glass (lit, DXT5 256x256), mc/mtl_american_props (lit, DXT1 512x512), mc/mtl_american_humvee_tires (lit, -) | ok | 36 bones, 65 rigid vertex lists; mc/mtl_american_humvee_tires: image reference resolved |
| vehicle_pickup_technical_destroyed | 2 | 4 / 0,3 | 7 | 8048 | 7286 | 1.00-1.00 | mc/mtl_vehicle_truck_destroyed (lit, DXT1 2048x1024), mc/mtl_vehicle_pickup_glass_destroyed (lit, DXT5 256x256), mc/mtl_vehicle_truck_destroyed_tyres (lit, -) | ok | 28 bones, 31 rigid vertex lists; mc/mtl_vehicle_truck_destroyed_tyres: image reference resolved |
| vehicle_pickup_technical_destroyed_static | 1 | 4 / 0,3 | 7 | 8048 | 7286 | 1.00-1.00 | mc/mtl_vehicle_truck_destroyed (lit, DXT1 2048x1024), mc/mtl_vehicle_pickup_glass_destroyed (lit, DXT5 256x256), mc/mtl_vehicle_truck_destroyed_tyres (lit, -) | ok | 28 bones, 31 rigid vertex lists; mc/mtl_vehicle_truck_destroyed_tyres: image reference resolved |

World materials:

| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |
|---|---|---|---|---|---|---|---|
| wc/me_decal_adobe_top_01 | 18548 | yes | lit | me_adobe_top (DXT5 1024x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_cinderblock_wall2 | 12829 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/com_stain_01 | 12712 | yes | lit | com_stain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_metal_rust_03 | 11066 | - | lit | me_metal_rusty03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_metal_rust_02 | 10577 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodbeam_01 | 7419 | - | lit | me_wood_beam (DXT1 1024x64) | - / - | ok | - |
| wc/me_woodplanks01 | 6180 | - | lit | me_wood_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_wire_black | 6116 | - | lit | me_wire_black (DXT1 256x32) | - / - | ok | - |
| wc/me_trim_metal_01 | 5378 | - | lit | me_trim_metal01_col (DXT1 128x1024) | - / - | ok | - |
| wc/ch_plaster01 | 4690 | - | lit | plaster01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_dirt03_decal | 4670 | - | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); alpha from the vertex colours (down to 153); image reference resolved |
| wc/me_plaster_brown | 4662 | - | lit | me_brown_plaster (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall02 | 4552 | - | lit | ch_concretewall02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trash01 | 4348 | - | lit | trash01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_woodboard_01 | 4183 | - | lit | me_woodboard_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_pinewood | 4118 | - | lit | me_pinewood_col (DXT1 256x512) | - / - | ok | - |
| wc/me_plaster_03 | 2612 | - | lit | me_plaster_03 (DXT1 512x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_5 | 2541 | - | lit | ch_wallpaintchipped_5_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_adobe_bottom_01 | 2482 | - | lit | me_adobe_bottom (DXT5 1024x256) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_plaster_01 | 2275 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_brickwall_01 | 2265 | - | lit | me_brickwall_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_white | 1661 | - | lit | me_white_plaster (DXT1 512x512) | - / - | ok | - |
| wc/ch_plasterwall_long | 1637 | - | lit | ch_plasterwall_long_col (DXT1 512x256) | - / - | ok | - |
| wc/me_ground_dirt03 | 1561 | - | lit | me_ground_sand03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_marketstall_canopy2 | 1282 | - | lit | me_marketstall_canopy2_col (DXT1 512x256) | - / - | ok | - |
| wc/ch_plaster04 | 1253 | - | lit | ch_plaster04_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_bullet_holes01 | 1250 | yes | lit | me_decal_bullet_holes_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_asphalt01 | 1202 | - | lit | ch_asphalt01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_darkstain_01 | 1200 | yes | lit | me_decal_darkstain_01 (DXT1 512x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/mw2_plaster_crackedpaint03 | 1196 | - | lit | plaster_crackedpaint03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_papers | 1167 | yes | lit | me_paper_debris_c (DXT5 512x512) | ge128 / - | ok | alpha from the vertex colours (down to 0) |
| wc/me_roof_01 | 1142 | - | lit | me_roof (DXT1 512x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_1 | 1024 | - | lit | ch_wallpaintchipped_1_col (DXT1 512x512) | - / - | ok | - |
| wc/me_woodboard_02 | 986 | - | lit | me_woodboard_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_02 | 935 | - | lit | me_plaster_02 (DXT1 512x512) | - / - | ok | - |
| wc/me_asphalt_01 | 887 | - | lit | me_asphalt_01 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/ch_concretewall07 | 869 | - | lit | ch_concretewall07_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brick_02 | 824 | - | lit | me_brick_col.02 (DXT1 512x512) | - / - | ok | - |
| wc/me_window_shutters_01 | 807 | - | lit | me_window_shutters_01_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_concretewall15 | 754 | - | lit | ch_concretewall15_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concrete_01 | 742 | - | lit | ch_concrete01_col (DXT1 512x512) | - / - | ok | - |
| wc/mw2_plaster_crackedpaint02 | 703 | - | lit | plaster_crackedpaint02_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_rubble_conc01_decal | 696 | yes | lit | ch_rubble_conc01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_sidewalk_01 | 691 | - | lit | me_sidewalk1 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_floor_concrete | 684 | - | lit | me_floor_concrete_c (DXT1 512x512) | - / - | ok | - |
| wc/mw2_asphalt_cracked_002 | 671 | - | lit | asphalt_cracked_002_col (DXT1 1024x1024) | - / - | ok | - |
| wc/me_cinderblock_wall2_top | 658 | - | lit | me_cinderblock_wall02_t_col (DXT1 128x32) | - / - | ok | - |
| wc/me_floor_02 | 653 | - | lit | me_floor_tile3 (DXT1 128x128) | - / - | ok | - |
| wc/ch_rubble01_decal | 611 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/ch_concrete_04 | 567 | - | lit | ch_concrete04_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plasterwall_1 | 547 | - | lit | me_plasterwall_1_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_3 | 540 | - | lit | ch_wallpaintchipped_3_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_grass_01 | 537 | - | lit | ch_grass_col (DXT1 512x512) | - / - | ok | - |
| wc/me_corrugated_metal01 | 520 | - | lit | me_corrugated_metal01_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_tile_floor04 | 512 | - | lit | ch_tile_floor04_col (DXT1 256x256) | - / - | ok | - |
| wc/me_stonewall_03 | 489 | - | lit | me_stone_wall_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_stripes | 454 | - | lit | me_plaster_05_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/mw2_plaster_crackedpaint01 | 407 | - | lit | plaster_crackedpaint01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_door_rollup1 | 393 | - | lit | me_garagedoor1 (DXT1 512x512) | - / - | ok | - |
| wc/me_window_shutters_02 | 390 | - | lit | me_window_shutters_02_col (DXT1 256x512) | - / - | ok | - |
| wc/me_marketstall_canopy3 | 386 | - | lit | me_marketstall_canopy3_col (DXT1 512x256) | - / - | ok | - |
| wc/ch_dec_darkstain_01 | 367 | yes | lit | ch_dec_darkstain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_metal_grey_02 | 359 | - | lit | me_metal_grey02_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall06 | 349 | - | lit | ch_concretewall06_col (DXT1 512x512) | - / - | ok | - |
| wc/me_woodbeam_end_01 | 348 | - | lit | me_wood_beam_end (DXT1 64x64) | - / - | ok | - |
| wc/ch_concretewall03 | 339 | - | lit | ch_concretewall03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_marketstall_canopy4 | 332 | - | lit | me_marketstall_canopy4_col (DXT1 512x256) | - / - | ok | - |
| wc/ch_woodplank02 | 328 | - | lit | ch_dec_wood01_col (DXT5 512x512) | - / - | ok | - |
| wc/ch_wallpaintchipped_4 | 323 | - | lit | ch_wallpaintchipped_4_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_dogbone | 310 | - | lit | me_dogbone_walk (DXT1 512x512) | - / - | ok | - |
| wc/ch_dec_concretewall05 | 283 | yes | lit | ch_dec_concretewall_05_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 8) |
| wc/me_blue_wall_01 | 274 | - | lit | me_blue_wall (DXT5 512x512) | - / - | ok | - |
| wc/mw2_plaster_peeledpaint01 | 256 | - | lit | plaster_peeledpaint01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concrete_02 | 254 | - | lit | ch_concrete02_col (DXT1 1024x512) | - / - | ok | - |
| wc/mw2_plaster_brown_old | 254 | - | lit | plaster_brown_old_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_04 | 235 | - | lit | me_window4 (DXT1 256x256) | - / - | ok | - |
| wc/me_wallpaper_7 | 215 | - | lit | me_wallpaper_7_col (DXT1 512x512) | - / - | ok | - |
| wc/mw2_dirt_cracked_dark | 201 | - | lit | dirt_cracked_dark_col (DXT1 512x512) | - / - | ok | - |
| wc/me_poster_deathblow1 | 181 | yes | lit | me_poster_deathblow1 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_wallpaintchipped_5dark | 177 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_door_06 | 177 | - | lit | me_door_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_plaster_03_dec | 160 | yes | lit | me_plaster_broken (DXT5 256x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_door_04 | 156 | - | lit | me_door_narrow05 (DXT1 256x512) | - / - | ok | - |
| wc/mw2_dirt_cracked_01 | 152 | - | lit | dirt_cracked_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_wallpaper1 | 144 | - | lit | me_wallpaper1_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_cracks_01 | 141 | yes | lit | me_cracks01_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_fence_chainlink | 134 | - | lit | me_chainlink_fence_color#0 (DXT5 256x256) | ge128 / - | ok | - |
| wc/ch_concretewall05 | 127 | - | lit | ch_concretewall05_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_05 | 125 | - | lit | me_window5 (DXT1 256x512) | - / - | ok | - |
| wc/mw2_ma_tilefloor1 | 119 | - | lit | ma_tilefloor1_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_tile_floor03 | 118 | - | lit | ch_tile_floor03_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_concretewall01 | 112 | - | lit | ch_concretewall01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_brick_wall_07 | 110 | - | lit | ch_brickwall07_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_wall_floor_destroyed | 104 | - | lit | ch_floor_broken02_col (DXT1 1024x64) | - / - | ok | - |
| wc/mw2_concrete_square_panels | 101 | - | lit | concrete_square_panels_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_counterwall_1 | 92 | - | lit | ch_counterwall_1_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_wall_cover_pink01 | 91 | - | lit | ch_wall_cover_pink01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_window_06 | 84 | - | lit | me_window_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_decal_wallcorner_01 | 84 | yes | lit | me_decal_wallcorner_col (DXT5 256x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti02 | 82 | yes | lit | me_graffiti08 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ship_wall_stain5 | 81 | yes | lit | wall_stain5_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graphitti_1 | 80 | yes | lit | me_graphitti_1 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_flag2 | 76 | yes | lit | me_poster_flag2 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_11 | 71 | - | lit | me_door_11_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall04 | 68 | - | lit | ch_concretewall04_col (DXT1 512x512) | - / - | ok | - |
| wc/mw2_metal_aluminum_siding | 68 | - | lit | metal_aluminum_siding_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_poster_unity | 67 | yes | lit | me_poster_unity (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_metal_rusty_02 | 66 | - | lit | ch_metal_rusty_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_03 | 66 | - | lit | me_window6 (DXT1 512x512) | - / - | ok | - |
| wc/me_signs_02 | 66 | yes | lit | me_signs2 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_dec_concrete02 | 65 | yes | lit | ch_dec_concrete02_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_railing_plaster | 57 | - | lit | me_railing_plaster (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_ground_concrete01 | 56 | - | lit | me_ground_concrete_01_color (DXT1 512x512) | - / - | ok | - |
| wc/me_windowfence | 56 | - | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_window_greendirty | 54 | - | lit | me_window_greendirty (DXT1 256x256) | - / - | ok | - |
| wc/ch_dec_concretewall02 | 52 | yes | lit | ch_dec_concretewall_02_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 8) |
| wc/me_window_store | 50 | - | lit | me_window_large (DXT1 128x256) | - / - | ok | - |
| wc/me_graffiti12 | 50 | yes | lit | me_graffiti12 (DXT3 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_brick | 48 | yes | lit | me_decal_brick (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_clothes1 | 42 | - | lit | me_clothes1_col (DXT3 256x256) | ge128 / - | ok | - |
| wc/me_graffiti19 | 42 | yes | lit | me_graffiti19 (DXT1 128x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_woodpaint_white01 | 40 | - | lit | ch_woodpaint_white_col (DXT1 512x512) | - / - | ok | - |
| wc/me_cargocontainerwhite_ext_wall | 40 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_ground_tiretracks_decal_2 | 40 | yes | lit | me_ground_tiretracks_decal_2_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_stonewall_04 | 37 | - | lit | ch_stonewall04_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_tile_floor01 | 37 | - | lit | ch_tile_floor01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_concrete_riverwall_paint2 | 37 | yes | lit | me_concrete_riverwall_paint2_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_factory_diamondplate2 | 36 | - | lit | ch_factory_diamondplate2 (DXT1 256x256) | - / - | ok | - |
| wc/icbm_freightelevator | 36 | - | lit | icbm_freightelevator (DXT1 512x512) | - / - | ok | - |
| wc/caulk_shadow | 34 | - | unlit | caulk_shadow (DXT1 256x256) | - / - | ok | technique set: unlit - no colour pass in the game; hidden |
| wc/me_brick_01 | 34 | - | lit | ,me_brick_01 (DXT1 256x256) | - / - | ok | - |
| wc/ch_graffiti_13 | 34 | yes | lit | ch_graffiti_13 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti05 | 33 | yes | lit | me_graffiti05 (DXT1 512x64) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_oilstain | 33 | yes | lit | me_decal_oil_stain_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_concretewall10 | 32 | - | lit | ch_concretewall10_col (DXT1 512x512) | - / - | ok | - |
| wc/me_door_02 | 32 | - | lit | me_door_mosque (DXT1 256x512) | - / - | ok | - |
| wc/me_poster_missile_multiply | 31 | yes | lit | me_poster_missile (DXT5 128x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_tile_floor02 | 29 | - | lit | ch_tile_floor02_col (DXT1 256x256) | - / - | ok | - |
| wc/me_stonefloor01 | 29 | - | lit | me_stonefloor01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_conduit | 26 | - | lit | me_trim_metal_conduit_col (DXT1 128x1024) | - / - | ok | - |
| wc/ch_corrugated_02 | 24 | - | lit | ch_corrugated_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_door_10 | 24 | - | lit | me_door_10_col (DXT1 256x512) | - / - | ok | - |
| wc/me_decal_plasterwall_04 | 24 | yes | lit | me_decal_plasterwall04 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_06 | 21 | yes | lit | me_decal_plasterwall06 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/mw2_door_securityroller_black | 20 | - | lit | door_securityroller_black_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_door_13 | 18 | - | lit | ch_door_13_col#0 (DXT1 256x512) | - / - | ok | - |
| wc/com_black | 16 | - | lit | com_black (DXT1 4x4) | - / - | ok | - |
| wc/me_concrete_riverwall_paint | 16 | yes | lit | me_concrete_riverwall_paint_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti15 | 16 | yes | lit | me_graffiti15 (DXT3 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti16 | 16 | yes | lit | me_graffiti16 (DXT1 128x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_deathblow3 | 16 | yes | lit | me_poster_deathblow3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_misc_store | 16 | yes | lit | me_sign_misc_store (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_01 | 15 | yes | lit | me_signs1 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_deathblow2 | 14 | yes | lit | me_poster_deathblow2 (DXT5 128x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_door_07 | 12 | - | lit | ch_door_07_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_dec_plaster02 | 12 | yes | lit | ch_dec_plaster02_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti13 | 12 | yes | lit | me_graffiti13 (DXT1 512x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_window_02 | 12 | yes | lit | me_window2_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sidewalk_02 | 11 | - | lit | me_sidewalk_02 (DXT1 512x512) | - / - | ok | - |
| wc/me_door_green | 10 | - | lit | me_green_door (DXT1 512x512) | - / - | ok | - |
| wc/me_sign_pharmacy | 10 | - | lit | me_sign_pharmacy (DXT1 512x128) | - / - | ok | - |
| wc/utility_light_hotspot | 10 | - | lit | hotspot1 (DXT5 128x128) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/me_decal_plasterwall_01 | 10 | yes | lit | me_decal_plasterwall01 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_05 | 10 | yes | lit | me_decal_plasterwall05 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_martyrsquare | 10 | yes | lit | me_martyr_square (DXT5 256x64) | ge128 / - | ok | - |
| wc/ch_factory_corrugatedsiding3 | 9 | - | lit | ch_factory_corrugatedsiding3 (DXT1 512x512) | - / - | ok | - |
| wc/com_glass_clear | 9 | - | lit | transparent_dirty (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_concrete_base_01 | 8 | - | lit | ch_concrete_side_col (DXT1 512x512) | - / - | ok | - |
| wc/me_door_07 | 8 | - | lit | me_door_07_col (DXT1 256x512) | - / - | ok | - |
| wc/me_railing_plaster2 | 8 | - | lit | me_railing_plaster2 (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_sidewalk_curb | 8 | - | lit | me_sidewalk_curb_color (DXT1 512x64) | - / - | ok | - |
| wc/utility_light_godray | 8 | - | lit | long_ray1 (DXT5 64x256) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/ch_graffiti_10 | 8 | yes | lit | ch_graffiti_10 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_graffiti_8 | 8 | yes | lit | ch_graffiti_8 (DXT5 256x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_poster2 | 8 | yes | lit | me_decal_poster2 (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_graffiti31 | 8 | yes | lit | me_graffiti31 (DXT1 128x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/mil_decal_tan_number1 | 8 | yes | lit | decal_number1_tan_col (DXT3 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/mil_decal_tan_number7 | 8 | yes | lit | decal_number7_tan_col (DXT3 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_door_11 | 7 | - | lit | ch_door_11_col (DXT1 256x512) | - / - | ok | - |
| wc/mil_decal_tan_number3 | 7 | yes | lit | decal_number3_tan_col (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_brick_wall_08 | 5 | - | lit | ch_brickwall08_col#0 (DXT1 512x512) | - / - | ok | - |
| wc/me_door_03 | 4 | - | lit | me_door_narrow03 (DXT1 256x512) | - / - | ok | - |
| wc/me_window_dirty1 | 4 | - | lit | me_dirtywindow1 (DXT1 256x256) | - / - | ok | - |
| wc/mw2_door_metal01rust | 4 | - | lit | door_metal01rust_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_graffiti_15 | 4 | yes | lit | ch_graffiti_15 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_graffiti_16 | 4 | yes | lit | ch_graffiti_16 (DXT3 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_dec_wall_stain_1 | 4 | yes | lit | me_dec_wall_stain_1_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_decal_sign2 | 4 | yes | lit | me_decal_misc_sign1 (DXT3 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti03 | 4 | yes | lit | me_graffiti03 (DXT5 512x128) | ge128 / - | ok | - |
| wc/me_graffiti06 | 4 | yes | lit | me_graffiti06 (DXT1 128x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graffiti23 | 4 | yes | lit | me_graffiti25 (DXT1 512x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graffiti26 | 4 | yes | lit | me_graffiti26 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_01 | 4 | yes | lit | me_window1_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_concrete_05 | 2 | - | lit | ch_concrete_05_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall08 | 2 | - | lit | ch_concretewall08_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_wallwhitegreen01 | 2 | - | lit | ch_wallwhitegreen01_col (DXT1 512x512) | - / - | ok | - |
| wc/mw2_asphalt_cracked_001 | 2 | - | lit | asphalt_cracked_001_col (DXT1 1024x1024) | - / - | ok | - |
| wc/mw2_door_metal01 | 2 | - | lit | door_metal01_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_bulletinboardpaperdecals_2 | 2 | yes | lit | ch_bulletinboardpaperdecals_2_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_graffiti_4 | 2 | yes | lit | ch_graffiti_4 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_graffiti_7 | 2 | yes | lit | ch_graffiti_7 (DXT5 256x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_dec_islamic_calender_1 | 2 | yes | lit | me_dec_islamic_calender_1_col (DXT5 64x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_radiator_fluid | 2 | yes | lit | me_decal_radiator_fluid_col (DXT3 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_sign1 | 2 | yes | lit | me_decal_sign1 (DXT5 256x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_sign3 | 2 | yes | lit | me_decal_misc_sign2 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_sign4 | 2 | yes | lit | me_decal_misc3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_03 | 2 | yes | lit | me_signs3 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |

Script models:

| Model | Vertices | Triangles | Surfaces | Status | Issues |
|---|---|---|---|---|---|
| com_bomb_objective | 7502 | 4628 | 5 | ok | - |
| com_bomb_objective_d | 5568 | 3758 | 3 | ok | - |
| com_cellphone_on | 191 | 204 | 1 | ok | - |
| com_laptop_2_open | 396 | 284 | 2 | ok | mc/mtl_laptop_envu_screen: image reference resolved |
| com_plasticcase_beige_big | 3032 | 2388 | 1 | ok | - |
| mil_tntbomb_mp | 672 | 572 | 1 | ok | mc/mtl_tntbomb: material not in the zone extraction; mc/mtl_tntbomb: technique set: none |
| perc_doubletap | 4 | 2 | 1 | ok | - |
| perc_slieghtofhand | 4 | 2 | 1 | ok | - |
| prop_flag_neutral | 305 | 520 | 1 | ok | mc/mtl_flag_neutral: material not in the zone extraction; mc/mtl_flag_neutral: technique set: none |
| vehicle_80s_sedan1_green_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_green_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_green_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; mc/mtl_80s_econ_green: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_green_door_lb | 142 | 86 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_green_door_rb | 132 | 80 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_green_door_rf | 158 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_green_hood | 89 | 80 | 2 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_lf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_mirror_l | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_mirror_r | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_trunk | 188 | 110 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_red_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_red_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_red_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_red_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_red_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_red_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_red_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_red_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_red_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_red_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_red_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_red_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_red_wheel_lf | 118 | 136 | 1 | ok | - |

</details>

<details><summary>mp_crossfire: 191 static models, 142 world materials, 79 script models</summary>

Static models:

| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |
|---|---|---|---|---|---|---|---|---|---|
| bc_militarytent_wood_table | 13 | 2 / 0,1 | 1 | 248 | 124 | 1.00-1.00 | mc/mtl_outhouse (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (96 of 368 not white, rgb down to 197, alpha down to 255) |
| bog_a_bridgerail_support | 50 | 1 / 0 | 1 | 212 | 116 | 1.00-1.00 | mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | - |
| ch_bedframemetal_dark | 1 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_bedframemetal_gray | 1 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_dinerboothchair | 5 | 4 / 0,3 | 1 | 340 | 378 | 1.00-1.00 | mc/mtl_dinerboothchair (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinerboothtable | 4 | 4 / 0,3 | 1 | 385 | 328 | 1.00-1.00 | mc/mtl_dinerboothtable (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_furniture_couch01 | 4 | 4 / 0,3 | 1 | 490 | 386 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (433 of 1228 not white, rgb down to 170, alpha down to 255) |
| ch_furniture_couch02 | 2 | 4 / 0,3 | 1 | 638 | 796 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (325 of 1462 not white, rgb down to 170, alpha down to 255) |
| ch_mattress_2 | 3 | 3 / 0,2 | 1 | 506 | 500 | 1.00-1.20 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_3 | 1 | 3 / 0,2 | 1 | 388 | 452 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_bent_1 | 3 | 3 / 0,2 | 1 | 237 | 376 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_bent_2 | 1 | 3 / 0,2 | 1 | 237 | 376 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_mattress_boxspring | 4 | 3 / 0,2 | 1 | 254 | 284 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_pillow_1 | 5 | 3 / 0,2 | 1 | 155 | 248 | 1.00-1.00 | mc/mtl_pillows (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_pillow_2 | 1 | 3 / 0,2 | 1 | 164 | 264 | 1.00-1.00 | mc/mtl_pillows (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_rubble_bible01 | 86 | 1 / 0 | 1 | 26 | 16 | 1.00-1.00 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_rubble_chunk01 | 59 | 1 / 0 | 2 | 46 | 36 | 1.00-1.00 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_rubble_chunk02 | 1 | 1 / 0 | 2 | 47 | 42 | 0.95-0.95 | mc/ch_rubble01 (lit, DXT1 512x512), mc/me_concrete_dest1 (lit, DXT1 512x256) | ok | 1 bones, 2 rigid vertex lists |
| ch_rubble_notebook01 | 97 | 1 / 0 | 1 | 36 | 20 | 1.00-1.00 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_rubble_particleboard01 | 50 | 1 / 0 | 1 | 54 | 32 | 1.00-1.28 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_rubble_woodplank01 | 77 | 1 / 0 | 1 | 38 | 24 | 0.95-1.07 | mc/ch_rubble01 (lit, DXT1 512x512) | ok | - |
| ch_russian_table | 9 | 3 / 0,2 | 1 | 531 | 620 | 1.00-1.00 | mc/mtl_russian_table (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_russian_table_cloth1 | 2 | 2 / 0,1 | 1 | 134 | 126 | 1.00-1.00 | mc/mtl_russian_table_cloth1 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (67 of 275 not white, rgb down to 189, alpha down to 255) |
| ch_russian_table_no_top | 2 | 3 / 0,2 | 1 | 475 | 582 | 1.00-1.00 | mc/mtl_russian_table (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_washer_01 | 25 | 2 / 0,1 | 1 | 250 | 174 | 1.00-1.00 | mc/mtl_ch_washer_01 (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_airduct_s_90 | 8 | 1 / 0 | 1 | 48 | 40 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | - |
| com_airduct_square | 26 | 1 / 0 | 1 | 64 | 32 | 1.00-1.00 | mc/mtl_air_duct1 (lit, DXT1 512x512) | ok | vertex colours (14 of 64 not white, rgb down to 149, alpha down to 255) |
| com_barrel_black | 1 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_black (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_black_rust | 16 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_black_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_blue_rust | 25 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_blue_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_bike | 3 | 4 / 0,3 | 1 | 2331 | 2242 | 1.00-1.00 | mc/mtl_bike (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_bottle1 | 5 | 2 / 0,1 | 1 | 154 | 156 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_bottle2 | 5 | 2 / 0,1 | 1 | 154 | 156 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_bottle3 | 5 | 2 / 0,1 | 1 | 164 | 172 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_cafe_chair | 60 | 3 / 0,2 | 1 | 288 | 160 | 1.00-1.00 | mc/mtl_cafe_chair (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_cafe_chair2 | 26 | 3 / 0,2 | 2 | 488 | 332 | 1.00-1.00 | mc/mtl_cafe_chair2 (lit, DXT1 256x256), mc/mtl_cafe_chair2_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_cafe_chair2_metal: image reference resolved; vertex colours (2 of 975 not white, rgb down to 224, alpha down to 255) |
| com_cafe_light_part1_off | 5 | 1 / 0 | 1 | 373 | 318 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256) | ok | vertex colours (93 of 373 not white, rgb down to 165, alpha down to 255) |
| com_cafe_light_part1_on | 11 | 1 / 0 | 2 | 381 | 318 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256), mc/mtl_cafe_light_on (lit, -) | ok | 1 bones, 2 rigid vertex lists; mc/mtl_cafe_light_on: image reference resolved; vertex colours (95 of 381 not white, rgb down to 165, alpha down to 255) |
| com_cafe_light_part2 | 11 | 1 / 0 | 1 | 70 | 88 | 1.00-1.00 | mc/mtl_cafe_light_off (lit, DXT1 256x256) | ok | vertex colours (10 of 70 not white, rgb down to 216, alpha down to 255) |
| com_cafe_table1 | 5 | 2 / 0,1 | 2 | 262 | 234 | 1.00-1.00 | mc/mtl_cafe_table1 (lit, DXT1 512x512), mc/mtl_cafe_table1_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table1_base: image reference resolved |
| com_cafe_table2 | 47 | 2 / 0,1 | 2 | 217 | 226 | 1.00-1.00 | mc/mtl_cafe_table2 (lit, DXT1 512x512), mc/mtl_cafe_table2_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table2_base: image reference resolved; vertex colours (201 of 366 not white, rgb down to 165, alpha down to 255) |
| com_cafe_wall_light_off | 4 | 1 / 0 | 1 | 202 | 166 | 2.00-2.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128) | ok | vertex colours (48 of 202 not white, rgb down to 191, alpha down to 255) |
| com_cardboardbox01 | 12 | 3 / 0,2 | 2 | 96 | 50 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 6 rigid vertex lists; vertex colours (50 of 214 not white, rgb down to 166, alpha down to 255) |
| com_cardboardbox02 | 1 | 2 / 0,1 | 2 | 128 | 62 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 4 rigid vertex lists; vertex colours (38 of 206 not white, rgb down to 110, alpha down to 255) |
| com_cardboardbox03 | 5 | 3 / 0,2 | 2 | 178 | 88 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 6 rigid vertex lists; vertex colours (80 of 380 not white, rgb down to 110, alpha down to 255) |
| com_cardboardbox04 | 13 | 1 / 0 | 2 | 32 | 16 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (4 of 32 not white, rgb down to 199, alpha down to 255) |
| com_cardboardboxshortclosed_1 | 29 | 2 / 0,1 | 1 | 48 | 28 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_cardboardboxshortclosed_2 | 19 | 2 / 0,1 | 1 | 126 | 70 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_clothing_rack_1 | 8 | 3 / 0,2 | 1 | 712 | 512 | 1.00-1.00 | mc/mtl_clothing_rack (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| com_door_01_handleleft | 7 | 1 / 0 | 1 | 106 | 92 | 1.00-1.00 | mc/mtl_com_door_01_handleright (lit, DXT5 512x256) | ok | 2 bones, 1 rigid vertex lists |
| com_dresser | 2 | 1 / 0 | 1 | 234 | 128 | 1.00-1.00 | mc/mtl_furniture_piano01 (lit, DXT1 512x512) | ok | - |
| com_dresser_d | 5 | 1 / 0 | 1 | 244 | 128 | 1.00-1.00 | mc/mtl_furniture_piano01_d (lit, DXT1 512x512) | ok | - |
| com_electrical_pipe | 7 | 2 / 0,1 | 1 | 156 | 104 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (84 of 240 not white, rgb down to 0, alpha down to 255) |
| com_electrical_pipe_short | 2 | 2 / 0,1 | 1 | 100 | 70 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (56 of 156 not white, rgb down to 0, alpha down to 255) |
| com_ex_airconditioner | 120 | 2 / 0,1 | 1 | 611 | 396 | 1.00-1.20 | mc/mtl_ex_airconditioner (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (124 of 981 not white, rgb down to 197, alpha down to 255) |
| com_fire_extinguisher_incase | 1 | 1 / 0 | 1 | 494 | 434 | 1.00-1.00 | mc/mtl_fire_extinguisher (lit, DXT1 512x512) | ok | - |
| com_floodlight_on | 3 | 4 / 0,3 | 5 | 2074 | 2010 | 1.00-1.00 | mc/mtl_floodlight (lit, DXT1 512x512), mc/mtl_floodlight_on (lit, DXT1 64x64), mc/gfx_floodlight_beam_godray75 (emissive, R8G8B8 128x128), mc/gfx_spotlight_lenseflare_flare_a (emissive, DXT1 128x128), mc/gfx_floodlight_tightglow (emissive, -) | ok | 5 bones, 21 rigid vertex lists; mc/gfx_floodlight_beam_godray75: blend invdestcolor/one; mc/gfx_floodlight_beam_godray75: technique set: emissive; mc/gfx_floodlight_tightglow: blend invdestcolor/one; mc/gfx_floodlight_tightglow: image reference resolved; mc/gfx_floodlight_tightglow: technique set: emissive; mc/gfx_spotlight_lenseflare_flare_a: blend invdestcolor/one; mc/gfx_spotlight_lenseflare_flare_a: technique set: emissive; vertex colours (1135 of 3943 not white, rgb down to 36, alpha down to 255) |
| com_flower_pot01 | 12 | 3 / 0,2 | 2 | 286 | 284 | 1.00-2.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_large (lit, DXT1 512x128) | ok | 1 bones, 6 rigid vertex lists |
| com_flower_pot02 | 6 | 4 / 0,3 | 2 | 304 | 444 | 1.00-2.50 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_medium (lit, DXT1 512x128) | ok | 1 bones, 8 rigid vertex lists |
| com_folding_chair | 2 | 3 / 0,2 | 3 | 574 | 510 | 1.00-1.00 | mc/mtl_folding_chair (lit, DXT1 256x256) | ok | 5 bones, 12 rigid vertex lists |
| com_folding_table | 1 | 4 / 0,3 | 2 | 694 | 568 | 1.00-1.00 | mc/mtl_folding_table (lit, DXT1 512x256), mc/mtl_folding_table_metal (lit, -) | ok | 1 bones, 7 rigid vertex lists; mc/mtl_folding_table_metal: image reference resolved |
| com_lightbox | 6 | 3 / 0,2 | 1 | 1112 | 910 | 1.00-1.00 | mc/mtl_lightbox_off (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_lightbox_on | 1 | 3 / 0,2 | 4 | 1141 | 930 | 1.00-1.00 | mc/mtl_lightbox_on (lit, DXT1 512x512), mc/gfx_floodlight_beam_godray75 (emissive, R8G8B8 128x128), mc/gfx_spotlight_lensflare_godray80 (emissive, DXT1 256x256), mc/gfx_floodlight_beam_godray85 (emissive, -) | ok | 2 bones, 12 rigid vertex lists; mc/gfx_floodlight_beam_godray75: blend invdestcolor/one; mc/gfx_floodlight_beam_godray75: technique set: emissive; mc/gfx_floodlight_beam_godray85: blend invdestcolor/one; mc/gfx_floodlight_beam_godray85: image reference resolved; mc/gfx_floodlight_beam_godray85: technique set: emissive; mc/gfx_spotlight_lensflare_godray80: blend one/one; mc/gfx_spotlight_lensflare_godray80: technique set: emissive; vertex colours (48 of 1856 not white, rgb down to 61, alpha down to 255) |
| com_locker_double | 11 | 2 / 0,1 | 1 | 150 | 76 | 1.00-1.00 | mc/locker (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_locker_open | 3 | 2 / 0,1 | 1 | 164 | 86 | 1.00-1.00 | mc/locker (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_milk_carton | 5 | 2 / 0,1 | 1 | 104 | 46 | 1.00-1.00 | mc/mtl_milk_carton (lit, DXT1 128x128) | ok | 1 bones, 2 rigid vertex lists |
| com_outdoor_switch | 2 | 2 / 0,1 | 1 | 72 | 78 | 1.00-1.00 | mc/mtl_outdoor_switch (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_pail_metal1 | 1 | 3 / 0,2 | 1 | 418 | 344 | 1.00-1.00 | mc/mtl_metal_pail (lit, DXT1 128x128) | ok | 1 bones, 3 rigid vertex lists; vertex colours (52 of 596 not white, rgb down to 117, alpha down to 255) |
| com_plate_round1 | 84 | 2 / 0,1 | 1 | 122 | 168 | 1.00-1.00 | mc/mtl_dining_plates (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_plate_round2 | 28 | 2 / 0,1 | 1 | 122 | 168 | 1.00-1.00 | mc/mtl_dining_plates (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_pot_metal | 2 | 3 / 0,2 | 1 | 362 | 428 | 1.00-1.00 | mc/mtl_copperpan_metalpots (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; mc/mtl_copperpan_metalpots: image reference resolved; vertex colours (630 of 630 not white, rgb down to 15, alpha down to 255) |
| com_potted_plant01 | 2 | 3 / 0,2 | 1 | 418 | 374 | 1.00-1.50 | mc/mtl_potted_plant01 (lit, DXT5 256x512) | ok | 1 bones, 3 rigid vertex lists |
| com_potted_plant02 | 4 | 4 / 0,3 | 1 | 277 | 294 | 1.00-1.50 | mc/mtl_potted_plant02 (lit, DXT3 128x512) | ok | 1 bones, 4 rigid vertex lists |
| com_potted_plant03 | 10 | 3 / 0,2 | 1 | 237 | 264 | 2.00-4.00 | mc/mtl_potted_plant03 (lit, DXT3 128x256) | ok | 1 bones, 3 rigid vertex lists |
| com_restaurantkitchenvent | 2 | 1 / 0 | 1 | 38 | 22 | 1.00-1.00 | mc/mtl_restaurantkitchenvent (lit, DXT1 512x512) | ok | - |
| com_restaurantsink_2comps | 3 | 4 / 0,3 | 1 | 1843 | 1692 | 1.00-1.00 | mc/mtl_restaurant_sink (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_restaurantstainlessteelshelf_01 | 2 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstainlessteelshelf_02 | 15 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstovewithburner | 2 | 4 / 0,3 | 1 | 2044 | 1422 | 1.00-1.00 | mc/mtl_restaurantstove (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (100 of 3679 not white, rgb down to 51, alpha down to 255) |
| com_roofvent1 | 7 | 3 / 0,2 | 1 | 176 | 164 | 1.00-1.00 | mc/mtl_roofvent (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_steel_ladder | 1 | 3 / 0,2 | 1 | 422 | 296 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_steel_ladder_top | 1 | 4 / 0,3 | 1 | 324 | 228 | 1.00-1.00 | mc/mtl_steel_ladder (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (7 of 660 not white, rgb down to 124, alpha down to 255) |
| com_teddy_bear | 1 | 4 / 0,3 | 1 | 226 | 288 | 0.75-0.75 | mc/mtl_prop_bear (lit, DXT1 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_transistor_radio | 1 | 4 / 0,3 | 1 | 343 | 382 | 1.00-1.00 | mc/mtl_transistor_radio (lit, DXT1 256x256) | ok | 1 bones, 4 rigid vertex lists |
| com_trashbag | 14 | 3 / 0,2 | 1 | 154 | 224 | 1.00-1.00 | mc/mtl_trashbag (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_trashbag1_black | 6 | 3 / 0,2 | 1 | 241 | 340 | 1.00-1.00 | mc/mtl_trashbag_black (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (167 of 479 not white, rgb down to 159, alpha down to 255) |
| com_trashbag1_white | 1 | 3 / 0,2 | 1 | 241 | 340 | 1.00-1.00 | mc/mtl_trashbag_white (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (167 of 479 not white, rgb down to 159, alpha down to 255) |
| com_trashbag2_green | 6 | 3 / 0,2 | 1 | 267 | 412 | 1.00-1.00 | mc/mtl_trashbag_green (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (67 of 889 not white, rgb down to 165, alpha down to 255) |
| com_trashcan_metal | 1 | 2 / 0,1 | 1 | 429 | 452 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (88 of 497 not white, rgb down to 92, alpha down to 255) |
| com_trashcan_metal_with_trash | 25 | 2 / 0,1 | 2 | 515 | 516 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512), mc/mtl_trash (lit, DXT5 256x256) | ok | 1 bones, 4 rigid vertex lists; vertex colours (86 of 675 not white, rgb down to 166, alpha down to 255) |
| com_tv1 | 10 | 3 / 0,2 | 1 | 287 | 240 | 1.00-1.50 | mc/mtl_television1 (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists; vertex colours (232 of 510 not white, rgb down to 191, alpha down to 255) |
| com_tv2 | 6 | 3 / 0,2 | 1 | 289 | 224 | 1.00-1.50 | mc/mtl_television2 (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists; vertex colours (287 of 517 not white, rgb down to 191, alpha down to 255) |
| com_water_heater | 9 | 3 / 0,2 | 1 | 990 | 650 | 1.00-1.00 | mc/mtl_com_water_heater (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank1 | 6 | 3 / 0,2 | 1 | 267 | 234 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (68 of 510 not white, rgb down to 194, alpha down to 255) |
| com_water_tank1_ladder | 4 | 2 / 0,1 | 1 | 240 | 120 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank1_stand | 6 | 3 / 0,2 | 1 | 672 | 320 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (257 of 1224 not white, rgb down to 175, alpha down to 255) |
| com_water_tank2_ladder | 1 | 2 / 0,1 | 1 | 192 | 96 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| foliage_bush_big | 48 | 3 / 0,2 | 1 | 528 | 286 | 1.00-1.00 | mc/mtl_brush_toujanebigbushy (lit, DXT3 512x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_drygrass_smallsquareclump | 24 | 1 / 0 | 1 | 30 | 10 | 1.00-1.00 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_drygrass_squareclump | 51 | 1 / 0 | 1 | 30 | 10 | 1.00-1.00 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_drygrass_triangularclump | 612 | 1 / 0 | 1 | 27 | 10 | 0.71-1.26 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_grass_squareclump | 110 | 1 / 0 | 1 | 30 | 10 | 1.00-1.00 | mc/mtl_newgrassgreen (lit, DXT3 256x256) | ok | - |
| foliage_grass_triangularclump | 3 | 1 / 0 | 1 | 27 | 10 | 1.00-1.00 | mc/mtl_newgrassgreen (lit, DXT3 256x256) | ok | - |
| foliage_litedrygrass_squareclump | 342 | 1 / 0 | 1 | 30 | 10 | 0.50-1.00 | mc/mtl_lightdrygrass (lit, DXT3 256x256) | ok | - |
| foliage_litedrygrass_triclump | 98 | 1 / 0 | 1 | 27 | 10 | 0.75-1.00 | mc/mtl_lightdrygrass (lit, DXT3 256x256) | ok | - |
| foliage_litegrass_squareclump | 321 | 1 / 0 | 1 | 30 | 10 | 0.75-1.00 | mc/mtl_lightgrass (lit, DXT3 256x256) | ok | - |
| foliage_litegrass_triclump | 17 | 1 / 0 | 1 | 27 | 10 | 0.65-0.75 | mc/mtl_lightgrass (lit, DXT3 256x256) | ok | - |
| foliage_riverreeds_group | 147 | 4 / 0,3 | 2 | 510 | 560 | 0.73-1.00 | mc/mtl_riverreeds_cattails (lit, DXT5 1024x512), mc/mtl_riverreeds (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_riverreeds: image reference resolved |
| foliage_shrub_browntall | 39 | 1 / 0 | 1 | 32 | 16 | 1.00-1.00 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_desertspikey | 25 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (24 of 24 not white, rgb down to 172, alpha down to 255) |
| foliage_shrub_greenfan | 67 | 1 / 0 | 1 | 32 | 20 | 1.00-1.00 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 136, alpha down to 255) |
| foliage_tree_palm_bushy_1 | 53 | 4 / 0,3 | 3 | 2885 | 2960 | 1.00-1.00 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4608 of 5853 not white, rgb down to 128, alpha down to 255) |
| foliage_tree_palm_tall_1 | 9 | 4 / 0,3 | 3 | 2504 | 2144 | 1.00-1.00 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4222 of 5539 not white, rgb down to 129, alpha down to 255) |
| me_ac_big | 5 | 2 / 0,1 | 1 | 72 | 66 | 1.00-1.50 | mc/mtl_ac_big (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_ac_window | 39 | 3 / 0,2 | 1 | 92 | 56 | 0.70-1.00 | mc/mtl_ac_window (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists |
| me_antenna | 45 | 2 / 0,1 | 1 | 656 | 318 | 1.00-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (60 of 1016 not white, rgb down to 161, alpha down to 255) |
| me_antenna2 | 11 | 2 / 0,1 | 1 | 696 | 350 | 1.00-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| me_antenna3 | 11 | 2 / 0,1 | 1 | 684 | 324 | 1.00-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (40 of 1076 not white, rgb down to 179, alpha down to 255) |
| me_balcony_01 | 39 | 3 / 0,2 | 2 | 1289 | 1000 | 1.00-1.00 | mc/mtl_balcony_01 (lit, DXT1 512x256), mc/mtl_balcony_01_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_balcony_01_metal: image reference resolved |
| me_balcony_railing_01 | 17 | 1 / 0 | 1 | 208 | 104 | 1.00-1.00 | mc/me_corrugated_metal01 (lit, DXT1 256x256) | ok | - |
| me_banana_box1 | 8 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_banana_box (lit, DXT1 256x512) | ok | - |
| me_banana_box2 | 21 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_banana_box (lit, DXT1 256x512) | ok | - |
| me_basket_rattan01 | 2 | 4 / 0,3 | 1 | 423 | 492 | 1.00-1.00 | mc/mtl_basket_rattan (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_basket_wicker01 | 2 | 4 / 0,3 | 1 | 433 | 556 | 1.00-1.00 | mc/mtl_basket_wicker (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_box_citrusfruitopenshort_1 | 16 | 3 / 0,2 | 1 | 230 | 156 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_brick_wall_dest | 20 | 1 / 0 | 1 | 316 | 204 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (316 of 316 not white, rgb down to 227, alpha down to 255) |
| me_brick_wall_dest2 | 11 | 1 / 0 | 1 | 314 | 224 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | vertex colours (314 of 314 not white, rgb down to 227, alpha down to 255) |
| me_brickwallhorz_dest | 2 | 1 / 0 | 1 | 109 | 86 | 1.00-1.00 | mc/mtl_brick_wall_dest2 (lit, DXT1 256x128) | ok | vertex colours (109 of 109 not white, rgb down to 207, alpha down to 255) |
| me_brickwallvert_dest | 15 | 1 / 0 | 1 | 342 | 236 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_brickwallvert_dest2 | 22 | 1 / 0 | 1 | 287 | 188 | 1.00-1.00 | mc/mtl_brick_wall_dest (lit, DXT1 256x256) | ok | - |
| me_cafesign | 1 | 1 / 0 | 1 | 227 | 150 | 1.00-1.00 | mc/mtl_me_cafesign (lit, DXT1 256x512) | ok | vertex colours (32 of 227 not white, rgb down to 166, alpha down to 255) |
| me_canopy_01 | 1 | 3 / 0,2 | 2 | 400 | 326 | 1.00-1.00 | mc/mtl_canopy01 (lit, DXT5 512x512), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 782 not white, rgb down to 95, alpha down to 255) |
| me_canopy_04 | 21 | 2 / 0,1 | 2 | 256 | 180 | 1.00-1.25 | mc/mtl_canopy03 (lit, DXT5 256x256), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 4 rigid vertex lists; vertex colours (120 of 380 not white, rgb down to 189, alpha down to 255) |
| me_canopy_05 | 2 | 2 / 0,1 | 2 | 185 | 138 | 1.00-1.00 | mc/mtl_canopy04 (lit, DXT5 256x256), mc/mtl_canopy_metal (lit, DXT1 128x32) | ok | 1 bones, 4 rigid vertex lists; vertex colours (45 of 312 not white, rgb down to 157, alpha down to 255) |
| me_canopy_2x4_1 | 21 | 2 / 0,1 | 1 | 276 | 218 | 1.00-1.40 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_2 | 24 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.40 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x5_1 | 3 | 1 / 0 | 1 | 292 | 234 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_1 | 31 | 1 / 0 | 1 | 264 | 176 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_3x4_4 | 2 | 1 / 0 | 1 | 336 | 232 | 1.20-1.20 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_5x11 | 2 | 3 / 0,2 | 1 | 432 | 290 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_folded_01 | 6 | 4 / 0,3 | 1 | 487 | 478 | 1.00-1.00 | mc/mtl_canopy_folded_01 (lit, DXT5 512x256) | ok | 1 bones, 4 rigid vertex lists |
| me_canopy_large1 | 16 | 3 / 0,2 | 1 | 360 | 304 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large1_dmgleft | 2 | 3 / 0,2 | 1 | 358 | 316 | 1.00-1.10 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large2 | 3 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large3 | 17 | 3 / 0,2 | 1 | 672 | 570 | 1.00-1.25 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large4 | 3 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large5 | 3 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_chainlink_fence_pole | 8 | 3 / 0,2 | 1 | 239 | 226 | 1.00-1.00 | mc/mtl_chainlink_fence_pole (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| me_citrus_box1 | 14 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | - |
| me_citrus_box2 | 4 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | - |
| me_corrugated_metal2x4 | 6 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8 | 1 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x4 | 6 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8 | 8 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal8x8 | 2 | 3 / 0,2 | 1 | 432 | 420 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_dumpster | 5 | 4 / 0,3 | 2 | 990 | 592 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (340 of 1984 not white, rgb down to 80, alpha down to 255) |
| me_dumpster_close | 19 | 4 / 0,3 | 2 | 1100 | 658 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 2208 not white, rgb down to 80, alpha down to 255) |
| me_electricbox1 | 6 | 2 / 0,1 | 1 | 191 | 114 | 1.00-1.00 | mc/mtl_electric_box1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (132 of 261 not white, rgb down to 227, alpha down to 255) |
| me_electricbox2 | 21 | 3 / 0,2 | 1 | 166 | 128 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (100 of 352 not white, rgb down to 210, alpha down to 255) |
| me_electricbox3 | 1 | 2 / 0,1 | 1 | 126 | 104 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (68 of 174 not white, rgb down to 210, alpha down to 255) |
| me_electricbox4 | 17 | 3 / 0,2 | 1 | 180 | 96 | 0.25-1.00 | mc/mtl_electric_box3 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (126 of 306 not white, rgb down to 212, alpha down to 255) |
| me_fanceil1 | 13 | 3 / 0,2 | 1 | 246 | 212 | 1.00-1.00 | mc/mtl_fanceil (lit, DXT1 128x256) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang | 52 | 3 / 0,2 | 1 | 554 | 592 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang_on | 51 | 3 / 0,2 | 2 | 396 | 396 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512), mc/mtl_lightfluohang_on (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_lightfluohang_on: image reference resolved |
| me_market_stand1 | 9 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/mtl_market_stand1 (lit, DXT1 256x512) | ok | - |
| me_picture20 | 1 | 1 / 0 | 2 | 72 | 36 | 2.00-2.00 | mc/mtl_me_pictureframes (lit, DXT1 256x128), mc/mtl_me_paintings (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_picture21 | 1 | 1 / 0 | 2 | 72 | 36 | 2.00-2.00 | mc/mtl_me_pictureframes (lit, DXT1 256x128), mc/mtl_me_paintings (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_rebar01 | 10 | 1 / 0 | 1 | 314 | 240 | 1.00-1.00 | mc/mtl_rebar01 (lit, DXT1 16x128) | ok | vertex colours (160 of 314 not white, rgb down to 137, alpha down to 255) |
| me_rebar02 | 5 | 1 / 0 | 1 | 286 | 208 | 1.00-1.00 | mc/mtl_rebar01 (lit, DXT1 16x128) | ok | vertex colours (147 of 286 not white, rgb down to 137, alpha down to 255) |
| me_refrigerator | 3 | 3 / 0,2 | 1 | 591 | 466 | 1.00-1.00 | mc/mtl_refrigerator (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (540 of 1078 not white, rgb down to 205, alpha down to 255) |
| me_refrigerator2 | 1 | 3 / 0,2 | 1 | 587 | 448 | 1.00-1.00 | mc/mtl_refrigerator2 (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (620 of 1110 not white, rgb down to 205, alpha down to 255) |
| me_satellitedish | 42 | 3 / 0,2 | 1 | 1141 | 826 | 0.50-1.20 | mc/mtl_satellitedish (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_sign_locksmith1 | 4 | 1 / 0 | 1 | 336 | 212 | 1.00-1.50 | mc/mtl_me_locksmith (lit, DXT1 256x256) | ok | - |
| me_sign_magazinestand | 5 | 1 / 0 | 1 | 136 | 80 | 1.00-1.50 | mc/mtl_me_magazinestand (lit, DXT1 128x256) | ok | - |
| me_sign_miscshopsign | 6 | 1 / 0 | 1 | 184 | 92 | 1.00-1.50 | mc/mtl_me_orangesign (lit, DXT1 512x128) | ok | - |
| me_sign_noentry | 2 | 1 / 0 | 1 | 41 | 22 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_pastryshop | 3 | 1 / 0 | 1 | 312 | 156 | 1.50-1.50 | mc/mtl_me_pastryshop (lit, DXT1 256x128) | ok | vertex colours (32 of 312 not white, rgb down to 207, alpha down to 255) |
| me_sign_shakar | 11 | 1 / 0 | 1 | 136 | 68 | 1.00-1.50 | mc/mtl_sign_shakar (lit, DXT1 512x128) | ok | - |
| me_sign_teeth1 | 2 | 1 / 0 | 1 | 104 | 52 | 1.00-1.00 | mc/mtl_me_sign_teeth (lit, DXT1 256x256) | ok | - |
| me_sign_teeth2 | 3 | 1 / 0 | 1 | 104 | 52 | 1.00-1.00 | mc/mtl_me_sign_teeth (lit, DXT1 256x256) | ok | - |
| me_streetlight | 35 | 3 / 0,2 | 1 | 285 | 282 | 0.80-1.00 | mc/mtl_streetlight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_supermarket_sign | 6 | 1 / 0 | 1 | 64 | 32 | 1.00-1.50 | mc/mtl_supermarket_sign (lit, DXT1 256x256) | ok | - |
| me_telegraphpole | 24 | 3 / 0,2 | 1 | 772 | 506 | 1.00-1.00 | mc/mtl_telegraph_pole (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (818 of 1662 not white, rgb down to 161, alpha down to 255) |
| me_telegraphpole2 | 1 | 3 / 0,2 | 1 | 648 | 404 | 1.00-1.00 | mc/mtl_telegraph_pole (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (601 of 1314 not white, rgb down to 161, alpha down to 255) |
| me_wood_cage_large | 6 | 4 / 0,3 | 1 | 712 | 384 | 1.00-1.00 | mc/mtl_woodcage (lit, DXT5 512x512) | ok | 1 bones, 4 rigid vertex lists |
| me_wood_cage_small | 9 | 4 / 0,3 | 1 | 712 | 384 | 1.00-1.00 | mc/mtl_woodcage (lit, DXT5 512x512) | ok | 1 bones, 4 rigid vertex lists |
| me_woodcrateclosed | 6 | 3 / 0,2 | 1 | 430 | 216 | 1.00-1.00 | mc/mtl_wood_crate (lit, DXT5 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_woodcrateopen | 34 | 3 / 0,2 | 1 | 504 | 252 | 1.00-1.00 | mc/mtl_wood_crate (lit, DXT5 512x512) | ok | 1 bones, 3 rigid vertex lists |
| mil_razorwire_long_static | 5 | 4 / 0,3 | 1 | 2408 | 2400 | 1.00-1.00 | mc/mtl_razor_wire (lit, DXT5 512x64) | ok | 6 bones, 4 rigid vertex lists |
| vehicle_80s_sedan1_tandest | 2 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_tan (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_bus_destructable | 1 | 4 / 0,3 | 10 | 10826 | 7464 | 1.00-1.00 | mc/mtl_bus_c (lit, DXT1 2048x1024), mc/mtl_bus_window_c_inside (lit, DXT5 512x512), mc/mtl_bus_window_c_outside (lit, -), mc/mtl_bus_wire (lit, -), mc/mtl_bus_bottom (lit, DXT1 256x512) | ok | 25 bones, 39 rigid vertex lists; mc/mtl_bus_window_c_outside: image reference resolved; mc/mtl_bus_wire: image reference resolved; vertex colours (2642 of 25146 not white, rgb down to 141, alpha down to 255) |

World materials:

| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |
|---|---|---|---|---|---|---|---|
| wc/ch_dec_darkstain_01 | 14039 | yes | lit | ch_dec_darkstain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_woodboard_01 | 9855 | - | lit | me_woodboard_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_01 | 9249 | - | lit | me_trim_metal01_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_wire_black | 9031 | - | lit | me_wire_black (DXT1 256x32) | - / - | ok | - |
| wc/me_decal_adobe_top_01 | 9024 | yes | lit | me_adobe_top (DXT5 1024x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_concretewall02 | 8262 | - | lit | ch_concretewall02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_concrete_dest1 | 7550 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_plaster_brown | 7240 | - | lit | me_brown_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_02 | 6260 | - | lit | me_plaster_02 (DXT1 512x512) | - / - | ok | - |
| wc/me_trim_metal_conduit | 5787 | - | lit | me_trim_metal_conduit_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_plaster_03 | 5467 | - | lit | me_plaster_03 (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_01 | 5225 | - | lit | me_plaster_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_woodbeam_01 | 5190 | - | lit | me_wood_beam (DXT1 1024x64) | - / - | ok | - |
| wc/me_plaster_white | 4971 | - | lit | me_white_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_trash01 | 4773 | yes | lit | trash01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_ground_dirt02 | 3794 | - | lit | me_ground_sand02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_cinderblock_wall2 | 3780 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/ch_plaster01 | 3535 | - | lit | plaster01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brickwall_01 | 3119 | - | lit | me_brickwall_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_asphalt_road1 | 2615 | - | lit | me_asphalt_road1_color (DXT1 512x512) | - / - | ok | - |
| wc/me_metal_rust_02 | 2233 | - | lit | me_metal_rusty02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_metal_grey_02 | 2128 | - | lit | me_metal_grey02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_darkstain_01 | 2123 | - | lit | me_decal_darkstain_01 (DXT1 512x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_stone_road01 | 2013 | - | lit | me_stone_road01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_cracks_01 | 1803 | - | lit | me_cracks01_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_rubble01 | 1747 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodboard_02 | 1596 | - | lit | me_woodboard_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_stone_blend | 1466 | yes | lit | me_plaster_stone_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_dec_darkstain_02 | 1331 | yes | lit | ch_dec_darkstain_02 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_pinewood | 1269 | - | lit | me_pinewood_col (DXT1 256x512) | - / - | ok | - |
| wc/me_woodplanks01 | 1252 | - | lit | me_wood_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_door_rollup1 | 1131 | - | lit | me_garagedoor1 (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_curb | 1112 | - | lit | me_sidewalk_curb_color (DXT1 512x64) | - / - | ok | - |
| wc/me_plaster_stripes | 1018 | - | lit | me_plaster_05_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/me_clothes1 | 754 | - | lit | me_clothes1_col (DXT3 256x256) | ge128 / - | ok | - |
| wc/me_ground_mud1_decal | 627 | yes | lit | me_ground_mud1_color (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_rubble01_decal | 619 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_woodbeam_end_01 | 598 | - | lit | me_wood_beam_end (DXT1 64x64) | - / - | ok | - |
| wc/me_sidewalk_dogbone | 587 | - | lit | me_dogbone_walk (DXT1 512x512) | - / - | ok | - |
| wc/com_stain_01 | 539 | yes | lit | com_stain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ship_wall_stain5 | 532 | yes | lit | wall_stain5_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_trash_line01 | 529 | yes | lit | trash_line01_col (DXT5 128x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_sidewalk_01 | 497 | - | lit | me_sidewalk1 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_ground_dirt02_decal | 491 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_cinderblock_wall2_top | 486 | - | lit | me_cinderblock_wall02_t_col (DXT1 128x32) | - / - | ok | - |
| wc/me_window_shutters_01 | 479 | - | lit | me_window_shutters_01_col (DXT1 256x512) | - / - | ok | - |
| wc/me_window_greendirty | 460 | - | lit | me_window_greendirty (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_darkstain_04 | 388 | yes | lit | me_decal_darkstain_06 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_rubble_conc01 | 380 | - | lit | ch_rubble_conc01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_brick | 378 | yes | lit | me_decal_brick (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/shadowcaster | 376 | - | shadowcaster | ,shadow (DXT3 256x256) | - / - | ok | shadow caster only (no colour pass); hidden |
| wc/me_toptrim | 366 | - | lit | me_toptrim (DXT5 256x32) | gt0 / one/invsrcalpha | ok | - |
| wc/me_floor_02 | 338 | - | lit | me_floor_tile3 (DXT1 128x128) | - / - | ok | - |
| wc/me_marketstall_canopy5_v02 | 338 | - | lit | me_marketstall_canopy5_v02_col (DXT1 512x256) | - / - | ok | - |
| wc/me_decal_bullet_holes02 | 304 | yes | lit | me_decal_bullet_holes2_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_plaster_04 | 287 | - | lit | me_plaster_04 (DXT1 256x256) | - / - | ok | - |
| wc/ch_window_16 | 282 | - | lit | ch_window_16_col (DXT1 256x256) | - / - | ok | - |
| wc/me_tile1 | 279 | - | lit | me_tilefloor1_col (DXT1 256x256) | - / - | ok | - |
| wc/hdrportal_lighten | 259 | - | lit | ,$white (engine) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; no colour map exported |
| wc/me_plaster_01_blend | 250 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_floor_03 | 246 | - | lit | me_floor_tile2 (DXT1 64x64) | - / - | ok | - |
| wc/me_railing_plaster | 241 | - | lit | me_railing_plaster (DXT3 256x128) | ge128 / - | ok | - |
| wc/ch_asphaltcracks01_dec | 237 | yes | lit | ch_asphaltcracks01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_sidewalk_squares2 | 235 | - | lit | me_sidewalk_pavers2 (DXT1 256x256) | - / - | ok | - |
| wc/me_windowfence | 234 | - | lit | me_windowfence (DXT3 256x512) | ge128 / - | ok | - |
| wc/ch_rubble_conc01_decal | 232 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_windowfence_02 | 230 | - | lit | me_window_fence_col (DXT1 256x128) | - / - | ok | - |
| wc/me_decal_burned | 195 | yes | lit | me_decal_burned_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 14) |
| wc/ch_dec_burnt_middle01 | 187 | yes | lit | ch_burnt_middle_01 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_window_dirty1 | 170 | - | lit | me_dirtywindow1 (DXT1 256x256) | - / - | ok | - |
| wc/me_window_shutters_02 | 168 | - | lit | me_window_shutters_02_col (DXT1 256x512) | - / - | ok | - |
| wc/me_concrete_riverwall_paint | 142 | yes | lit | me_concrete_riverwall_paint_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_06 | 137 | - | lit | me_window_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_door_10 | 123 | - | lit | me_door_10_col (DXT1 256x512) | - / - | ok | - |
| wc/me_railing_plaster2 | 118 | - | lit | me_railing_plaster2 (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_glassdirt | 116 | - | lit | me_dirty_glass (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_tile2 | 107 | - | lit | me_tilefloor2_col (DXT1 256x256) | - / - | ok | - |
| wc/ch_tile_floor02 | 98 | - | lit | ch_tile_floor02_col (DXT1 256x256) | - / - | ok | - |
| wc/me_signs_01 | 91 | yes | lit | me_signs1 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 125) |
| wc/me_rebar2 | 79 | - | lit | me_rebarlong01_col#0 (DXT5 256x1024) | ge128 / - | ok | - |
| wc/me_decal_papers | 77 | yes | lit | me_paper_debris_c (DXT5 512x512) | ge128 / - | ok | alpha from the vertex colours (down to 0) |
| wc/me_sign_store_misc3 | 64 | - | lit | me_sign_store_orange (DXT1 1024x128) | - / - | ok | - |
| wc/me_wallvent_01 | 64 | yes | lit | me_wallvent1_col (DXT5 128x64) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_wallcorner_01 | 59 | yes | lit | me_decal_wallcorner_col (DXT5 256x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_darkstain_05 | 56 | yes | lit | me_decal_darkstain_07 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_flag2 | 55 | yes | lit | me_poster_flag2 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_06 | 52 | - | lit | me_door_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_fence_chainlink | 50 | - | lit | me_chainlink_fence_color#0 (DXT5 256x256) | ge128 / - | ok | - |
| wc/me_window_02 | 49 | yes | lit | me_window2_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_02 | 45 | - | lit | me_signs2 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_05 | 42 | - | lit | me_window5 (DXT1 256x512) | - / - | ok | - |
| wc/me_signs_03 | 42 | yes | lit | me_signs3 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_ground_02 | 40 | yes | lit | me_decal_ground_02 (DXT5 256x256) | ge128 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_door_12 | 39 | - | lit | ch_door_12_col (DXT1 256x512) | - / - | ok | - |
| wc/me_decal_plasterwall_06 | 39 | yes | lit | me_decal_plasterwall06 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_01 | 38 | yes | lit | me_window1_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/utility_light_hotspot | 34 | - | lit | hotspot1 (DXT5 128x128) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/me_poster_unity | 34 | yes | lit | me_poster_unity (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_darkstain_02 | 33 | yes | lit | me_decal_darkstain_04 (DXT1 256x64) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_door_03 | 26 | - | lit | me_door_narrow03 (DXT1 256x512) | - / - | ok | - |
| wc/ch_tile_floor03 | 24 | - | lit | ch_tile_floor03_col (DXT1 256x256) | - / - | ok | - |
| wc/me_sign_cafe | 24 | - | lit | me_sign_cafe (DXT1 512x128) | - / - | ok | - |
| wc/me_window_04 | 24 | - | lit | me_window4 (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_plasterwall_04 | 22 | yes | lit | me_decal_plasterwall04 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_deathblow1 | 22 | yes | lit | me_poster_deathblow1 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_pharmacy2 | 22 | yes | lit | me_sign_pharmacy2 (DXT5 64x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_misc_store | 21 | yes | lit | me_sign_misc_store (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_04 | 18 | - | lit | me_door_narrow05 (DXT1 256x512) | - / - | ok | - |
| wc/me_poster_deathblow3 | 18 | yes | lit | me_poster_deathblow3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sidewalk_curb_whiteorange | 17 | - | lit | me_sidewalk_curb_whiteorange_color (DXT1 512x64) | - / - | ok | - |
| wc/me_sign_roseshop | 17 | yes | lit | me_roseshop (DXT1 256x128) | ge128 / - | ok | - |
| wc/utility_light_godray | 16 | - | lit | long_ray1 (DXT5 64x256) | - / invdestcolor/one | ok | blend invdestcolor/one |
| wc/me_decal_plasterchunk | 16 | yes | lit | me_decal_plasterchunk (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_missile | 16 | yes | lit | me_poster_missile (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_sign1 | 14 | yes | lit | me_decal_sign1 (DXT5 256x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_sign2 | 14 | yes | lit | me_decal_misc_sign1 (DXT3 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_sign4 | 13 | yes | lit | me_decal_misc3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_pharmacy | 11 | - | lit | me_sign_pharmacy (DXT1 512x128) | - / - | ok | - |
| wc/me_decal_sign5 | 11 | yes | lit | me_decal_misc4 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_kleenexad | 10 | yes | lit | me_kleenex_ad (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_01 | 10 | yes | lit | me_decal_plasterwall01 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_poster_flag1 | 10 | yes | lit | me_poster_flag1 (DXT3 128x256) | ge128 / one/invsrcalpha | ok | - |
| wc/me_sign_hairsalon | 10 | yes | lit | me_hair_salon (DXT5 256x128) | ge128 / - | ok | - |
| wc/me_sign_martyrsquare | 9 | yes | lit | me_martyr_square (DXT5 256x64) | ge128 / - | ok | - |
| wc/me_sign_marble | 8 | - | lit | me_sign_marble (DXT1 512x128) | - / - | ok | - |
| wc/me_poster_missile_multiply | 8 | yes | lit | - (-) | - / zero/srccolor | ok | blend zero/srccolor; image reference resolved |
| wc/me_sign_arabiagulf_street | 8 | yes | lit | me_arabian_gulf_street (DXT5 256x64) | ge128 / - | ok | - |
| wc/ch_tile_floor01 | 7 | - | lit | ch_tile_floor01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_sign_clothingstore2 | 7 | - | lit | me_sign_clothing_store2 (DXT1 256x256) | - / - | ok | - |
| wc/me_sign_clothingstore | 6 | - | lit | me_sign_clothing_store (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_peelingpaint | 5 | yes | lit | me_decal_peelingpaint (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_07 | 4 | - | lit | me_door_07_col (DXT1 256x512) | - / - | ok | - |
| wc/me_decal_concretepatch | 4 | yes | lit | me_decal_concretepatch (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_03 | 4 | yes | lit | me_decal_plasterwall03 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_05 | 4 | yes | lit | me_decal_plasterwall05 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_poster1 | 4 | yes | lit | me_decal_poster1 (DXT5 128x128) | ge128 / - | ok | - |
| wc/me_decal_sign3 | 4 | yes | lit | me_decal_misc_sign2 (DXT5 128x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti22 | 3 | yes | lit | me_graffiti22 (DXT1 256x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graffiti30 | 3 | yes | lit | me_graffiti30 (DXT1 256x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graffiti31 | 2 | yes | lit | me_graffiti31 (DXT1 128x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graphitti_1 | 2 | yes | lit | me_graphitti_1 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_graphitti_4 | 2 | yes | lit | - (-) | - / zero/srccolor | ok | blend zero/srccolor; image reference resolved |

Script models:

| Model | Vertices | Triangles | Surfaces | Status | Issues |
|---|---|---|---|---|---|
| bc_hesco_barrier_med | 301 | 336 | 2 | ok | - |
| com_bomb_objective | 7502 | 4628 | 5 | ok | - |
| com_bomb_objective_d | 5568 | 3758 | 3 | ok | - |
| com_cellphone_on | 191 | 204 | 1 | ok | - |
| com_laptop_2_open | 396 | 284 | 2 | ok | mc/mtl_laptop_envu_screen: image reference resolved |
| com_plasticcase_beige_big | 3032 | 2388 | 1 | ok | - |
| mil_tntbomb_mp | 672 | 572 | 1 | ok | mc/mtl_tntbomb: material not in the zone extraction; mc/mtl_tntbomb: technique set: none |
| perc_juggernaut | 4 | 2 | 1 | ok | - |
| perc_martyrdom | 4 | 2 | 1 | ok | - |
| prop_flag_neutral | 305 | 520 | 1 | ok | mc/mtl_flag_neutral: material not in the zone extraction; mc/mtl_flag_neutral: technique set: none |
| vehicle_80s_sedan1_brn_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_brn_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_brn_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_brn_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_brn_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_brn_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_brn_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_brn_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_brn_hood_dam | 108 | 80 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_brn_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_brn_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_brn_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_brn_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_trunk_dam | 190 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_brn_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_green_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_green_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_green_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; mc/mtl_80s_econ_green: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_green_door_lb | 142 | 86 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_green_door_lf | 135 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_green_door_rb | 132 | 80 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_green_door_rf | 158 | 94 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved; vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_green_hood | 89 | 80 | 2 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_hood_dam | 108 | 80 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_lb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_lf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rb | 38 | 20 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_green_light_rf | 26 | 16 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_green_mirror_l | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_mirror_r | 59 | 50 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_trunk | 188 | 110 | 1 | ok | mc/mtl_80s_econ_green: image reference resolved |
| vehicle_80s_sedan1_green_trunk_dam | 190 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_green_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_silv_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_silv_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_silv_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_silv_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_silv_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_silv_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_silv_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_silv_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_silv_hood_dam | 108 | 80 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_silv_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_silv_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_silv_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_trunk_dam | 190 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_wheel_lf | 118 | 136 | 1 | ok | - |

</details>

<details><summary>mp_citystreets: 168 static models, 148 world materials, 95 script models</summary>

Static models:

| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |
|---|---|---|---|---|---|---|---|---|---|
| bc_militarytent_wood_table | 8 | 2 / 0,1 | 1 | 248 | 124 | 1.00-1.00 | mc/mtl_outhouse (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (96 of 368 not white, rgb down to 197, alpha down to 255) |
| bc_militarytentceilinglight_on | 5 | 3 / 0,2 | 1 | 396 | 396 | 1.00-1.00 | mc/mtl_militarytentceilinglight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| bog_b_cinderblock_clutter | 8 | 1 / 0 | 1 | 120 | 84 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512) | ok | vertex colours (64 of 120 not white, rgb down to 157, alpha down to 255) |
| ch_bedframemetal_gray | 3 | 3 / 0,2 | 1 | 624 | 700 | 1.00-1.00 | mc/mtl_bedframemetal (lit, DXT5 512x256) | ok | 1 bones, 3 rigid vertex lists |
| ch_crate32x48 | 12 | 4 / 0,3 | 1 | 696 | 348 | 1.00-1.00 | mc/mtl_ch_crates (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (96 of 1508 not white, rgb down to 238, alpha down to 255) |
| ch_dinerboothchair | 15 | 4 / 0,3 | 1 | 340 | 378 | 1.00-1.00 | mc/mtl_dinerboothchair (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinerboothtable | 2 | 4 / 0,3 | 1 | 385 | 328 | 1.00-1.00 | mc/mtl_dinerboothtable (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_dinerboothtable_2 | 7 | 4 / 0,3 | 1 | 385 | 328 | 1.00-1.00 | mc/mtl_dinerboothtable (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| ch_furniture_couch02 | 2 | 4 / 0,3 | 1 | 638 | 796 | 1.00-1.00 | mc/mtl_ch_couch01 (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (325 of 1462 not white, rgb down to 170, alpha down to 255) |
| ch_mattress_3 | 2 | 3 / 0,2 | 1 | 388 | 452 | 1.00-1.00 | mc/mtl_bed_mattress (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| ch_sign_taxi | 2 | 1 / 0 | 1 | 272 | 324 | 1.20-1.20 | mc/mtl_ch_sign_taxi (lit, DXT1 256x256) | ok | - |
| com_barrel_blue_rust | 3 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_blue_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_barrel_corrosive_rust | 2 | 4 / 0,3 | 2 | 420 | 516 | 1.00-1.00 | mc/mtl_barrel_blue_rust (lit, DXT1 512x512), mc/mtl_corrosive2 (lit, -) | ok | 1 bones, 8 rigid vertex lists; mc/mtl_corrosive2: image reference resolved |
| com_barrel_white_rust | 4 | 4 / 0,3 | 1 | 408 | 508 | 1.00-1.00 | mc/mtl_barrel_white_rust (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_blackhawk_spotlight_on_mg_setup | 10 | 3 / 0,2 | 4 | 447 | 322 | 1.00-1.00 | mc/mtl_bh_spotlight (lit, DXT1 256x256), mc/mtl_bh_spotlens (lit, -) | ok | 13 bones, 12 rigid vertex lists; mc/mtl_bh_spotlens: image reference resolved |
| com_bottle1 | 30 | 2 / 0,1 | 1 | 154 | 156 | 1.00-1.00 | mc/mtl_plasticbottles (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_cafe_chair | 9 | 3 / 0,2 | 1 | 288 | 160 | 1.00-1.00 | mc/mtl_cafe_chair (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_cafe_chair2 | 19 | 3 / 0,2 | 2 | 488 | 332 | 1.00-1.00 | mc/mtl_cafe_chair2 (lit, DXT1 256x256), mc/mtl_cafe_chair2_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_cafe_chair2_metal: image reference resolved; vertex colours (2 of 975 not white, rgb down to 224, alpha down to 255) |
| com_cafe_table2 | 12 | 2 / 0,1 | 2 | 217 | 226 | 1.00-1.00 | mc/mtl_cafe_table2 (lit, DXT1 512x512), mc/mtl_cafe_table2_base (lit, -) | ok | 1 bones, 4 rigid vertex lists; mc/mtl_cafe_table2_base: image reference resolved; vertex colours (201 of 366 not white, rgb down to 165, alpha down to 255) |
| com_cafe_wall_light_off | 28 | 1 / 0 | 1 | 202 | 166 | 1.00-2.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128) | ok | vertex colours (48 of 202 not white, rgb down to 191, alpha down to 255) |
| com_cafe_wall_light_on | 25 | 1 / 0 | 2 | 234 | 166 | 1.00-2.00 | mc/mtl_cafe_wall_light_off (lit, DXT1 256x128), mc/mtl_cafe_wall_light_on (lit, DXT1 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (48 of 234 not white, rgb down to 191, alpha down to 255) |
| com_cardboardbox01 | 80 | 3 / 0,2 | 2 | 96 | 50 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 6 rigid vertex lists; vertex colours (50 of 214 not white, rgb down to 166, alpha down to 255) |
| com_cardboardbox02 | 21 | 2 / 0,1 | 2 | 128 | 62 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 4 rigid vertex lists; vertex colours (38 of 206 not white, rgb down to 110, alpha down to 255) |
| com_cardboardbox03 | 4 | 3 / 0,2 | 2 | 178 | 88 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 6 rigid vertex lists; vertex colours (80 of 380 not white, rgb down to 110, alpha down to 255) |
| com_cardboardbox04 | 65 | 1 / 0 | 2 | 32 | 16 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256), mc/mtl_cardboardbox_decal (lit, DXT5 64x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (4 of 32 not white, rgb down to 199, alpha down to 255) |
| com_cardboardbox05 | 97 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | - |
| com_cardboardboxshortclosed_1 | 24 | 2 / 0,1 | 1 | 48 | 28 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_cardboardboxshortclosed_2 | 11 | 2 / 0,1 | 1 | 126 | 70 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_cardboardboxshortopen_1 | 1 | 2 / 0,1 | 1 | 160 | 100 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_cardboardboxshortopen_3 | 2 | 2 / 0,1 | 1 | 176 | 80 | 1.00-1.00 | mc/mtl_cardboardbox (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| com_clothing_rack_1 | 40 | 3 / 0,2 | 1 | 712 | 512 | 1.00-1.00 | mc/mtl_clothing_rack (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| com_electrical_pipe | 3 | 2 / 0,1 | 1 | 156 | 104 | 1.00-1.00 | mc/mtl_electrical_pipe (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (84 of 240 not white, rgb down to 0, alpha down to 255) |
| com_ex_airconditioner | 61 | 2 / 0,1 | 1 | 611 | 396 | 1.00-1.20 | mc/mtl_ex_airconditioner (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (124 of 981 not white, rgb down to 197, alpha down to 255) |
| com_flower_pot01 | 115 | 3 / 0,2 | 2 | 286 | 284 | 0.50-2.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_large (lit, DXT1 512x128) | ok | 1 bones, 6 rigid vertex lists |
| com_flower_pot02 | 77 | 4 / 0,3 | 2 | 304 | 444 | 0.50-3.00 | mc/mtl_flower_pot_dirt (lit, DXT1 128x128), mc/mtl_flower_pot_medium (lit, DXT1 512x128) | ok | 1 bones, 8 rigid vertex lists |
| com_junktire2 | 9 | 3 / 0,2 | 1 | 692 | 512 | 1.00-1.00 | mc/mtl_tire2 (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (438 of 1110 not white, rgb down to 181, alpha down to 255) |
| com_lightbox | 1 | 3 / 0,2 | 1 | 1112 | 910 | 1.00-1.00 | mc/mtl_lightbox_off (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_lightbox_on | 1 | 3 / 0,2 | 4 | 1141 | 930 | 1.00-1.00 | mc/mtl_lightbox_on (lit, DXT1 512x512), mc/gfx_floodlight_beam_godray75 (emissive, R8G8B8 128x128), mc/gfx_spotlight_lensflare_godray80 (emissive, DXT1 256x256), mc/gfx_floodlight_beam_godray85 (emissive, -) | ok | 2 bones, 12 rigid vertex lists; mc/gfx_floodlight_beam_godray75: blend invdestcolor/one; mc/gfx_floodlight_beam_godray75: technique set: emissive; mc/gfx_floodlight_beam_godray85: blend invdestcolor/one; mc/gfx_floodlight_beam_godray85: image reference resolved; mc/gfx_floodlight_beam_godray85: technique set: emissive; mc/gfx_spotlight_lensflare_godray80: blend one/one; mc/gfx_spotlight_lensflare_godray80: technique set: emissive; vertex colours (48 of 1856 not white, rgb down to 61, alpha down to 255) |
| com_mannequin1 | 6 | 1 / 0 | 1 | 1125 | 1622 | 1.00-1.00 | mc/mtl_mannequin (lit, DXT1 512x512) | ok | - |
| com_mannequin3 | 2 | 1 / 0 | 1 | 523 | 766 | 1.00-1.00 | mc/mtl_mannequin (lit, DXT1 512x512) | ok | - |
| com_pail_metal1 | 1 | 3 / 0,2 | 1 | 418 | 344 | 1.00-1.00 | mc/mtl_metal_pail (lit, DXT1 128x128) | ok | 1 bones, 3 rigid vertex lists; vertex colours (52 of 596 not white, rgb down to 117, alpha down to 255) |
| com_pallet_2 | 2 | 3 / 0,2 | 1 | 546 | 286 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (240 of 892 not white, rgb down to 179, alpha down to 255) |
| com_pallet_destroyed | 1 | 3 / 0,2 | 1 | 554 | 290 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_pallet_stack | 2 | 3 / 0,2 | 1 | 1920 | 960 | 1.00-1.00 | mc/mtl_pallet (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (3086 of 5195 not white, rgb down to 177, alpha down to 255) |
| com_plate_round1 | 84 | 2 / 0,1 | 1 | 122 | 168 | 1.00-1.00 | mc/mtl_dining_plates (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_plate_round2 | 28 | 2 / 0,1 | 1 | 122 | 168 | 1.00-1.00 | mc/mtl_dining_plates (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| com_pot_metal | 2 | 3 / 0,2 | 1 | 362 | 428 | 1.00-1.00 | mc/mtl_copperpan_metalpots (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; mc/mtl_copperpan_metalpots: image reference resolved; vertex colours (630 of 630 not white, rgb down to 15, alpha down to 255) |
| com_potted_plant01 | 38 | 3 / 0,2 | 1 | 418 | 374 | 0.75-2.00 | mc/mtl_potted_plant01 (lit, DXT5 256x512) | ok | 1 bones, 3 rigid vertex lists |
| com_potted_plant02 | 73 | 4 / 0,3 | 1 | 277 | 294 | 1.00-2.50 | mc/mtl_potted_plant02 (lit, DXT3 128x512) | ok | 1 bones, 4 rigid vertex lists |
| com_potted_plant03 | 86 | 3 / 0,2 | 1 | 237 | 264 | 0.71-4.00 | mc/mtl_potted_plant03 (lit, DXT3 128x256) | ok | 1 bones, 3 rigid vertex lists |
| com_restaurantsink_2comps | 1 | 4 / 0,3 | 1 | 1843 | 1692 | 1.00-1.00 | mc/mtl_restaurant_sink (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists |
| com_restaurantstainlessteelshelf_01 | 1 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstainlessteelshelf_02 | 27 | 2 / 0,1 | 1 | 744 | 584 | 1.00-1.00 | mc/mtl_restaurantstainlessteelshelf (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists |
| com_restaurantstovewithburner | 1 | 4 / 0,3 | 1 | 2044 | 1422 | 1.00-1.00 | mc/mtl_restaurantstove (lit, DXT1 512x512) | ok | 1 bones, 4 rigid vertex lists; vertex colours (100 of 3679 not white, rgb down to 51, alpha down to 255) |
| com_roofvent1 | 2 | 3 / 0,2 | 1 | 176 | 164 | 1.00-1.00 | mc/mtl_roofvent (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists |
| com_trashbag | 1 | 3 / 0,2 | 1 | 154 | 224 | 0.75-0.75 | mc/mtl_trashbag (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| com_trashbag1_green | 1 | 3 / 0,2 | 1 | 241 | 340 | 1.00-1.00 | mc/mtl_trashbag_green (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (167 of 479 not white, rgb down to 159, alpha down to 255) |
| com_trashcan_metal | 7 | 2 / 0,1 | 1 | 429 | 452 | 1.00-1.00 | mc/mtl_trashcan_metal (lit, DXT1 256x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (88 of 497 not white, rgb down to 92, alpha down to 255) |
| com_utility_light_off | 2 | 4 / 0,3 | 1 | 478 | 752 | 1.00-1.00 | mc/mtl_utility_light_off (lit, DXT1 128x256) | ok | 1 bones, 4 rigid vertex lists |
| com_vending_can_new1_lit | 1 | 3 / 0,2 | 2 | 1017 | 666 | 1.20-1.20 | mc/mtl_can_machine3 (lit, DXT1 512x512), mc/mtl_can_machine3_lit (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_can_machine3_lit: image reference resolved |
| com_vending_can_old2_lit | 3 | 3 / 0,2 | 2 | 1247 | 866 | 1.20-1.20 | mc/mtl_can_machine2 (lit, DXT1 512x512), mc/mtl_can_machine2_lit (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_can_machine2_lit: image reference resolved |
| com_wagon_donkey_nohandle | 1 | 4 / 0,3 | 3 | 1108 | 1026 | 1.40-1.40 | mc/mtl_wagon_donkey (lit, DXT1 512x512), mc/mtl_wagon_donkey_metal (lit, -), mc/mtl_wagon_donkey_rubber (lit, -) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_wagon_donkey_metal: image reference resolved; mc/mtl_wagon_donkey_rubber: image reference resolved |
| com_water_tank1 | 15 | 3 / 0,2 | 1 | 267 | 234 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (68 of 510 not white, rgb down to 194, alpha down to 255) |
| com_water_tank1_ladder | 11 | 2 / 0,1 | 1 | 240 | 120 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank1_stand | 11 | 3 / 0,2 | 1 | 672 | 320 | 1.00-1.00 | mc/mtl_water_tower (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists; vertex colours (257 of 1224 not white, rgb down to 175, alpha down to 255) |
| com_water_tank2 | 11 | 3 / 0,2 | 1 | 367 | 302 | 0.75-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 3 rigid vertex lists |
| com_water_tank2_ladder | 10 | 2 / 0,1 | 1 | 192 | 96 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| com_water_tank2_stand | 10 | 2 / 0,1 | 1 | 720 | 344 | 1.00-1.00 | mc/mtl_water_tank (lit, DXT1 1024x512) | ok | 1 bones, 2 rigid vertex lists |
| foliage_bush_big | 22 | 3 / 0,2 | 1 | 528 | 286 | 0.50-1.14 | mc/mtl_brush_toujanebigbushy (lit, DXT3 512x512) | ok | 1 bones, 3 rigid vertex lists |
| foliage_drygrass_smallsquareclump | 878 | 1 / 0 | 1 | 30 | 10 | 0.70-1.30 | mc/mtl_drygrass (lit, DXT3 256x256) | ok | - |
| foliage_grass_short_squareclump | 6 | 1 / 0 | 1 | 30 | 10 | 1.00-1.00 | mc/mtl_newgrassgreen (lit, DXT3 256x256) | ok | - |
| foliage_shrub_brownshort | 1 | 1 / 0 | 1 | 12 | 6 | 1.20-1.20 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (12 of 12 not white, rgb down to 86, alpha down to 255) |
| foliage_shrub_browntall | 12 | 1 / 0 | 1 | 32 | 16 | 0.72-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 81, alpha down to 255) |
| foliage_shrub_desertspikey | 1 | 1 / 0 | 1 | 24 | 12 | 2.00-2.00 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (24 of 24 not white, rgb down to 172, alpha down to 255) |
| foliage_shrub_graytall | 1 | 1 / 0 | 1 | 32 | 16 | 1.30-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 173, alpha down to 255) |
| foliage_shrub_greenfan | 1 | 1 / 0 | 1 | 32 | 20 | 1.30-1.30 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | vertex colours (32 of 32 not white, rgb down to 136, alpha down to 255) |
| foliage_shrub_group01 | 91 | 2 / 0,1 | 1 | 204 | 102 | 0.50-1.29 | mc/mtl_desertshrubs (lit, DXT3 512x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (271 of 306 not white, rgb down to 118, alpha down to 255) |
| foliage_tree_palm_bushy_1 | 20 | 4 / 0,3 | 3 | 2885 | 2960 | 0.60-1.11 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4608 of 5853 not white, rgb down to 128, alpha down to 255) |
| foliage_tree_palm_med_1 | 15 | 4 / 0,3 | 3 | 2518 | 2168 | 0.75-1.27 | mc/mtl_palmtree_fronds (lit, DXT3 1024x512), mc/mtl_palmtree_bark (lit, -) | ok | 4 bones, 5 rigid vertex lists; 6 skinned / deformed surfaces (drawn in the bind pose); mc/mtl_palmtree_bark: image reference resolved; vertex colours (4493 of 5619 not white, rgb down to 126, alpha down to 255) |
| me_ac_big | 18 | 2 / 0,1 | 1 | 72 | 66 | 1.50-2.00 | mc/mtl_ac_big (lit, DXT1 512x512) | ok | 1 bones, 2 rigid vertex lists |
| me_ac_window | 70 | 3 / 0,2 | 1 | 92 | 56 | 1.00-1.00 | mc/mtl_ac_window (lit, DXT1 512x512) | ok | 2 bones, 3 rigid vertex lists |
| me_antenna | 47 | 2 / 0,1 | 1 | 656 | 318 | 0.70-1.00 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (60 of 1016 not white, rgb down to 161, alpha down to 255) |
| me_antenna2 | 48 | 2 / 0,1 | 1 | 696 | 350 | 0.99-1.01 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (146 of 1084 not white, rgb down to 161, alpha down to 255) |
| me_antenna3 | 56 | 2 / 0,1 | 1 | 684 | 324 | 0.70-1.07 | mc/mtl_antenna (lit, DXT1 128x512) | ok | 1 bones, 2 rigid vertex lists; vertex colours (40 of 1076 not white, rgb down to 179, alpha down to 255) |
| me_balcony_01 | 131 | 3 / 0,2 | 2 | 1289 | 1000 | 1.00-1.00 | mc/mtl_balcony_01 (lit, DXT1 512x256), mc/mtl_balcony_01_metal (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_balcony_01_metal: image reference resolved |
| me_balcony_railing_01 | 62 | 1 / 0 | 1 | 208 | 104 | 1.00-1.00 | mc/me_corrugated_metal01 (lit, DXT1 256x256) | ok | - |
| me_balcony_railing_02 | 92 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/me_corrugated_metal01 (lit, DXT1 256x256) | ok | - |
| me_banana_box1 | 3 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_banana_box (lit, DXT1 256x512) | ok | - |
| me_banana_box2 | 6 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_banana_box (lit, DXT1 256x512) | ok | - |
| me_basket_wicker04 | 1 | 4 / 0,3 | 1 | 450 | 556 | 1.00-1.00 | mc/mtl_basket_wicker (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_basket_wicker05 | 3 | 4 / 0,3 | 1 | 382 | 492 | 1.00-1.00 | mc/mtl_basket_wicker (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_basket_wicker07 | 3 | 4 / 0,3 | 1 | 365 | 460 | 1.00-1.00 | mc/mtl_basket_wicker (lit, DXT1 256x512) | ok | 1 bones, 4 rigid vertex lists |
| me_box_citrusfruitopen_1 | 6 | 3 / 0,2 | 1 | 230 | 156 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_box_citrusfruitopen_2 | 2 | 3 / 0,2 | 1 | 230 | 156 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_box_citrusfruitopenshort_1 | 22 | 3 / 0,2 | 1 | 230 | 156 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_box_citrusfruitopenshort_2 | 19 | 3 / 0,2 | 1 | 230 | 156 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_cafesign | 1 | 1 / 0 | 1 | 227 | 150 | 2.00-2.00 | mc/mtl_me_cafesign (lit, DXT1 256x512) | ok | vertex colours (32 of 227 not white, rgb down to 166, alpha down to 255) |
| me_canopy_2x4_1 | 62 | 2 / 0,1 | 1 | 276 | 218 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_2 | 23 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_3 | 175 | 2 / 0,1 | 1 | 468 | 376 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_4 | 55 | 2 / 0,1 | 1 | 288 | 234 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_2x4_5 | 12 | 2 / 0,1 | 1 | 290 | 236 | 1.00-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 2 rigid vertex lists |
| me_canopy_3x4_1 | 20 | 1 / 0 | 1 | 264 | 176 | 1.00-1.00 | mc/mtl_canopy06 (lit, DXT5 1024x1024) | ok | - |
| me_canopy_5x11 | 2 | 3 / 0,2 | 1 | 432 | 290 | 1.30-1.30 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large1 | 50 | 3 / 0,2 | 1 | 360 | 304 | 0.75-1.00 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large2 | 8 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.20 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_canopy_large4 | 11 | 3 / 0,2 | 1 | 660 | 570 | 1.00-1.30 | mc/mtl_canopy05 (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| me_citrus_box1 | 6 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | - |
| me_citrus_box2 | 4 | 1 / 0 | 1 | 24 | 12 | 1.00-1.00 | mc/mtl_citrus_box (lit, DXT1 256x512) | ok | - |
| me_concrete_barrier | 46 | 3 / 0,2 | 1 | 222 | 204 | 0.89-1.00 | mc/mtl_barrier (lit, DXT1 512x256) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x4 | 4 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal2x8 | 5 | 3 / 0,2 | 1 | 120 | 108 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x4 | 4 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal4x8 | 23 | 3 / 0,2 | 1 | 228 | 212 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_corrugated_metal8x8 | 5 | 3 / 0,2 | 1 | 432 | 420 | 1.00-1.00 | mc/mtl_corrugated_metal (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_dumpster_close | 23 | 4 / 0,3 | 2 | 1100 | 658 | 1.00-1.00 | mc/mtl_dumpster (lit, DXT1 512x512), mc/mtl_dumpster_lid (lit, DXT1 128x256) | ok | 1 bones, 6 rigid vertex lists; vertex colours (283 of 2208 not white, rgb down to 80, alpha down to 255) |
| me_electricbox1 | 16 | 2 / 0,1 | 1 | 191 | 114 | 1.00-1.00 | mc/mtl_electric_box1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists; vertex colours (132 of 261 not white, rgb down to 227, alpha down to 255) |
| me_electricbox2 | 1 | 3 / 0,2 | 1 | 166 | 128 | 1.00-1.00 | mc/mtl_electric_box2 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (100 of 352 not white, rgb down to 210, alpha down to 255) |
| me_electricbox4 | 21 | 3 / 0,2 | 1 | 180 | 96 | 0.25-1.00 | mc/mtl_electric_box3 (lit, DXT1 256x256) | ok | 1 bones, 3 rigid vertex lists; vertex colours (126 of 306 not white, rgb down to 212, alpha down to 255) |
| me_fanceil1 | 13 | 3 / 0,2 | 1 | 246 | 212 | 1.00-1.00 | mc/mtl_fanceil (lit, DXT1 128x256) | ok | 1 bones, 3 rigid vertex lists |
| me_gas_pump | 3 | 3 / 0,2 | 1 | 1167 | 960 | 1.00-1.00 | mc/mtl_oil_pump (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (32 of 2477 not white, rgb down to 153, alpha down to 255) |
| me_hanging_clothes_sheet_white | 11 | 2 / 0,1 | 1 | 160 | 200 | 1.00-1.50 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_sweater_brown | 10 | 2 / 0,1 | 1 | 168 | 150 | 1.00-1.30 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_tank_pink | 9 | 2 / 0,1 | 1 | 166 | 148 | 1.00-1.50 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_hanging_clothes_tshirt_striped | 12 | 2 / 0,1 | 1 | 157 | 156 | 1.00-1.50 | mc/mtl_hanging_clothes (lit, DXT1 1024x256) | ok | 1 bones, 2 rigid vertex lists |
| me_iron_gate | 1 | 1 / 0 | 1 | 2520 | 1260 | 0.75-0.75 | mc/mtl_iron_gate (lit, DXT1 512x512) | ok | - |
| me_lightfluohang | 13 | 3 / 0,2 | 1 | 554 | 592 | 1.00-1.00 | mc/mtl_lightfluo (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_lightfluohang_on | 35 | 3 / 0,2 | 2 | 396 | 396 | 1.00-1.25 | mc/mtl_lightfluo (lit, DXT1 256x512), mc/mtl_lightfluohang_on (lit, -) | ok | 1 bones, 6 rigid vertex lists; mc/mtl_lightfluohang_on: image reference resolved |
| me_market_canopy11 | 1 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy3 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_canopy3 | 2 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy1 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_canopy7 | 5 | 1 / 0 | 2 | 154 | 88 | 1.00-1.00 | mc/mtl_canopy_support (lit, DXT1 512x64), mc/mtl_market_canopy2 (lit, DXT1 256x256) | ok | 1 bones, 2 rigid vertex lists |
| me_market_umbrella_3 | 2 | 3 / 0,2 | 2 | 508 | 426 | 0.80-1.00 | mc/mtl_marketumbrella03 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_market_umbrella_5 | 4 | 3 / 0,2 | 2 | 506 | 426 | 0.75-1.00 | mc/mtl_marketumbrella05 (lit, DXT1 256x512), mc/me_metal_grey_01 (lit, DXT1 512x512) | ok | 1 bones, 6 rigid vertex lists |
| me_mosque_tower02 | 2 | 2 / 0,1 | 5 | 1060 | 672 | 1.00-1.00 | mc/me_cinderblock_wall2 (lit, DXT1 512x512), mc/ch_concrete_strips01 (lit, DXT1 512x512), mc/me_windowfence (lit, DXT3 256x512), mc/me_cargocontainergreen_roof (lit, DXT1 512x512), mc/me_plaster_01 (lit, DXT1 512x512) | ok | 1 bones, 10 rigid vertex lists |
| me_plastic_crate1 | 14 | 1 / 0 | 1 | 104 | 60 | 1.00-1.00 | mc/mtl_plastic_crates (lit, DXT5 256x512) | ok | - |
| me_plastic_crate3 | 6 | 1 / 0 | 1 | 104 | 60 | 1.00-1.00 | mc/mtl_plasticcrate_blue (lit, DXT5 256x512) | ok | - |
| me_plastic_crate4 | 3 | 1 / 0 | 1 | 104 | 60 | 1.00-1.00 | mc/mtl_plasticcrate_brown (lit, DXT5 256x512) | ok | - |
| me_plastic_crate5 | 2 | 1 / 0 | 1 | 104 | 60 | 1.00-1.00 | mc/mtl_plasticcrate_green (lit, DXT5 256x512) | ok | - |
| me_plastic_crate8 | 1 | 1 / 0 | 1 | 48 | 28 | 1.00-1.00 | mc/mtl_plasticcrate_brown (lit, DXT5 256x512) | ok | - |
| me_refrigerator | 1 | 3 / 0,2 | 1 | 591 | 466 | 1.00-1.00 | mc/mtl_refrigerator (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (540 of 1078 not white, rgb down to 205, alpha down to 255) |
| me_refrigerator2 | 1 | 3 / 0,2 | 1 | 587 | 448 | 1.00-1.00 | mc/mtl_refrigerator2 (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (620 of 1110 not white, rgb down to 205, alpha down to 255) |
| me_roof_sign_01 | 7 | 1 / 0 | 3 | 891 | 820 | 1.00-1.00 | mc/me_i_beam (lit, DXT1 128x1024), mc/me_pinewood (lit, DXT1 256x512), mc/me_sign_hairsalon (lit, DXT5 256x128) | ok | 1 bones, 3 rigid vertex lists |
| me_roof_sign_02 | 4 | 1 / 0 | 3 | 1043 | 524 | 1.00-1.00 | mc/me_metal_rust_02 (lit, DXT1 512x512), mc/me_pinewood (lit, DXT1 256x512), mc/me_sign_roseshop (lit, DXT1 256x128) | ok | 1 bones, 3 rigid vertex lists |
| me_roof_sign_03 | 1 | 1 / 0 | 1 | 883 | 816 | 1.00-1.00 | mc/me_i_beam (lit, DXT1 128x1024) | ok | - |
| me_satellitedish | 104 | 3 / 0,2 | 1 | 1141 | 826 | 0.70-1.20 | mc/mtl_satellitedish (lit, DXT1 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_sign_locksmith1 | 1 | 1 / 0 | 1 | 336 | 212 | 1.20-1.20 | mc/mtl_me_locksmith (lit, DXT1 256x256) | ok | - |
| me_sign_locksmith2 | 3 | 1 / 0 | 1 | 100 | 76 | 1.00-1.50 | mc/mtl_me_locksmith (lit, DXT1 256x256) | ok | - |
| me_sign_magazinestand | 6 | 1 / 0 | 1 | 136 | 80 | 1.00-1.50 | mc/mtl_me_magazinestand (lit, DXT1 128x256) | ok | - |
| me_sign_miscshopsign | 6 | 1 / 0 | 1 | 184 | 92 | 1.00-1.00 | mc/mtl_me_orangesign (lit, DXT1 512x128) | ok | - |
| me_sign_pastryshop | 3 | 1 / 0 | 1 | 312 | 156 | 1.00-1.50 | mc/mtl_me_pastryshop (lit, DXT1 256x128) | ok | vertex colours (32 of 312 not white, rgb down to 207, alpha down to 255) |
| me_sign_shakar | 11 | 1 / 0 | 1 | 136 | 68 | 1.00-2.00 | mc/mtl_sign_shakar (lit, DXT1 512x128) | ok | - |
| me_sign_stop | 2 | 1 / 0 | 1 | 40 | 20 | 1.00-1.00 | mc/mtl_me_streetsigns (lit, DXT5 256x256) | ok | - |
| me_sign_teeth1 | 1 | 1 / 0 | 1 | 104 | 52 | 1.00-1.00 | mc/mtl_me_sign_teeth (lit, DXT1 256x256) | ok | - |
| me_sign_teeth2 | 1 | 1 / 0 | 1 | 104 | 52 | 1.30-1.30 | mc/mtl_me_sign_teeth (lit, DXT1 256x256) | ok | - |
| me_streetlight | 17 | 3 / 0,2 | 1 | 285 | 282 | 1.00-1.00 | mc/mtl_streetlight (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists |
| me_supermarket_sign | 10 | 1 / 0 | 1 | 64 | 32 | 1.00-2.00 | mc/mtl_supermarket_sign (lit, DXT1 256x256) | ok | - |
| me_telegraphpole | 9 | 3 / 0,2 | 1 | 772 | 506 | 1.00-1.00 | mc/mtl_telegraph_pole (lit, DXT1 256x512) | ok | 1 bones, 3 rigid vertex lists; vertex colours (818 of 1662 not white, rgb down to 161, alpha down to 255) |
| me_tomato_crate1 | 14 | 1 / 0 | 2 | 597 | 572 | 1.00-1.00 | mc/mtl_tomato (lit, DXT1 256x512), mc/mtl_plastic_crates (lit, DXT5 256x512) | ok | 1 bones, 2 rigid vertex lists |
| me_wood_cage_large | 13 | 4 / 0,3 | 1 | 712 | 384 | 1.00-1.00 | mc/mtl_woodcage (lit, DXT5 512x512) | ok | 1 bones, 4 rigid vertex lists |
| me_wood_cage_small | 24 | 4 / 0,3 | 1 | 712 | 384 | 1.00-1.00 | mc/mtl_woodcage (lit, DXT5 512x512) | ok | 1 bones, 4 rigid vertex lists |
| me_woodcrateclosed | 58 | 3 / 0,2 | 1 | 430 | 216 | 1.00-1.00 | mc/mtl_wood_crate (lit, DXT5 512x512) | ok | 1 bones, 3 rigid vertex lists |
| me_woodcrateopen | 14 | 3 / 0,2 | 1 | 504 | 252 | 1.00-1.00 | mc/mtl_wood_crate (lit, DXT5 512x512) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_long | 2 | 3 / 0,2 | 1 | 746 | 1056 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| mil_sandbag_desert_short | 2 | 3 / 0,2 | 1 | 373 | 528 | 1.00-1.00 | mc/mtl_sandbags (lit, DXT1 1024x1024) | ok | 1 bones, 3 rigid vertex lists |
| prop_flag_opfor | 4 | None / 0 | 1 | 305 | 520 | 1.00-1.00 | mc/mtl_flag_opfor (none, -) | ok | mc/mtl_flag_opfor: material not in the zone extraction; mc/mtl_flag_opfor: technique set: none |
| vehicle_80s_sedan1_reddest | 1 | 1 / 0 | 2 | 2794 | 2232 | 1.00-1.00 | mc/mtl_80s_econdestroy_red (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 2 rigid vertex lists; vertex colours (625 of 2794 not white, rgb down to 27, alpha down to 255) |
| vehicle_80s_wagon1_brndest | 1 | 3 / 0,2 | 2 | 3732 | 2952 | 1.00-1.00 | mc/mtl_80s_econdestroy_brn (lit, DXT1 2048x1024), mc/mtl_80s_edestroy_glass (lit, DXT5 256x128) | ok | 1 bones, 6 rigid vertex lists; vertex colours (7341 of 7640 not white, rgb down to 47, alpha down to 255) |
| vehicle_delivery_truck | 6 | 4 / 0,3 | 3 | 6083 | 5988 | 1.00-1.00 | mc/mtl_delivery_truck_body (lit, DXT1 1024x1024), mc/mtl_delivery_truck_glass (lit, DXT5 512x512), mc/mtl_delivery_truck_tires (lit, -) | ok | 1 bones, 12 rigid vertex lists; mc/mtl_delivery_truck_tires: image reference resolved |

World materials:

| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |
|---|---|---|---|---|---|---|---|
| wc/me_corrugated_metal01 | 40106 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodboard_01 | 20523 | - | lit | me_woodboard_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_adobe_top_01 | 17868 | - | lit | me_adobe_top (DXT5 1024x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_trim_metal_01 | 15647 | - | lit | me_trim_metal01_col (DXT1 128x1024) | - / - | ok | - |
| wc/me_woodplanks01 | 11174 | - | lit | me_wood_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_03 | 9579 | - | lit | me_plaster_03 (DXT1 512x512) | - / - | ok | - |
| wc/me_cinderblock_wall2 | 9467 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_metal_rust_03 | 8990 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_woodbeam_01 | 7132 | - | lit | me_wood_beam (DXT1 1024x64) | - / - | ok | - |
| wc/me_wire_black | 6510 | - | lit | me_wire_black (DXT1 256x32) | - / - | ok | - |
| wc/me_window_shutters_01 | 4643 | - | lit | me_window_shutters_01_col (DXT1 256x512) | - / - | ok | - |
| wc/me_plaster_white | 4247 | - | lit | me_white_plaster (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster01 | 3644 | - | lit | plaster01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brickwall_01 | 3601 | - | lit | me_brickwall_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_clothes1 | 3260 | - | lit | me_clothes1_col (DXT3 256x256) | ge128 / - | ok | - |
| wc/ch_concretewall01 | 3060 | - | lit | ch_concretewall01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_brick_01 | 2896 | - | lit | ,me_brick_01 (DXT1 256x256) | - / - | ok | - |
| wc/me_plaster_02 | 2374 | - | lit | me_plaster_02 (DXT1 512x512) | - / - | ok | - |
| wc/ch_dec_darkstain_01 | 2246 | yes | lit | ch_dec_darkstain_01 (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_concretewall02 | 2183 | - | lit | ch_concretewall02_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_woodplank02 | 1998 | - | lit | ch_dec_wood01_col (DXT5 512x512) | - / - | ok | - |
| wc/ch_trim_stone01 | 1971 | - | lit | ch_trim_stone01_col (DXT1 512x64) | - / - | ok | - |
| wc/me_ground_dirt02_decal | 1806 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_door_11 | 1580 | - | lit | me_door_11_col (DXT1 512x512) | - / - | ok | - |
| wc/me_roof_01 | 1564 | - | lit | me_roof (DXT1 512x512) | - / - | ok | - |
| wc/me_floor_concrete | 1557 | - | lit | me_floor_concrete_c (DXT1 512x512) | - / - | ok | - |
| wc/me_pinewood | 1455 | - | lit | - (-) | - / - | ok | image reference NOT resolved |
| wc/ch_woodwall01 | 1324 | - | lit | ch_woodwall01_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_concretewall06 | 1315 | - | lit | ch_concretewall06_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_dogbone | 1305 | - | lit | me_dogbone_walk (DXT1 512x512) | - / - | ok | - |
| wc/me_marketstall_canopy2_v02 | 1279 | - | lit | me_marketstall_canopy2_v02_col (DXT1 512x256) | - / - | ok | - |
| wc/me_asphalt_01 | 1260 | - | lit | me_asphalt_01 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_decal_darkstain_01 | 1246 | yes | lit | me_decal_darkstain_01 (DXT1 512x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_stonewall_01 | 1080 | - | lit | me_stonewall_01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_plaster_brown | 1032 | - | lit | me_brown_plaster (DXT1 512x512) | - / - | ok | - |
| wc/me_railing_plaster | 1018 | - | lit | me_railing_plaster (DXT3 256x128) | ge128 / - | ok | - |
| wc/me_stone_road01 | 989 | - | lit | me_stone_road01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_adobe_bottom_01 | 973 | yes | lit | me_adobe_bottom (DXT5 1024x256) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_trash01 | 870 | yes | lit | trash01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_ground_dirt02 | 805 | - | lit | me_ground_sand02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_02 | 804 | - | lit | me_window2_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_woodboard_02 | 759 | - | lit | me_woodboard_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_decal_papers | 708 | yes | lit | me_paper_debris_c (DXT5 512x512) | ge128 / - | ok | alpha from the vertex colours (down to 0) |
| wc/me_fence_chainlink | 665 | - | lit | me_chainlink_fence_color#0 (DXT5 256x256) | ge128 / - | ok | - |
| wc/me_window_greendirty | 664 | - | lit | me_window_greendirty (DXT1 256x256) | - / - | ok | - |
| wc/me_woodbeam_end_01 | 663 | - | lit | me_wood_beam_end (DXT1 64x64) | - / - | ok | - |
| wc/ch_concretewall_trim | 648 | - | lit | ch_concretewall_trim_col (DXT1 256x256) | - / - | ok | - |
| wc/me_door_rollup1 | 644 | - | lit | me_garagedoor1 (DXT1 512x512) | - / - | ok | - |
| wc/me_marketstall_canopy5_v02 | 602 | - | lit | me_marketstall_canopy5_v02_col (DXT1 512x256) | - / - | ok | - |
| wc/me_asphalt_road1 | 595 | - | lit | me_asphalt_road1_color (DXT1 512x512) | - / - | ok | - |
| wc/me_wallpaper_7 | 577 | - | lit | me_wallpaper_7_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_plasterwall_long | 517 | - | lit | ch_plasterwall_long_col (DXT1 512x256) | - / - | ok | - |
| wc/me_cargocontainerwhite_roof | 488 | - | lit | me_cargocontainerwhite_ext_roof_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_curb_whiteorange | 482 | - | lit | me_sidewalk_curb_whiteorange_color (DXT1 512x64) | - / - | ok | - |
| wc/me_window_06 | 408 | - | lit | me_window_06_col (DXT1 256x512) | - / - | ok | - |
| wc/me_plaster_04 | 401 | - | lit | me_plaster_04 (DXT1 256x256) | - / - | ok | - |
| wc/me_ground_drygrass | 399 | - | lit | me_grass_dry_col (DXT1 512x512) | - / - | ok | - |
| wc/me_floor_02 | 388 | - | lit | me_floor_tile3 (DXT1 128x128) | - / - | ok | - |
| wc/me_plaster_01 | 359 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_tile2 | 352 | - | lit | me_tilefloor2_col (DXT1 256x256) | - / - | ok | - |
| wc/me_window_shutters_02 | 348 | - | lit | me_window_shutters_02_col (DXT1 256x512) | - / - | ok | - |
| wc/me_metal_rust_02 | 288 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/me_poster_flag1 | 280 | - | lit | me_poster_flag1 (DXT3 128x256) | ge128 / one/invsrcalpha | ok | - |
| wc/me_decal_wallcorner_01 | 280 | yes | lit | me_decal_wallcorner_col (DXT5 256x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_marketstall_canopy5 | 271 | - | lit | me_marketstall_canopy5_col (DXT1 512x256) | - / - | ok | - |
| wc/me_wallpaper1 | 260 | - | lit | me_wallpaper1_col (DXT1 512x512) | - / - | ok | - |
| wc/me_cinderblock_wall2_top | 254 | - | lit | me_cinderblock_wall02_t_col (DXT1 128x32) | - / - | ok | - |
| wc/me_stone_road02 | 254 | yes | lit | me_stone_road02_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_stone_road01_blend | 243 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/me_cargocontainer_top | 228 | - | lit | me_cargocontainertop_col (DXT1 512x512) | - / - | ok | - |
| wc/me_metal_garage_door_red | 217 | - | lit | me_metal_garage_door_red (DXT1 256x256) | - / - | ok | - |
| wc/me_window_03 | 204 | - | lit | me_window6 (DXT1 512x512) | - / - | ok | - |
| wc/me_glassdirt | 186 | - | lit | me_dirty_glass (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_plaster_stripes | 183 | - | lit | me_plaster_05_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/me_decal_bullet_holes01 | 170 | yes | lit | me_decal_bullet_holes_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/ch_woodpaint_white01 | 169 | - | lit | ch_woodpaint_white_col (DXT1 512x512) | - / - | ok | - |
| wc/me_window_01 | 166 | - | lit | me_window1_col (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_ground_dirt03_decal | 165 | yes | lit | me_ground_sand03_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_window_05 | 154 | - | lit | me_window5 (DXT1 256x512) | - / - | ok | - |
| wc/me_ground_dirt04_decal | 153 | yes | lit | me_ground_sand04_col_decal (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_windowfence_02 | 152 | - | lit | me_window_fence_col (DXT1 256x128) | - / - | ok | - |
| wc/me_decal_ground_02 | 150 | yes | lit | me_decal_ground_02 (DXT5 256x256) | ge128 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_marketstall_canopy3 | 148 | - | lit | me_marketstall_canopy3_col (DXT1 512x256) | - / - | ok | - |
| wc/ch_brick_wall_07 | 137 | - | lit | ch_brickwall07_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sidewalk_01 | 134 | - | lit | me_sidewalk1 (DXT1 512x512) | - / - | ok | image reference resolved |
| wc/me_metal_grey_01 | 131 | - | lit | - (-) | - / - | ok | image reference resolved |
| wc/ch_ground_mud03_decal | 128 | yes | lit | - (-) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0); image reference resolved |
| wc/ch_concrete_ceiling_01 | 114 | - | lit | ch_concrete_ceiling01_col (DXT1 512x512) | - / - | ok | - |
| wc/me_wallpaper2 | 105 | - | lit | me_wallpaper2_col (DXT1 512x512) | - / - | ok | - |
| wc/me_sign_martyrsquare | 104 | - | lit | me_martyr_square (DXT5 256x64) | ge128 / - | ok | - |
| wc/me_toptrim | 102 | yes | lit | me_toptrim (DXT5 256x32) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_02 | 98 | - | lit | me_signs2 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_hairsalon | 94 | - | lit | - (-) | ge128 / - | ok | image reference NOT resolved |
| wc/ch_grass_02 | 91 | - | lit | ch_grass_02_col (DXT1 512x512) | - / - | ok | - |
| wc/me_windowfence | 88 | - | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/ch_concrete_05 | 84 | - | lit | ch_concrete_05_col (DXT1 512x512) | - / - | ok | - |
| wc/ch_plaster_corner_01 | 74 | - | lit | ch_plastercorner01_col (DXT1 512x128) | - / - | ok | - |
| wc/me_archtrim01 | 74 | - | lit | me_archtrim01_col (DXT1 128x16) | - / - | ok | - |
| wc/ch_trim_stainlessteel_1 | 64 | - | lit | ch_trim_stainlessteel_1_col (DXT1 512x512) | - / - | ok | - |
| wc/me_curtains_1 | 58 | - | lit | me_curtains_1_col (DXT5 512x512) | ge128 / - | ok | - |
| wc/ch_asphaltcracks01_dec | 58 | yes | lit | ch_asphaltcracks01_col (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_door_10 | 54 | - | lit | me_door_10_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_concretewall03 | 53 | - | lit | ch_concretewall03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_poster_flag2 | 48 | yes | lit | me_poster_flag2 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_01 | 44 | - | lit | me_door_01 (DXT1 512x512) | - / - | ok | - |
| wc/me_cargocontainer_exttrimwide | 42 | - | lit | me_cargocontainer_exttrimwide01_col (DXT1 512x64) | - / - | ok | - |
| wc/me_cargocontainerblue_trimwide | 42 | - | lit | me_cargocontainerblue_trimwide_col (DXT1 512x64) | - / - | ok | - |
| wc/me_door_06 | 41 | - | lit | me_door_06_col (DXT1 256x512) | - / - | ok | - |
| wc/ch_concrete_02 | 40 | - | lit | ch_concrete02_col (DXT1 1024x512) | - / - | ok | - |
| wc/ch_tile_floor03 | 40 | - | lit | ch_tile_floor03_col (DXT1 256x256) | - / - | ok | - |
| wc/me_plaster_03_dec | 35 | yes | lit | me_plaster_broken (DXT5 256x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_metal_garage_door_blue | 34 | - | lit | me_metal_garage_door_blue (DXT1 256x256) | - / - | ok | - |
| wc/me_graphitti_1 | 34 | yes | lit | me_graphitti_1 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_marketstall_canopy2 | 32 | - | lit | me_marketstall_canopy2_col (DXT1 512x256) | - / - | ok | - |
| wc/me_ground_dirt1_decal | 29 | yes | lit | me_ground_dirt1_color (DXT1 512x512) | gt0 / one/invsrcalpha | ok | alpha from the vertex colours (down to 0) |
| wc/me_concret_wave_stripes | 28 | - | lit | me_concret_stripes_col (DXT1 256x256) | - / - | ok | - |
| wc/me_door_04 | 26 | - | lit | me_door_narrow05 (DXT1 256x512) | - / - | ok | - |
| wc/me_poster_deathblow3 | 26 | yes | lit | me_poster_deathblow3 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_signs_03 | 26 | yes | lit | me_signs3 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_06 | 25 | yes | lit | me_decal_plasterwall06 (DXT5 512x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_woodboard_03 | 23 | - | lit | me_woodboard_03_col (DXT1 512x512) | - / - | ok | - |
| wc/me_signs_01 | 23 | yes | lit | me_signs1 (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_sign_roseshop | 16 | - | lit | - (-) | ge128 / - | ok | image reference resolved |
| wc/me_poster_deathblow1 | 14 | yes | lit | me_poster_deathblow1 (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_05 | 13 | yes | lit | me_decal_plasterwall05 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_door_02 | 12 | - | lit | me_door_mosque (DXT1 256x512) | - / - | ok | - |
| wc/me_poster_unity | 12 | yes | lit | me_poster_unity (DXT5 128x256) | gt0 / one/invsrcalpha | ok | - |
| wc/ch_ground_mud03 | 10 | - | lit | ch_ground_mud03_col (DXT1 512x512) | - / - | ok | - |
| wc/hdrportal_darken | 10 | - | lit | ,$white (engine) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; no colour map exported |
| wc/hdrportal_lighten | 10 | - | lit | - (-) | - / destcolor/srccolor | missing-texture | blend destcolor/srccolor; image reference resolved; no colour map exported |
| wc/me_door_03 | 10 | - | lit | me_door_narrow03 (DXT1 256x512) | - / - | ok | - |
| wc/me_marketstall_canopy3_v02 | 10 | - | lit | me_marketstall_canopy3_v02_col (DXT1 512x256) | - / - | ok | - |
| wc/ship_wall_stain5 | 10 | yes | lit | wall_stain5_col (DXT1 512x512) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_concrete_riverwall_paint2 | 9 | yes | lit | me_concrete_riverwall_paint2_col (DXT5 512x512) | gt0 / one/invsrcalpha | ok | - |
| wc/me_cargocontainerblue_roof | 8 | - | lit | me_cargocontainerblue_ext_roof_col (DXT1 512x512) | - / - | ok | - |
| wc/me_door_09 | 8 | - | lit | me_door_09_col (DXT1 512x512) | - / - | ok | - |
| wc/me_ground_concrete01 | 8 | - | lit | me_ground_concrete_01_color (DXT1 512x512) | - / - | ok | - |
| wc/com_black | 7 | - | lit | com_black (DXT1 4x4) | - / - | ok | - |
| wc/me_decal_darkstain_04 | 7 | yes | lit | me_decal_darkstain_06 (DXT1 256x256) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/ch_ceiling01 | 6 | - | lit | ch_ceiling01_col (DXT1 256x256) | - / - | ok | - |
| wc/me_windowlettering | 6 | - | lit | me_windowlettering (DXT3 512x128) | ge128 / - | ok | - |
| wc/me_decal_brick | 6 | yes | lit | me_decal_brick (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_kleenexad | 6 | yes | lit | me_kleenex_ad (DXT3 512x128) | gt0 / one/invsrcalpha | ok | - |
| wc/me_decal_plasterwall_01 | 4 | - | lit | me_decal_plasterwall01 (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_window_04 | 4 | - | lit | me_window4 (DXT1 256x256) | - / - | ok | - |
| wc/me_manhole | 4 | yes | lit | me_manhole (DXT5 256x256) | gt0 / one/invsrcalpha | ok | - |
| wc/me_graffiti24 | 2 | yes | lit | me_graffiti24 (DXT1 256x128) | - / zero/srccolor | ok | blend zero/srccolor |
| wc/me_poster_missile_multiply | 2 | yes | lit | me_poster_missile (DXT5 128x256) | - / zero/srccolor | ok | blend zero/srccolor |

Script models:

| Model | Vertices | Triangles | Surfaces | Status | Issues |
|---|---|---|---|---|---|
| com_barrel_benzin | 420 | 516 | 2 | ok | mc/mtl_flammable_liquid: image reference NOT resolved |
| com_barrel_piece | 1003 | 608 | 1 | ok | - |
| com_barrel_piece2 | 711 | 440 | 1 | ok | - |
| com_bomb_objective | 7502 | 4628 | 5 | ok | - |
| com_bomb_objective_d | 5568 | 3758 | 3 | ok | - |
| com_cellphone_on | 191 | 204 | 1 | ok | - |
| com_laptop_2_open | 396 | 284 | 2 | ok | mc/mtl_laptop_envu_screen: image reference resolved |
| com_plasticcase_beige_big | 3032 | 2388 | 1 | ok | - |
| mil_tntbomb_mp | 672 | 572 | 1 | ok | mc/mtl_tntbomb: material not in the zone extraction; mc/mtl_tntbomb: technique set: none |
| perc_last_stand | 4 | 2 | 1 | ok | - |
| perc_martyrdom | 4 | 2 | 1 | ok | - |
| perc_stoppingpower | 4 | 2 | 1 | ok | - |
| prop_flag_neutral | 305 | 520 | 1 | ok | mc/mtl_flag_neutral: material not in the zone extraction; mc/mtl_flag_neutral: technique set: none |
| vehicle_80s_sedan1_red_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_red_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_red_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_red_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_red_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_red_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_red_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_red_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_red_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_red_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_red_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_red_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_red_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_red_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_red_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_silv_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_silv_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_silv_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_silv_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_silv_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_silv_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_silv_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_silv_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_silv_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_silv_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_silv_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_silv_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_silv_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_silv_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_sedan1_yel_bumper_b | 113 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_yel_bumper_f | 96 | 94 | 1 | ok | - |
| vehicle_80s_sedan1_yel_destroyed | 2834 | 2142 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (1697 of 6164 not white) |
| vehicle_80s_sedan1_yel_destructible_mp | 4889 | 3900 | 48 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass_inside: image reference resolved; vertex colours (1102 of 9190 not white) |
| vehicle_80s_sedan1_yel_door_lb | 142 | 86 | 1 | ok | vertex colours (69 of 326 not white) |
| vehicle_80s_sedan1_yel_door_lf | 135 | 94 | 1 | ok | vertex colours (9 of 312 not white) |
| vehicle_80s_sedan1_yel_door_rb | 132 | 80 | 1 | ok | vertex colours (72 of 324 not white) |
| vehicle_80s_sedan1_yel_door_rf | 158 | 94 | 1 | ok | vertex colours (6 of 332 not white) |
| vehicle_80s_sedan1_yel_hood | 89 | 80 | 2 | ok | - |
| vehicle_80s_sedan1_yel_light_lb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_lb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_lf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_lf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rb | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rb_dam | 38 | 20 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rf | 26 | 16 | 1 | ok | - |
| vehicle_80s_sedan1_yel_light_rf_dam | 25 | 14 | 1 | ok | - |
| vehicle_80s_sedan1_yel_mirror_l | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_yel_mirror_r | 59 | 50 | 1 | ok | - |
| vehicle_80s_sedan1_yel_trunk | 188 | 110 | 1 | ok | - |
| vehicle_80s_sedan1_yel_wheel_lf | 118 | 136 | 1 | ok | - |
| vehicle_80s_wagon1_brn_bumper_b | 125 | 110 | 1 | ok | - |
| vehicle_80s_wagon1_brn_bumper_f | 113 | 94 | 1 | ok | mc/mtl_80s_econdestroy_green_rubber: image reference resolved |
| vehicle_80s_wagon1_brn_destroyed | 3717 | 2820 | 4 | ok | mc/mtl_80s_econdestroy_green_metal: image reference resolved; mc/mtl_80s_econdestroy_green_rubber: image reference resolved; vertex colours (6992 of 7408 not white) |
| vehicle_80s_wagon1_brn_destructible_mp | 5216 | 3800 | 47 | ok | ,mc/com_glass_shattered_outside: material not in the zone extraction; ,mc/com_glass_shattered_outside: technique set: none; mc/mtl_80s_econ_glass: image reference resolved; vertex colours (3038 of 10287 not white) |
| vehicle_80s_wagon1_brn_door_lb | 141 | 88 | 1 | ok | vertex colours (141 of 318 not white) |
| vehicle_80s_wagon1_brn_door_lf | 155 | 108 | 1 | ok | vertex colours (27 of 391 not white) |
| vehicle_80s_wagon1_brn_door_rb | 143 | 88 | 1 | ok | vertex colours (135 of 308 not white) |
| vehicle_80s_wagon1_brn_door_rf | 155 | 108 | 1 | ok | vertex colours (24 of 371 not white) |
| vehicle_80s_wagon1_brn_hood | 93 | 86 | 2 | ok | - |
| vehicle_80s_wagon1_brn_light_lb | 13 | 8 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_lb_dam | 24 | 12 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_lf | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_lf_dam | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rb | 13 | 8 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rb_dam | 25 | 12 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rf | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_light_rf_dam | 5 | 4 | 1 | ok | - |
| vehicle_80s_wagon1_brn_mirror_l | 53 | 36 | 1 | ok | - |
| vehicle_80s_wagon1_brn_mirror_r | 53 | 36 | 1 | ok | - |

</details>

