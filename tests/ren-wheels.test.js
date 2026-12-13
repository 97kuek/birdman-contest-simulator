import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { guidedRun, measureDeparture, skipResponse } from '../analysis/ren-runway-departure.js';
import { createClearanceProbe } from '../analysis/ren-wheel-clearance.js';
import { GRAVITY } from '../src/domain/units.js';
import { measureImpact } from '../analysis/ren-wheel-impact.js';
import { landingYaw } from '../analysis/ren-landing-yaw.js';
import { flyApproach, landing, steeringPulses } from '../analysis/ren-runway-touchdown.js';
import { rollingSound } from '../src/presentation/runway-sound.js';
import { FlightSession } from '../src/application/flight-session.js';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { CG_HEIGHT, poseAt } from '../src/domain/flight.js';
import { runwayContacts, wingFriction } from '../src/domain/runway-contact.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { camberSlip, landingGear, lateralImpulse, wheelImpulse, tyreContact, tyreFriction, tyreRadius, wheelPose, wheelSpinMass } from '../src/domain/ren-wheels.js';
import { isOnPavement, runwayLength, shouldCallForLanding } from '../src/domain/runway-support.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { matchingParts } from '../src/rendering/aircraft/model.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const profile = aircraftProfile('ren');
const hull = modelHull(createRenAircraft());
const near = (x, y, tolerance = 1e-9) => assert.ok(Math.abs(x-y) < tolerance, x + ' vs ' + y);

test('Blenderの前後輪を独立に回転し、傾斜時もタイヤ外周が路面を貫通しない', () => {
  const model = createRenAircraft();
  const wheels = matchingParts(model, 'landing-wheel');
  assert.equal(wheels.length, 2);
  assert.equal(wheels[0].geometry, wheels[1].geometry);
  const pose = model.userData.poseMechanisms;
  const original = wheels[0].geometry;
  for (const a of [0, .73, 70.5, 0]) {
    for (const [pitch, bank] of [[0,0],[-.07,.31],[.09,-.26]]) {
      const sp = Math.sin(pitch), cp = Math.cos(pitch), sb = Math.sin(bank), cb = Math.cos(bank);
      const contact = tyreContact(depth, cp, sp, cb, sb);
      for (const [frontCompression, rearCompression] of [[0,0],[.012,.003]]) {
        pose({ pitch, bank, frontWheelAngle: a, rearWheelAngle: 2*a, frontCompression, rearCompression });
        assert.equal(wheels[0].geometry === wheels[1].geometry, !frontCompression);
        for (const [j, wheel] of wheels.entries()) {
          near(wheel.position.z, profile.wheelStations[j]);
          near(wheel.position.y, tyreRadius - profile.deckClearance);
          near(wheel.rotation.x, -(1 + j) * a);
          wheel.updateMatrix();
          const p = new Vector3(), vertices = wheel.geometry.attributes.position;
          let gap = Infinity;
          for (let i = 0; i < vertices.count; i++) {
            p.fromBufferAttribute(vertices, i).applyMatrix4(wheel.matrix);
            const up = ((p.y - CG_HEIGHT)*cb - p.x*sb)*cp - p.z*sp;
            gap = Math.min(gap, up - contact.bottom + wheel.position.z*sp);
          }
          if (frontCompression) near(gap, j ? rearCompression : frontCompression, 1e-8);
          else assert.ok(gap >= -1e-8 && gap < .0007, String(gap));
        }
      }
    }
  }
  assert.deepEqual(modelHull(model).bodyFixed, hull.bodyFixed);
  pose({ frontWheelAngle: .27, rearWheelAngle: .113 });
  for (const wheel of wheels) assert.equal(wheel.geometry, original);
  assert.deepEqual(modelHull(model).bodyFixed, hull.bodyFixed);
});

const level = { cp: 1, sp: 0, cb: 1, sb: 0 };
const depth = CG_HEIGHT + profile.deckClearance;
const hubArm = depth - tyreRadius;
const levelState = { height: depth, pitch: 0, bank: 0 };
const rest = { u: 0, v: 0, w: 0, p: 0, q: 0, r: 0, leftTipRate: 0, rightTipRate: 0 };
const dt = 1/120;
function gear(start = {}, rolling = 0) {
  return runwayContacts(profile, {}, renInertia(profile), start, { rolling });
}

test('前後輪のスピンアップで運動量を保存し、横力を含めて摩擦円を超えない', () => {
  const m = profile.mass;
  for (const slip of [0, .3, -2, 20]) {
    for (const speed of [0, 7, -3]) {
      const start = { frontRimSpeed: .8, rearRimSpeed: 2 };
      const v = { ...rest, u: speed, v: slip, w: -.1 };
      const result = gear(start)(levelState, level, v, dt);
      const { frontRimSpeed: f, rearRimSpeed: r, front, rear, frontSideN, rearSideN } = result;
      assert.ok(front > 0 && rear > 0);
      near(m * (v.u - speed) + wheelSpinMass * (f + r - 2.8), 0);
      near(m * (v.v - slip), (frontSideN + rearSideN) * dt);
      assert.ok(Math.hypot((f - .8) * wheelSpinMass / dt, frontSideN) <= front * tyreFriction + 1e-9);
      assert.ok(Math.hypot((r - 2) * wheelSpinMass / dt, rearSideN) <= rear * tyreFriction + 1e-9);
      assert.ok(m * v.u**2 + wheelSpinMass * (f**2 + r**2) <= m * speed**2 + wheelSpinMass * (.8**2 + 2**2) + 1e-9);
      if (!slip) near(r, v.u, 1e-7);
      else assert.ok(slip * (v.v - slip) < 0);
    }
  }
});

test('斜めの接地では回転が追いつくまで踏面の滑りに沿って制動と横力を分ける', () => {
  for (const sign of [-1, 1]) {
    const state = { ...rest, u: 7, v: sign * .5, w: -.001 };
    const sliding = gear()(levelState, level, { ...state }, dt);
    const rolling = gear(wheelPose(0, 7))(levelState, level, { ...state }, dt);
    for (const axle of ['front', 'rear']) {
      const side = sliding[axle + 'SideN'], drag = sliding[axle + 'DragN'];
      assert.ok(sliding[axle + 'RimSpeed'] < 1 && drag > 0);
      near(side / drag, -state.v / state.u, .0001);
      near(Math.hypot(side, drag), tyreFriction * sliding[axle], 1e-7);
      assert.ok(Math.abs(side / sliding[axle]) < Math.abs(rolling[axle + 'SideN'] / rolling[axle]));
    }
  }
});

test('両輪接地時、前輪への荷重移動と車軸の抗力モーメントが釣り合う', () => {
  const v = { ...rest, u: 7, w: -.36 };
  const baseline = gear(wheelPose(0, 7))(levelState, level, { ...v }, dt);
  const load = gear()(levelState, level, v, dt);
  const span = profile.wheelStations[1] - profile.wheelStations[0];
  const drag = load.frontDragN + load.rearDragN;
  assert.ok(drag > 0);
  near(load.dragPitchNm, -drag * hubArm);
  near((load.front - baseline.front) * span, drag * hubArm, .0001);
  near((baseline.rear - load.rear) * span, drag * hubArm, .0001);
  near(v.q, 0, 1e-8);
  near(v.w, 0, 1e-8);
});

test('片輪で受けると機首が下がり、車軸での速度が車輪の周速に一致する', () => {
  const pitch = .03, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const main = profile.wheelStations[1];
  const height = main * sp - tyreContact(depth, cp, sp, 1, 0).bottom;
  const pose = { pitch, bank: 0, height }, axes = { ...level, cp, sp };
  const v = { ...rest, u: 7, w: -.36 }, reference = { ...v };
  gear(wheelPose(0, 7))(pose, axes, reference, dt);
  const load = gear()(pose, axes, v, dt);
  assert.ok(load.front === 0 && load.rear > 0);
  assert.ok(v.q < reference.q && v.q < 0);
  near(load.rearRimSpeed, v.u + (hubArm * cp + main * sp) * v.q, 1e-8);
});

test('フレームを重心より上で引くと前輪が軽くなり、低い位置で引くと重くなる', () => {
  const run = height => {
    const centre = { x: 0, y: depth + height, z: .67 };
    const runners = [{ runner: { centre }, gripTime: 1 }];
    return gear(wheelPose(0, 5))(levelState, level, { ...rest, u: 5, w: -.2 }, dt, runners);
  };
  const above = run(.7), centre = run(0), below = run(-.7);
  near(above.catcherBrakeN, 55);
  near(above.catcherPitchNm, .7 * 55);
  near(centre.catcherPitchNm, 0);
  assert.ok(above.front < centre.front && centre.front < below.front);
  assert.ok(above.rear > centre.rear && centre.rear > below.rear);
});

test('車輪は離陸後に惰性で回り、再浮上中は地速に引きずられない', () => {
  const start = wheelPose(50, 7);
  const apply = gear(start);
  let end;
  for (let i = 0; i < 120; i++) {
    const v = { ...rest, u: 3 };
    end = apply({ ...levelState, height: depth + 1 }, level, v, dt);
    near(v.u, 3);
  }
  const free = wheelPose(50, 7, 1);
  assert.ok(free.frontRimSpeed < 7 && free.frontRimSpeed > 3);
  near(end.frontWheelAngle, free.frontWheelAngle);
  near(end.rearRimSpeed, free.rearRimSpeed);
});

test('琵琶湖の助走から離台へ角度がつながり、巻き戻しても同じ位相になる', () => {
  const session = new FlightSession(hull, 'calm', () => 0, undefined, 'ren');
  session.select('calm', 0);
  const { run } = session.startAttempt().advance(100, 0, 0, 0);
  near(session.onDeck.frontWheelAngle, 0);
  near(run.samples[0].frontWheelAngle * tyreRadius, run.launch.releaseTravel);
  const early = poseAt(run, .34);
  assert.ok(poseAt(run, 1).rearWheelAngle > early.rearWheelAngle);
  near(poseAt(run, .34).frontWheelAngle, early.frontWheelAngle);
  near(early.rearWheelAngle, early.frontWheelAngle);
});

test('富士川でペラの予回転中は静止し、着陸時は荷重を受けた後輪から回る', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  near(trial.onGroundAt(3).rearWheelAngle, 0);
  const roll = trial.advance(5).sample;
  near(roll.frontWheelAngle * tyreRadius, roll.rampTravel, .002);
  let watts = 300, firstFront, rollingFront, firstRear, stopped;
  for (let i = 301; i < 115*60; i++) {
    const { phase, sample: s } = trial.advance(i/60, 0, 0, watts);
    if (s.liftOffAt != null && watts === 300) watts = 203;
    if (phase === 'flight' && watts && shouldCallForLanding(s, runwayLength)) watts = 0;
    if (phase === 'rollout' && s.rearLoadN > 0) firstRear ??= s;
    if (firstFront) rollingFront ??= s;
    if (phase === 'rollout' && s.frontLoadN > 0) firstFront ??= s;
    if (phase === 'landed') { stopped = s; break; }
  }
  assert.ok(firstRear.rearRimSpeed > 6 && firstRear.frontRimSpeed < .01);
  assert.ok(firstFront.t - firstRear.t > 1 && firstFront.frontRimSpeed > 0);
  assert.ok(firstFront.frontRimSpeed < firstFront.groundSpeed);
  assert.ok(rollingFront.frontRimSpeed > 5);
  near(rollingFront.frontRimSpeed, rollingFront.groundSpeed, .03);
  assert.ok(stopped.rearWheelAngle > stopped.frontWheelAngle);
  near(stopped.frontRimSpeed, 0);
  near(stopped.rearRimSpeed, 0);
});

test('翼から着くとき、短い後輪接地と後輪が届かない場合を区別する', () => {
  function graze(steps, bank, speed) {
    let rear, unloaded;
    const run = landing(bank, { steps, speed, observePose(s, phase) {
      if (phase !== 'rollout') return;
      if (s.rearLoadN > 0) rear ??= s.t;
      else if (rear) unloaded ??= s.t;
    } });
    assert.equal(run.scrapeS, 0);
    assert.ok(run.wheelS > 0);
    if (rear != null) assert.ok(run.wheelS < rear && unloaded > rear);
    return { rear, duration: unloaded - rear };
  }
  // Including the pitch moment from friction brings the rear wheel
  // down at 18° even at 8 m/s. Check this against a finer step too.
  for (const speed of [7.5, 8]) {
    const a = graze(120, 18, speed), b = graze(240, 18, speed);
    near(a.rear, b.rear, 1/120);
    near(a.duration, b.duration, 1/120);
  }
  for (const hz of [120, 240]) {
    const brief = graze(hz, 18.4, 8);
    assert.ok(brief.duration > 0 && brief.duration < .05);
    assert.equal(graze(hz, 18.5, 8).rear, undefined);
  }
});

test('タイヤは接地中だけ押し返し、静荷重と深い圧縮での減衰が刻みに依存しない', () => {
  const { stiffness, damping, travel } = landingGear;
  const knee = travel / 2;
  const stroke = x => x <= knee ? Math.max(0, x) : knee ** 2 / (travel - x);
  for (const h of [1/120, 1/960]) {
    for (const [x, speed] of [[-.01,-.2],[-.0001,-.25],[.004,0],[.007,0],[.011,0],
      [.008,-1.8],[.012,.03],[.005,2],[.009,1]]) {
      const row = { gap: -x, impulse: 0, inverseMass: .025 };
      const j = wheelImpulse(row, speed, h, landingGear);
      const end = speed + row.inverseMass * j;
      const next = x - h * end;
      assert.ok(next < travel);
      const expected = stiffness * stroke(next) + damping * (stroke(next) - stroke(x)) / h;
      near(j / h, Math.max(0, expected), 1e-7);
      near(wheelImpulse({ ...row, impulse: j }, end, h, landingGear), j);
    }
  }
});

test('水平接地で刻みを半減しても前後輪の最大荷重と力積は2%以内で一致する', () => {
  const game = measureImpact(0, 7, 120), fine = measureImpact(0, 7, 240);
  for (const side of ['front', 'rear']) {
    const a = game[side], b = fine[side];
    assert.ok(a.compressionMM > 0 && a.compressionMM < 1000 * landingGear.travel);
    near(a.peakN / b.peakN, 1, .02);
    near(a.impulseNs / b.impulseNs, 1, .02);
  }
});

test('静止荷重で前後輪が別々に沈み、漕ぎ始めても機体が前進しない', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  const s = trial.onGround;
  const [a, b] = profile.wheelStations;
  near(a * s.frontLoadN + b * s.rearLoadN, 0);
  near(s.frontLoadN + s.rearLoadN, s.wheelLoad * profile.mass * GRAVITY);
  near(s.frontCompression * landingGear.stiffness, s.frontLoadN);
  near(s.rearCompression * landingGear.stiffness, s.rearLoadN);
  assert.ok(s.rearCompression > s.frontCompression && s.pitch > 0);
  const spinning = trial.onGroundAt(4.1);
  assert.ok(Math.abs(spinning.frontLoadN - s.frontLoadN) > 1);
  near(spinning.forward, s.forward);
  near(spinning.frontWheelAngle, 0);
  near(spinning.rearWheelAngle, 0);
});

test('前後輪の抜重順は風で変わり、両輪の離地は480 Hzの計算と2刻み以内で一致する', () => {
  for (const [weather, offset, rearFirst] of [['calm', 0, true], ['day-hard', 1.5, false]]) {
    const stats = measureDeparture(hull, weather, offset);
    assert.equal(stats.rear < stats.front, rearFirst);
    assert.ok(stats.clear >= Math.max(stats.front, stats.rear));
    assert.ok(stats.reload > stats.clear && stats.lastLoad < stats.lift);
    near(stats.clear, guidedRun(480, weather, offset).t, 2 / 120);
  }
});

test('離地と再接地で車輪の位相・速度と機首の姿勢を引き継ぎ、描画したタイヤが路面を貫通しない', () => {
  const probe = createClearanceProbe();
  let prev, coast = false, reload = false;
  const stats = measureDeparture(hull, 'calm', 0, {}, s => {
    if (s.t > 14) return;
    if (s.t < 12 && Math.round(s.t * 120) % 10) return;
    assert.ok(probe(s) >= -.0001);
    if (prev && prev.t >= 12) {
      const dt = s.t - prev.t;
      assert.ok(Math.abs(s.pitch - prev.pitch) < .001);
      assert.ok(s.watts > 295);
      for (const key of ['front', 'rear']) {
        const travel = (s[key + 'WheelAngle'] - prev[key + 'WheelAngle']) * tyreRadius;
        const speed = s[key + 'RimSpeed'];
        assert.ok(speed > 5 && travel > 0);
        // Recontact accelerates a coasting rim during the interval.
        const startSpeed = prev[key + 'RimSpeed'];
        assert.ok(travel >= Math.min(startSpeed, speed) * dt - .0001);
        assert.ok(travel <= Math.max(startSpeed, speed) * dt + .0001);
      }
      if (s.bottomHeight > 0 && !s.wheelLoad) {
        coast = true;
        const free = wheelPose(0, 0, dt, prev);
        near(s.rearRimSpeed, free.rearRimSpeed, 1e-6);
        near(rollingSound(s).wheelSpeed, 0);
      } else if (coast && s.wheelLoad > 0) {
        assert.ok(rollingSound(s).wheelSpeed > 5);
        reload = true;
      }
    }
    prev = s;
  });
  assert.ok(coast && reload && stats.peakN > 0);
});

test('横力は接地後の滑りに逆らい、摩擦限界を超えず、逆方向に滑らせない', () => {
  for (const normal of [0, .02, 1, 40, 200]) for (const free of [-12, -.02, 0, .02, 12]) {
    for (const speed of [0, .2, 7, -7]) {
      const inverse = .015;
      const impulse = lateralImpulse(free, inverse, speed, normal, 4);
      const end = free + inverse * impulse;
      assert.ok(free * end >= 0 && impulse * end <= 0);
      near(impulse, -tyreFriction * normal * Math.tanh(4 / tyreFriction *
        Math.atan2(end, Math.max(.5, Math.abs(speed)))), 1e-7);
    }
  }
});

test('重心に横滑りがなくても機首の振れとバンク速度が接地点の横力を生む', () => {
  for (const sign of [-1, 1]) {
    const yaw = { ...rest, w: -.1, r: sign * .2 };
    const r = gear()(levelState, level, yaw, dt);
    assert.ok(r.frontSideN * sign < 0 && r.rearSideN * sign > 0 && r.tyreYawNm * sign < 0);
    near((yaw.r - sign * .2) * profile.yawInertia, r.tyreYawNm * dt);
    const roll = { ...rest, w: -.1, p: sign * .2 };
    const p = gear()(levelState, level, roll, dt);
    assert.ok(p.tyreSideN * sign > 0 && Math.abs(roll.p) < .2);
    assert.equal(p.wheelsStopped, false);
  }
});

test('離陸直後の再接地の横力は風で変わり、無風の軌跡はほぼ保たれる', () => {
  for (const [weather, offset] of [['calm', 0], ['night-hard', 3]]) {
    const off = skipResponse(hull, weather, offset, 0);
    const on = skipResponse(hull, weather, offset);
    assert.equal(off.peakN, 0);
    near(on.t, 28);
    near(off.t, on.t);
    if (weather === 'calm') near(off.right, on.right, .005);
    else {
      assert.ok(on.peakN > 10 && on.sideNs > 0 && on.yawNms < 0);
      assert.ok(Math.abs(on.right - off.right) > .1);
    }
  }
});

test('停止中、同じ荷重と姿勢の再描画ではタイヤを再転送しない', () => {
  const root = createRenAircraft();
  const pose = root.userData.poseMechanisms;
  const [wheel] = matchingParts(root, 'landing-wheel');
  const sample = { frontCompression: .004, frontWheelAngle: .3 };
  pose(sample);
  const { position, normal } = wheel.geometry.attributes;
  const version = position.version;
  pose({ ...sample });
  assert.equal(position.version, version);
  assert.equal(normal.version, version);
  for (const key of ['pitch', 'bank', 'frontWheelAngle', 'frontCompression']) {
    const before = position.version;
    sample[key] = (sample[key] ?? 0) + .001;
    pose(sample);
    assert.ok(position.version > before);
  }
  pose({});
  assert.notEqual(wheel.geometry.attributes.position, position);
  pose(sample);
  assert.equal(wheel.geometry.attributes.position, position);
});

test('転がり音は空転輪や停止後に傾きを戻す重心の動きに反応しない', () => {
  const sample = { frontRimSpeed: 8, rearRimSpeed: 4, groundSpeed: 7 };
  near(rollingSound(sample).wheelSpeed, 0);
  near(rollingSound({ ...sample, rearLoadN: 100 }).wheelSpeed, 4);
  near(rollingSound({ ...sample, frontLoadN: 30, rearLoadN: 90 }).wheelSpeed, 5);
  near(rollingSound({ ...sample, frontLoadN: 100, frontRimSpeed: 0 }).wheelSpeed, 0);
});

test('翼端の摩擦は接地点の滑りを減らし、水平二方向で一つの摩擦円を守る', () => {
  for (const bank of [-15, 15]) {
    let side = 0, yaw = 0, work = 0;
    landing(bank, { observeLoads(f) {
      const total = Math.hypot(f.tipDragN, f.tipSideN);
      assert.ok(total <= .42 * f.tipNormalN + 1e-8);
      assert.ok(f.tipSlipWorkJ <= 1e-8);
      if (!f.tipNormalN) {
        near(total, 0);
        near(f.tipYawNm, 0);
      }
      side += f.tipSideN * f.dt;
      yaw += f.tipYawNm * f.dt;
      work += f.tipSlipWorkJ;
    } });
    assert.ok(work < -1);
    assert.ok(side * bank < 0 && yaw * bank > 0);
  }
});

test('機首が左に振れているときは翼を擦らなくても接地後に右へ向き直せる', () => {
  const run = landing(2, { headingRateDeg: -5 });
  assert.equal(run.scrapeS, null);
  assert.ok(run.checkpoints[1].headingDeg < 0);
  assert.ok(run.checkpoints[2].headingDeg > 0);
});

test('機首と進路を同じだけ回しても横滑りは変わらず、横ずれは滑走路基準になる', () => {
  function entry(headingDeg, trackDeg) {
    let slip;
    const run = landing(2, { headingDeg, trackDeg, headingRateDeg: -5,
      observeLoads(f) { slip ??= f.slipMps; } });
    return { slip, ...run.checkpoints[1] };
  }
  const straight = entry(0, 0), aligned = entry(-2, -2), drifting = entry(0, -2);
  near(aligned.slip, 0);
  near(drifting.slip, -7 * Math.sin(2 * Math.PI / 180));
  near(aligned.headingDeg + 2, straight.headingDeg, 1e-7);
  assert.ok(aligned.offsetM < 0 && straight.offsetM > 0);
  assert.ok(drifting.headingDeg < straight.headingDeg);
});

test('ラダーを切り返した試技は接地で横速度を失わず、左へ流れながら機首が右へ戻る', () => {
  const run = flyApproach(steeringPulses);
  const at = run.samples.findIndex(s => s.t === 0);
  const before = run.samples[at - 1], touch = run.samples[at];
  near(touch.slipMps, .1884, .002);
  assert.ok(touch.trackDeg < 0 && run.headingDeg < touch.trackDeg);
  assert.ok(Math.abs(before.slipMps - touch.slipMps) < .01);
  assert.ok(touch.turnDegS < -2 && Math.abs(touch.turnDegS - before.turnDegS) < .1);
  const two = run.samples.find(s => s.t >= 2 - 1e-8), five = run.samples.at(-1);
  near(five.t, 5);
  assert.ok(two.offsetM < 0 && five.offsetM < two.offsetM);
  assert.ok(two.headingDeg < 0 && five.headingDeg > 0 && run.returnS > 2 && run.returnS < 5);
});

test('タイヤの部分更新は描画を飛ばした後も全頂点を変形した場合と一致する', () => {
  const model = createRenAircraft();
  const wheel = matchingParts(model, 'landing-wheel')[0];
  const rest = wheel.geometry;
  const gpu = rest.clone().attributes;
  const p = new Vector3(), n = new Vector3();
  for (const [angle, compression, bank, render] of [
    [0, .003, 0, true], [1, .004, .32, false], [2, .01, -.45, false],
    [3, 0, 0, false], [4, .002, .02, true], [6, .013, 1.3, true], [8, .001, 0, true],
  ]) {
    const pitch = .03;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
    model.userData.poseMechanisms({ frontWheelAngle: angle, frontCompression: compression, pitch, bank });
    if (!render) continue;
    for (const key of ['position', 'normal']) {
      const attr = wheel.geometry.attributes[key];
      assert.equal(attr.updateRanges.length, 1);
      const { start, count } = attr.updateRanges[0];
      if (!angle) assert.ok(count < attr.array.length / 2);
      gpu[key].array.set(attr.array.subarray(start, start + count), start);
      attr.clearUpdateRanges();
    }
    const up = new Vector3(-sb * cp, cb * cp, -sp).applyAxisAngle(new Vector3(1, 0, 0), angle);
    const floor = tyreContact(tyreRadius, cp, sp, cb, sb).bottom + compression;
    for (let i = 0; i < gpu.position.count; i++) {
      p.fromBufferAttribute(rest.attributes.position, i);
      n.fromBufferAttribute(rest.attributes.normal, i);
      const d = floor - p.dot(up);
      if (d > 0) {
        p.addScaledVector(up, d);
        n.copy(up).negate();
      }
      assert.ok(p.distanceTo(new Vector3().fromBufferAttribute(gpu.position, i)) < 1e-8);
      assert.ok(n.distanceTo(new Vector3().fromBufferAttribute(gpu.normal, i)) < 1e-7);
    }
  }
});

test('舗装端をまたぐと前後輪ごとの荷重と路面で転がり抵抗が変わる', () => {
  function roll(right, forward, heading, compression = 0) {
    const state = { ...levelState, right, forward, heading, height: depth - compression };
    const start = { frontRimSpeed: 7, rearRimSpeed: 7 };
    const solve = runwayContacts(profile, {}, renInertia(profile), start, { location: s => s });
    return solve(state, level, { ...rest, u: 7, w: -.08 }, dt);
  }
  // A straight run parallel to the edge bisects both contact patches.
  for (const side of [-1, 1]) {
    const half = roll(side * 15, 400, 0, .003);
    near(half.frontPavedFraction, .5);
    near(half.rearPavedFraction, .5);
    const inside = roll(side * 14.996, 400, 0, .003);
    const outside = roll(side * 15.004, 400, 0, .003);
    assert.ok(inside.frontPavedFraction > .5 && inside.frontPavedFraction < 1);
    near(inside.frontPavedFraction + outside.frontPavedFraction, 1);
  }
  const asphalt = roll(0, 400, 0), turf = roll(16, 400, 0);
  assert.ok(asphalt.frontPavedFraction && asphalt.rearPavedFraction);
  assert.ok(!turf.frontPavedFraction && !turf.rearPavedFraction);
  assert.ok(turf.frontDragN > asphalt.frontDragN && turf.rearDragN > asphalt.rearDragN);
  for (const [x, z, h] of [[0, 849.9, 0], [14.95, 400, .3], [-14.95, 400, -.3]]) {
    const mixed = roll(x, z, h);
    assert.ok(!mixed.frontPavedFraction && mixed.rearPavedFraction);
    near(mixed.rollingLimitN, mixed.front * .05 + mixed.rear * .025);
    const inward = roll(x, z, h + Math.PI);
    assert.ok(inward.frontPavedFraction && !inward.rearPavedFraction);
    near(inward.rollingLimitN, inward.front * .025 + inward.rear * .05);
  }
});

test('路肩では舗装に残った車輪だけがアスファルトの走行音を出す', () => {
  const mixed = { wheelLoad: .75, frontPavedFraction: 0, frontLoadN: 50, rearLoadN: 100, frontRimSpeed: 8, rearRimSpeed: 5 };
  near(rollingSound(mixed).wheelSpeed, 5);
  near(rollingSound(mixed).wheelLoad, .5);
  near(rollingSound({ ...mixed, frontPavedFraction: .5 }).wheelLoad, .625);
  near(rollingSound({ ...mixed, rearPavedFraction: 0 }).wheelSpeed, 0);
});

test('草地に進入してから減速が増し、停止の時刻は刻み幅を半分にしても揃う', () => {
  const options = { windField: () => ({ headwind: 0, crosswind: -.5, updraft: 0 }), corneringStiffness: 2 };
  const trial = landing(15, options);
  const paved = landing(15, { ...options, grassRolling: .025 });
  const fine = landing(15, { ...options, steps: 240 });
  assert.deepEqual(trial.checkpoints, paved.checkpoints);
  assert.ok(trial.peakOffsetM > 15 && trial.peakOffsetM < paved.peakOffsetM);
  for (const key of ['wheelsStoppedS', 'stoppedS']) near(trial[key], fine[key], .025);
});

test('傾いた車輪は低い翼側へ押し、回り始める前と浮いたときにはキャンバー力を出さない', () => {
  function load(bank, speed, rim, compression, omitCamber) {
    const axes = { ...level, cb: Math.cos(bank), sb: Math.sin(bank) };
    const height = -tyreContact(depth, 1, 0, axes.cb, axes.sb).bottom - compression;
    const solve = runwayContacts(profile, {}, renInertia(profile), wheelPose(0, rim), { gear: landingGear, omitCamber });
    return solve({ height, bank, pitch: 0 }, axes, { ...rest, u: speed }, dt);
  }
  for (const speed of [-7, 7]) {
    for (const [bank, u, rim, compression] of [[0, speed, speed, .003], [.25, speed, 0, .003],
      [.25, 0, 0, .003], [-.25, speed, speed, -.01]]) {
      assert.deepEqual(load(bank, u, rim, compression, false), load(bank, u, rim, compression, true));
    }
    const right = load(.25, speed, speed, .003, false);
    const left = load(-.25, speed, speed, .003, false);
    const uprightLaw = load(.25, speed, speed, .003, true);
    for (const axle of ['front', 'rear']) {
      const side = right[axle + 'SideN'], drag = right[axle + 'DragN'];
      near(side, -left[axle + 'SideN']);
      assert.ok(side > uprightLaw[axle + 'SideN'] && side > 0);
      assert.ok(Math.hypot(side, drag) <= right[axle] * tyreFriction + 1e-8);
      assert.ok(speed * drag > 0);
    }
    assert.ok(right.rollingLimitN > uprightLaw.rollingLimitN);
  }
});

test('キャンバーによる変形は楕円接地面の数値積分に一致し、空転中は抑えられる', () => {
  const wheel = { speed: 7, impulse: 1, baseRolling: .025 };
  const d = .004, sine = Math.sin(.25), a = Math.sqrt(d * (2 * tyreRadius - d));
  // Integrate thin strips, using the normalised distance across the tread.
  let camber = 0, slip = 0;
  for (let i = 0; i < 512; i++) {
    const y = (i + .5) / 512;
    const h = a * Math.sqrt(1 - y * y);
    camber += 2 * h ** 3 * sine / (3 * tyreRadius);
    slip += 2 * h ** 2;
  }
  near(camberSlip(wheel, 7, d, sine), camber / slip, 2e-8);
  const half = 7 + .5 * (tyreFriction - wheel.baseRolling) / wheelSpinMass;
  near(camberSlip(wheel, half, d, sine), .5 * camber / slip, 2e-8);
  for (const hub of [0, -7, 18]) near(camberSlip(wheel, hub, d, sine), 0);
  near(camberSlip({ ...wheel, impulse: 0 }, 7, d, sine), 0);
});

test('右翼下げ15°でキャンバーを加えた横ずれと擦過時刻は刻み幅を半分にしても揃う', () => {
  const control = landing(15, { omitCamber: true });
  const run = landing(15), fine = landing(15, { steps: 240 });
  assert.ok(run.scrapeS < control.scrapeS && run.scrapeS < run.rightGripS);
  assert.ok(run.checkpoints[1].offsetM > control.checkpoints[1].offsetM);
  near(run.scrapeS, fine.scrapeS, dt);
  near(run.checkpoints[1].offsetM, fine.checkpoints[1].offsetM, .01);
  near(run.headingAt2s, fine.headingAt2s, .05);
});

test('左右の翼端は擦過後に摩擦円の内側で静止できる', () => {
  for (const bank of [-15, 15]) {
    let total = 0, sticking = 0, sliding = 0;
    landing(bank, { observeTip({ right, paved, slip, normalNs, dragNs, sideNs }) {
      assert.equal(paved, false);
      assert.ok(right * Math.sign(bank) > 15);
      const friction = Math.hypot(dragNs, sideNs), limit = wingFriction * normalNs;
      assert.ok(friction <= limit + 1e-10);
      if (slip < 1e-6 && friction < .99 * limit) sticking += normalNs;
      if (slip > .3) sliding += normalNs;
      total += normalNs;
    } });
    assert.ok(sticking > .35 * total && sliding > .1 * total);
  }
});

test('翼端が舗装端を横切ると接触点ごとに摩擦の限界が変わる', () => {
  const grassWingFriction = wingFriction / 2;
  let grass = 0, pavement = 0;
  landing(18, {
    grassWingFriction, windField: () => ({ crosswind: .5, headwind: 0, updraft: 0 }),
    observeTip({ right, forward, paved, normalNs, dragNs, sideNs }) {
      assert.equal(paved, isOnPavement(right, forward));
      const friction = Math.hypot(dragNs, sideNs);
      assert.ok(friction <= (paved ? wingFriction : grassWingFriction) * normalNs + 1e-10);
      if (!paved) grass += friction;
      else if (friction > grassWingFriction * normalNs) pavement += friction;
    },
  });
  assert.ok(grass > 0 && pavement > 0);
});

test('負または非有限の翼端摩擦や滑り速度は受け付けない', () => {
  for (const value of [-1, Infinity, NaN]) {
    for (const key of ['grassWingFriction', 'tipSlipSpeed'])
      assert.throws(() => runwayContacts(profile, hull, renInertia(profile), {}, { [key]: value }), RangeError);
  }
});

test('ヨー慣性の指定は車輪からの力積と角速度変化の両方に反映される', () => {
  const airframe = { ...profile, yawInertia: .9 * profile.yawInertia };
  const solve = runwayContacts(airframe, {}, renInertia(airframe), {}, { rolling: 0 });
  const v = { ...rest, w: -.1, r: .2 };
  const r = solve(levelState, level, v, dt);
  near((v.r - .2) * airframe.yawInertia, (r.frontSideYawNm + r.rearSideYawNm) * dt);
  assert.ok(r.frontSideYawNm < 0 && r.rearSideYawNm < 0);
});

test('接地条件を保って垂直尾翼の履歴と後輪の横力を個別に外せる', () => {
  const normal = landingYaw(), instant = landingYaw({ instantRoll: true });
  const free = landingYaw({ corneringStiffness: 0 });
  assert.deepEqual(normal.contact, instant.contact);
  assert.deepEqual(normal.contact, free.contact);
  assert.ok(normal.firstFrontS > .5 && normal.firstRearS < .01);
  assert.equal(normal.impulseNms.frontSide, 0);
  assert.ok(normal.impulseNms.rearSide > 2 && normal.impulseNms.rearSide < 2.4);
  assert.equal(free.impulseNms.rearSide, 0);
  assert.ok(instant.impulseNms.fin > 2 * normal.impulseNms.fin);
  near(normal.minimumS - instant.minimumS, .075, .001);
  assert.ok(normal.returnS > instant.returnS && instant.returnS > free.returnS);
  const steady = landingYaw({ instantAir: true, instantRoll: true });
  assert.ok(steady.contact.slipMps > .2);
  near(steady.minimumS, .4167, .001);
  near(steady.returnS, 1.625, .001);
});

test('翼係は一瞬の速度超過だけでは離さず、腕が届かなくなると離して追いつき直す', () => {
  const early = flyApproach(steeringPulses, { holdAfterDetection: .05 });
  const late = flyApproach(steeringPulses, { holdAfterDetection: .20 });
  const [grip, release, again] = early.grips.left;
  assert.equal(early.grips.left.length, 3);
  near(grip, .2, .002);
  assert.ok(release - grip > 1 && again > release);
  assert.equal(late.grips.left.length, 1);
  near(late.grips.left[0], grip, .002);
  assert.ok(early.rightS > again && late.rightS > 5);
});
