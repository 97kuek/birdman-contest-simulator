import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { createCrewMembers } from '../src/rendering/crew-model.js';
import { poseRunner, resetRunner } from '../src/rendering/crew-motion.js';

test('クルーが横向きに走っても、かかとからつま先まで靴底は斜面を突き抜けない', async () => {
  const [runner] = createCrewMembers(await readModel('ground-crew.glb'), 'ren');
  const point = new Vector3();
  for (const slope of [0, .08]) {
    runner.root.rotation.y = .85;
    resetRunner(runner);
    let heel = false, toe = false, raised = false;
    for (let i = 0; i < 120; i++) {
      runner.root.position.z -= 4 / 120;
      poseRunner(runner, 4, 1/120, null, 0, 0, slope, -.03);
      for (const leg of runner.legs) {
        leg.end.updateMatrix();
        const vertices = leg.end.geometry.attributes.position;
        let gap = Infinity;
        for (let j = 0; j < vertices.count; j++) {
          point.fromBufferAttribute(vertices, j).applyMatrix4(leg.end.matrix);
          gap = Math.min(gap, point.y - slope * point.z + .03 * point.x);
        }
        assert.ok(gap >= -.0005, 'sole under ground: ' + gap);
        if (leg.planted) {
          assert.ok(gap < .0005, 'floating sole: ' + gap);
          const angle = leg.end.rotation.x + Math.atan(slope * Math.cos(.85) + .03 * Math.sin(.85));
          heel ||= angle > .08;
          toe ||= angle < -.2;
        } else raised ||= gap > .18;
      }
    }
    assert.ok(heel && toe && raised);
  }
});
