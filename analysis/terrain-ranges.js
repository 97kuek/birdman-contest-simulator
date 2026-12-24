import { BufferAttribute } from 'three';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

const MIN_TRIANGLES = 18000;
const TARGET_PER_STRIP = 24000;
const MAX_STRIPS = 4;

// Sort opaque static triangles into north-south strips, then short blocks
// within each strip. Preserve the artist's order inside each block.
function terrainStrips(position, indices, stride, strips) {
  const count = indices.count / 3;
  const x = new Float64Array(count), z = new Float64Array(count);
  const faces = Uint32Array.from({ length: count }, (_, i) => i);
  for (let i = 0; i < indices.count; i++) {
    const v = indices.getX(i), face = Math.floor(i / 3);
    x[face] += position.getX(v);
    z[face] += position.getZ(v);
  }
  const rows = stride / 3;
  const width = Math.ceil(count / strips / rows) * rows;
  faces.sort((a, b) => x[a] - x[b]);
  for (let i = 0; i < count; i += width) {
    faces.subarray(i, i + width).sort((a, b) => z[a] - z[b]);
  }
  const ordered = new indices.array.constructor(indices.count);
  for (let i = 0; i < count; i += rows) {
    faces.subarray(i, i + rows).sort();
    for (let j = i; j < Math.min(i + rows, count); j++) {
      const f = faces[j] * 3;
      for (let k = 0; k < 3; k++) ordered[3*j+k] = indices.getX(f+k);
    }
  }
  return { ordered, blocksPerStrip: width / rows };
}

export function blockBounds(position, indices, stride) {
  const bounds = [];
  for (let start = 0; start < indices.count; start += stride) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity;
    let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const end = Math.min(indices.count, start + stride);
    for (let i = start; i < end; i++) {
      const n = indices.getX(i);
      const x = position.getX(n), y = position.getY(n), z = position.getZ(n);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
    }
    bounds.push(Math.floor(x0), Math.floor(y0), Math.floor(z0), Math.ceil(x1), Math.ceil(y1), Math.ceil(z1));
  }
  return bounds;
}

// Reorder every attribute together for locality in the delta encoder.
// Packed normals occupy four bytes per vertex, including their padding.
function reorderVertices(doc, p, ordered, bytesFor, replacements) {
  const [remap, count] = MeshoptSimplifier.compactMesh(ordered);
  if (count !== doc.accessors[p.attributes.POSITION].count) throw Error('Unreferenced terrain vertices');
  for (const id of Object.values(p.attributes)) {
    const accessor = doc.accessors[id];
    const source = bytesFor(accessor.bufferView);
    const stride = source.byteLength / count;
    if (count !== accessor.count || !Number.isInteger(stride)) throw Error('Unexpected terrain vertex stride');
    const target = new Uint8Array(source.length);
    for (let i = 0; i < count; i++) {
      target.set(source.subarray(i * stride, (i + 1) * stride), remap[i] * stride);
    }
    replacements.set(accessor.bufferView, target);
  }
}

export async function packTerrainRanges(doc, readView, replacements) {
  await MeshoptSimplifier.ready;
  const bytesFor = id => replacements.get(id) ?? readView(id);
  const references = new Map();
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    for (const id of [p.indices, ...Object.values(p.attributes)]) {
      const view = doc.accessors[id]?.bufferView;
      references.set(view, (references.get(view) ?? 0) + 1);
    }
  }
  const visited = new Set();
  for (const node of doc.nodes) {
    if (node.mesh === undefined || visited.has(node.mesh) || node.extensions?.EXT_mesh_gpu_instancing) continue;
    visited.add(node.mesh);
    const { primitives } = doc.meshes[node.mesh];
    if (primitives.length !== 1) continue;
    const [p] = primitives;
    const detailRadius = node.extras?.detailRadius;
    const stride = 3 * (detailRadius ? 128 : 1024);
    const idx = doc.accessors[p.indices], pos = doc.accessors[p.attributes.POSITION];
    if (!idx || !pos || idx.count < 12 * stride || ![5123, 5125].includes(idx.componentType)
      || pos.componentType !== 5126 || p.targets || (p.mode ?? 4) !== 4) continue;
    // Leave shared, interleaved and transparent buffers in their authored order.
    if ([p.indices, ...Object.values(p.attributes)].some(id => {
      const a = doc.accessors[id];
      return a.sparse || a.byteOffset || references.get(a.bufferView) !== 1;
    }) || doc.bufferViews[pos.bufferView].byteStride || doc.bufferViews[idx.bufferView].byteStride) continue;

    if (!detailRadius && (idx.count < 3 * MIN_TRIANGLES || doc.materials[p.material]?.alphaMode === 'BLEND')) continue;
    const points = bytesFor(pos.bufferView), faces = bytesFor(idx.bufferView);
    const position = new BufferAttribute(new Float32Array(points.buffer, points.byteOffset, 3 * pos.count), 3);
    const Type = idx.componentType === 5123 ? Uint16Array : Uint32Array;
    let indices = new BufferAttribute(new Type(faces.buffer, faces.byteOffset, idx.count), 1);
    let layout;
    if (!detailRadius) {
      const strips = Math.min(MAX_STRIPS, Math.ceil(idx.count / (3 * TARGET_PER_STRIP)));
      layout = terrainStrips(position, indices, stride, strips);
      indices = new BufferAttribute(layout.ordered, 1);
    }
    const bounds = blockBounds(position, indices, stride);
    (p.extras ??= {}).terrainRanges = { stride, bounds, detailRadius, blocksPerStrip: layout?.blocksPerStrip };
    if (!layout) continue;
    // Simplified layers already use compact vertices.
    if (!replacements.has(pos.bufferView)) reorderVertices(doc, p, layout.ordered, bytesFor, replacements);
    replacements.set(idx.bufferView, new Uint8Array(layout.ordered.buffer));
  }
}
