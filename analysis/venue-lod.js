import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

// Keep the contact rim and local top of each disconnected pebble. Without
// them the smaller stones can collapse into floating or buried discs.
function pebbleLocks(positions, indices) {
  const lock = new Uint8Array(positions.length / 3).fill(1);
  for (let i = 0; i < indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[i + k], b = indices[i + (k+1)%3];
      const yA = positions[3*a+1], yB = positions[3*b+1];
      if (yA >= 0 && yA < yB) lock[a] = 0;
      if (yB >= 0 && yB < yA) lock[b] = 0;
    }
  }
  return lock;
}

// Reuse the original vertex attributes, UVs and materials at both distances.
// The alternate index lists are small (only a few hundred entries per tree).
export async function addVenueLod(document, readView) {
  await MeshoptSimplifier.ready;
  function readAccessor(id, Type, size) {
    const accessor = document.accessors[id];
    const view = document.bufferViews[accessor.bufferView];
    const bytes = readView(accessor.bufferView);
    const stride = (view.byteStride ?? Type.BYTES_PER_ELEMENT * size) / Type.BYTES_PER_ELEMENT;
    const array = new Type(bytes.buffer, bytes.byteOffset + (accessor.byteOffset ?? 0),
      (accessor.count - 1) * stride + size);
    if (stride === size) return array;
    return Type.from({ length: accessor.count * size }, (_, i) => array[Math.floor(i / size) * stride + i % size]);
  }
  for (const node of document.nodes) {
    const instances = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    if (!instances) continue;
    const count = document.accessors[instances.TRANSLATION].count;
    if (count < 80) continue;
    for (const primitive of document.meshes[node.mesh].primitives) {
      const indices = document.accessors[primitive.indices];
      // A field of two-triangle cards is already cheaper in a single draw.
      if (indices.count <= 6 || count * indices.count / 3 < 15000) continue;
      const detail = { detailRadius: node.extras?.detailRadius };
      (primitive.extras ??= {}).venueLod = detail;
      const Type = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array }[indices.componentType];
      const original = Uint32Array.from(readAccessor(primitive.indices, Type, 1));
      const positions = readAccessor(primitive.attributes.POSITION, Float32Array, 3);
      const stone = node.extras?.groundPads && !document.materials[primitive.material].extras?.flexHeight;
      const lock = stone ? pebbleLocks(positions, original) : null;
      const [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(original, positions, 3,
        new Float32Array(), 0, [], lock, 3 * Math.ceil(indices.count / 3 * .23), .045, ['Permissive']);
      if (reduced.length < .8 * indices.count) {
        detail.indices = Array.from(reduced);
        detail.error = error * MeshoptSimplifier.getScale(positions, 3);
      }
    }
  }
}
