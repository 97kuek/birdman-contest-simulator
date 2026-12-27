import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { prepareSceneryLod } from '../src/rendering/terrain/scenery-lod.js';

test('松の枝と幹の傾きは個体ごとにそろえ、根元と反射側の配置を保つ',()=>{
  const site=new Group(),matrix=new Matrix4();
  const trunk=new InstancedMesh(new BoxGeometry(),new MeshBasicMaterial(),3);
  const needles=new InstancedMesh(new BoxGeometry(),new MeshBasicMaterial(),3);
  needles.material.userData.sourceImage='terrain/matsubara-pine-bough.png';
  trunk.geometry.userData.venueLod={indices:Array.from(trunk.geometry.index.array.slice(0,12)),error:.05};
  for(let i=0;i<3;i++){
    matrix.makeTranslation(8*i,2,-17);
    trunk.setMatrixAt(i,matrix);
    needles.setMatrixAt(i,matrix);
  }
  site.add(trunk,needles);
  prepareSceneryLod(site);
  const [near,far]=site.children.find(m=>m.isGroup).children[0].children;
  assert.deepEqual(near.instanceMatrix.array,needles.instanceMatrix.array);
  assert.deepEqual(far.instanceMatrix.array,needles.instanceMatrix.array);
  const heights=new Set();
  for(let i=0;i<3;i++){
    needles.getMatrixAt(i,matrix);
    assert.deepEqual(matrix.elements.slice(12,15),[8*i,2,-17]);
    heights.add(matrix.elements[5]);
  }
  assert.equal(heights.size,3);
});

test('会場の親座標・個体色を保ち、反射や望遠の各カメラで地物の精度を選び直す', () => {
  const site = new Group();
  site.position.set(120, 0, -180);
  site.rotation.y = .7;
  const geometry = new BoxGeometry();
  geometry.userData.venueLod = { indices: Array.from(geometry.index.array.slice(0, 12)), error: .06 };
  const source = new InstancedMesh(geometry, new MeshBasicMaterial(), 2);
  source.position.set(6, 2, 5);
  for (let i = 0; i < 2; i++) {
    source.setMatrixAt(i, new Matrix4().makeTranslation(i * 3, i, -10));
    source.setColorAt(i, new Color(.2 + i * .3, .3, .4));
  }
  site.add(source);
  site.updateMatrixWorld();
  const placement = new Matrix4();
  source.getMatrixAt(1, placement);
  placement.premultiply(source.matrixWorld);

  prepareSceneryLod(site);
  site.updateMatrixWorld();
  const cell = site.children[0].children[0];
  const [near, far] = cell.children;
  const m = new Matrix4(), c = new Color();
  const originalColour = new Color();
  source.getColorAt(1, originalColour);
  for (const mesh of [near, far]) {
    mesh.getMatrixAt(1, m);
    assert.deepEqual(m.premultiply(mesh.matrixWorld), placement);
    mesh.getColorAt(1, c);
    assert.ok(c.equals(originalColour));
    assert.strictEqual(mesh.material, source.material);
  }
  assert.strictEqual(far.geometry.attributes.uv, geometry.attributes.uv);
  const point = new Vector3().setFromMatrixPosition(placement);
  const camera = new PerspectiveCamera(70, 1.5, .1, 10000);
  function visible(z, fov, y, height = 1440) {
    camera.userData.renderHeight = height;
    camera.fov = fov;
    camera.position.copy(point).add(new Vector3(0, y, z));
    camera.lookAt(point);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    cell.update(camera);
    return [near.visible, far.visible];
  }
  assert.deepEqual(visible(8, 70, 1), [true, false]);
  assert.deepEqual(visible(160, 70, -8), [false, true]);
  assert.deepEqual(visible(160, 5, 1), [true, false]);
  assert.deepEqual(visible(40, 70, 1, 1440), [true, false]);
  assert.deepEqual(visible(40, 70, 1, 288), [false, true]);
  assert.deepEqual(visible(450, 70, 1, 288), [false, false]);
  assert.deepEqual(visible(450, 70, 1, 1266), [false, true]);
  assert.deepEqual(visible(6000, 70, 1), [false, false]);
});

test('地形の描画範囲をカメラごとに絞り、描画後はレイ判定用に全域に戻す', () => {
  const site = new Group();
  const geometry = new BoxGeometry();
  geometry.userData.terrainRanges = {
    stride: 12,
    bounds: [-1,-1,-10, 1,1,-9,  50,-1,-1, 52,1,1,  -1,-1,9, 1,1,10],
  };
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  site.add(mesh);
  site.position.set(8, 4, 0);
  site.rotation.y = .72;
  prepareSceneryLod(site);
  site.updateMatrixWorld();
  const camera = new PerspectiveCamera(65, 1.5, .1, 200);
  camera.position.copy(site.position);
  for (const [angle, start, count] of [[0, 0, 12], [Math.PI, 24, 12], [Math.PI/2, 36, 0]]) {
    camera.rotation.y = site.rotation.y + angle;
    camera.updateMatrixWorld();
    mesh.onBeforeRender(null, site, camera, geometry);
    assert.deepEqual(geometry.drawRange, { start, count });
    mesh.onAfterRender(null, site, camera, geometry);
    assert.deepEqual(geometry.drawRange, { start: 0, count: Infinity });
  }
});

test('同じ視野内でも小さな草石は画素数で省き、拡大すると再表示する', () => {
  const scene = new Group();
  const geometry = new BoxGeometry();
  geometry.userData.terrainRanges = {
    stride: 12, detailRadius: .1,
    bounds: [-1,-1,-11, 1,1,-10,  -1,-1,-31, 1,1,-30,  -1,-1,-81, 1,1,-80],
  };
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  scene.add(mesh);
  prepareSceneryLod(scene);
  const camera = new PerspectiveCamera(90, 1, .1, 500);
  geometry.setIndex(Array.from(geometry.index.array.slice(0, 33)));
  for (const [height, zoom, count] of [[1000, 1, 24], [200, 1, 0], [200, 12, 33], [1000, 1, 24]]) {
    camera.userData.renderHeight = height;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    mesh.onBeforeRender(null, scene, camera, geometry);
    assert.equal(geometry.drawRange.count, count);
    assert.ok(geometry.drawRange.start + count <= geometry.index.count);
    mesh.onAfterRender(null, scene, camera, geometry);
    assert.equal(geometry.drawRange.count, Infinity);
  }
});

test('区画間でバッファを共有し、反射視点で区画を取り直してもレイ判定は重複しない', () => {
  const scene = new Group();
  const geometry = new BoxGeometry();
  geometry.userData.terrainRanges = {
    stride: 12, blocksPerStrip: 2,
    bounds: [-2,-1,-11, 2,1,-9,  -2,-1,-21, 2,1,-19,  -2,-1,9, 2,1,11],
  };
  const source = new Mesh(geometry, new MeshBasicMaterial());
  source.layers.enable(1);
  scene.add(source);
  prepareSceneryLod(scene);
  scene.updateMatrixWorld();
  const [other] = source.children;
  assert.equal(source.geometry, other.geometry);
  assert.equal(other.material, source.material);
  assert.equal(other.layers.mask, source.layers.mask);
  const camera = new PerspectiveCamera(65, 1, .1, 100);
  for (const [angle, count, start] of [[0, 24, 0], [Math.PI, 12, 24], [0, 24, 0]]) {
    camera.rotation.y = angle;
    camera.updateMatrixWorld();
    const ranges = [];
    for (const m of [source, other]) {
      m.onBeforeRender(null, scene, camera, geometry);
      if (geometry.drawRange.count) ranges.push({ ...geometry.drawRange });
      m.onAfterRender(null, scene, camera, geometry);
    }
    assert.deepEqual(ranges, [{ start, count }]);
    assert.equal(geometry.drawRange.count, Infinity);
  }
  const ray = new Raycaster(new Vector3(.1, .2, 4), new Vector3(0, 0, -1));
  assert.equal(ray.intersectObject(source, true).length, 1);
});

test('両会場の区画は境界上の面も含め、元の全三角形を一度ずつ受け持つ', async () => {
  const { loadVenueModel } = await import('../src/rendering/authored-models.js');
  for (const venue of ['biwa', 'fujikawa']) {
    const scene = await loadVenueModel(venue + '-scenery');
    const vertex = new Vector3();
    let layers = 0;
    scene.traverse(mesh => {
      const g = mesh.geometry, ranges = g?.userData.terrainRanges;
      if (!ranges?.blocksPerStrip || mesh.terrainStrip.start) return;
      const { bounds, stride } = ranges;
      const strips = [mesh, ...mesh.children.filter(c => c.terrainStrip)];
      assert.ok(strips.length <= 4);
      let next = 0;
      for (const part of strips) {
        const { start, end } = part.terrainStrip;
        assert.equal(start, next);
        next = end;
        assert.equal(part.geometry, g);
        for (let i = start*stride; i < Math.min(end*stride, g.index.count); i++) {
          vertex.fromBufferAttribute(g.attributes.position, g.index.getX(i));
          const j = 6 * Math.floor(i/stride);
          assert.ok(vertex.x >= bounds[j] && vertex.x <= bounds[j+3]
            && vertex.y >= bounds[j+1] && vertex.y <= bounds[j+4]
            && vertex.z >= bounds[j+2] && vertex.z <= bounds[j+5]);
          if (strips.length > 1) assert.ok(part.boundingSphere.containsPoint(vertex));
        }
      }
      assert.equal(next, Math.ceil(g.index.count / stride));
      layers++;
    });
    assert.ok(layers >= 4, venue);
  }
});

test('小石の接地影は配置を共有し、近距離のカメラだけに表示する', () => {
  const site = new Group();
  const geometry = new BoxGeometry(.1, .1, .1);
  geometry.userData.venueLod = { detailRadius: .05 };
  const source = new InstancedMesh(geometry, new MeshBasicMaterial(), 2);
  source.userData.groundPads = [[0, 0, .05, .05]];
  source.setMatrixAt(1, new Matrix4().makeTranslation(1, 0, 0));
  site.add(source);
  prepareSceneryLod(site);
  site.updateMatrixWorld();
  const cell = site.children[0].children[0];
  const [near] = cell.children;
  const [shade] = near.children;
  assert.strictEqual(shade.instanceMatrix, near.instanceMatrix);
  assert.equal(shade.count, near.count);
  assert.equal(shade.material.depthWrite, false);
  assert.equal(source.material.userData.grainScale, undefined);
  const camera = new PerspectiveCamera(65, 1, .1, 200);
  for (const distance of [2, 10, 2]) {
    camera.position.z = distance;
    camera.updateMatrixWorld();
    cell.update(camera);
    assert.equal(near.visible, true);
    assert.equal(shade.visible, distance === 2);
  }
});

test('縦長の草地は球が視野に入っても区画が画面外なら省き、反射・旋回時に再判定する', () => {
  const scene = new Group();
  scene.position.set(6, 2, -8);
  scene.rotation.y = .7;
  const geometry = new BoxGeometry(.2, .5, .2);
  geometry.userData.venueLod = { indices: [0, 1, 2], error: .02 };
  const grass = new InstancedMesh(geometry, new MeshBasicMaterial(), 2);
  grass.setMatrixAt(0, new Matrix4().makeTranslation(5, 0, -2));
  grass.setMatrixAt(1, new Matrix4().makeTranslation(5, 0, -32));
  scene.add(grass);
  prepareSceneryLod(scene);
  scene.updateMatrixWorld();
  const cell = scene.children[0].children[0];
  const [near, far] = cell.children;
  const camera = new PerspectiveCamera(12, 1, .1, 100);
  camera.position.copy(scene.position);
  camera.rotation.y = scene.rotation.y;
  camera.updateMatrixWorld();
  assert.ok(near.boundingSphere.containsPoint(new Vector3(0, 0, -17)));
  const mirror = camera.clone();
  mirror.position.y -= 2;
  mirror.lookAt(scene.localToWorld(new Vector3(5, 0, -15)));
  mirror.updateMatrixWorld();
  for (const view of [camera, mirror, camera]) {
    cell.update(view);
    assert.equal(near.visible || far.visible, view === mirror);
  }
  camera.lookAt(scene.localToWorld(new Vector3(5, 0, -32)));
  camera.updateMatrixWorld();
  cell.update(camera);
  assert.ok(near.visible || far.visible);
});

test('風で傾く穂先と草株からはみ出す影を区画の端で落とさない', () => {
  const scene = new Group();
  const geometry = new BoxGeometry(.04, 1, .04).translate(0, .5, 0);
  geometry.userData.venueLod = { detailRadius: .5 };
  const grass = new InstancedMesh(geometry, new MeshBasicMaterial(), 1);
  grass.material.userData.flexHeight = 1;
  grass.userData.groundPads = [[0, 0, .8, .1]];
  grass.setMatrixAt(0, new Matrix4().makeScale(2, 2, 2));
  scene.add(grass);
  prepareSceneryLod(scene);
  scene.updateMatrixWorld();
  const cell = scene.children[0].children[0];
  const shade = cell.children[0].children[0];
  assert.ok(cell.cullBounds.containsBox(shade.boundingBox));
  assert.ok(cell.cullBounds.containsPoint(new Vector3(0, 1.89, -.64)));
  assert.ok(shade.boundingSphere.containsPoint(shade.boundingBox.max));
});
