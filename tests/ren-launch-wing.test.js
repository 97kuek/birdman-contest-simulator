import assert from 'node:assert/strict';
import test from 'node:test';
import { FlightSession } from '../src/application/flight-session.js';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { levelRunwayTrack, poweredGroundRoll, SPINUP_SECONDS } from '../src/domain/powered-launch.js';
import { createRunwayDeparture } from '../src/domain/runway-departure.js';
import { renInertia } from '../src/domain/ren-inertia.js';
import { dryWing, lineBend, renBendStiffness, REN_STRUCTURE, runwayLine } from '../src/domain/ren-wing.js';
import { lineLength, weightPerMetre } from '../src/domain/recovery-line.js';
import { GRAVITY } from '../src/domain/units.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const profile = aircraftProfile('ren'), track = levelRunwayTrack(profile, 0, 0, 0);
const hull = modelHull(createRenAircraft());
const near = (x, y, tolerance = 1e-9) => assert.ok(Math.abs(x - y) < tolerance, x + ' vs ' + y);

test('傾斜台の接線力と法線反力は翼の加速を含めて釣り合う', () => {
  // In vacuum, integrate the dry mass balance independently of the
  // eliminated mass matrix. An unloaded wheel produces no rolling drag.
  const inertia = renInertia(profile, 0);
  const drop = .06, horizontal = Math.sqrt(1 - drop ** 2), friction = .025, push = 60;
  for (const w of [-GRAVITY, 2]) {
    const rate = { u: .4, w, q: 0, leftTipRate: 3, rightTipRate: -1 };
    const r = inertia.groundResponse(rate, push, friction, horizontal, drop, false);
    const vertical = profile.mass * w - dryWing.heave * (r.leftTipRate + r.rightTipRate);
    const forward = profile.mass * rate.u;
    near(r.support, -drop * forward - horizontal * vertical);
    near(profile.mass * r.acceleration, horizontal * forward - drop * vertical + push - friction * Math.max(0, r.support));
    near((r.leftTipRate - rate.leftTipRate) * dryWing.modalMass, dryWing.heave * drop * r.acceleration);
  }
});

test('聯の停止中は自重と翼紐でたわみ、合力は車輪が受ける。離手後は翼が戻る', () => {
  const departure = createRunwayDeparture(profile);
  const ground = poweredGroundRoll(profile, track, 'calm', 0, undefined, { departure });
  const s = ground.initialState(), load = ground.forces(s, 0, true);
  assert.ok(s.leftTip < -REN_STRUCTURE.trimTip);
  near(s.leftTip, s.rightTip);
  near(load.leftTipRate, 0);
  near(load.rightTipRate, 0);
  near(load.support, profile.mass * GRAVITY + 2 * (runwayLine.takeupN + weightPerMetre * lineLength));
  near(s.wheelSupport, load.support);
  const slack = poweredGroundRoll(profile, track, 'calm', 0).initialState();
  near((slack.leftTip - s.leftTip) * renBendStiffness(profile.mass, GRAVITY), runwayLine.takeupN * lineBend);
  departure.supportWheel({ forward: 0 }, {}, .1, 300, 2);
  const at = 2 + runwayLine.releaseDelay;
  near(departure.lineForceAt(at - 1e-6), runwayLine.takeupN);
  near(departure.lineForceAt(at), 0);
  assert.ok(ground.forces({ ...s, t: at }, 0, true).leftTipRate > 0);
});

test('聯の助走中に片翼だけが上昇風を受けると、風を受けた側が先に持ち上がる', () => {
  function gust(sign) {
    const roll = poweredGroundRoll(profile, track, 'calm', 0,
      (_, p) => ({ headwind: 0, updraft: sign * p.right > 9 ? .5 : 0 }));
    const s = roll.initialState();
    return roll.forces({ ...s, speed: 6 }, 300);
  }
  const left = gust(-1), right = gust(1);
  assert.ok(left.leftTipRate > left.rightTipRate);
  near(left.leftTipRate, right.rightTipRate);
  near(left.rightTipRate, right.leftTipRate);
  near(left.support, right.support);
});

test('琵琶湖で準備・ペラ回し・助走・離台の翼形と上下速度が連続する', () => {
  const session = new FlightSession(hull, 'tail', () => 0, undefined, 'ren');
  const parked = session.onDeck.wing;
  const trial = session.startAttempt(), launch = session.launch;
  near(parked.leftTip, session.onDeckAt(0).wing.leftTip);
  const go = trial.advance(0).sample.wing;
  near(go.leftTip, session.onDeckAt(SPINUP_SECONDS).wing.leftTip);
  const last = trial.advance(launch.duration - 1e-6).sample.wing;
  const edge = trial.advance(launch.duration).sample.wing;
  for (const side of ['left', 'right']) {
    const key = side + 'Tip';
    assert.ok(parked[key] < last[key] && last[key] < -.5);
    near(last[key], edge[key], 1e-5);
    near(last[key + 'Rate'], launch.releaseWing[key + 'Rate'], 1e-5);
    const first = trial.samples[0].wing;
    near(first[key], edge[key]);
  }
  const next = trial.advance(launch.duration + 1 / 120 + 1e-8).sample.wing;
  near((next.leftTip - edge.leftTip) * 120, last.leftTipRate, .05);
});

test('富士川でペラ回しから車輪が浮くまで翼を連続して表示する', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  const start = trial.onGroundAt(SPINUP_SECONDS);
  let previous = trial.advance(0).sample;
  near(start.wing.leftTip, previous.wing.leftTip);
  for (let i = 1; i <= 20 * 120; i++) {
    const { sample, phase } = trial.advance(i / 120);
    for (const key of ['leftTip', 'rightTip']) near(sample.wing[key], previous.wing[key], .02);
    if (phase === 'flight') {
      assert.ok(sample.wing.leftTip > start.wing.leftTip + 1);
      return;
    }
    previous = sample;
  }
  assert.fail('No lift-off');
});
