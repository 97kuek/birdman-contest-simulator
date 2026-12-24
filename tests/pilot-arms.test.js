import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { finishPilot } from '../src/rendering/people.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';

for (const [name, make] of [['竜海',createAircraft],['QX-25',createQx25Aircraft],['聯',createRenAircraft]]) {
  test(name + 'の左右の前腕は手首に向けて細くなり、握り位置と元のモデルは変わらない', () => {
    const model = make(), pilot = model.getObjectByName('pilot');
    const arms = pilot.children.filter(part => part.name.endsWith('forearm'));
    const grips = pilot.getObjectsByProperty('name', name === '聯' ? 'ren-wrist' : 'grip-center');
    assert.equal(arms.length,2);
    assert.equal(grips.length,2);
    const world = p => p.getWorldPosition(new Vector3());
    const original = arms.map(p => p.geometry), rest = grips.map(world);
    finishPilot(model);
    assert.deepEqual(grips.map(world),rest);
    for (const [i, part] of arms.entries()) {
      assert.notEqual(part.geometry, original[i]);
      const { position, color } = part.geometry.attributes;
      assert.equal(color.count,position.count);
      let wrist = 0, muscle = 0;
      for (let k = 0; k < position.count; k++) {
        const v = new Vector3().fromBufferAttribute(position,k).multiply(part.scale);
        assert.ok(Number.isFinite(v.length()));
        const axis = name === '聯' ? v.y : v.z;
        if (axis > .08) wrist = Math.max(wrist, Math.abs(v.x));
        if (axis < 0) muscle = Math.max(muscle, Math.abs(v.x));
      }
      assert.ok(wrist > .018 && wrist < muscle*.8);
    }
  });
}
