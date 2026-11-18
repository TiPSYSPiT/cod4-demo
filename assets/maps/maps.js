/* Map registry: every map image in assets/maps, its display name and calibration.
 *
 * - key       = raw map name of the demo (config string 0, "mapname"), e.g. mp_crash
 * - image     = file in assets/maps (the in-game compass map, 1024 x 1024; mp_cluster 512 x 512), turned
 *               so that its top is +y: the game draws its image with the top towards the map's north,
 *               (cos northyaw, sin northyaw), so the file is the game's image turned clockwise by
 *               (90 - northyaw) degrees - a quarter turn for the usual northyaw 0, none for mp_bog,
 *               mp_creek and mp_killhouse (northyaw 90). tools/export/minimap_export.py compass_turns
 * - display   = display name (Quick Overview, export file name)
 * - bounds    = the world rectangle the image covers, [x1, y1, x2, y2] as in config string 823
 *               ("compass_map_<map>" x1 y1 x2 y2). The image is placed axis-aligned: left = min x,
 *               right = max x, top = max y, bottom = min y (no rotation / mirroring).
 *               The viewer uses the rectangle from the demo itself when present; these values are
 *               the fallback: the rectangle of the map's setupMiniMap, computed from the map's
 *               minimap_corner entities (maps3d/<map>/minimap.json). For the maps with sample demos
 *               (mp_backlot, mp_citystreets, mp_cluster, mp_crash, mp_crossfire, mp_strike) it is
 *               the demos' rectangle, verified by overlaying the player positions of a demo on the
 *               image (the 2D viewer's ANALYSIS.md, section 6).
 * - aliases   = other raw names of the same map (custom versions seen in demos)
 *
 * JavaScript instead of maps.json because fetch() is blocked on file://. Registered with
 * C4.define, so the analysis in the worker has the display names as well.
 */
C4.define('maps', function (C4) {
  'use strict';
  const MAPS = {
    mp_backlot: { display: 'Backlot', image: 'mp_backlot.png', bounds: [2896, 2616, -2400, -2680] },
    mp_bloc: { display: 'Bloc', image: 'mp_bloc.png', bounds: [5428, -1922, -3264, -10614] },
    mp_bog: { display: 'Bog', image: 'mp_bog.png', bounds: [416, 3680, 6720, -2624] },
    mp_broadcast: { display: 'Broadcast', image: 'mp_broadcast.png', bounds: [2688, 4608, -4224, -2304] },
    mp_carentan: { display: 'Chinatown', image: 'mp_carentan.png', bounds: [3148, 4032, -2596, -1712] },
    mp_cargoship: { display: 'Wet Work', image: 'mp_cargoship.png', bounds: [4264, 4033, -3968, -4199] },
    mp_citystreets: { display: 'District', image: 'mp_citystreets.png', bounds: [7712, 2816, 1376, -3520] },
    mp_cluster: { display: 'Cluster', image: 'mp_cluster.png', bounds: [448, 5952, -4672, 832] },
    mp_convoy: { display: 'Ambush', image: 'mp_convoy.png', bounds: [4576, 4832, -4352, -4096] },
    mp_countdown: { display: 'Countdown', image: 'mp_countdown.png', bounds: [3072, 3584, -3072, -2560] },
    mp_crash: { display: 'Crash', image: 'mp_crash.png', bounds: [2735, 2528, -1959, -2166] },
    mp_crash_snow: { display: 'Winter Crash', image: 'mp_crash_snow.png', bounds: [2735, 2528, -1959, -2166] },
    mp_creek: { display: 'Creek', image: 'mp_creek.png', bounds: [-6546.3, 10710.4, 1817.2, 2346.9] },
    mp_crossfire: { display: 'Crossfire', image: 'mp_crossfire.png', bounds: [8288, 1280, 640, -6368] },
    mp_farm: { display: 'Downpour', image: 'mp_farm.png', bounds: [5104, 5408, -3984, -3680] },
    mp_killhouse: { display: 'Killhouse', image: 'mp_killhouse.png', bounds: [-976, 2936, 2120, -160] },
    mp_overgrown: { display: 'Overgrown', image: 'mp_overgrown.png', bounds: [3136, 912, -3184, -5408] },
    mp_pipeline: { display: 'Pipeline', image: 'mp_pipeline.png', bounds: [4616, 4216, -3880, -4280] },
    mp_shipment: { display: 'Shipment', image: 'mp_shipment.png', bounds: [1744, 1904, -1704, -1544] },
    mp_showdown: { display: 'Showdown', image: 'mp_showdown.png', bounds: [2688, 3072, -2944, -2560] },
    mp_strike: { display: 'Strike', image: 'mp_strike.png', bounds: [3304, 2904, -3128, -3528] },
    mp_vacant: { display: 'Vacant', image: 'mp_vacant.png', bounds: [1744, 2296, -2408, -1856] }
  };
  // raw names in demos that differ from the image name (Promod / league versions of a map)
  const ALIASES = { mp_backlot_x: 'mp_backlot', mp_backlot_fix: 'mp_backlot' };

  /** raw map name -> registry key: exact name, alias, then the longest known prefix ("mp_crash_x") */
  function resolve(raw) {
    const name = String(raw || '').toLowerCase();
    // (own keys only: a map named "constructor" or "__proto__" is no map)
    if (Object.hasOwn(MAPS, name)) return name;
    if (Object.hasOwn(ALIASES, name)) return ALIASES[name];
    let best = null;
    for (const k of Object.keys(MAPS)) if (name.startsWith(k + '_') && (!best || k.length > best.length)) best = k;
    return best;
  }
  /** registry entry of a raw map name, or null */
  function entry(raw) { const k = resolve(raw); return k ? Object.assign({ key: k }, MAPS[k]) : null; }

  C4.maps = { MAPS, ALIASES, resolve, entry, IMAGE_DIR: 'assets/maps/' };
});
