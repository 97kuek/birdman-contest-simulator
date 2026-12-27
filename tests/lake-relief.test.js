import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, ShaderLib, Vector3 } from 'three';
import { addTerrainHaze, terrainLighting } from '../src/rendering/terrain/assets.js';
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

test('山と水面反射は樹林の色を決めた後に同じ光を受け、夜は湖岸より暗くなる', () => {
  const group = new Group();
  const materials = [new MeshBasicMaterial(), new MeshBasicMaterial()];
  for (const material of materials) {
    material.userData = { lakeHaze: true, relief: true };
    addTerrainHaze('lake', material);
    group.add(new Mesh(new BufferGeometry(), material));
  }
  const light = terrainLighting(group, '#617a99');
  const compile = material => {
    const shader = { ...ShaderLib.basic, uniforms: {} };
    material.onBeforeCompile(shader);
    return shader;
  };
  const main = compile(materials[0]);
  const ridge = main.uniforms.ridgeLight.value;
  assert.match(main.fragmentShader, /diffuseColor\.rgb = vec3\(1\.\);\s*#include <map_fragment>/);
  assert.match(main.fragmentShader, /parkGround\(diffuseColor\.rgb,[\s\S]*diffuseColor\.rgb \*= mix\(diffuse, ridgeLight\.rgb, forest\);[\s\S]*fogColor\*lakeAir/);
  const sun = new Vector3(-.87,.395,-.214).normalize();
  light(false, sun);
  assert.deepEqual(ridge.toArray(), [1,1,1,1]);
  light(false, new Vector3(-.97,.124,-.25).normalize());
  assert.ok(ridge.x > ridge.y && ridge.y > ridge.z && ridge.w < 1);
  light(false, new Vector3(.85,.18,.32).normalize());
  assert.ok(ridge.z > ridge.y && ridge.y > ridge.x);
  light(false, sun, true);
  assert.ok(ridge.z < 1 && ridge.w > 0 && ridge.w < .3);
  light(true, new Vector3(-.96,.116,-.16).normalize());
  assert.equal(ridge.w, 0);
  assert.ok(ridge.z > ridge.y && ridge.y > ridge.x && ridge.x > 0);
  assert.ok(ridge.toArray().slice(0,3).every((v,i) => v < materials[0].color.toArray()[i]*.5));
  const mirror = compile(materials[1]);
  assert.equal(mirror.uniforms.ridgeLight.value, ridge);
  light(false, sun);
  assert.deepEqual(ridge.toArray(), [1,1,1,1]);
});
