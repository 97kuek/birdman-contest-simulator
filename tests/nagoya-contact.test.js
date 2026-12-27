import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createContactQuery } from '../src/domain/contact-query.js';
import { CG_HEIGHT } from '../src/domain/flight.js';
import { geometryAt, hullAtControls } from '../src/domain/water-contact.js';
import { includeVertex } from '../src/domain/wing-contact.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';

test('名大TTの低速フラップと左右操舵の接水点が、静水・波の両方で描画頂点に一致する', async () => {
  const template = await loadAircraftTemplate('ren');
  const model = createRenAircraft(template, 'nagoya');
  fitNagoya(model);
  const hull = modelHull(model).water;
  const project = createContactQuery(hull);
  const point = new Vector3(), pitch = .15, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const wave = { bound: .04, at: (aft, side) => .04 * Math.sin(side - 2 * aft) };
  const wing = { leftTip: .3, rightTip: .3, leftTwist: .04, rightTwist: .04 };
  for (const side of [-1, 1]) {
    const bank = side * .35, cb = Math.cos(bank), sb = Math.sin(bank);
    const neutral = project(pitch, bank, 0, 0, wing, 9);
    for (const [rudder, speed] of [[-12.5, 5.5], [0, 7], [12.5, 9]]) {
      const rudderDeg = side * rudder;
      model.userData.poseMechanisms({ t: 4, wing, rudderDeg, speed });
      model.updateMatrixWorld(true);
      const smooth = project(pitch, bank, rudderDeg, 0, wing, speed);
      assert.ok(side * smooth.contactSide > 7);
      assert.ok(Math.abs(smooth.bottom - neutral.bottom) > .003);
      const geometry = hullAtControls(hull, rudderDeg, 0, wing, speed);
      const onWave = geometryAt(pitch, geometry, bank, wave);
      // Scan every deformed mesh vertex independently of the contact tree.
      const flat = { bottom: Infinity, aft: -Infinity };
      const rough = { ...flat, surface: wave };
      model.getObjectByName('main-wing').traverse(part => {
        if (!part.isMesh || !part.userData.wingSide) return;
        for (let i = 0; i < part.geometry.attributes.position.count; i++) {
          part.getVertexPosition(i, point).applyMatrix4(part.matrixWorld);
          const { x, y, z } = point;
          includeVertex(flat, z, y - CG_HEIGHT, x, cp, sp, cb, sb);
          includeVertex(rough, z, y - CG_HEIGHT, x, cp, sp, cb, sb);
        }
      });
      for (const [actual, expected] of [[smooth, flat], [onWave, rough]]) {
        for (const key of ['bottom', 'contactAft', 'contactSide']) {
          assert.ok(Math.abs(actual[key] - expected[key]) < 1e-6, key + ': ' + actual[key] + ' vs ' + expected[key]);
        }
      }
    }
  }
});
