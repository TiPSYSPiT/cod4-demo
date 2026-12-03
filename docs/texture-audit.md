# Texture audit of all maps (2026-11-09)

Report on the user's screenshots of mp_backlot (live site): hard-edged pale and dark patches on the ground. Tool:
`tools/audit/material_audit.py --game <CoD4>` (every map of maps3d/; `--legacy-alpha` audits the old rule); full tables in
`tools/audit/out/material-audit.md` (after) and `material-audit-before.md` (the tool's outputs, not in the repository). Rows: per material (world, decal, static model) and slot
(colour, normal, specular, detail, alpha), one uv row per map.

![before / after](screenshots/texture-fix-before-after.jpg)

## Per map, before -> after

| Map | ok | wrong | missing | fallback | check |
|---|---|---|---|---|---|
| mp_backlot | 776 -> 820 | 42 -> 0 | 1 -> 1 | 3 -> 3 | 2 -> 0 |
| mp_backlot_x | 770 -> 814 | 42 -> 0 | 1 -> 1 | 3 -> 3 | 2 -> 0 |
| mp_bloc | 770 -> 807 | 36 -> 0 | 3 -> 0 | 1 -> 4 | 1 -> 0 |
| mp_bog | 847 -> 889 | 42 -> 0 | 5 -> 2 | 4 -> 7 | 0 -> 0 |
| mp_broadcast | 962 -> 1007 | 42 -> 0 | 1 -> 1 | 4 -> 4 | 3 -> 0 |
| mp_carentan | 724 -> 760 | 34 -> 0 | 3 -> 0 | 2 -> 5 | 2 -> 0 |
| mp_cargoship | 471 -> 478 | 7 -> 0 | 3 -> 0 | 4 -> 7 | 0 -> 0 |
| mp_citystreets | 877 -> 920 | 39 -> 0 | 4 -> 1 | 1 -> 1 | 1 -> 0 |
| mp_cluster | 1150 -> 1209 | 57 -> 0 | 3 -> 0 | 1 -> 4 | 2 -> 0 |
| mp_coastal | 634 -> 637 | 3 -> 0 | 1 -> 1 | 2 -> 2 | 0 -> 0 |
| mp_convoy | 729 -> 774 | 44 -> 0 | 0 -> 0 | 3 -> 3 | 1 -> 0 |
| mp_countdown | 772 -> 817 | 44 -> 0 | 0 -> 0 | 1 -> 1 | 1 -> 0 |
| mp_crash | 828 -> 862 | 33 -> 0 | 0 -> 0 | 3 -> 3 | 1 -> 0 |
| mp_crash_snow | 856 -> 889 | 32 -> 0 | 0 -> 0 | 2 -> 2 | 1 -> 0 |
| mp_creek | 698 -> 731 | 32 -> 0 | 2 -> 2 | 3 -> 3 | 1 -> 0 |
| mp_crossfire | 838 -> 889 | 51 -> 0 | 3 -> 0 | 3 -> 6 | 0 -> 0 |
| mp_farm | 682 -> 716 | 33 -> 0 | 2 -> 2 | 5 -> 5 | 1 -> 0 |
| mp_killhouse | 606 -> 637 | 30 -> 0 | 0 -> 0 | 1 -> 1 | 1 -> 0 |
| mp_manorhouse | 1599 -> 1640 | 39 -> 0 | 5 -> 3 | 4 -> 4 | 2 -> 0 |
| mp_marketcenter | 1136 -> 1150 | 13 -> 0 | 3 -> 0 | 1 -> 4 | 1 -> 0 |
| mp_overgrown | 675 -> 708 | 32 -> 0 | 0 -> 0 | 3 -> 3 | 1 -> 0 |
| mp_pipeline | 756 -> 779 | 22 -> 0 | 0 -> 0 | 3 -> 3 | 1 -> 0 |
| mp_shipment | 566 -> 581 | 13 -> 0 | 3 -> 0 | 2 -> 5 | 2 -> 0 |
| mp_showdown | 772 -> 824 | 43 -> 0 | 8 -> 1 | 6 -> 6 | 0 -> 0 |
| mp_strike | 825 -> 870 | 43 -> 0 | 0 -> 0 | 4 -> 4 | 2 -> 0 |
| mp_vacant | 934 -> 984 | 49 -> 0 | 3 -> 0 | 3 -> 6 | 1 -> 0 |
| **all** | 21253 -> 22192 | 897 -> 0 | 54 -> 15 | 72 -> 99 | 30 -> 0 |

The audit itself was refined between the two runs (both columns are shown with the final checks where they apply): placeholder materials
of no loaded zone (`,mc/lambert1`) are fallbacks, images that are flat in the game's own file are ok, the HDR portals' coordinates (not drawn)
are not checked, the material lookup falls back to common_mp.

## Error classes

| Class | Before | After | Cause | Fix |
| --- | --- | --- | --- | --- |
| Alpha drawn with the wrong technique | 892 materials, every map | 0 | the viewer cut every alpha-tested world material at 0.5 (the t0 shaders) - also the blended ones (b0, defined in common_mp: `lm_*_b0*`), whose shader outputs colour map alpha x vertex alpha and blends: ground layers (dirt, sand, gravel, rubble, grass decals) showed as hard-edged polygons | `mapLoader.js worldAlpha`, `lighting.js gameWorld`: blend -> alpha x vertex alpha, blended (GE128 still cut under 0.5); alpha test without blend -> cut |
| Slot left empty though the zone names the image | 3 slots (mp_showdown, mp_citystreets flags) | 0 | a static model's material built from the model's record; the image named in common_mp | `export_maps.py share_image_refs`: every slot the map's (or common_mp's) material data names |
| Slot whose image reference is shared | 3 slots (mp_showdown stone columns) | 0 | the reference into a stretch the layout does not place; another material of the map holds the same reference and has its image | `share_image_refs`: same reference, same image |
| Engine / placeholder images | 46 fallbacks | 46 | `$white`, `$identitynormalmap` | none: engine images |
| Water | 18 fallbacks + 3 unresolved | same | `water_t` (FFT animated) | not implemented |
| HDR portals | 11 unresolved + uv | same | not drawn by the viewer | none |
| Unresolved colour maps of models | 2 | 2 | `mtl_bi_command_center_panel_1_lit`, `mtl_lights_tinhathood_on` (mp_manorhouse): no material holds the same reference, none resolved it | fallback (flat colour) |
| `,mc/mtl_cinderblock` (mp_bog) | 2 | 2 | a placeholder material whose image `cinderblocks_col` is not in the install's archives | fallback |

Checked and found right: image assignment against the zone's references (no off-by-one: the references rise with the stream like the
images), no name collisions between usermaps and stock (`.iwd` CRCs), decoding (4,205 images decode; flat / black ones are flat in the
game too), slots (no image of another kind in a slot), texture coordinates (finite and sane on every drawn surface), colour space (the
game lights in gamma space; the viewer keeps colour textures and output unconverted, normal / specular maps linear), caching (every data
file is loaded with `?v=<content hash>` from `maps3d/manifest.json`; no service worker; the code relies on GitHub Pages' 10-minute
max-age and ETag).

## Verification

Before / after screenshots of every map from fixed viewpoints (both S&D spawns, both bomb sites; 104 views): 56 identical, 24 changed by more
than 0.5 % of their pixels - all at decal / blended layers (ground patches, stains, the radiator fluid), reviewed. Performance: the old and
the new alpha rule measured back to back give the same frame rates (mp_crossfire 47 / 49, mp_strike 70 / 64 fps, run to run noise).
