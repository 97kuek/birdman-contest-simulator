// SNORM8 with one alignment byte, also used for normals rebuilt from the DEM.
export function packNormals(doc, accessor, xyz, replacements) {
  const packed = new Int8Array(accessor.count * 4);
  for (let i = 0; i < accessor.count; i++) {
    for (let axis = 0; axis < 3; axis++) packed[4*i+axis] = Math.round(127 * xyz[3*i+axis]);
    // Isolated vertices have no adjacent faces. Use local up.
    if (!packed[4*i] && !packed[4*i+1] && !packed[4*i+2]) packed[4*i+1] = 127;
  }
  Object.assign(accessor, { componentType: 5120, normalized: true });
  delete accessor.min;
  delete accessor.max;
  doc.bufferViews[accessor.bufferView].byteStride = 4;
  replacements.set(accessor.bufferView, new Uint8Array(packed.buffer));
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    if (!(doc[key] ??= []).includes('KHR_mesh_quantization')) doc[key].push('KHR_mesh_quantization');
  }
}

// Static venues use separate Blender views. Keep every vertex position,
// UV, colour, triangle and placement untouched during normal packing.
export function packVenueAttributes(doc, readView, replacements) {
  const uses = new Map();
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    const id = p.attributes.NORMAL;
    if (id === undefined) continue;
    if (!uses.has(id)) uses.set(id, []);
    uses.get(id).push(p);
  }
  const omitted = new Set();
  const instanced = new Set(doc.nodes.filter(n => n.extensions?.EXT_mesh_gpu_instancing).map(n => doc.meshes[n.mesh]));
  const instanceParts = new Set([...instanced].flatMap(mesh => mesh.primitives));
  for (const [id, parts] of uses) {
    const a = doc.accessors[id], view = doc.bufferViews[a.bufferView];
    if (a.componentType !== 5126 || a.type !== 'VEC3' || a.sparse || a.byteOffset || view.byteStride ||
        doc.accessors.some(b => b !== a && b.bufferView === a.bufferView)) continue;
    const unused = parts.every(p => {
      const material = doc.materials[p.material];
      return material?.extensions?.KHR_materials_unlit && material.extras?.dayTint &&
        !material.extras.relief && !instanceParts.has(p) && !p.targets && p.attributes.TANGENT === undefined;
    });
    if (unused) {
      for (const p of parts) delete p.attributes.NORMAL;
      omitted.add(id);
      continue;
    }
    const bytes = replacements.get(a.bufferView) ?? readView(a.bufferView);
    const normals = new Float32Array(bytes.buffer, bytes.byteOffset, a.count*3);
    packNormals(doc, a, normals, replacements);
  }
  const skipped = new Set([...omitted].map(id => doc.accessors[id].bufferView));
  return { omitted, skipped };
}

// Apply after the writer has consumed the original Blender view IDs.
export function pruneVenueAttributes(doc, { omitted, skipped }) {
  if (!omitted.size) return;
  if (doc.skins || doc.animations || doc.images?.some(image => image.bufferView != null)
      || doc.accessors.some(a => a.sparse)) throw Error('Expected a static venue with external textures');
  function compact(list, skip) {
    const indices = new Map();
    const kept = list.filter((_, id) => {
      if (skip.has(id)) return false;
      indices.set(id, indices.size);
      return true;
    });
    return [kept, id => {
      if (!indices.has(id)) throw Error('Removed a referenced venue attribute');
      return indices.get(id);
    }];
  }
  const [views, view] = compact(doc.bufferViews, skipped);
  const [accessors, id] = compact(doc.accessors, omitted);
  doc.bufferViews = views;
  doc.accessors = accessors;
  for (const a of accessors) a.bufferView = view(a.bufferView);
  function remap(attrs) {
    if (attrs) for (const key of Object.keys(attrs)) attrs[key] = id(attrs[key]);
  }
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    if (p.indices !== undefined) p.indices = id(p.indices);
    remap(p.attributes);
    p.targets?.forEach(remap);
  }
  for (const node of doc.nodes) remap(node.extensions?.EXT_mesh_gpu_instancing?.attributes);
}
