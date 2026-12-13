import { BufferGeometry, BufferAttribute } from 'three';
import { packNormals } from './venue-attributes.js';

// Derive relief from the final, simplified triangles. The photographs already
// include shadows, so keep this layer separate from PBR lighting. A normalized
// signed byte per axis plus GLB alignment uses 4 bytes instead of 12.
export function packTerrainNormals(doc, readView, replacements) {
  const packed = new Set();
  for (const node of doc.nodes) {
    if (node.mesh === undefined) continue;
    const { primitives } = doc.meshes[node.mesh];
    if (primitives.length !== 1) continue;
    const [p] = primitives;
    const meta = doc.materials[p.material]?.extras;
    const relief = meta?.dayTint && (meta.lakeHaze || node.name?.startsWith('DEM_'));
    if (!relief || node.extensions?.EXT_mesh_gpu_instancing) continue;
    const { POSITION, NORMAL } = p.attributes;
    if (packed.has(NORMAL)) continue;
    function attribute(id, size) {
      const a = doc.accessors[id];
      const bytes = replacements.get(a.bufferView) ?? readView(a.bufferView);
      const ArrayType = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
      return new BufferAttribute(new ArrayType(bytes.buffer, bytes.byteOffset + (a.byteOffset ?? 0), a.count * size), size);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', attribute(POSITION, 3));
    geometry.setIndex(attribute(p.indices, 1));
    const dest = doc.accessors[NORMAL];
    if (!dest || dest.byteOffset || doc.bufferViews[dest.bufferView].byteStride) throw Error('Expected separate terrain normals');
    geometry.computeVertexNormals();
    packNormals(doc, dest, geometry.attributes.normal.array, replacements);
    // The orthophoto's normalized coordinates need no float mantissa. Keep
    // nonstandard maps unchanged if the artist has used tiling or offsets.
    const uv = doc.accessors[p.attributes.TEXCOORD_0];
    if (uv?.componentType === 5126 && !uv.byteOffset && !doc.bufferViews[uv.bufferView].byteStride) {
      const values = attribute(p.attributes.TEXCOORD_0, 2).array;
      if (values.every(v => v >= 0 && v <= 1)) {
        const coords = Uint16Array.from(values, v => Math.round(v * 65535));
        Object.assign(uv, { componentType: 5123, normalized: true });
        delete uv.min;
        delete uv.max;
        replacements.set(uv.bufferView, new Uint8Array(coords.buffer));
      }
    }
    packed.add(NORMAL);
    meta.relief = true;
  }
}
