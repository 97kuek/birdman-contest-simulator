import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Color, Raycaster, Vector3 } from 'three';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { loadAircraftTemplate, matchingParts } from '../src/rendering/aircraft/model.js';
import { profile } from '../src/rendering/crew-study/carrier/profiles.js';
import { dressPilot } from '../src/rendering/crew-study/team.js';

const template = await loadAircraftTemplate('ren');

test('両機の膝は着替え後も陰影を保ち、脚の長さ・関節・ウェアの境目を変えない', () => {
  const leg = plane => plane.getObjectsByProperty('isSkinnedMesh', true).find(p => p.material.name === 'skin');
  const source = leg(template).geometry.attributes;
  for (const id of ['ren', 'nagoya']) {
    const plane = createRenAircraft(template, id);
    const person = profile(10, id);
    dressPilot(plane, id, { ...person, deep: person.navy, head: new BufferGeometry() });
    const skin = leg(plane);
    assert.ok(skin.material.vertexColors);
    const { position, color, skinIndex, skinWeight } = skin.geometry.attributes;
    assert.deepEqual(skinIndex.array, source.skinIndex.array);
    assert.deepEqual(skinWeight.array, source.skinWeight.array);
    assert.notDeepEqual(color.array, source.color.array);
    let relief = 0;
    const delta = new Vector3(), original = new Vector3();
    for (let i = 0; i < position.count; i++) {
      delta.fromBufferAttribute(position, i).sub(original.fromBufferAttribute(source.position, i));
      const station = -position.getZ(i);
      assert.equal(delta.z, 0);
      if (station < .379 || station > .85) assert.equal(delta.length(), 0);
      relief = Math.max(relief, delta.length());
    }
    assert.ok(relief > .002 && relief < .005);
  }
});

test('聯と名大TTの靴は片足1描画で、左右とも甲の上に2本のチームカラーのベルトが見える', () => {
  const shoes = new Map();
  for (const id of ['ren', 'nagoya', 'ren']) {
    const plane = createRenAircraft(template, id);
    plane.updateMatrixWorld(true);
    const pair = matchingParts(plane, 'cycling-shoe');
    assert.equal(pair.length, 2);
    const team = profile(10, id);
    for (const [i, shoe] of pair.entries()) {
      const parts = shoe.children.filter(p => p.isMesh);
      assert.equal(parts.length, 1);
      const [{ geometry, material }] = parts;
      assert.ok(material.vertexColors && !geometry.groups.length && geometry.index.count / 3 < 1000);
      if (shoes.has(id)) assert.equal(shoes.get(id)[i].children[0].geometry, geometry);
      for (const [z, dye] of [[.023, team.navy], [.069, team.sea]]) {
        const from = shoe.localToWorld(new Vector3(.001, .105, z));
        const down = shoe.localToWorld(new Vector3(.001, 0, z)).sub(from).normalize();
        const [strap, tongue] = new Raycaster(from, down).intersectObjects(parts);
        const height = tongue.distance - strap.distance;
        assert.ok(height > .001 && height < .008);
        const tint = new Color().fromBufferAttribute(geometry.attributes.color, strap.face.a);
        assert.equal(tint.getHexString(), dye.slice(1));
      }
    }
    shoes.set(id, pair);
  }
  assert.equal(template.getObjectByName('cycling-shoe').children.filter(p => p.isMesh).length, 4);
});
