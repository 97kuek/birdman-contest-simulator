import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Group, Mesh, PerspectiveCamera } from 'three';
import { biwaTiles } from '../analysis/biwa-tiles.js';
import { parseHeadlessModel } from '../src/rendering/authored-models.js';
import { streamTown } from '../src/rendering/terrain/town.js';

test('琵琶湖の分割後も全素材の面数が一致し、地形・島は最初から揃う', async () => {
  const full = readFileSync(new URL('../assets/models/biwa-scenery.glb.gz', import.meta.url));
  const { files, tiles } = await biwaTiles(full);
  const core = files['models/biwa-core-scenery.glb.gz'];
  assert.ok(tiles.length > 1 && core.length < full.length * .8);
  const parse = data => parseHeadlessModel(gunzipSync(data));
  const original = await parse(full);
  const base = await parse(core);
  assert.ok(base.userData.mobileCore);
  const triangles = new Map(), materials = new Set(), islands = new Set(['多景島', '沖島', '竹生島']);
  function count(group, factor) {
    group.traverse(mesh => {
      if (!mesh.isMesh) return;
      const key = mesh.material.name;
      triangles.set(key, (triangles.get(key) ?? 0) + factor * mesh.geometry.index.count * (mesh.count ?? 1));
    });
  }
  count(original, 1);
  count(base, -1);
  base.traverse(part => {
    islands.delete(part.name);
    if (part.isMesh) materials.add(part.material.name);
  });
  assert.equal(islands.size, 0);
  for (const { name, min, max } of tiles) {
    const group = await parse(files['models/' + name + '.glb.gz']);
    count(group, -1);
    group.traverse(mesh => {
      if (!mesh.isMesh) return;
      assert.ok(materials.has(mesh.material.name));
      const geometry = mesh.geometry;
      geometry.computeBoundingBox();
      assert.ok(geometry.boundingBox.min.toArray().every((n, i) => n >= min[i]));
      assert.ok(geometry.boundingBox.max.toArray().every((n, i) => n <= max[i]));
      const range = geometry.userData.terrainRanges;
      if (range) assert.equal(range.bounds.length, 6 * Math.ceil(geometry.index.count / range.stride));
    });
  }
  for (const [name, delta] of triangles) assert.equal(delta, 0, name);
});

test('進行先の近い区画から一度ずつ読み、向きと位置の変化に追従して光源・反射を共有する', async () => {
  const camera = new PerspectiveCamera(50, 1, .1, 5000);
  const core = new Group(), house = new Mesh();
  core.add(house);
  core.layers.enable(2);
  const names = [];
  const tiles = [-950, 800, -800, -2000].map(z => ({ name: String(z), min: [-5, 0, z], max: [5, 20, z+5] }));
  const update = streamTown(tiles, core, async name => {
    names.push(name);
    return new Mesh();
  });
  const first = update(camera, 0);
  update(camera, 250);
  assert.deepEqual(names, ['-800']);
  await first;
  await update(camera, 500);
  await update(camera, 750);
  assert.deepEqual(names, ['-800', '-950']);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  await update(camera, 1000);
  camera.position.z = -1200;
  camera.rotation.y = 0;
  camera.updateMatrixWorld();
  await update(camera, 1250);
  assert.deepEqual(names, ['-800', '-950', '800', '-2000']);
  for (const mesh of core.children.slice(1)) {
    assert.equal(mesh.material, house.material);
    assert.equal(mesh.layers.mask, core.layers.mask);
  }
});
