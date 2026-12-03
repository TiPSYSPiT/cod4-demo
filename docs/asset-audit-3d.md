# Maps, player and weapon models: audit (2026-11-04)

Tools: `tools/audit/asset_audit.py` (26 maps against their fast files), `map_audit.py`, `model_inventory.mjs` (39 demos), `texture_audit.py`
(4202 images). Measured at 1600 x 900 on an NVIDIA T400, vsync off, 10 players in first person on demo maps.

## Audit

| Area | Item | Before | After | Cause / note |
| --- | --- | --- | --- | --- |
| Maps (26) | Files, world, lightmaps, props, spawns, sites | ok | ok | `map_audit.py`: 0 issues |
| Maps | Static models without a material | 13 surfaces | 5 | unresolved references; left: `foliage_red_pine_log_lg` (mp_farm), `ch_hayroll_02` (mp_overgrown) |
| Maps | Script models without a material | 5 + | 5 | `cs_cargohold_panel_*` (mp_cargoship) |
| Maps | Depth fighting | - | none found | 212 spots, camera moved 0.02 units: only thin alpha-tested edges change |
| Maps | Water | flat colour | flat colour | the game's FFT water (`water_t`) is not implemented |
| Maps | `hdrportal_*` | skipped | skipped | no colour map exported |
| Maps | Fog | none | none | 0 in all demos; Promod sets `r_fog 0` |
| Players | 10 bodies, 8 heads, 6 hands | present | present | |
| Players | Baseball cap head | 3 surfaces no material | fixed | unresolved reference |
| Players | `,mc/lambert1` on 3 heads | 2-28 triangles | same | a placeholder in the game's own model |
| Players | Animations | 286 clips, 0 missing | same | |
| Players | On the floor | - | 769 on, 53 steps, 107 air, 3 below (up to 4.4) of 932 | mp_crossfire |
| Weapons | 16 held in the demos | present | present | |
| Weapons | World knife | no material | fixed | |
| Weapons | Suppressors (world and view) | no material | fixed | |
| Weapons | `mtl_weapon_trinium_sight` | no colour map | same | 6 triangles; a blended sight with no image exported |
| Textures | 4202 images | 0 fail to decode | same | black or flat ones are the game's own (burn decals, plain specular) |

## Performance, first person

| Map | fps | p99 ms | Draw calls | Triangles | Download MB |
| --- | --- | --- | --- | --- | --- |
| mp_strike | 106 -> 126 | 17.5 -> 15.9 | 1850 -> 443 | 732k -> 596k | 25 |
| mp_backlot_x | 97 -> 158 | 17.2 -> 22.5 | 2764 -> 349 | 628k -> 422k | 28 |
| mp_crash | 80 -> 113 | 33.6 -> 25.8 | 3188 -> 537 | 775k -> 551k | 20 |
| mp_cluster | 71 -> 106 | 34.3 -> 18.6 | 2353 -> 628 | 884k -> 732k | 24 |
| mp_crossfire | 38 -> 91 | 183 -> 34.7 | 6263 -> 618 | 1094k -> 626k | 23 |
| mp_citystreets | 57 -> 118 | 35.7 -> 16.6 | 6118 -> 560 | 1048k -> 613k | 28 |

Maps without a demo, free camera turning at a spawn, no players (fps): mp_shipment 166 -> 168, mp_overgrown 143 -> 147, mp_creek 142 -> 147,
mp_bloc 153 -> 155. Shared data on top of a map: `_textures` 109 MB, `_sound` 102 MB, `_characters` 60 MB, loaded as needed.
