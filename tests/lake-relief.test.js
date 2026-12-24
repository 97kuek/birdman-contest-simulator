import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { ridgeWeights } from '../src/rendering/terrain/lake-relief.js';

test('起伏の重みは尾根と谷で逆向きになり、標高やメッシュの縮尺には依存しない', () => {
  function centre(height, scale = 1) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([
      0,height,0, -1,0,0, 0,0,1, 1,0,0, 0,0,-1,
    ], 3));
    geometry.setIndex([0,1,2, 0,2,3, 0,3,4, 0,4,1]);
    geometry.scale(scale,scale,scale).translate(0, 100, 0);
    geometry.computeVertexNormals();
    return ridgeWeights(geometry).getX(0);
  }
  assert.equal(centre(0), 0);
  assert.ok(centre(.125) > 0);
  assert.equal(centre(.125), -centre(-.125));
  assert.equal(centre(.125), centre(.125, 80));
});
