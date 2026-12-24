import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { sceneAssetUrl } from '../src/rendering/asset-url.js';
import { parkedPasses, phoneResolution } from '../src/rendering/phone-profile.js';

test('スマホのプリロードとGLBからの画像参照は同じ軽量版を指し、PCと未変換の素材は元のまま', t => {
  const base = 'https://example.org/birdman/';
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { baseURI: base + 'index.html' } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  const versions = { 'terrain/shore.webp': 'a', 'terrain/shore.mobile.webp': 'b', 'terrain/grain.webp': 'c' };
  const relative = 'models/../terrain/shore.webp';
  const small = base + 'terrain/shore.mobile.webp?v=b';
  assert.equal(sceneAssetUrl(relative, true, versions), small);
  assert.equal(sceneAssetUrl(base + 'terrain/shore.webp', true, versions), small);
  assert.equal(sceneAssetUrl(small, true, versions), small);
  assert.equal(sceneAssetUrl(relative, false, versions), base + 'terrain/shore.webp?v=a');
  assert.equal(sceneAssetUrl('terrain/grain.webp', true, versions), base + 'terrain/grain.webp?v=c');
  assert.equal(sceneAssetUrl('https://example.org/terrain/shore.webp', true, versions), 'https://example.org/terrain/shore.webp');
  assert.equal(sceneAssetUrl('blob:example', true, versions), 'blob:example');
});

test('3D解像度は持続する負荷で下がり、安定後に戻る。復帰直後の単発の遅れを除外する', () => {
  const sample = phoneResolution(3);
  assert.equal(sample(), 1.25);
  for (let i = 0; i < 7; i++) assert.equal(sample(50), 1.25);
  assert.equal(sample(1000), 1.25);
  for (let i = 0; i < 7; i++) assert.equal(sample(50), 1.25);
  assert.equal(sample(50), 1);
  for (let i = 0; i < 179; i++) assert.equal(sample(33), 1);
  assert.equal(sample(33), 1.25);
  assert.equal(phoneResolution(.9)(), .9);
});

test('準備中のみ影と反射を共有し、視点・光源・機体・湖岸が変わればすぐ再描画する', () => {
  const camera = new PerspectiveCamera();
  const update = parkedPasses(camera);
  const model = {}, shore = {}, other = {};
  assert.ok(update(0, model, 'day'));
  assert.ok(!update(33, model, 'day'));
  assert.ok(update(66, model, 'day', shore));
  assert.ok(update(99, model, 'night', shore));
  assert.ok(update(132, other, 'night', shore));
  camera.position.x++;
  assert.ok(update(165, other, 'night', shore));
  camera.rotation.y += .2;
  assert.ok(update(198, other, 'night', shore));
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  assert.ok(update(231, other, 'night', shore));
  assert.ok(!update(331, other, 'night', shore));
  assert.ok(update(365, other, 'night', shore));
  assert.ok(update(398, null, 'night', shore));
  assert.ok(update(431, null, 'night', shore));
  assert.ok(update(464, other, 'night', shore));
});
