import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simplifyVenueTerrain } from '../analysis/simplify-venue-terrain.js';

function runwayFixture(warpUv = false, side = 25) {
  const positions = [], normals = [], uv = [], indices = [];
  for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) {
    const y = x === 12 ? .3 : 0;
    positions.push(x, y, z);
    normals.push(0, 1, 0);
    uv.push(x / (side - 1), z / (side - 1));
    const i = x + z * side;
    if (x + 1 < side && z + 1 < side) indices.push(i, i + side, i + 1, i + 1, i + side, i + side + 1);
  }
  if (warpUv) uv[uv.length - 2] -= .05;
  const arrays = [Uint16Array.from(indices), Float32Array.from(positions), Float32Array.from(normals), Float32Array.from(uv)];
  const doc = {
    nodes: [{ name: 'DEM_runway', mesh: 0 }],
    meshes: [{ primitives: [{ indices: 0, attributes: { POSITION: 1, NORMAL: 2, TEXCOORD_0: 3 } }] }],
    bufferViews: arrays.map(array => ({ byteLength: array.byteLength })),
    accessors: arrays.map((array, i) => ({
      componentType: i === 0 ? 5123 : 5126, bufferView: i, count: i === 0 ? array.length : side * side,
    })),
  };
  return { doc, readView: i => new Uint8Array(arrays[i].buffer), side };
}

test('地形の配布用メッシュは外周と土手の頂点を保ち、写真UVの歪んだ地形は温存する', async () => {
  const { doc, readView, side } = runwayFixture();
  const replacements = await simplifyVenueTerrain(doc, readView);
  assert.ok(doc.accessors[1].count < side * side * .75);
  const position = new Float32Array(replacements.get(1).buffer);
  const points = new Set();
  for (let i = 0; i < position.length; i += 3) points.add(Array.from(position.subarray(i, i + 3)).join(','));
  for (let i = 0; i < side; i++) {
    for (const x of [0, 11, 12, 13, side - 1]) assert.ok(points.has([x, x === 12 ? .3 : 0, i].map(Math.fround).join(',')));
    for (const z of [0, side - 1]) assert.ok(points.has([i, i === 12 ? .3 : 0, z].map(Math.fround).join(',')));
  }
  const warped = runwayFixture(true);
  assert.equal((await simplifyVenueTerrain(warped.doc, warped.readView)).size, 0);
});

test('両会場の標高メッシュで斜面の向きと写真の位置を圧縮して保持する', async () => {
  const { readModel } = await import('../analysis/model-fixture.js');
  for (const venue of ['biwa', 'fujikawa']) {
    const model = await readModel(venue + '-scenery.glb.gz');
    let layers = 0;
    model.traverse(part => {
      if (!part.material?.userData.relief) return;
      layers++;
      const { normal, uv, position } = part.geometry.attributes;
      assert.equal(normal.count, position.count);
      assert.ok(normal.normalized && normal.array instanceof Int8Array);
      assert.ok(uv.normalized && uv.array instanceof Uint16Array);
      let hillside = false;
      for (let i = 0; i < normal.count; i++) {
        const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
        assert.ok(Math.abs(length - 1) < .007);
        hillside ||= normal.getY(i) < .95;
      }
      assert.ok(hillside, part.name);
      // Every vertex of a triangle must be inside the box used for culling.
      const { bounds, stride } = part.geometry.userData.terrainRanges;
      const indices = part.geometry.index.array;
      assert.equal(bounds.length, 6 * Math.ceil(indices.length / stride));
      for (let i = 0; i < indices.length; i++) {
        const j = 6 * Math.floor(i / stride);
        const v = indices[i];
        for (let k = 0; k < 3; k++) {
          const coordinate = position.getComponent(v, k);
          assert.ok(bounds[j+k] <= coordinate && coordinate <= bounds[j+k+3], part.name);
        }
      }
    });
    assert.ok(layers >= 4, venue);
  }
});

test('区画化で三角形の向きとUVを維持し、半透明の面順は変えない', async () => {
  const { packTerrainRanges } = await import('../analysis/terrain-ranges.js');
  const { doc, readView, side } = runwayFixture(false, 120);
  const primitive = doc.meshes[0].primitives[0];
  primitive.material = 0;
  doc.materials = [{ alphaMode: 'BLEND' }];
  const replacements = new Map();
  await packTerrainRanges(doc, readView, replacements);
  assert.equal(replacements.size, 0);
  assert.equal(primitive.extras, undefined);
  doc.materials[0].alphaMode = 'OPAQUE';
  await packTerrainRanges(doc, readView, replacements);
  const { blocksPerStrip, bounds } = primitive.extras.terrainRanges;
  assert.ok(blocksPerStrip * 6 < bounds.length);
  const position = new Float32Array(replacements.get(1).buffer);
  const uv = new Float32Array(replacements.get(3).buffer);
  const ids = [];
  for (let i = 0; i < side*side; i++) {
    const x = position[3*i], z = position[3*i+2];
    ids.push(z*side+x);
    assert.equal(uv[2*i], Math.fround(x/(side-1)));
    assert.equal(uv[2*i+1], Math.fround(z/(side-1)));
  }
  function triangles(indices) {
    const faces = [];
    for (let i = 0; i < indices.length; i += 3) faces.push(indices.subarray(i, i+3).join(','));
    return faces.sort();
  }
  const old = new Uint16Array(readView(0).buffer);
  const reordered = new Uint16Array(replacements.get(0).buffer).map(i => ids[i]);
  assert.deepEqual(triangles(reordered), triangles(old));
});

test('配信用の法線は陰影を使わない面だけ省き、共有面と植生の参照を保持する', async () => {
  const { packVenueAttributes, pruneVenueAttributes } = await import('../analysis/venue-attributes.js');
  const flat = { material: 0, attributes: { POSITION: 0, NORMAL: 1 }, indices: 4 };
  const shared = { material: 0, attributes: { POSITION: 0, NORMAL: 2 } };
  const lit = { material: 1, attributes: { POSITION: 0, NORMAL: 2 } };
  const tree = { material: 0, attributes: { POSITION: 0, NORMAL: 3 } };
  const instances = { attributes: { TRANSLATION: 5 } };
  const doc = {
    nodes: [{ mesh: 0 }, { mesh: 1, extensions: { EXT_mesh_gpu_instancing: instances } }],
    meshes: [{ primitives: [flat, shared, lit] }, { primitives: [tree] }],
    accessors: Array.from({ length: 6 }, (_, bufferView) => ({ bufferView, type: 'VEC3', componentType: 5126, count: 1 })),
    bufferViews: Array.from({ length: 6 }, () => ({})),
    materials: [{ extensions: { KHR_materials_unlit: {} }, extras: { dayTint: true } }, {}],
  };
  const bytes = new Uint8Array(new Float32Array([-.6, .8, 0]).buffer);
  const replacements = new Map();
  const removed = packVenueAttributes(doc, () => bytes, replacements);
  assert.deepEqual([...removed.skipped], [1]);
  assert.deepEqual([...new Int8Array(replacements.get(2).buffer)], [-76, 102, 0, 0]);
  pruneVenueAttributes(doc, removed);
  assert.equal(doc.bufferViews.length, 5);
  assert.equal(doc.accessors.length, 5);
  assert.equal(flat.attributes.NORMAL, undefined);
  assert.equal(flat.indices, 3);
  assert.equal(instances.attributes.TRANSLATION, 4);
  assert.equal(shared.attributes.NORMAL, lit.attributes.NORMAL);
  assert.equal(tree.attributes.NORMAL, 2);
  assert.equal(doc.accessors[tree.attributes.NORMAL].bufferView, 2);
  assert.deepEqual(doc.extensionsRequired, ['KHR_mesh_quantization']);
});

test('富士川の舗装と標示は一枚の面を共有し、両端にも草株がある', async () => {
  const { readModel } = await import('../analysis/model-fixture.js');
  const site = await readModel('fujikawa-scenery.glb.gz');
  const { geometry, material } = site.getObjectByName('Pavement');
  assert.ok(material.isMeshBasicMaterial && material.vertexColors && !material.map);
  const { position, color } = geometry.attributes;
  const indices = geometry.index.array;
  const painted = i => color.getX(i) > .35;
  let area = 0, paintArea = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    // A shared colour across an edge would interpolate the white line into the asphalt.
    assert.equal(painted(a), painted(b));
    assert.equal(painted(a), painted(c));
    const dx = j => position.getX(j) - position.getX(a);
    const dz = j => position.getZ(j) - position.getZ(a);
    const face = (dz(b) * dx(c) - dx(b) * dz(c)) / 2;
    assert.ok(face > 0);
    area += face;
    if (painted(a)) paintArea += face;
  }
  assert.ok(Math.abs(area - 850 * 30) < .01);
  assert.ok(Math.abs(paintArea - 644.23) < .1);
  const grass = site.getObjectByName('富士川_|_路肩の短い草株と刈り残し');
  const z = Array.from({ length: grass.count }, (_, i) => grass.instanceMatrix.array[16 * i + 14]);
  assert.ok(z.some(v => v > 0) && z.some(v => v < -850));
});

test('富士山の簡略化は上部の格子を維持して裾野を間引く', async () => {
  const { doc, readView, side } = runwayFixture();
  doc.nodes[0].name = 'DEM_fuji';
  const source = new Float32Array(readView(1).buffer);
  for (let i = 0; i < side * side; i++) source[i*3+1] = 2800 - Math.max(0, Math.abs(i % side - 12) - 2);
  const replacements = await simplifyVenueTerrain(doc, readView);
  const reduced = new Float32Array(replacements.get(1).buffer);
  assert.ok(reduced.length < source.length);
  const summit = points => points.filter((y, i) => i % 3 === 1 && y >= 2800).length;
  assert.equal(summit(reduced), summit(source));
});
