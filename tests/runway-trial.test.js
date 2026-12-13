import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFlightInstruments } from '../src/domain/flight-instruments.js';
import { driveState, driveSnapshot } from '../src/domain/ren-drive.js';
import { STEPS_PER_SECOND } from '../src/domain/flight.js';
import { measureCatcherApproach } from '../analysis/ren-catcher-approach.js';
import { runRotorTrial } from '../analysis/ren-rotor-trial.js';
import { shouldCallForLanding, wingLaneStagger } from '../src/domain/runway-support.js';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { createLandingRoll } from '../src/domain/runway-rollout.js';
import { geometryAt, hullAtControls } from '../src/domain/water-contact.js';
import { createClearanceProbe } from '../analysis/ren-wheel-clearance.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const hull = modelHull(createRenAircraft());
// Suppress the handed rotor and alternating legs only for mirror tests.
const symmetric = { riderMotion: false, rotorMode: 'axial' };

test('無風・ペダル停止でもスターターが押し出し、手放した後は再び押さずに停止する', () => {
  const trial = createRunwayTrial(hull);
  assert.equal(trial.onGround.forward, 38);
  assert.equal(trial.onGround.groundSpeed, 0);
  assert.equal(trial.onGround.starterAttached, true);
  assert.equal(trial.onGround.starterForceN, 0);
  const push = trial.advance(2, 0, 0, 0);
  assert.ok(push.sample.forward > 10 && push.sample.groundSpeed > 0);
  assert.ok(push.sample.starterForceN > 0);
  assert.equal(push.sample.watts, 0);
  assert.equal(push.sample.crankAngle, 0);
  const coast = trial.advance(6, 0, 0, 0);
  assert.equal(coast.phase, 'roll');
  assert.equal(coast.sample.starterAttached, false);
  assert.equal(coast.sample.starterForceN, 0);
  assert.ok(Math.abs(coast.sample.starterReleasedAt - 5.5) < .01);
  const rest = trial.advance(40, 0, 0, 0);
  assert.equal(rest.sample.groundSpeed, 0);
  assert.equal(rest.sample.bottomHeight, 0);
  assert.ok(Math.abs(rest.sample.height - trial.onGround.height) < .00002);
  assert.ok(rest.sample.frontLoadN > 0 && rest.sample.rearLoadN > 0);
  assert.equal(trial.advance(50, 0, 0, 0).sample.forward, rest.sample.forward);
  assert.equal(trial.duration, null);
  assert.throws(() => trial.advance(51, 0, 0, -1), RangeError);
});

test('軸流のみで両輪が浮くまで滑走し、無風直進の漕ぎ止めでは舗装上に接地して停止する', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { rotorMode: 'axial' });
  const pre = trial.advance(8, 0, 0, 300);
  const climb = trial.advance(35, 0, 0, 300);
  assert.equal(pre.phase, 'roll');
  assert.equal(climb.phase, 'flight');
  for (const sample of [pre.sample, climb.sample]) {
    assert.equal(sample.starterAttached, false);
    assert.equal(sample.starterForceN, 0);
    assert.ok(Math.abs(sample.starterReleasedAt - 5.017) < .02);
    assert.ok(Math.abs(sample.starterReleaseForward - 54.22) < .1);
  }
  assert.ok(Math.abs(trial.duration - 12.683) < .02);
  assert.ok(climb.sample.forward > pre.sample.forward && climb.sample.pathLength > pre.sample.pathLength);
  assert.ok(climb.sample.bottomHeight > .5 && climb.sample.verticalSpeed > 0);
  assert.ok(Math.abs(climb.sample.right) < .2);
  assert.equal(climb.sample.courseLeg, undefined);
  trial.advance(50, 0, 0, 300);
  const contact = trial.advance(77, 0, 0, 0);
  const slow = trial.advance(78, 0, 0, 0);
  const stopped = trial.advance(105, 0, 0, 0);
  assert.equal(contact.phase, 'rollout');
  assert.equal(slow.phase, 'rollout');
  assert.equal(slow.sample.starterForceN, 0);
  assert.equal(stopped.sample.starterReleasedAt, pre.sample.starterReleasedAt);
  assert.equal(slow.sample.bottomHeight, 0);
  assert.ok(slow.sample.t > contact.sample.t && slow.sample.forward > contact.sample.forward);
  assert.ok(slow.sample.groundSpeed < contact.sample.groundSpeed);
  assert.equal(stopped.phase, 'landed');
  assert.equal(stopped.sample.groundSpeed, 0);
  assert.ok(stopped.sample.forward < 850);
  assert.deepEqual(stopped, trial.advance(110, 1, 1, 300));
});

test('強い漕ぎを続けると無風でも流れ、標準の斜め流入では左端で終了する', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  const climb = trial.advance(35, 0, 0, 300);
  assert.equal(climb.sample.rotorMode, 'oblique');
  assert.ok(Math.abs(climb.sample.right + .338) < .05);
  const end = trial.advance(180, 0, 0, 300);
  assert.equal(end.reason, 'off-runway');
  assert.ok(Math.abs(end.sample.right + 23) < 1e-6 && end.sample.forward < 800);
});

test('直進の北端と横風の側端はフレームを飛ばしても最初の逸脱地点で試技を終了する', () => {
  for (const weather of ['calm', 'cross']) {
    const trial = createRunwayTrial(hull, weather, 0, { rotorMode: weather === 'calm' ? 'axial' : 'oblique' });
    const result = trial.advance(180, 0, 0, 300);
    assert.equal(result.phase, 'aborted');
    assert.equal(result.reason, 'off-runway');
    if (weather === 'calm') assert.ok(Math.abs(result.sample.forward - 858) < 1e-6);
    else {
      assert.ok(Math.abs(Math.abs(result.sample.right) - 23) < 1e-6);
      assert.ok(result.sample.forward < 850);
    }
  }
});

test('着陸滑走で北端の余裕8 mを使い切った地点で終了する', () => {
  // With transverse inflow the uncorrected turn reaches the side first.
  const trial = createRunwayTrial(hull, 'calm', 0, { rotorMode: 'axial' });
  trial.advance(76, 0, 0, 300);
  const contact = trial.advance(117, 0, 0, 0);
  assert.equal(contact.phase, 'rollout');
  const atEnd = trial.advance(180, 0, 0, 0);
  assert.equal(atEnd.phase, 'aborted');
  assert.equal(atEnd.reason, 'off-runway');
  assert.ok(Math.abs(atEnd.sample.forward - 858) < 1e-6);
  assert.ok(atEnd.sample.groundSpeed > 0);
});

test('「ペラ回します」からGOまで車輪を保持し、回転位相・余力を発進時に引き継ぐ', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  const still = trial.onGroundAt(0), spinning = trial.onGroundAt(2), go = trial.onGroundAt(4.1);
  assert.equal(still.rpm, 0);
  // Compare the mean over the preceding second. The exact
  // crank phase at GO can give a lower instantaneous speed than at 2 s.
  const rate = t => (trial.onGroundAt(t).propellerAngle - trial.onGroundAt(t - 1).propellerAngle);
  assert.ok(spinning.rpm > 0 && go.rpm > 0 && rate(4.1) > rate(2));
  for (const s of [still, spinning, trial.onGroundAt(3.211), go]) {
    assert.equal(s.bottomHeight, 0);
    assert.equal(readFlightInstruments(s, 'ren').altitude, 0);
    assert.ok(Math.abs(s.height - still.height) < .001);
    assert.ok(s.frontCompression > 0 && s.rearCompression > 0);
    assert.ok(s.wheelLoad > 0);
    assert.equal(s.forward, 38);
    assert.equal(s.groundSpeed, 0);
    assert.equal(s.starterForceN, 0);
  }
  assert.ok(go.reserve < spinning.reserve && go.crankAngle > spinning.crankAngle);
  const rolling = trial.advance(0, 0, 0, 300).sample;
  for (const key of ['rpm', 'crankAngle', 'propellerAngle', 'reserve', 'watts', 'wheelLoad', 'bottomHeight']) assert.equal(rolling[key], go[key]);
  assert.deepEqual(trial.onGroundAt(15), go);
});

test('単列車輪は接地時の傾きと角速度を残し、左右反転した着陸を翼係が到着後に支える', () => {
  // Re-align the rudder pulse to the earlier touchdown with cord drag.
  const turnStart = 73.3;
  function land(turn, turnAt = turnStart) {
    // Isolate the aircraft symmetry from the staggered approach lanes.
    const trial = createRunwayTrial(hull, 'calm', 0, { ...symmetric, wingStagger: 0 });
    trial.advance(50, 0, 0, 300);
    trial.advance(turnAt, 0, 0, 0);
    let before, first, earliest, maxBank = 0;
    // At display cadence the first observation can already include several
    // wheel steps. Sample every physics step to isolate the impact.
    for (let step = Math.round(turnAt * STEPS_PER_SECOND) + 1; step < 116 * STEPS_PER_SECOND; step++) {
      const t = step / STEPS_PER_SECOND;
      // Release at touchdown to isolate the bank carried from flight.
      const { phase, sample } = trial.advance(t, 0, !first && t <= turnAt + 3 ? turn : 0, 0);
      assert.notEqual(phase, 'aborted');
      if (phase === 'flight') { before = sample; continue; }
      first ??= sample;
      assert.ok(Math.abs(sample.bank) < .3);
      if (sample.caughtWing === null) {
        assert.equal(sample.wingCaughtAt, null);
        maxBank = Math.max(maxBank, Math.abs(sample.bank));
      } else {
        earliest ??= sample;
        assert.ok(sample.catchers.left.holding || sample.catchers.right.holding);
      }
      if (phase === 'landed') {
        assert.equal(sample.caughtWing, 'both');
        assert.ok(sample.catchers.frame.holding && sample.catchers.tail.holding);
        assert.ok(sample.wingCaughtAt > sample.catchReadyAt && sample.catchReadyAt === sample.touchdownAt);
        assert.ok(Math.abs(sample.bank) < .005);
        return { before, first, earliest, maxBank };
      }
    }
    assert.fail('Rollout did not finish.');
  }
  const straight = land(0), left = land(-1), right = land(1);
  assert.equal(straight.maxBank, 0);
  for (const [landing, sign] of [[left, -1], [right, 1]]) {
    assert.equal(landing.first.t, landing.first.touchdownAt);
    assert.equal(landing.first.rudderDeg, sign * 12.5);
    assert.equal(landing.earliest.rudderDeg, 0);
    assert.ok(sign * landing.first.bank > .03 && sign * landing.first.rollRate > .01);
    assert.ok(Math.abs(landing.first.bank - landing.before.bank) < .005);
    assert.ok(Math.abs(landing.first.rollRate - landing.before.rollRate) < .005);
    assert.ok(landing.maxBank > Math.abs(landing.first.bank));
    assert.ok(landing.maxBank < 7 * Math.PI / 180);
    assert.ok(['left', 'right'].includes(landing.earliest.caughtWing));
    assert.ok(landing.earliest.groundSpeed > 3);
    // Compare with the actual catch, which follows wheel contact.
    const catchDegrees = sign * landing.earliest.bank * 180 / Math.PI;
    // Preserve the convected wake at touchdown, including the preceding rudder pulse.
    assert.ok(Math.abs(catchDegrees - 2.139) < .02);
    assert.ok(sign * landing.earliest.bank > sign * landing.first.bank);
  }
  // The same three-second input starting 0.2 s earlier leaves a larger bank.
  const earlier = land(1, turnStart - .2);
  assert.ok(earlier.earliest.bank > right.earliest.bank + .25 * Math.PI / 180);
  assert.notEqual(left.earliest.caughtWing, right.earliest.caughtWing);
  assert.ok(Math.abs(left.maxBank - right.maxBank) < .0001);
  assert.ok(Math.abs(left.earliest.wingCaughtAt - right.earliest.wingCaughtAt) < .001);
});

test('追走車の合図は進行端を基準にし、高度が高いほど手前で予告する', () => {
  const sample = { forward: 600, track: 0, groundSpeed: 7, bottomHeight: 1 };
  assert.equal(shouldCallForLanding(sample, 850), false);
  assert.equal(shouldCallForLanding({ ...sample, bottomHeight: 4 }, 850), true);
  assert.equal(shouldCallForLanding({ ...sample, forward: 100, track: Math.PI }, 850), true);
  assert.equal(shouldCallForLanding({ ...sample, track: Math.PI / 2 }, 850), false);
});

test('予回転して発進し、設計者の合図で漕ぎ止めると無風では滑走路内で停止する', () => {
  for (const watts of [203, 300]) {
    const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
    let call, frame;
    for (let step = 1; step <= 1600; step++) {
      frame = trial.advance(step / 10, 0, 0, call ? 0 : watts);
      if (!call && frame.phase === 'flight' && shouldCallForLanding(frame.sample, 850)) call = frame.sample;
      if (frame.phase === 'landed' || frame.phase === 'aborted') break;
    }
    assert.ok(call && call.forward > 400 && call.forward < 650);
    assert.equal(frame.phase, 'landed');
    assert.equal(frame.sample.groundSpeed, 0);
    assert.ok(frame.sample.forward > call.forward && frame.sample.forward < 850);
  }
});

test('翼端で接地すると接地側へ首を振り、水平の両輪接地では回頭しない', () => {
  const airborne = createRunwayTrial(hull, 'calm', 0, symmetric).advance(32, 0, 0, 300).sample;
  function touch(degrees) {
    const bank = degrees * Math.PI / 180;
    const geom = geometryAt(0, hullAtControls(hull, 0, 0, airborne.wing), bank);
    const contact = { ...airborne, forward: 480, t: 0, heading: 0, track: 0, pitch: 0, pitchRate: 0,
      yawRate: 0, rollRate: Math.sign(bank) * .18, bank, height: -geom.bottom, contactSide: geom.contactSide,
      verticalSpeed: -.36, groundSpeed: 7 };
    const advance = createLandingRoll(hull, contact, 'calm', 0);
    const sample = { ...contact };
    let maxFriction = 0;
    for (let tick = 1; tick <= 240; tick++) {
      sample.t = tick / 120;
      sample.forward += sample.groundSpeed * Math.cos(sample.track) / 120;
      sample.right += sample.groundSpeed * Math.sin(sample.track) / 120;
      advance(sample, 1 / 120);
      maxFriction = Math.max(maxFriction, sample.tipDragN);
    }
    return { yaw: sample.heading, track: sample.track, maxFriction };
  }
  const left = touch(-18), right = touch(18), level = touch(0);
  assert.ok(left.yaw < -.1 && right.yaw > .1 && right.maxFriction > 0);
  assert.ok(left.track < 0 && right.track > 0);
  assert.ok(Math.abs(left.yaw + right.yaw) < 1e-6);
  assert.equal(level.yaw, 0);
  assert.equal(level.maxFriction, 0);
});

test('発進中の車輪の浮き沈みで出力を切らず、中立舵のまま浮上を続ける', () => {
  for (const [weather, seed, seconds, rotorMode] of [['day-normal', 0, 22], ['day-normal', 8, 22], ['day-hard', 1.5, 13], ['day-hard', 11.5, 12], ['night-hard', 2, 27, 'axial'], ['night-hard', 3, 26]]) {
    const trial = createRunwayTrial(hull, weather, seed, { preSpin: true, rotorMode });
    let confirmed = false, recontact = false;
    for (let tick = 1; tick <= seconds * 30; tick++) {
      const { phase, sample } = trial.advance(tick / 30, 0, 0, 300);
      assert.ok(['roll', 'flight'].includes(phase), weather + ' ' + seed + ' ' + phase);
      assert.ok(sample.watts > 295);
      assert.ok(sample.bottomHeight >= -1e-8);
      assert.equal(sample.liftOffAt !== null, phase === 'flight');
      if (phase === 'flight') confirmed = true;
      if (confirmed) assert.equal(phase, 'flight');
      if (trial.duration !== null && sample.frontLoadN + sample.rearLoadN > 0) recontact = true;
    }
    assert.ok(confirmed);
    // A gust reloads the wheels after separation, sometimes before the crew call.
    // It must stay under pedal power until it climbs away again.
    if (weather === 'night-hard') assert.ok(recontact);
    const height = trial.advance(seconds).sample.bottomHeight;
    const later = trial.advance(seconds + .5, 0, 0, 300);
    assert.equal(later.phase, 'flight');
    const strongGust = weather === 'day-hard' && seed === 1.5;
    const expected = strongGust ? .08 : weather === 'night-hard' ? .19 : .1;
    assert.ok(height > expected && later.sample.bottomHeight > .1);
    if (weather === 'night-hard') assert.ok(later.sample.bottomHeight > .2);
  }
});

test('減速合図で漕ぎ止めた試技では後部の係が走行中に追いつき、握ってから制動する', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  let called = false, touch, brake, stop;
  for (let tick = 1; tick <= 140 * 30; tick++) {
    const { phase, sample } = trial.advance(tick / 30, 0, 0, called ? 0 : 203);
    if (phase === 'flight' && shouldCallForLanding(sample, 850)) called = true;
    if (phase === 'rollout') {
      touch ??= sample;
      if (sample.catcherBrakeN > 0) {
        assert.ok(sample.catchers.frame.holding || sample.catchers.tail.holding);
        brake ??= sample;
      }
      if (!sample.groundSpeed) stop ??= sample;
    }
    if (phase === 'landed') { stop ??= sample; break; }
  }
  assert.ok(touch && brake && stop);
  assert.ok(brake.t - touch.t < 10 && brake.groundSpeed > 4);
  assert.ok(stop.t > brake.t && stop.forward > brake.forward);
});

test('低い進入で走者が脇に入り、接地前に荷重を加えず、描画間隔にも左右されない', () => {
  const trial = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  let call, firstApproach, abreast, grip, final;
  for (let tick = 1; tick <= 140 * 30; tick++) {
    const { phase, sample } = trial.advance(tick / 30, 0, 0, call ? 0 : 203);
    if (!call && phase === 'flight' && shouldCallForLanding(sample, 850)) call = tick / 30;
    if (!sample.catchers) continue;
    const { frame, left, right, tail } = sample.catchers;
    if (phase === 'flight') {
      firstApproach ??= sample;
      assert.ok([frame, left, right, tail].every(person => !person.holding));
      assert.ok(!sample.catcherBrakeN);
    }
    if (Math.abs(frame.forward - sample.forward) <= 2 && Math.abs(frame.right - sample.right) <= 2.5)
      abreast ??= sample.t;
    if (frame.holding) grip ??= sample.t;
    if (phase === 'landed') { final = sample; break; }
  }
  assert.ok(firstApproach && firstApproach.t < final.touchdownAt && Math.abs(firstApproach.bank) < .001);
  assert.ok(abreast < call + 11 && grip > abreast && grip > final.touchdownAt);
  const skipped = createRunwayTrial(hull, 'calm', 0, { preSpin: true });
  skipped.advance(call, 0, 0, 203);
  const end = skipped.advance(140, 0, 0, 0);
  assert.equal(end.phase, 'landed');
  assert.deepEqual(end.sample.catchers, final.catchers);
  assert.equal(end.sample.forward, final.forward);
});

test('富士川の無風試技で翼係の経路を反転すると保持順とロールが反転する', () => {
  // Isolate the catcher path from the alternating pedal loads.
  const left = measureCatcherApproach(hull, symmetric);
  const right = measureCatcherApproach(hull, { ...symmetric, wingStagger: -wingLaneStagger });
  const equal = measureCatcherApproach(hull, { ...symmetric, wingStagger: 0 });
  const slack = measureCatcherApproach(hull, { ...symmetric, lineTakeupN: 0 });
  for (const run of [left, right, equal, slack]) {
    assert.equal(run.touch, left.touch);
    assert.ok(run.abreast >= run.call + 7 && run.abreast <= run.call + 10);
    assert.ok(run.abreast < run.touch && run.touch < Math.min(run.left, run.right));
    assert.ok(run.touch < run.frame && run.frame < run.tail && run.tail < run.stop);
  }
  assert.ok(left.left < left.right && right.right < right.left);
  assert.ok(Math.abs(left.left - right.right) < 1 / 60);
  assert.ok(left.peakBank < 0 && Math.abs(left.peakBank + right.peakBank) < .001);
  assert.equal(equal.left, equal.right);
  assert.equal(equal.peakBank, 0);
  assert.ok(slack.left < slack.right);
  // Even with no active pull, the first hand shortens one free cord.
  assert.ok(slack.peakBank > 0 && slack.peakBank < .02);
  const mirrored = measureCatcherApproach(hull, { ...symmetric, lineTakeupN: 0, wingStagger: -wingLaneStagger });
  assert.ok(Math.abs(slack.peakBank + mirrored.peakBank) < .001);
});

test('接地直後は風下へ流れ、滑り出したタイヤには逆向きの力が働く', () => {
  const airborne = createRunwayTrial(hull, 'calm', 0, symmetric).advance(32, 0, 0, 300).sample;
  const geometry = geometryAt(0, hullAtControls(hull, 0, 0, airborne.wing), 0);
  function touch(crosswind, speed) {
    const contact = { ...airborne, t: 0, pitch: 0, bank: 0, heading: 0, track: 0,
      rollRate: 0, yawRate: 0, pitchRate: 0, groundSpeed: speed, verticalSpeed: -.36,
      height: -geometry.bottom, contactSide: geometry.contactSide };
    const roll = createLandingRoll(hull, contact, 'calm', 0, {
      windField: () => ({ crosswind, headwind: 0, updraft: 0 }),
    });
    const step = 1 / 120;
    const first = { ...contact, t: step };
    roll(first, step);
    const second = { ...first, t: 2 * step };
    roll(second, step);
    return { first, second };
  }
  for (const wind of [-.5, .5]) {
    const { first, second } = touch(wind, 7);
    assert.ok(first.track * wind < 0 && first.aeroSideN * wind < 0);
    // The crosswind creates slip during the very first contact step.
    assert.ok(first.tyreSideN * wind > 0 && first.wheelLoad > 0);
    assert.ok(second.wheelLoad > 0 && second.tyreSideN * wind > 0);
    assert.equal(touch(wind, 0).second.groundSpeed, 0);
  }
  assert.equal(touch(0, 7).second.track, 0);
});

const clearance = createClearanceProbe();
function touchdown(bank, speed, hz = 120) {
  const flight = createRunwayTrial(hull).advance(32).sample;
  const shape = geometryAt(0, hullAtControls(hull, 0, 0, flight.wing), bank);
  const start = { ...flight, forward: 676, t: 0, heading: 0, track: 0, pitch: 0, pitchRate: 0,
    yawRate: 0, rollRate: 0, bank, height: -shape.bottom, contactSide: shape.contactSide,
    contactAft: shape.contactAft, verticalSpeed: -.36, groundSpeed: speed };
  let impulse = 0, front, rear, airborneGap = 0, minHeight = 0;
  const dt = 1 / hz;
  const roll = createLandingRoll(hull, start, 'calm', 0, {
    observeLoads: ({ tipNormalN }) => { impulse += tipNormalN * dt; },
  });
  const s = { ...start };
  roll(s, 0);
  let wheel = { ...driveState(s), t: 0, speed: s.groundSpeed, travel: 0, reserve: s.reserve };
  for (let i = 0; i < 2 * hz; i++) {
    const next = roll.coast(wheel, dt);
    s.forward += (next.travel - wheel.travel) * Math.cos(s.track);
    s.right += (next.travel - wheel.travel) * Math.sin(s.track);
    Object.assign(s, driveSnapshot(next), { t: next.t });
    roll(s, dt);
    if (s.frontLoadN > 0) front ??= s.t;
    if (s.rearLoadN > 0) rear ??= s.t;
    if (!s.wheelsOnGround) {
      assert.equal(s.wheelLoad, 0);
      assert.equal(Math.abs(s.tyreSideN), 0);
      airborneGap = Math.max(airborneGap, s.wheelGap);
    }
    minHeight = Math.min(minHeight, clearance(s));
    wheel = { ...next, speed: s.groundSpeed };
  }
  return { impulse, front, rear, airborneGap, minHeight, heading: s.heading, right: s.right };
}

test('右翼の擦過を120 Hzと240 Hzで解いても機首の振れと横ずれが大きく変わらない', () => {
  const coarse = touchdown(Math.PI / 12, 7), fine = touchdown(Math.PI / 12, 7, 240);
  assert.ok(fine.impulse > 0 && fine.heading > 0 && fine.right > 0);
  assert.ok(Math.abs(coarse.impulse / fine.impulse - 1) < .05);
  assert.ok(Math.abs(coarse.heading - fine.heading) < Math.PI / 180);
  assert.ok(Math.abs(coarse.right - fine.right) < .05);
});

test('右翼が先に接地すると前後輪が順に荷重を受け、残る揚力で接地が遅れる', () => {
  const bank = Math.PI / 10;
  const slow = touchdown(bank, 5), cruise = touchdown(bank, 7), fine = touchdown(bank, 7, 240);
  for (const run of [slow, cruise, fine]) {
    assert.ok(run.impulse > 0 && run.airborneGap > .6);
    assert.ok(run.front > .4 && run.rear > run.front);
    assert.ok(run.minHeight > -.0002);
  }
  assert.ok(cruise.front > slow.front + .3);
  assert.ok(Math.abs(cruise.front - fine.front) < .02);
  assert.ok(Math.abs(cruise.rear - fine.rear) < .04);
});

test('水平でも速度が高ければ接地後に再浮上できる', () => {
  const fast = touchdown(0, 8);
  assert.ok(fast.front < .01 && fast.rear < .01 && fast.airborneGap > .1);
  assert.equal(touchdown(0, 5).airborneGap, 0);
});

test('脚の反力を含む富士川の無風試技で、横ずれが残っても左右の翼係が停止前に支える', () => {
  for (const sign of [-1, 1]) {
    const run = measureCatcherApproach(hull, { wingStagger: sign * wingLaneStagger });
    assert.ok(run.abreast < run.touch);
    assert.ok(run.touch < Math.min(run.left, run.right));
    assert.ok(Math.max(run.left, run.right, run.frame, run.tail) < run.stop);
    assert.ok(sign * (run.right - run.left) > 0);
    assert.ok(sign * run.peakBank < 0 && Math.abs(run.peakBank) < .2);
  }
});

test('予回転の横風と揚力で変動した車輪荷重をGOに引き継ぎ、後からも同じ状態を再生する', () => {
  const trial = createRunwayTrial(hull, 'day-hard', 1.5, { preSpin: true });
  const held = trial.onGroundAt(2.123);
  const go = trial.onGroundAt(4.1);
  assert.notEqual(held.wheelLoad, trial.onGround.wheelLoad);
  assert.notEqual(held.wheelLoad, go.wheelLoad);
  assert.equal(go.windTime, 0);
  assert.equal(go.wheelLoad, trial.advance(0).sample.wheelLoad);
  trial.advance(8);
  assert.deepEqual(trial.onGroundAt(2.123), held);
});

test('標準の斜め流入で予回転、離陸後203 W、減速合図で漕ぎ止めて停止できる', () => {
  const { phase, watts, sample } = runRotorTrial(hull);
  assert.equal(sample.rotorMode, 'oblique');
  assert.equal(phase, 'landed');
  assert.equal(watts, 0);
  assert.equal(sample.groundSpeed, 0);
  assert.ok(sample.forward > 730 && sample.forward < 745);
  assert.ok(Math.abs(sample.right + 1.634) < .1);
});

test('駆動反力を含めると無操舵では右に流れ、短い左舵で中心付近に着陸できる', () => {
  const neutral = runRotorTrial(hull, 'coupled');
  assert.equal(neutral.reason, 'off-runway');
  assert.ok(neutral.sample.right > 0);
  const { phase, watts, sample, peakDrift } = runRotorTrial(hull, 'coupled', .23, 44);
  assert.equal(phase, 'landed');
  assert.equal(watts, 0);
  assert.equal(sample.rotorMode, 'coupled');
  assert.ok(Number.isFinite(sample.rpm) && sample.rpm >= 0);
  assert.equal(sample.groundSpeed, 0);
  assert.ok(sample.catchers.frame.holding && sample.catchers.tail.holding);
  assert.ok(peakDrift < 3 && Math.abs(sample.right) < .5);
});

test('無風の聯で233 msの左舵を1 msずらしても停止位置が急変しない', () => {
  const atTick = runRotorTrial(hull, 'coupled', .233, 48);
  const offset = runRotorTrial(hull, 'coupled', .233, 48.001);
  assert.equal(atTick.phase, 'landed');
  assert.equal(offset.phase, 'landed');
  assert.ok(Math.abs(atTick.sample.right - offset.sample.right) < .01);
  assert.ok(Math.abs(atTick.sample.touchdownAt - offset.sample.touchdownAt) < .001);
});

test('旋回流を含む富士川の無風試技では漕いでいる間の弱い左舵で中心付近に停止できる', () => {
  const neutral = runRotorTrial(hull, 'swirl');
  assert.equal(neutral.reason, 'off-runway');
  assert.ok(neutral.sample.right > 0);
  const { phase, watts, sample, peakDrift } = runRotorTrial(hull, 'swirl', 0, 48, -.0306);
  assert.equal(phase, 'landed');
  assert.equal(sample.rotorMode, 'swirl');
  assert.equal(watts, 0);
  assert.equal(sample.groundSpeed, 0);
  assert.ok(sample.catchers.frame.holding && sample.catchers.tail.holding);
  assert.ok(peakDrift < 2 && Math.abs(sample.right) < .1);
});

// Isolate the response to rudder input from the staggered wing handlers.
function straightRollout() {
  const trial = createRunwayTrial(hull, 'calm', 0, { ...symmetric, wingStagger: 0 });
  trial.advance(50, 0, 0, 300);
  assert.equal(trial.advance(77, 0, 0, 0).phase, 'rollout');
  return trial;
}

test('着陸滑走中の左右舵は逆向きの横力を生み、引き起こすと前輪が軽くなる', () => {
  const at = (pitch, turn) => straightRollout().advance(77.25, pitch, turn, 0).sample;
  const left = at(0, -1), right = at(0, 1);
  assert.equal(right.rudderDeg, 12.5);
  assert.equal(left.rudderDeg, -12.5);
  assert.ok(right.aeroSideN < 0 && right.heading > 0);
  assert.ok(Math.abs(left.heading + right.heading) < 1e-10);
  assert.ok(Math.abs(left.aeroSideN + right.aeroSideN) < 1e-8);
  const pull = at(1, 0), push = at(-1, 0);
  assert.ok(pull.elevatorDeg > 0 && push.elevatorDeg < 0);
  assert.ok(pull.frontLoadN < push.frontLoadN && pull.pitch > push.pitch);
});

test('滑走中の短い舵入力を物理刻みの途中でも保ち、表示頻度で結果が変わらない', () => {
  const trial = straightRollout(), reference = straightRollout();
  const step = 1 / STEPS_PER_SECOND;
  const start = trial.advance(77).sample.t + step;
  reference.advance(start, 0, 0, 0);
  trial.advance(start, 0, 0, 0);
  // Press and release inside a single physical step.
  const end = start + .8 * step;
  trial.advance(end, 1, -1, 0);
  const first = trial.advance(start + step, 0, 0, 0).sample;
  const expected = (.8 * 75 - .2 * 150) * step;
  assert.ok(Math.abs(first.rudderDeg + expected) < 1e-8);
  reference.advance(start + .4 * step, 1, -1, 0);
  reference.advance(end, 1, -1, 0);
  const coarse = trial.advance(start + .5, 0, 0, 0).sample;
  let fine;
  for (let i = 1; i <= 60; i++) fine = reference.advance(start + i * step, 0, 0, 0).sample;
  assert.equal(coarse.rudderDeg, 0);
  assert.equal(coarse.elevatorDeg, 0);
  assert.ok(coarse.heading < 0);
  for (const key of ['heading', 'pitch', 'right', 'bank'])
    assert.ok(Math.abs(coarse[key] - fine[key]) < 1e-10, key);
});
