# Player models, headgear and weapons - final report

> **Note (2026-11-17).** A record of its date: the project folder holds no git repository today, so the branch, tags and commits named here cannot be looked up there.

2026-11-11. Branch `perf-optimisation` (not merged, not pushed). Change log: `docs/changes-models.md`. Audit reports:
`tools/audit/out/model-audit.md` (after) and `tools/audit/out/model-audit-before.md` (before; not in git).

Repro: `20260903_inf_vs_deox_backlot.dm_1`, round 1, 00:00 (match time 06:16), 3D view.

## 1. Root causes per visible problem

The character composition from the demo was correct: in all 73 local demos a player's client state names only a body and a head
model (`body_mp_*` + `head_mp_*`; the SAS bodies carry their own head). Helmets, caps, berets, goggles and the gloves are part of the
head models. The head is attached as the engine does it, with no tag: its bones are bound by name to the body's bones (`j_spine4`,
`j_neck`, `j_head`, arms), and its own bones hang below those. The skinning was also correct: inverse bind per model, weights adding up
to 1, bone indices valid, and the head's bind of the shared bones agrees with every body's.

| visible problem | cause |
|---|---|
| Marine / SAS helmet with black holes or cut-out areas on top; the face under the helmet dark | **One cause for all headgear**: the helmet / cap / beret is weighted to the head's own bone `j_helmet` (below `j_head_end`, below `j_head`). The game's animations move these bones with rotation **and** translation tracks; the engine adds the animated translation to the model's own bone offset (`dobj_skel.cpp` `DObjCalcSkel`: `Vec3Add(childMat->trans, model->trans)`), for every model of the object. The viewer applied only the rotation of the head's own bones and dropped their translation tracks (`characters.js`: "head-only bone: rotation only"). The animation turns `j_head_end` by about 100° and moves `j_helmet` back with its translation; without the translation, `j_helmet` sat 1.45 units off its place in every animation. The helmet shell slid sideways into the head, so the inside of the shell (back faces, culled) and the hair showed through as dark holes and cut-outs on top, and the shifted shell darkened the face below. |
| The sniper (inf.eS b o ' AA): cap shifted away from the head | Same cause (the cap is on `j_helmet` of `head_mp_usmc_tactical_baseball_cap`). |
| OpFor helmet too high / offset, gap at the forehead, dark missing areas | Same cause (the helmet of `head_mp_arab_regular_suren` / `asad` / `sadiq` is on `j_helmet`). |
| OpFor beret | Same cause (`head_mp_arab_regular_sadiq`). The jaw, brows and lips also have translation tracks and were slightly off. |
| (found in the audit) a small grey patch on four heads | The material `,mc/lambert1` is the linker's reference to `mc/lambert1` of `code_post_gfx_mp.ff`, whose colour map is `grey`. The exporter did not resolve `,` references, so these surfaces had no colour map. Drawn in the fallback colour (122,122,112) instead of grey (129,128,129). |
| (found in the audit) the M1014's and USP's / Beretta's trinium sight (first person) | `mtl_weapon_trinium_sight` names its image by reference only. No colour map was resolved, so it was drawn in the fallback colour. |
| (found in the audit) the bomb (`prop_suitcase_bomb`, carried and planted): its body and three plexi parts in the fallback colour | Two exporter causes. (1) The script-model export looked up the materials of a model stored in `common_mp.ff` in the *map's* material table, which does not hold them. (2) In `common_mp.ff` those materials name their images only by reference, back into the bomb's own earlier materials (`mtl_plexi_middle_front`, `mtl_suitcase`). The resolver had placed another model's images (`weapon_usp_c`, `weapon_peq6_col`) at those offsets with a guessed chain base. The UV layout decides it: every island of the bomb body lands on a painted latch, screw or plate of `suitcase_col`, and nothing lines up on `weapon_peq6_col`. |
| not a defect: a black square on top of the sniper's cap | The opening of the cap's back strap, black in the game's own texture. The player bends forward, so the back of the cap faces up. |
| not a defect: the grey face under the goggles (USMC specops) | That head is `head_mp_usmc_tactical_mich_stripes_nomex`, a nomex hood. |

## 2. Changes

| commit | change |
|---|---|
| b5ece23 | `js/view3d/characters.js`: the head's own bones get rest positions, so their translation tracks are applied as offsets, like the body's (the central fix: no per-model offsets). |
| 00cbd9b, 9b34c84, a122506 | Debug view `index.html?debug=models` (off by default, `js/view3d/turntable.js`, `css/turntable.css`). It shows every character combination (the game's character scripts, the loaded demo's, `?body=&head=`) and every world weapon model, posed by one of ten game animations, a stance or the bind pose, at LOD 0-3, turning. Each part lists its material names, colour maps, alpha test / blending / 2-sided, and missing colour maps in red. `attachmentReport()` checks the helmet chain of every head on its body in ten motions. README section. |
| d0dfedd | Exporter (`tools/export`, the project's own; nothing in `cod4-ff` changed). A material reference `,name` is resolved by name in the zone, then in `code_post_gfx_mp.ff` / `common_mp.ff`. The last colour-map guess for a model material is its variant's (`_glow`) colour map, when all variants agree. A re-export keeps texture slots another map's zone had resolved (the character files are shared by all maps). |
| 78419d3, b151d96 | Data: the four heads with `grey`; `sadiq`'s specular map; six view models with the trinium sight's colour map. New file `maps3d/_textures/grey.webp`, **44 bytes**. The manifest is refreshed. No other new assets. |
| 39e4789, 7288cc2 | Exporter: a model's image references that land, at one consistent base, on images its own earlier materials loaded, now resolve to those images, over another model's guessed placement. A script model from `common_mp.ff` takes `common_mp`'s materials. Data: the bomb (all six materials with colour, normal and specular maps), plus `mil_tntbomb_mp`, `vehicle_mig29_desert`, `prop_flag_neutral`, the cars' shattered glass and more car / crate normal and specular maps. 7 new textures, **110 KB**. |
| a122506 | `tools/audit/model_audit.py` (new): the audit below, `--poses` adds the browser check. `tools/audit/model_inventory.mjs` now covers the subfolders of `demos/` (it read 39 of 73 demos) and the combinations. |

## 3. Audit (all models the 73 demos or the game's character scripts use: 136 models, 32 combinations, 17 held weapons with all camouflage variants, knife, view guns and hands, the bomb)

| model / part | before | after | cause |
|---|---|---|---|
| headgear of 9 combinations: `arab_regular_suren`, `_sadiq`, `_asad`, `opforce_justin`, `usmc_tactical_mich` (assault, woodland assault), `usmc_tactical_baseball_cap`, `usmc_tactical_mich_stripes_nomex` (specops, woodland specops) | wrong: `j_helmet` 1.45 units off the head in 10 of 10 motions | ok: at most 0.10 units in all 210 combination x motion pairs | head-bone translation tracks dropped (section 1) |
| the other 12 head combinations (headwrap, ski mask, gas mask, 3-hole mask, nomex, shaved head, ghillie) | ok (no vertices on `j_helmet`; the arab headwrap / ski mask have no `j_head_end`, the animation turns their `j_helmet` as in the game) | ok | - |
| face bones (jaw, brows, lips, cheeks) of all heads | slightly off (translation tracks dropped) | ok | same fix |
| `head_mp_arab_regular_sadiq`, `_ski_mask`, `head_mp_opforce_headwrap`, `head_mp_usmc_tactical_mich`: `,mc/lambert1` | missing colour map | ok (`grey`) | `,` references not resolved by the exporter |
| `viewmodel_benelli_m4_mp`, `viewmodel_usp(_mp, _silencer_mp)`, `viewmodel_beretta(_and_silencer)_mp`: trinium sight | missing colour map | ok (`weapon_trinium_site_c`, marked `textureGuess: variant material`) | image only by reference |
| `head_mp_arab_regular_sadiq`: specular map | missing | ok | image reference another map's zone resolves |
| bodies (26) and heads (16): surfaces, LODs (each surface in one LOD), indices, skin weights, normals, UVs, bones vs. each body | ok | ok | - |
| all world weapons held in the demos (17 weapons, every camouflage variant), knife, grenades, view guns, hands: models exported, colour maps, files | ok, except the trinium sight above | ok | - |
| ACOG lens (`mtl_weapon_acog_alpha`), M84 (`mtl_weapon_m84`): alpha test on an opaque colour map | (flagged by the first audit run) | ok - the game's images have no alpha either, drawn opaque as in the game | false alarm, the audit says so now |
| `prop_suitcase_bomb`: `mtl_suitcase_bomb` (1,116 tris), `mtl_plexi_bottom` / `_front` / `_middle_behind` (18 tris) | missing colour map | ok (`suitcase_col` / `suitcase_plexi` with normal and specular maps) | map's material table used for a common_mp model; references placed on another model's images |
| ghillie: `body_mp_opforce_sniper`, `body_mp_usmc_woodland_sniper`, `head_mp_opforce_ghillie`, `head_mp_usmc_ghillie` | surfaces without a material | ok since 2026-11-11 (`mc/mtl_ghillie_mesh_mp`, `mc/mtl_usmc_body_mp`): the references point at the one inline slot of `body_mp_usmc_woodland_sniper` / `head_mp_usmc_ghillie`, 48 bytes off the layout's place (`xmodel.resolve_handles` step 6, docs/asset-audit.md section 18) | material handle unresolved in every map zone |
| `defaultweapon`, `weapon_ac130`, `weapon_at4`, `weapon_mk2fraggrenade` | not exported | unchanged - not in the game's MP zones, not used by any demo | - |

Totals: before 9 wrong / 30 missing, after 0 wrong / 20 missing (the ghillie surfaces and the four world models the game does not have); since 2026-11-11 0 wrong / 4 missing (the four world models).

## 4. Verification

- **Repro (backlot, round 1, 00:00)** and two more demos on other maps (`20260928_inf_vs_deox_crash.dm_1`, `dmglive_Match_mp_citystreets_*.dm_1`):
  - close-ups of every player from four sides, before (code and data at d68fc5d) and after;
  - backlot and crash show the cap, beret and OpFor helmet back on the head, with the cut-outs gone;
  - citystreets shows few heads clearly, and no regression;
  - no console messages in any of the three.
- **Turntable**: all script combinations, before and after, standing, running and prone, plus a death. The attachment check passed: 210 pairs (21 head combinations x 10 motions: stand, combat run, crouch, crouch run, prone, crawl, sprint, jump, two deaths), at most 0.10 units.
- **Browser suite** (`smoke`, `badfiles`, `hud`; Chrome and Edge, on the bench server): all 6 runs pass, with no console message and no
  failed request. The debug view itself logged nothing in the 16 turntable pictures. (On the plain dev server `tools/serve.py`
  the same run failed with `ERR_CONNECTION_REFUSED`: the server gives out under the suite's parallel load, as already seen in the
  performance work.)
- **Performance**, paired A/B against the pre-fix code (`tools/bench/abframes.py`, 8 pairs, mp_strike and mp_crash, first person / follow / free camera):
  - JS per frame +1 to +6 % in the cameras with players (about +0.05 to +0.5 ms), free camera -8 to +2 %;
  - the single pairs scatter by +-15-30 %, so the change is within the noise;
  - draw calls unchanged.
  - The fix adds about 25 translation tracks per character to the animation mixer. Not noticeable.

## 5. Remaining fallbacks / approximations

- **Ghillie suits** (woodland / forest snipers, OpFor sniper): resolved on 2026-11-11 (the row above); every surface has its material, the ghillie mesh with its alpha test.
- **Trinium sight**: its colour map is inferred from its `_glow` variant (marked `textureGuess`), not read from the reference.
- **Head-less sniper at a demo's end**: in two backlot demos, the last snapshots name view hands as the model with only the body attached. The viewer draws what the demo says: a body without a head, for the last seconds.
- **View-model export**: `viewmodels_export.py --force` rewrites five models shared with the world weapons / effects (C4, claymore, M203 grenade, cinderblock) as kind `viewmodel`. I reverted those five files; the exporter behaviour itself is unchanged.

## 6. Decisions needed

1. **Ghillie suits**: done on 2026-11-11 (export audit).
2. **Merge / deploy** of the branch (this work and the performance work): not done, waiting for your OK.
