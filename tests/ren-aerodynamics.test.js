import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceWake, createWake, renAerodynamics, separationHalfChords } from '../src/domain/ren-aerodynamics.js';
import { createRenWingModel } from '../src/domain/ren-wing.js';
import { REN_TAIL, tailSection } from '../src/domain/ren-tail.js';
import { AIR_DENSITY, CRUISE_AIRCRAFT } from '../src/domain/powered-cruise.js';
import { createFlight, REN_DESIGN } from '../src/domain/flight.js';
import { interpolate } from '../src/domain/simulation.js';
import { GRAVITY, RADIANS_PER_DEGREE } from '../src/domain/units.js';

const plane = CRUISE_AIRCRAFT.ren;
const aero = renAerodynamics(plane, AIR_DENSITY, 15);
const close = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) < tol, x + ' vs ' + y);

test('聯の翼根から翼端へ取付角とReが低下し、全区間の面積・荷重・抗力が設計点に一致する', () => {
  const panels = aero.panels.toSorted((a, b) => a.arm - b.arm);
  let area = 0, drag = aero.bodyDrag(plane.speed), lift = 0, last = Infinity;
  assert.ok(drag > 0);
  for (const panel of panels) {
    const force = panel.forces(plane.speed, 0);
    assert.ok(panel.incidence < last && panel.incidence > 1.8 * RADIANS_PER_DEGREE);
    last = panel.incidence;
    close(force.re, AIR_DENSITY * plane.speed * panel.chord / 1.7894e-5, 30);
    close(force.pitch, 0);
    area += 2 * panel.area;
    drag += 2 * force.profileDrag;
    lift += 2 * force.lift;
  }
  close(area, 28.25);
  close(lift, plane.mass * GRAVITY);
  const polar = aero.polar(plane.speed, 0);
  const inducedDrag = 2 * lift ** 2 / (AIR_DENSITY * plane.speed ** 2 * Math.PI * .85 * plane.span ** 2);
  close(polar.lift, lift);
  close(polar.inducedDrag, inducedDrag);
  close(polar.parasiteDrag, drag);
  close(polar.drag, 22);
  assert.ok(panels[0].forces(7.2, 0).re > 5e5 && panels.at(-1).forces(7.2, 0).re < 3.3e5);
});

test('迎角ステップに対する循環揚力がJonesの解析解に従い、隣の区間の履歴を変えない', () => {
  const panel = aero.panels[0], v = plane.speed;
  const trim = panel.forces(v, 0).lift;
  const delta = panel.forces(v, .03).lift - trim;
  const rate = createWake(), initial = createWake();
  const lift = wake => panel.forces(v, .03, wake, rate, 2).lift;
  let wake = initial;
  for (let k = 0; k <= 240; k++) {
    const t = 2 * v * k / (120 * panel.chord);
    const response = 1 - .165 * Math.exp(-.0455 * t) - .335 * Math.exp(-.3 * t);
    close((lift(wake) - trim) / delta, response, 3e-5);
    lift(advanceWake(wake, rate, 1 / 240));
    wake = advanceWake(wake, rate, 1 / 120);
  }
  assert.deepEqual(initial, createWake());
  assert.equal(wake.filter(Boolean).length, 2);
  const mid = interpolate({ wake: initial }, { wake }, .4);
  close(mid.wake[2], .4 * wake[2]);
  close(mid.wake[3], .4 * wake[3]);
});

test('停止・失速・逆流で抗力が推力にならず、逆流中の垂直尾翼も左右対称', () => {
  const fin = tailSection(REN_TAIL.vertical);
  for (const speed of [0, 1, 7.2, 18]) {
    close(fin(-speed, 0, 0).normal, 0);
    for (let deg = -180; deg <= 180; deg += 2) {
      const angle = deg * RADIANS_PER_DEGREE;
      const x = speed * Math.cos(angle), y = speed * Math.sin(angle);
      const a = fin(x, y, .1), b = fin(x, -y, -.1);
      close(a.axial, b.axial);
      close(a.normal, -b.normal);
      assert.ok(x * a.axial + y * a.normal <= 1e-9);
      assert.ok(aero.polar(speed, angle).inducedDrag >= 0);
      for (const panel of aero.panels) {
        const f = panel.forces(speed, angle);
        assert.ok(Number.isFinite(f.circulation) && f.profileDrag >= 0);
        assert.ok(Number.isFinite(f.lift + f.pitch));
      }
    }
  }
});

test('張線外の曲げと胴体に伝わる正荷重を独立に判定する', () => {
  const solve = createRenWingModel(plane.mass, GRAVITY);
  const normal = { bending: 0, mode: 0, z: -plane.mass * GRAVITY / 2 };
  const over = solve({ ...normal, z: 3 * normal.z }, normal, {});
  assert.ok(Math.abs(over.leftMoment) < over.limitMoment && over.leftSupport > over.supportCapacity);
  assert.equal(over.failedSide, 'left');
  assert.equal(over.failureMode, 'support');
  const outer = solve(normal, { ...normal, bending: 2 * over.limitMoment }, {});
  assert.equal(outer.failedSide, 'right');
  assert.equal(outer.failureMode, 'bending');
});

test('聯の3秒間の急降下では両翼が対称に応答し、失速後も架空の横力が生じない', () => {
  const hull = [[-1,-.45],[1,-.45],[7,.4],[0,.9,-16.1],[0,.9,16.1]];
  const f = createFlight(REN_DESIGN, hull, { weather: 'calm', riderMotion: false });
  f.advanceTo(70, 0, 0, 300);
  f.advanceTo(73, -1, 0, 300);
  f.advanceTo(85, 1, 0, 300);
  assert.equal(f.failure, null);
  assert.ok(f.result);
  for (const s of f.samples) {
    close(s.bank, 0);
    close(s.heading, 0);
    close(s.wing.leftMoment, s.wing.rightMoment);
    assert.equal(s.wake, undefined);
  }
});

test('翼型表の外への遷移と復帰は局所翼弦・流速で決まり、隣の区間と履歴を共有しない', () => {
  for (const panel of [aero.panels[1], aero.panels.at(-1)]) {
    for (const v of [4, 8]) {
      let wake = createWake();
      const rate = createWake();
      // Halfway through the 14-degree steady extension.
      const step = (panel.max + 7) * RADIANS_PER_DEGREE - panel.incidence;
      const force = (angle, state) => panel.forces(v, angle, state, rate, 0, 0);
      const tau = separationHalfChords * panel.chord / (2 * v);
      const dt = tau / 100;
      close(force(step).detached, .5);
      for (const angle of [step, 0]) {
        for (let k = 0; k < 100; k++) {
          force(angle, wake);
          force(angle, advanceWake(wake, rate, dt / 2));
          wake = advanceWake(wake, rate, dt);
        }
        const peak = .5 * (1 - Math.exp(-1));
        close(force(angle, wake).detached, angle ? peak : peak / Math.E, 5e-6);
        close(panel.forces(v, angle, wake, createWake(), 2, 0).detached, 0);
      }
      // A long hold must reproduce the static polar and Jones equilibrium.
      for (let k = 0; k < 8000; k++) {
        force(step, wake);
        wake = advanceWake(wake, rate, dt);
      }
      const steady = force(step), held = force(step, wake);
      for (const key of ['lift', 'profileDrag', 'pitch', 'circulation']) close(held[key], steady[key], 1e-7);
      close(force(Math.PI, createWake()).circulation, 0);
      close(force(-Math.PI, createWake()).circulation, 0);
    }
  }
});

test('背風離台で左右の踏み位置による外翼の急な回転を、横ずれを拘束せずに抑える', () => {
  const hull = [[-1,-.45],[1,-.45],[7,.4],[0,.9,-16.1],[0,.9,16.1]];
  function run(separationLag) {
    let peak = 0, maximum = 0;
    const f = createFlight(REN_DESIGN, hull, { weather: 'tail', separationLag,
      observeWingFlow(t, stations, torque) {
        if (t > 2) return;
        peak = Math.max(peak, Math.abs(torque));
        for (const s of stations) maximum = Math.max(maximum, s.force.detached);
      },
    });
    f.advanceTo(2);
    const height = f.current().height;
    f.advanceTo(35);
    assert.equal(f.time, 35);
    return { peak, maximum, height, drift: Math.abs(f.current().right) };
  }
  const immediate = run(0), delayed = run();
  // A drooping wing no longer hits full separation at the edge, even
  // without lag. Compare the transient and the drift under the same input.
  assert.ok(immediate.maximum > .7 && immediate.maximum < .8);
  assert.ok(delayed.maximum > .3 && delayed.maximum < immediate.maximum / 2);
  assert.ok(delayed.peak < immediate.peak / 2);
  assert.ok(delayed.height > 7 && delayed.height < 8);
  assert.ok(delayed.drift > .5 && delayed.drift < immediate.drift * .6);
});
