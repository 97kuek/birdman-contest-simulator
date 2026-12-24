// The continuous DEM, islands and Matsubara stay in the first download.
// Only the outer town is paged. Reuse Blender's compressed views verbatim
// for all other layers, including instancing and their existing LOD data.
import { gunzipSync } from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Box3, BufferAttribute, Vector3 } from 'three';
import { blockBounds } from './terrain-ranges.js';
import { venueGlb } from './venue-glb.js';

function readArray(doc, binary, id) {
  const accessor = doc.accessors[id];
  const view = doc.bufferViews[accessor.bufferView];
  const e = view.extensions.EXT_meshopt_compression;
  const bytes = new Uint8Array(view.byteLength);
  MeshoptDecoder.decodeGltfBuffer(bytes, e.count, e.byteStride,
    binary.subarray(e.byteOffset, e.byteOffset + e.byteLength), e.mode);
  const Type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[accessor.componentType];
  return new Type(bytes.buffer);
}

// Weld footprint corners in XZ to keep walls, storeys and roofs together,
// even where a building straddles a tile boundary or has UV seams.
function partition(parts) {
  const corners = new Map();
  function root(v) {
    while (v.parent) v = v.parent;
    return v;
  }
  for (const part of parts) {
    const { indices, attributes: { POSITION: xyz } } = part;
    part.vertices = Array.from({ length: xyz.length / 3 }, (_, i) => {
      const x = xyz[i*3], y = xyz[i*3+1], z = xyz[i*3+2];
      const key = x + ',' + z;
      if (!corners.has(key)) corners.set(key, { x, z, top: y });
      const v = root(corners.get(key));
      v.top = Math.max(v.top, y);
      return v;
    });
    for (let i = 0; i < indices.length; i += 3) {
      const first = root(part.vertices[indices[i]]);
      for (let j = 1; j < 3; j++) {
        const next = root(part.vertices[indices[i+j]]);
        if (first === next) continue;
        next.parent = first;
        first.top = Math.max(first.top, next.top);
      }
    }
  }
  const tiles = new Map();
  for (const part of parts) {
    for (let i = 0; i < part.indices.length; i += 3) {
      const { x, z, top } = root(part.vertices[part.indices[i]]);
      // Keep the skyline in every direction. Beyond 700 m, stream low
      // buildings in 600 m squares, before their facades become legible.
      const key = top >= 18 || Math.hypot(x, z) < 700 ? 'core'
        : Math.floor(x / 600) + '_' + Math.floor(z / 600);
      if (!tiles.has(key)) tiles.set(key, new Map());
      const tile = tiles.get(key);
      if (!tile.has(part)) tile.set(part, []);
      tile.get(part).push(part.indices[i], part.indices[i+1], part.indices[i+2]);
    }
  }
  return tiles;
}

function pack(doc, binary, tile, core) {
  const chunks = [];
  let length = 0, fallback = 0;
  function append(bytes) {
    const pad = (-bytes.length) & 3;
    chunks.push(bytes, Buffer.alloc(pad));
    length += bytes.length + pad;
    return length - pad - bytes.length;
  }
  const output = core ? structuredClone(doc) : {
    asset: doc.asset, extensionsUsed: ['EXT_meshopt_compression'], extensionsRequired: ['EXT_meshopt_compression'],
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [],
    accessors: [], bufferViews: [], buffers: structuredClone(doc.buffers),
  };
  if (core) output.scenes[0].extras = { ...output.scenes[0].extras, mobileCore: true };
  const changed = new Map();
  const bounds = new Box3(), point = new Vector3();
  for (const [part, source] of tile) {
    const p = part.primitive;
    const ids = [...new Set(source)];
    const local = new Map(ids.map((id, i) => [id, i]));
    const indices = new part.indices.constructor(source.map(id => local.get(id)));
    function store(id, array, box) {
      const a = structuredClone(doc.accessors[id]);
      const v = structuredClone(doc.bufferViews[a.bufferView]);
      const e = v.extensions.EXT_meshopt_compression;
      a.count = e.count = array.byteLength / e.byteStride;
      if (box) {
        a.min = box.min.toArray();
        a.max = box.max.toArray();
      }
      v.byteLength = array.byteLength;
      const bytes = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(array.buffer), e.count, e.byteStride, e.mode, 0);
      e.byteLength = bytes.length;
      if (!core) {
        id = output.accessors.length;
        a.bufferView = output.bufferViews.length;
      }
      output.accessors[id] = a;
      output.bufferViews[a.bufferView] = v;
      changed.set(a.bufferView, bytes);
      return id;
    }
    const attributes = {};
    let positions;
    for (const [name, data] of Object.entries(part.attributes)) {
      const id = p.attributes[name];
      const width = data.length / doc.accessors[id].count;
      const values = new data.constructor(ids.length * width);
      const box = name === 'POSITION' ? new Box3() : null;
      ids.forEach((old, i) => {
        values.set(data.subarray(old * width, (old + 1) * width), i * width);
        if (box) box.expandByPoint(point.fromArray(data, old * width));
      });
      if (box) {
        bounds.union(box);
        positions = new BufferAttribute(values, 3);
      }
      attributes[name] = store(id, values, box);
    }
    const primitive = { attributes, indices: store(p.indices, indices), material: p.material };
    // Source draw ranges still refer to the whole town.
    const stride = p.extras?.terrainRanges?.stride;
    if (stride && indices.length > stride) {
      const bounds = blockBounds(positions, new BufferAttribute(indices, 1), stride);
      primitive.extras = { terrainRanges: { stride, bounds } };
    }
    if (core) output.meshes[part.mesh].primitives = [primitive];
    else {
      // Rebind the core's materials at runtime. No re-decoding shared aerial photos.
      primitive.material = output.materials.push({ name: doc.materials[p.material].name }) - 1;
      const mesh = output.meshes.push({ primitives: [primitive] }) - 1;
      output.scenes[0].nodes.push(output.nodes.push({ mesh }) - 1);
    }
  }
  for (const [id, view] of output.bufferViews.entries()) {
    const data = view.extensions?.EXT_meshopt_compression ?? view;
    const offset = data.byteOffset ?? 0;
    data.byteOffset = append(changed.get(id) ?? binary.subarray(offset, offset + data.byteLength));
    if (data !== view) {
      view.byteOffset = fallback;
      fallback += Math.ceil(view.byteLength / 4) * 4;
    }
  }
  output.buffers[0].byteLength = length;
  output.buffers[1].byteLength = fallback;
  return { bytes: venueGlb(output, chunks), bounds };
}

export async function biwaTiles(source) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const glb = gunzipSync(source);
  const length = glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, 20 + length));
  const binary = glb.subarray(28 + length);
  const town = doc.nodes.find(n => n.name?.startsWith('GSI building footprints') &&
    n.children.some(i => doc.meshes[doc.nodes[i].mesh].primitives.some(p =>
      doc.materials[p.material].extras?.sourceImage === 'terrain/shore.webp')));
  if (!town) throw Error('Missing outer GSI buildings in Biwa scene');
  const parts = town.children.map(i => {
    const { mesh } = doc.nodes[i];
    const [primitive] = doc.meshes[mesh].primitives;
    const attributes = {};
    for (const [name, id] of Object.entries(primitive.attributes)) attributes[name] = readArray(doc, binary, id);
    return { mesh, primitive, attributes, indices: readArray(doc, binary, primitive.indices) };
  });
  const files = {}, tiles = [];
  const districts = partition(parts);
  if (districts.get('core')?.size !== parts.length) throw Error('Missing shared town materials in Biwa core');
  for (const [key, tile] of districts) {
    const name = 'biwa-' + (key === 'core' ? key : 'town_' + key) + '-scenery';
    const { bytes, bounds } = pack(doc, binary, tile, key === 'core');
    files['models/' + name + '.glb.gz'] = bytes;
    if (key !== 'core') tiles.push({ name, min: bounds.min.toArray(), max: bounds.max.toArray() });
  }
  return { files, tiles };
}
