# Where these files come from

`maps3d/` holds map geometry, textures, lightmaps, prop placements and sounds of Call of Duty 4
multiplayer maps. **None of it was authored here.** It is Activision's / Infinity Ward's work
(and, for usermaps such as `mp_cluster` and `mp_backlot_x`, their authors'), extracted from a
legally owned copy of the game with `tools/export/export_maps.py`. A few entries are the work of the Promod mod's
authors (below), taken from the mod's published files.

A map's `.bin` files are stored gzipped, as `<name>.bin.gz` (the same data; `tools/export/datafile.py`).

| Files | Source |
|---|---|
| `<map>/world.bin`, `world.json` | The compiled render world (GfxWorld) in `zone/<language>/<map>.ff` (or `usermaps/<map>/<map>.ff`) |
| `<map>/lightmap*.webp` | The baked lightmaps embedded in the same fast file (`*_secondary.webp` / `*_primary.webp`: as stored, `lightmap<N>.webp`: a composite of them) |
| `<map>/lightgrid.bin`, `lightgrid_colors.webp` | The light grid (model lighting, `GfxLightGrid`) of the same render world: grid points, their colour sets (all 56 colours, and six-colour summaries) |
| `world.json` → `lights` | The map's primary lights (`ComWorld`) of the same fast file; the falloff ramps from `main/iw_01.iwd` (`images/falloff_*.iwi`) |
| `<map>/sight.bin` | The sight-blocking brushes and terrain triangles of the map's collision model (`clipMap_t`) in the same fast file |
| `<map>/probes.webp` | The reflection probe cube maps (`GfxReflectionProbe`) embedded in the same fast file, level 0 only |
| `<map>/cells.bin` | The DPVS cell tree of the same render world with each cell's reflection probes |
| `<map>/props.*`, `<map>/props_coll.bin` | Static model placements, the model geometry (with the vertex colours) and the models' collision surfaces (XModels) of the same fast file; models the map does not store come from `zone/<language>/common_mp.ff`; a surface whose material the map's zone does not resolve takes the same model's material from another map's fast file, or the material of a surface of another model with the same triangles and UVs (`materialTwin`) |
| `<map>/dynents.*` | The map's dynamic entities (`DynEntityDef` of the collision model `clipMap_t`) of the same fast file: their placements and the model geometry (XModels); models the map does not store come from `zone/<language>/common_mp.ff` |
| `<map>/audit.json` | The asset audit of the map (`tools/audit/asset_audit.py`): status and issues per asset, derived from the same fast file and the files above - no game data of its own |
| `<map>/sky.webp` | The sky cube map the render world names (`skyImage`), from `main/*.iwd` (`images/<name>.iwi`), downscaled |
| `<map>/fx.json` | The map's effect placements (rawfiles `maps/createfx/<map>_fx.gsc`, `maps/mp/<map>_fx.gsc`), its impact table (`FxImpactTable`) and the effect definitions (`FxEffectDef`) of the same fast file |
| `_fx/common.json` | The effect definitions of `zone/<language>/common_mp.ff` the demos play (the weapons' muzzle flashes and explosions, the impact effects, the gametype scripts' effects) and the weapons' effect names (weapon files of the same fast file) |
| `<map>/entities.json`, `<map>/script_coll.bin` | The map entity string of the same fast file (spawns, bomb sites, script models) and the collision surfaces of the script models' XModels |
| `_sound/aliases.json`, `<map>/sounds.json` | The sound alias lists (`snd_alias_list_t`) of `zone/<language>/localized_common_mp.ff` and of the map fast file, the channel table (rawfile `soundaliases/channels.def` of `code_post_gfx_mp.ff`), the weapons' sound names (WeaponDefs of `common_mp.ff`) and the map's createfx loop sounds |
| `_sound/**/*.flac`, `*.mp3` | The audio of those aliases: loaded sounds from the same fast files (16-bit PCM, stored losslessly as FLAC), streamed sounds from `main/*.iwd` (`sound/...`; WAV stored losslessly as FLAC, MP3 copied) |
| `_characters/*` | Player models (body and head XModels with skeleton, skin weights and the bones' hit boxes) of the map fast files; player animations (`anims.json`, `anims.bin`, `anims/*.bin`, XAnimParts; the anim tree in `anims.json` is derived from the rawfiles `animtrees/multiplayer.atr` and `mp/playeranim.script`), world weapon models (`weapon_*`, `weapons.json`) and the effects' debris models (kind `fx` in `index.json`) of `common_mp.ff`, and the debris models only a map fast file holds (watermelon chunks); the script models (kind `script`: destructible cars, the gametypes' objects) of the map fast files and `common_mp.ff`; the first-person view models and hands (`viewmodel_*`, `viewhands_*`, kind `viewmodel`), their view animations (`vanims/*.bin`) and the weapon files' numbers (`viewmodels.json`) of `common_mp.ff`, the map fast files that hold the faction hands and `weapons/mp/*` of `main/*.iwd`. Models whose geometry is the same byte for byte share one `.bin` (the model's `.json` names it), animation clips with the same data one file |
| `_textures/*.webp` | Colour, normal (`*.normal.webp`) and specular maps (`*.specular.webp`): `.iwi` images in `main/*.iwd` (and the usermap's `.iwd`), downscaled |
| `_textures/textures.json` | The index of the textures above (the export's texture cache): per image its name, size, whether it has alpha, and its average colour - no pixels |
| `<map>/minimap.json`, `../assets/maps/<usermap>.png` | The 2D map: the world rectangle computed from the map entity string (as the game's `setupMiniMap`); for the custom maps (`mp_coastal`, `mp_manorhouse`, `mp_marketcenter`: `usermaps/<map>/`, the work of their authors) also their compass image from the map's `.iwd` |
| `_hud/*.webp`, `_hud/hud.json` | The HUD's images (`.iwi` of `main/*.iwd`, the font image of the localized `.iwd`), the fonts' glyph tables and the localized strings of `zone/<language>/localized_code_post_gfx_mp.ff`. The English strings over the German install (`STRINGS_EN` in `tools/export/hud_export.py`) are written for this viewer. (`waypoint_bomb*`: the German BOMBE shortened to BOMB by the export) |
| `../assets/killfeed/*.png` | The kill icons (46 images, 129 KB): `.iwi` images of `main/*.iwd`, unchanged in size, named by the weapon files' `killIcon` and the client's materials (`tools/export/killicons_export.py`) |
| `_sound/promod/*.flac`, `_sound/aliases.json` → `promod`, `_fx/common.json` → `promod`, `_characters/viewmodels.json` → `promod`, `_characters/weapons.json` → `promod` | The Promod mod (promod_x: its `LICENSE.md` names Andreas Göransson and Indrek Ardel, and that the material is not made or supported by Activision): its five sounds (bomb planted / defused / destroyed, plant and defuse), the names of the effects its fast file empties, the numbers of its weapon files and the world models they name for six weapons - used only for demos recorded on Promod servers |
| `index.json` | No game content: the list of the exported maps with their counts (triangles, props) and bounds (`tools/export/export_maps.py`) |
| `manifest.json` | No game content: size and hash of every file of this folder (`tools/check_deploy.py`), for the viewer's cache-busting and the check of the deployed site |

It is published only so the viewer can show the real map when it analyses your own
recordings. Nothing here is sold or offered as original work, and extracting game files
grants no rights to them: all rights remain with their owners. The extraction tools are the
actual work of this project (GPL-3.0) and anyone who owns the game can regenerate this folder
(see the README). If a rights holder wants the files removed, open an issue on the repository
and they will be taken down.
