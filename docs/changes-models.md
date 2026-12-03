# Player models, headgear and weapons - change log

> **Note (2026-11-17).** A record of its date: the project folder holds no git repository today, so the branch, tags and commits named here cannot be looked up there.

Branch `perf-optimisation` (git). Report: `docs/models-report.md`. Tools: `tools/audit/model_audit.py`, `tools/audit/model_inventory.mjs`,
the debug view `index.html?debug=models` (`js/view3d/turntable.js`).

| commit | change | why |
|---|---|---|
| b5ece23 | `characters.js`: the head model's own bones (`j_head_end`, `j_helmet`, jaw, brows, lips) take the animations' translation tracks too, as offsets on their own bind position | the helmet / cap / beret hung on `j_helmet` 1.45 units off the head in every animation: the animation turns `j_head_end` and moves `j_helmet` back into place with its translation track, which was dropped (`DObjCalcSkel`: animated translation + the model's own bone translation, for every model of the DObj) |
| 00cbd9b, 9b34c84 | debug view `index.html?debug=models` (off by default): every character combination and world weapon model on a turntable with model, material and texture names; `attachmentReport()` | step 2 of the task: look at every combination and model in a neutral pose, check the attachment in ten motions |
| d0dfedd | exporter: a material reference `,name` (the linker's reference to a material of a zone loaded before the map's) resolved by name in `code_post_gfx_mp.ff` / `common_mp.ff`; a model material without a colour map takes its variant's (`_glow`) when all variants agree; a re-export keeps the texture slots another map's zone had resolved | `,mc/lambert1` on four heads had no colour map (drawn in the viewer's fallback colour; the game draws `mc/lambert1` with its `grey`); the trinium sight of the M1014 / USP view models had none |
| 78419d3, b151d96 | data: four head models (`,mc/lambert1` -> `grey`), `head_mp_arab_regular_sadiq` (specular map), six view models with the trinium sight; `_textures/grey.webp` (16 x 16, 44 bytes) | the exporter changes above |
| a122506 | `tools/audit/model_audit.py` (new), `model_inventory.mjs` (subfolders of `demos/`, the combinations) | step 3: the audit |
| 39e4789, 7288cc2 | exporter: a model's image references into its own materials (image_refs.py step 3); a script model of common_mp.ff with common_mp's materials. Data: the bomb, `mil_tntbomb_mp`, `vehicle_mig29_desert`, `prop_flag_neutral`, cars' glass and normal / specular maps (7 new textures, 110 KB) | the bomb's body and plexi had no colour map (the map's table was searched; common_mp's references were placed on the USP's / PEQ-6's images) |
