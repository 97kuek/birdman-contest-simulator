import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { projectRidge } from '../analysis/ren-cockpit-projection.js';
import { placePilotCamera } from '../src/rendering/flight-camera.js';

const origin = { t: 0, offsetM: 0, height: .85, forward: 693, headingDeg: 0, bankDeg: 0, pitchDeg: 0 };
function project(change, options) {
  const samples = [origin, { ...origin, t: 1, ...change }];
  const [first, next] = projectRidge({ headingDeg: 0, samples }, options);
  assert.ok(Math.abs(first.fullPx) < 1e-9);
  return next;
}

test('pilot eye, gaze and up follow the same banked aircraft in a rotated facility', () => {
  const facility = new Object3D(), body = new Object3D();
  facility.add(body);
  facility.rotation.y = .28;
  body.rotation.set(.05, .13, -.39, 'YXZ');
  body.position.set(-3, 1, -690);
  body.updateWorldMatrix(true, false);
  const camera = new PerspectiveCamera(), target = new Vector3(), eye = new Vector3(.06, .75, .04);
  placePilotCamera(camera, target, body.matrixWorld, eye, .15);
  assert.ok(camera.position.distanceTo(body.localToWorld(eye.clone())) < 1e-10);
  assert.ok(camera.up.distanceTo(new Vector3(0, 1, 0).applyQuaternion(body.getWorldQuaternion(camera.quaternion))) < 1e-10);
  const direction = body.worldToLocal(target).sub(eye).normalize();
  assert.ok(direction.distanceTo(new Vector3(0, -Math.sin(.15), -Math.cos(.15))) < 1e-10);
});

test('right heading moves the ridge left, while a stationary observer sees no parallax', () => {
  const right = project({ headingDeg: 1 });
  assert.ok(right.yawPx > 0);
  assert.ok(Math.abs(right.translationPx) < 1e-9);
  assert.equal(right.fullPx, right.yawPx);
  assert.equal(right.fullPx, right.rotationPx);
  assert.ok(project({ headingDeg: -1 }).fullPx < 0);
});

test('pure forward motion grows with inverse mountain distance and changes sign across the nose', () => {
  const near = project({ forward: 723 }, { range: 2000 });
  const far = project({ forward: 723 }, { range: 4000 });
  assert.equal(near.fullPx, near.translationPx);
  assert.ok(Math.abs(near.rotationPx) < 1e-9);
  assert.ok(far.fullPx > 0 && Math.abs(near.fullPx / far.fullPx - 2) < .06);
  assert.ok(project({ forward: 723 }, { x: 620 }).fullPx < 0);
});

test('runway vanishing point tracks heading independently of position and ridge range', () => {
  const shift = { offsetM: 3, forward: 722, height: 1.2 };
  assert.ok(Math.abs(project(shift).runwayPx) < 1e-9);
  const right = project({ headingDeg: 1 });
  const moved = project({ ...shift, headingDeg: 1 }, { x: 600, range: 1200 });
  assert.ok(right.runwayPx > 0);
  assert.ok(Math.abs(right.runwayPx - moved.runwayPx) < 1e-9);
  assert.ok(Math.abs(right.runwayPx + project({ headingDeg: -1 }).runwayPx) < 1e-9);
});
