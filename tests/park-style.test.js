import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, MeshBasicMaterial } from 'three';
import { addHikone } from '../src/rendering/terrain/hikone.js';
import { crownStrokes, gradeGround, gradePhoto, linear, luma, park, parkFacadeChunk, parkGroundChunk,
  parkTone } from '../src/rendering/terrain/park-style.js';

const srgb = hex => linear(hex);
const saturation = c => (Math.max(...c) - Math.min(...c)) / Math.max(...c);

test('白っぽい舗装は抑え、草地は鮮やかに、暗部は青みを帯びて持ち上がる', () => {
  const paving = srgb(0xd2d2cc), meadow = srgb(0x6a7a48), shade = srgb(0x0c0d0c);
  assert.deepEqual(gradeGround(paving, 0), paving);
  const paved = gradeGround(paving, 1);
  assert.ok(luma(paved) < luma(paving) * .7);
  const grass = gradeGround(meadow, 1);
  assert.ok(saturation(grass) > saturation(meadow));
  assert.ok(grass[1] > grass[0] && grass[1] > grass[2]);
  const lifted = gradeGround(shade, 1);
  assert.ok(luma(lifted) > luma(shade) && lifted[2] > lifted[0]);
  assert.ok(luma(gradeGround(meadow, 1, 1)) < luma(grass));
  for (const c of [paving, meadow, shade, srgb(0xb08a5a)]) assert.ok(gradeGround(c, .7).every(Number.isFinite));
});

test('シェーダ断片は二重に挿入しても衝突せず、予約語を変数名に使わない', () => {
  assert.match(parkGroundChunk, /#ifndef PARK_GROUND/);
  assert.ok(parkFacadeChunk.startsWith(parkGroundChunk));
  assert.doesNotMatch(parkFacadeChunk, /\bflat\b/);
  for (const hex of [park.grass, park.forest, park.earth, park.paved]) {
    assert.ok(parkGroundChunk.includes(srgb(hex)[1].toFixed(4)));
  }
  const material = new MeshBasicMaterial();
  gradePhoto(material, .6);
  const shader = { vertexShader: '', fragmentShader: '#include <common>\nvoid main(){\n#include <map_fragment>\n}' };
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /parkGround\(diffuseColor\.rgb, 0\.60, 0\.\)/);
  assert.match(material.customProgramCacheKey(), /\|parkPhoto$/);
});

test('配色の索引は小数・負の座標でも決定的に全色を使う', () => {
  assert.equal(parkTone(-12.4, 803.6, park.walls), parkTone(-12, 804, park.walls));
  const used = new Set();
  for (let x = -400; x < 400; x += 37) for (let z = -400; z < 400; z += 41) used.add(parkTone(x, z, park.roofs));
  assert.equal(used.size, park.roofs.length);
  const wall = Math.min(...park.walls.map(h => luma(srgb(h))));
  assert.ok(park.roofs.every(h => luma(srgb(h)) < wall));
});

test('樹冠は少数の大きな葉群で描き、アトラスの区画内に収まる', () => {
  let seed = 291;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const strokes = crownStrokes(random);
  assert.ok(strokes.length < 400);
  const colours = new Set([...park.canopy.broad, ...park.canopy.pine]);
  for (const { type, x, y, r, color } of strokes) {
    assert.ok(type >= 0 && type < 4);
    assert.ok(Math.abs(x) + r <= 64 && y - r >= 0 && y + r <= 128);
    assert.ok(colours.has(color));
  }
  for (let type = 0; type < 4; type++) {
    const lit = strokes.filter(s => s.type === type && s.color === (type === 2 ? park.canopy.pine : park.canopy.broad)[4]);
    assert.ok(lit.length > 0 && lit.every(s => s.x < 20 && s.y < 80), String(type));
  }
});

test('彦根の遠景は壁色を共通パレットから選び、専用の描画プログラムを使う', () => {
  const group = new Group();
  addHikone(group, [
    [120.4, -80.7, 12, 9, 7, 15, 24], [-905.2, 3.3, 20, 30, 18, 0, 31], [40, 40, 6, 7, 5, 90, 12],
  ], true);
  const meshes = group.children;
  assert.equal(meshes.reduce((n, m) => n + m.count, 0), 2);
  const walls = park.walls.map(srgb);
  for (const mesh of meshes) {
    assert.equal(mesh.material.customProgramCacheKey(), 'haze-lake|hikone');
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    for (let i = 0; i < mesh.count; i++) {
      const c = [0, 1, 2].map(k => mesh.instanceColor.array[i*3 + k]);
      assert.ok(walls.some(w => w.every((v, k) => Math.abs(v - c[k]) < 1e-6)));
    }
  }
});
