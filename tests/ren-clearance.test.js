import { finishPilot } from '../src/rendering/people.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Ray, Triangle, Vector3 } from 'three';
import { panelFixtures } from '../src/rendering/aircraft/panel-fixtures.js';
import { matchingParts } from '../src/rendering/aircraft/model.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';

// Keep references to the vertex vectors. Only the moving meshes need
// skinning and world transforms at each new crank position.
function surface(mesh) {
  const { index, attributes } = mesh.geometry;
  const points = Array.from({ length: attributes.position.count }, () => new Vector3());
  const faces = [];
  for (let i = 0; i < index.count; i += 3) {
    const vertex = j => points[index.getX(i + j)];
    faces.push(new Triangle(vertex(0), vertex(1), vertex(2)));
  }
  return () => {
    points.forEach((p, i) => mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld));
    return faces;
  };
}

const ray = new Ray(), hit = new Vector3(), box = new Box3();
function crosses(a, b, face) {
  ray.origin.copy(a);
  ray.direction.subVectors(b, a);
  return ray.intersectTriangle(face.a, face.b, face.c, false, hit)
    && hit.distanceToSquared(a) <= ray.direction.lengthSq();
}

function cuts({ a, b, c }, face) {
  return crosses(a, b, face) || crosses(b, c, face) || crosses(c, a, face);
}

// Organize the fixed hardware once. Long tubes must keep their full extent
// even if their centre is well outside the swept volume of the pedals.
function obstacles(faces) {
  const bounds = new Box3();
  for (const t of faces) bounds.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
  if (faces.length === 1) {
    const f = faces[0];
    return t => bounds.intersectsBox(box) && (cuts(t, f) || cuts(f, t));
  }
  const size = bounds.getSize(new Vector3()).toArray();
  const axis = size.indexOf(Math.max(...size));
  const key = t => t.a.getComponent(axis) + t.b.getComponent(axis) + t.c.getComponent(axis);
  faces.sort((a, b) => key(a) - key(b));
  const mid = faces.length >> 1;
  const left = obstacles(faces.slice(0, mid)), right = obstacles(faces.slice(mid));
  return t => bounds.intersectsBox(box) && (left(t) || right(t));
}

test('聯の左右の脚、靴、クランクとペダルは一周を通して固定部品を横切らない', async () => {
  const model = createRenAircraft();
  const fixed = [], moving = [];
  const crank = model.getObjectByName('pedal-crank');
  const mount = model.getObjectByName('cockpit-display-mount');
  const housing = mount.getObjectByName('cockpit-instrument-hardware');
  mount.remove(housing);
  mount.scale.multiplyScalar(1.19);
  mount.add(panelFixtures(true));
  model.updateMatrixWorld(true);
  crank.traverse(part => { if (part.isMesh) moving.push([part.name, surface(part)]); });
  mount.traverse(part => { if (part.isMesh) fixed.push(...surface(part)()); });
  model.traverse(part => {
    if (part.isSkinnedMesh) moving.push([part.name, surface(part)]);
    if (part.isMesh && part.name.startsWith('ren-cockpit-frame-')) fixed.push(...surface(part)());
  });
  assert.ok(fixed.length && moving.length);
  const intersects = obstacles(fixed);
  for (let degree = 0; degree < 360; degree++) {
    model.userData.poseMechanisms({ crankAngle: degree * Math.PI / 180 });
    model.updateMatrixWorld(true);
    for (const [name, sample] of moving) {
      for (const face of sample()) {
        box.makeEmpty().expandByPoint(face.a).expandByPoint(face.b).expandByPoint(face.c);
        if (intersects(face)) assert.fail(`${name} at ${degree}°`);
      }
    }
  }
});

test('聯の操縦桿と左右の腕は舵角に追従し、ペダリング中も脚や外皮、座席を横切らない', () => {
  const model = createRenAircraft();
  finishPilot(model);
  const arms = [], fixed = [], legs = [];
  model.updateMatrixWorld(true);
  model.traverse(part => {
    if (!part.isMesh) return;
    if (/^ren-(hands|upper-arm|forearm|grips|control)/.test(part.name)) arms.push(surface(part));
    if (part.isSkinnedMesh) legs.push(surface(part));
    if (/^(foam-fairing|windshield|ren-cockpit-frame|seated-pilot-shorts)/.test(part.name)) fixed.push(...surface(part)());
  });
  assert.ok(legs.length && arms.length === 8);
  const intersects = obstacles(fixed);
  const parts = name => matchingParts(model, name);
  const [left, right] = parts('ren-wrist');
  const world = part => part.getWorldPosition(new Vector3());
  const rest = world(left).z;
  const end = (part, sign) => part.localToWorld(new Vector3(0, sign * part.userData.jointLength / 2, 0));
  for (const pitch of [-1, 0, 1]) for (const turn of [-1, 0, 1]) {
    const controls = { elevatorDeg: pitch * 10, rudderDeg: turn * 12.5 };
    model.userData.poseMechanisms(controls);
    model.updateMatrixWorld(true);
    const l = world(left).z, r = world(right).z;
    assert.ok(turn ? turn * (r - l) > .06 : Math.abs(r - l) < 1e-6);
    if (pitch) assert.ok(pitch * ((l + r) / 2 - rest) > .018);
    for (const [i, wrist] of [left, right].entries()) {
      const upper = parts('ren-upper-arm')[i], lower = parts('ren-forearm')[i];
      assert.ok(end(upper, -1).distanceTo(world(parts('ren-shoulder')[i])) < 1e-5);
      assert.ok(end(upper, 1).distanceTo(end(lower, -1)) < 1e-5);
      assert.ok(end(lower, 1).distanceTo(world(wrist)) < 1e-5);
    }
    const faces = arms.flatMap(sample => sample());
    for (const face of faces) {
      box.makeEmpty().expandByPoint(face.a).expandByPoint(face.b).expandByPoint(face.c);
      assert.ok(!intersects(face));
    }
    const crossesArm = obstacles(faces);
    for (let step = 0; step < 12; step++) {
      model.userData.poseMechanisms({ ...controls, crankAngle: step * Math.PI / 6 });
      model.updateMatrixWorld(true);
      for (const sample of legs) for (const face of sample()) {
        box.makeEmpty().expandByPoint(face.a).expandByPoint(face.b).expandByPoint(face.c);
        assert.ok(!crossesArm(face));
      }
    }
  }
});
