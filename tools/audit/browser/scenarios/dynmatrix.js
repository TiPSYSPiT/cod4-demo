// The dynamic entities of every exported map through the viewer's own code (props.js Props.fetch / Props.build, without
// a demo, textures or light grid): per map the placement matrix the viewer puts into its instance buffers for every
// entity (Float32, by entity index, base64 - compared outside against matrices computed from the game's DynEntityDef
// poses), the counts (entities, by type, models, meshes), and the deterministic costs (instance buffers, geometry).
// ARGS.maps: only these maps (default: every map of maps3d/index.json).
const { Props } = await import(new URL('js/view3d/props.js', document.baseURI).href);
const index = await (await fetch('maps3d/index.json')).json();
const maps = ARGS.maps || Object.keys(index.maps).sort();
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const out = { ok: true, maps: {}, total: 0, drawn: 0 };
for (const m of maps) {
  const files = await Props.fetch('maps3d/' + m + '/');
  const r = out.maps[m] = { files: !!files, dynFile: !!(files && files.dyn) };
  if (!files) continue;
  const P = Props.build(files, () => null, null, null);
  r.props = P.instanceCount; r.entities = P.dynCount; r.models = P.dyn ? P.dyn.pj.models.length : 0; r.modelsDrawn = P.dynModelCount;
  r.fallback = P.dynFallbackModels;
  out.total += P.dynCount;
  if (!P.dyn) continue;
  const n = P.dynCount, M = new Float32Array(n * 16).fill(NaN), seen = new Uint8Array(n);
  const types = {}, drawnTypes = {};
  for (let i = 0; i < n; i++) { const t = P.dyn.type ? P.dyn.type[i] : 0; types[t] = (types[t] || 0) + 1; }
  let meshes = 0, groups = 0, instBytes = 0, geoBytes = 0, same = 0, recs = 0, lodTris = [0, 0];
  const geos = new Set();
  for (const rec of P.lodRecs) {
    if (!rec.dyn) continue;
    recs++;
    rec.meshes.forEach((mesh, k) => {
      meshes++; groups += mesh.geometry.groups.length;
      const F = mesh.userData.full;
      instBytes += mesh.instanceMatrix.array.byteLength + F.matrix.byteLength;
      for (const a of ['lgBlock', 'lgInfo']) if (mesh.geometry.attributes[a]) instBytes += 2 * mesh.geometry.attributes[a].array.byteLength;
      if (!geos.has(mesh.geometry)) {
        geos.add(mesh.geometry);
        for (const a of ['position', 'uv', 'color']) if (mesh.geometry.attributes[a]) geoBytes += mesh.geometry.attributes[a].array.byteLength;
        geoBytes += mesh.geometry.attributes.normal.data.array.byteLength + mesh.geometry.index.array.byteLength;
      }
      // (every mesh of a model holds the same placements' matrices, in the list's order)
      rec.list.forEach((i, j) => {
        if (k === 0) { seen[i]++; for (let q = 0; q < 16; q++) M[i * 16 + q] = F.matrix[j * 16 + q]; const t = P.dyn.type ? P.dyn.type[i] : 0; drawnTypes[t] = (drawnTypes[t] || 0) + 1; }
        else { let eq = true; for (let q = 0; q < 16; q++) if (M[i * 16 + q] !== F.matrix[j * 16 + q]) eq = false; if (eq) same++; else r.meshMismatch = (r.meshMismatch || 0) + 1; }
      });
    });
    lodTris[0] += rec.list.length * rec.meshes[0].geometry.index.count / 3;
    lodTris[1] += rec.list.length * rec.meshes[rec.meshes.length - 1].geometry.index.count / 3;
  }
  r.records = recs; r.meshes = meshes; r.surfaceGroups = groups; r.instanceBufferBytes = instBytes; r.geometryBytes = geoBytes;
  r.types = types; r.drawnTypes = drawnTypes; r.trisAllLod0 = lodTris[0]; r.trisAllCoarsest = lodTris[1];
  r.drawn = seen.reduce((a, x) => a + (x === 1 ? 1 : 0), 0); r.notOnce = seen.reduce((a, x) => a + (x !== 1 ? 1 : 0), 0);
  out.drawn += r.drawn;
  r.matrices = b64(new Uint8Array(M.buffer));
  if (r.drawn !== n || r.notOnce || r.meshMismatch) out.ok = false;
  // free the GPU-less objects before the next map
  P.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
}
out.summary = `${maps.length} maps: ${out.total} dynamic entities in the files, ${out.drawn} in the viewer's meshes (each once)`;
return JSON.stringify(out);
