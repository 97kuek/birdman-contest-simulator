import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, Ray, Vector3 } from 'three';
import { readHeadlessModel } from '../src/rendering/authored-models.js';

// Sample the distributed triangles, after simplification and quantization.
// Bin by horizontal location so each vertical ray only visits nearby faces.
function surfaceHeight(meshes) {
  const bins = new Map();
  const cell = coordinate => Math.floor(coordinate / 2);
  for (const mesh of meshes) {
    const { index, attributes: { position } } = mesh.geometry;
    const points = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    for (let i = 0; i < index.count; i += 3) {
      const face = [0, 1, 2].map(j => points[index.getX(i + j)]);
      const xs = face.map(p => cell(p.x)), zs = face.map(p => cell(p.z));
      for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
        for (let z = Math.min(...zs); z <= Math.max(...zs); z++) {
          const key = x + ',' + z;
          if (!bins.has(key)) bins.set(key, []);
          bins.get(key).push(face);
        }
      }
    }
  }
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  const hit = new Vector3();
  return point => {
    ray.origin.copy(point).y += 2;
    let height = -Infinity;
    for (const [a, b, c] of bins.get(cell(point.x) + ',' + cell(point.z)) ?? []) {
      if (ray.intersectTriangle(a, b, c, false, hit)) height = Math.max(height, hit.y);
    }
    assert.ok(Number.isFinite(height), '地面の範囲外');
    return height;
  };
}

// Group by connectivity so one buried blade cannot mask a floating neighbour.
function components(position, indices) {
  const groups = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const ids = Array.from(indices.slice(i, i + 3));
    const group = new Set(ids);
    for (const id of ids) for (const other of groups.get(id) ?? []) group.add(other);
    for (const id of group) groups.set(id, group);
  }
  return [...new Set(groups.values())].map(ids =>
    Array.from(ids, id => new Vector3().fromBufferAttribute(position, id)));
}

for (const [venue, groups, near, far] of [['biwa', 1242, 3, 3], ['fujikawa', 1772, 32, 17]]) {
  test(venue + ' の小石・草の根元は近景と遠景の両方で地表に接する', async () => {
    const scene = await readHeadlessModel(venue + '-scenery.glb.gz');
    scene.updateMatrixWorld();
    const surfaces = [], fields = [];
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (mesh.material.userData.grainScale || mesh.name === 'DEM_runway') surfaces.push(mesh);
      if (mesh.isInstancedMesh && mesh.geometry.userData.venueLod?.detailRadius) fields.push(mesh);
    });
    assert.equal(fields.length, 1);
    const [field] = fields;
    assert.equal(field.count, groups);
    const height = surfaceHeight(surfaces);
    const { attributes, index, userData } = field.geometry;
    const grass = !!field.material.userData.flexHeight;
    assert.equal(field.userData.groundPads.length, grass ? 1 : 3);
    const pose = new Matrix4(), point = new Vector3();
    for (const [indices, count] of [[index.array, near], [userData.venueLod.indices, far]]) {
      const parts = components(attributes.position, indices)
        .filter(part => !grass || part.some(p => p.y < 0)); // Exclude seed heads.
      assert.equal(parts.length, count);
      for (let i = 0; i < field.count; i++) {
        field.getMatrixAt(i, pose);
        pose.premultiply(field.matrixWorld);
        for (const part of parts) {
          let buried = false, exposed = false;
          for (const vertex of part) {
            point.copy(vertex).applyMatrix4(pose);
            const offset = point.y - height(point);
            buried ||= offset < 0;
            exposed ||= offset > 0;
            if (buried && exposed) break;
          }
          assert.ok(buried && exposed, field.name + ' #' + i);
        }
      }
    }
  });
}

test('富士川の舗装面が接地高度と一致し、移動する受影面が影の範囲を覆う', async () => {
  const { preparePavement } = await import('../src/rendering/fujikawa-terrain.js');
  const { DirectionalLight, Box3, Group } = await import('three');
  const site = await readHeadlessModel('fujikawa-scenery.glb.gz');
  const facility = new Group();
  facility.rotation.y = -.23;
  facility.add(site);
  const pavement = site.getObjectByName('Pavement');
  const light = new DirectionalLight();
  const offset = new Vector3(-35, 62, 28);
  const camera = light.shadow.camera;
  Object.assign(camera, { left: -24, right: 24, bottom: -24, top: 24, near: 1, far: 140 });
  camera.updateProjectionMatrix();
  const track = preparePavement(site, offset.clone().normalize());
  const shadow = pavement.getObjectByName('滑走路面の影');
  const road = pavement.geometry.boundingBox;
  for (const p of [road.min, road.max]) assert.ok(Math.abs(pavement.localToWorld(p.clone()).y) < 1e-6);
  for (const z of [0, -80, -420, -837, -850]) for (const y of [.4, 8, 20]) {
    const target = new Vector3(6, y, z);
    track(target, camera);
    assert.ok(shadow.visible);
    shadow.updateMatrix();
    shadow.geometry.computeBoundingBox();
    const box = new Box3().copy(shadow.geometry.boundingBox).applyMatrix4(shadow.matrix);
    assert.ok(box.max.z <= road.max.z && box.min.z >= road.min.z);
    assert.ok(box.max.z - box.min.z < 120);
    facility.localToWorld(target);
    camera.position.copy(target).add(offset);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    for (let dz = -75; dz <= 75; dz++) for (const x of [-15, 0, 15]) {
      const point = new Vector3(x, 0, z + dz);
      if (point.z < road.min.z || point.z > road.max.z) continue;
      const clip = facility.localToWorld(point.clone()).project(camera);
      if (Math.max(Math.abs(clip.x), Math.abs(clip.y), Math.abs(clip.z)) <= 1)
        assert.ok(point.z >= box.min.z && point.z <= box.max.z);
    }
  }
});
