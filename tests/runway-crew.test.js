import { test } from 'node:test';
import { landing } from '../analysis/ren-runway-touchdown.js';
import { catcherTarget, gripGap, rearGrips } from '../src/domain/runway-grip.js';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { createRunwayTrial } from '../src/application/runway-trial.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { readModel } from '../analysis/model-fixture.js';
import { createRunwaySupportCar } from '../src/rendering/runway-support-car.js';
import { launchProfile } from '../src/domain/launch.js';
import { createLaunchCrew } from '../src/rendering/crew.js';
import { placeAircraft } from '../src/rendering/aircraft-pose.js';
import { createRunwayCrew, wingLineAnchor } from '../src/rendering/runway-crew.js';
import { rampSample } from '../src/application/flight-session.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { poweredLaunch } from '../src/domain/powered-launch.js';
import { sparAt, handlingStation, REN_STRUCTURE, spanRatio } from '../src/domain/ren-wing.js';
import { catcherStations, waitingTeam, wingGripSpan, rearCatchPoints } from '../src/domain/runway-support.js';
const [groundCrewModel, vanModel] = await Promise.all([readModel('ground-crew.glb'), readModel('chase-van.glb.gz')]);
const cord = groundCrewModel.getObjectByName('WingHandlingLine');

// Measure cross sections in the actual posed mesh. The Blender sheath is
// symmetric around the centre, including the duplicate vertices of the caps.
function cordSection(person, fraction) {
  const mesh = person.isMesh ? person : person.getObjectByName('翼の保持索');
  assert.equal(mesh.material, cord.material);
  const section = [], rest = cord.geometry.getAttribute('position');
  for (let i = 0; i < rest.count; i++) {
    if (rest.getY(i) === fraction)
      section.push(mesh.localToWorld(new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i)));
  }
  const center = section.reduce((sum, vertex) => sum.add(vertex), new Vector3()).divideScalar(section.length);
  const radius = Math.max(...section.map(vertex => vertex.distanceTo(center)));
  assert.ok(Math.abs(radius - .010) < .001);
  return center;
}

function checkHeldCord(person, anchor, upperHand, lowerHand, line = person) {
  const upper = person.getObjectByName(upperHand).getWorldPosition(new Vector3());
  const lower = person.getObjectByName(lowerHand).getWorldPosition(new Vector3());
  assert.ok(cordSection(line, 0).distanceTo(anchor) < .001);
  assert.ok(cordSection(line, .5).distanceTo(upper) < .001);
  assert.ok(cordSection(line, .75).distanceTo(lower) < .001);
  const mid = cordSection(line, .25);
  if (line !== person) assert.ok(mid.distanceTo(anchor.clone().lerp(upper, .5)) < .005);
  else assert.ok(mid.y < (anchor.y + upper.y) * .5 - .03);
}

test('追走車の四輪は近景と遠景の両方で回転し、車内外の鏡面が残る', () => {
  const source = vanModel.clone();
  const names = ['MirrorSurface', 'DoorMirrorPort', 'DoorMirrorStarboard'];
  const mirrors = names.map(name => source.getObjectByName(name));
  const meshes = new Set();
  source.traverse(part => { if (part.isMesh) meshes.add(part); });
  const { group, setDistance } = createRunwaySupportCar(source);
  group.traverse(part => { if (part.isMesh) assert.ok(meshes.delete(part)); });
  assert.equal(meshes.size, 0);
  setDistance(1.3, 7.2);
  const camera = new PerspectiveCamera();
  group.updateMatrixWorld(true);
  for (let i = 0; i < 4; i++) {
    const wheel = group.getObjectByName('Wheel' + i);
    assert.equal(wheel.rotation.x, -4);
    const lod = wheel.children.find(part => part.isLOD);
    const [near, far] = lod.levels.map(level => level.object);
    assert.deepEqual([near.name, far.name], ['Wheel' + i + 'Near', 'Wheel' + i + 'Far']);
    assert.equal(far.visible, false);
    for (const distance of [80, 1]) {
      camera.position.set(0, 0, distance);
      camera.updateMatrixWorld();
      lod.update(camera);
      assert.equal(near.visible, distance === 1);
      assert.equal(far.visible, distance === 80);
    }
    for (const child of far.children) assert.ok(near.children.some(part => part.material === child.material));
  }
  for (const mirror of mirrors) {
    assert.equal(group.getObjectByName(mirror.name), mirror);
    assert.equal(mirror.material.name, 'Silvered mirror glass');
  }
  let windowPane;
  group.traverse(part => { if (part.material?.userData.interiorOpacity !== undefined) windowPane = part; });
  const glass = windowPane.material;
  const exterior = glass.opacity;
  camera.position.copy(group.getObjectByName('chase-car-camera').getWorldPosition(new Vector3()));
  glass.onBeforeRender(null, null, camera);
  assert.equal(glass.opacity, glass.userData.interiorOpacity);
  camera.position.set(0, 3, 7);
  glass.onBeforeRender(null, null, camera);
  assert.equal(glass.opacity, exterior);
});

test('地上班は機体を押し、手放した後は翼端を追い、着地後は近くのキャッチャーが左右の翼を支える', () => {
  const crew = createRunwayCrew(groundCrewModel, vanModel.clone()), base = new Group();
  const hull = modelHull(createRenAircraft());
  const trial = createRunwayTrial(hull);
  const pusher = crew.group.getObjectByName('左フレームスターター');
  const follower = crew.group.getObjectByName('右翼スターター');
  const car = crew.group.getObjectByName('追走車');
  function show(sample, phase, time) {
    placeAircraft(base, sample);
    crew.update(sample, phase, time, base);
  }
  show(trial.onGround, 'ready', 0);
  function checkGrips(frameCrew, tailCrew) {
    const palm = new Vector3();
    for (const [hand, sign] of [['左手', -1], ['右手', 1]]) {
      const frame = base.localToWorld(new Vector3(sign * .027, 1.17 + sign * .055, .67));
      assert.ok(frameCrew.getObjectByName(hand).getWorldPosition(palm).distanceTo(frame) < .01);
      const tail = base.localToWorld(new Vector3(.045, 1.345, 5.75 + sign * .13));
      assert.ok(tailCrew.getObjectByName(hand).getWorldPosition(palm).distanceTo(tail) < .01);
    }
  }
  for (const [side, person] of [[-1,pusher],[1,crew.group.getObjectByName('右フレームスターター')]]) {
    for (const [hand, sign] of [['左手',-1],['右手',1]]) {
      const grip = base.localToWorld(new Vector3(side*.045, 1.345, 1.92 + sign*.13));
      assert.ok(person.getObjectByName(hand).getWorldPosition(new Vector3()).distanceTo(grip) < .01);
    }
  }
  checkHeldCord(follower, wingLineAnchor(new Vector3(), trial.onGround, 13.2, base), '右手', '左手');
  assert.ok(-car.position.z - 2.35 > 0 && -car.position.z - 2.35 < .5);
  assert.ok(trial.onGround.forward + car.position.z > 35);
  const start = pusher.position.clone();
  let frame, heldAfterLift = false, cleared = false;
  let minRight = trial.onGround.right, maxRight = minRight;
  for (let t = .5; t <= 110; t += .5) {
    frame = trial.advance(t, 0, 0, t <= 50 ? 300 : 0);
    show(frame.sample, frame.phase, t);
    const held = follower.getObjectByName('翼の保持索').visible;
    if (!crew.wingFollowersReleased) assert.equal(held, true);
    else if (t >= frame.sample.liftOffAt + 1.55) assert.equal(held, false);
    if (frame.phase === 'roll' && !frame.sample.starterAttached) assert.equal(held, true);
    if (frame.phase === 'flight' && t < frame.sample.liftOffAt + 1) {
      assert.equal(held, true);
      heldAfterLift = true;
    }
    if (t === 2) {
      assert.ok(pusher.position.z < start.z - 1);
      assert.equal(follower.getObjectByName('翼の保持索').visible, true);
    }
    if (!cleared && frame.sample.liftOffAt != null && t >= frame.sample.liftOffAt + 9) {
      cleared = true;
      assert.ok(follower.position.z < pusher.position.z - 15);
      assert.ok(Math.abs(pusher.position.x) > 15);
      assert.equal(follower.getObjectByName('翼の保持索').visible, false);
    }
    minRight = Math.min(minRight, frame.sample.right);
    maxRight = Math.max(maxRight, frame.sample.right);
    assert.ok(car.position.x >= minRight - .001 && car.position.x <= maxRight + .001);
    assert.ok(frame.sample.forward + car.position.z >= (frame.phase === 'landed' ? 19.99 : 35.29));
  }
  assert.ok(heldAfterLift && cleared);
  assert.equal(frame.phase, 'landed');
  show(frame.sample, 'landed', 135);
  assert.ok(frame.sample.forward + car.position.z < 21);
  const holding = crew.group.children.filter(person => person.name.includes('翼キャッチャー') && person.visible && person.isGroup);
  assert.equal(holding.length, 2);
  for (const person of holding) {
    const station = (person.name.startsWith('左') ? -1 : 1) * wingGripSpan;
    checkHeldCord(person, wingLineAnchor(new Vector3(), frame.sample, station, base),
      station > 0 ? '右手' : '左手', station > 0 ? '左手' : '右手', crew.group.getObjectByName(station > 0 ? '右翼・回収索' : '左翼・回収索'));
  }
  const receivers = crew.group.children.filter(person => person.isGroup && person.visible && person.name.includes('キャッチャー'));
  assert.equal(receivers.length, 4);
  assert.ok(receivers.some(person => person.name.startsWith('テール')));
  checkGrips(receivers.find(person => person.name.startsWith('フレーム')), receivers.find(person => person.name.startsWith('テール')));
  assert.ok(holding.some(person => person.position.x > 0));
  assert.ok(holding.some(person => person.position.x < 0));
  show(trial.onGround, 'ready', 0);
  assert.ok(pusher.position.distanceTo(start) < 1e-9);
  assert.equal(crew.wingFollowersReleased, false);
  const noPedals = createRunwayTrial(hull);
  const groundStop = noPedals.advance(60, 0, 0, 0);
  show(groundStop.sample, groundStop.phase, 60);
  assert.equal(groundStop.sample.starterAttached, false);
  assert.equal(crew.wingFollowersReleased, true);
  show(groundStop.sample, groundStop.phase, 60.5);
  assert.ok(cordSection(follower, 0).y < cordSection(follower, .5).y - .38);
  show(groundStop.sample, groundStop.phase, 61);
  assert.equal(follower.getObjectByName('翼の保持索').visible, false);
});

test('追走車は左右ラダーの切り返しでも緩やかに向きを変え、カメラは前席にとどまる', () => {
  const base = createRenAircraft();
  const trial = createRunwayTrial(modelHull(base), 'calm', 0, { preSpin: true });
  const crew = createRunwayCrew(groundCrewModel, vanModel.clone());
  const car = crew.supportCar;
  const mount = car.getObjectByName('chase-car-camera');
  const seat = mount.position.clone();
  crew.update(trial.onGround, 'ready', 0, base);
  let maxYaw = 0;
  for (let step = 1; step < 45 * 30; step++) {
    const time = step / 30;
    const rudder = time > 24 && time < 31 ? 1 : time >= 31 && time < 37 ? -1 : 0;
    const { sample, phase } = trial.advance(time, 0, rudder, 300);
    const previousYaw = car.rotation.y;
    crew.update(sample, phase, time, base);
    maxYaw = Math.max(maxYaw, Math.abs(car.rotation.y));
    assert.ok(Math.abs(car.rotation.y - previousYaw) * 30 < .15);
    const localEye = car.worldToLocal(mount.getWorldPosition(new Vector3()));
    assert.ok(localEye.distanceTo(seat) < 1e-6);
    if (phase === 'aborted') break;
  }
  assert.ok(maxYaw > .04);
});

test('滑走路脇を並走する翼係は移動方向を向き、保持前は索を持たない', () => {
  const trial = createRunwayTrial(modelHull(createRenAircraft()));
  const crew = createRunwayCrew(groundCrewModel, vanModel.clone());
  const station = catcherStations[0], base = new Group();
  const team = waitingTeam(station, 0);
  const runner = crew.group.getObjectByName('右翼キャッチャー・' + station + 'm');
  crew.update(trial.onGround, 'ready', 0, base);
  for (let step = 1; step <= 60; step++) {
    const t = step / 60;
    team.right.forward = station + 4 * t;
    const sample = { ...trial.onGround, forward: team.right.forward - 6, groundSpeed: 4, catchers: team };
    placeAircraft(base, sample);
    crew.update(sample, 'rollout', t, base);
    assert.equal(runner.getObjectByName('翼の保持索'), undefined);
    const line = crew.group.getObjectByName('右翼・回収索');
    const anchor = wingLineAnchor(new Vector3(), sample, wingGripSpan, base);
    assert.ok(cordSection(line, 0).distanceTo(anchor) < .001);
    assert.ok(cordSection(line, 1).z > anchor.z + .5);
    assert.equal(-runner.position.z, team.right.forward);
  }
  assert.ok(Math.abs(runner.rotation.y) < .01);
});

test('着地後のフレーム班は走ったまま両手を掛け、制動中の支持足を路面に残す', () => {
  const trial = createRunwayTrial(modelHull(createRenAircraft()));
  const crew = createRunwayCrew(groundCrewModel, vanModel.clone());
  const base = new Group(), dt = 1 / 60;
  function show(sample, phase, t) {
    placeAircraft(base, sample);
    crew.update(sample, phase, t, base);
  }
  show(trial.onGround, 'ready', 0);
  const previous = new Map();
  const torsoPitch = [];
  let supportFrames = 0, heldSpeed = 0;
  for (let frame = 1; frame <= 95 * 60; frame++) {
    const t = frame * dt;
    const { sample, phase } = trial.advance(t, 0, 0, t <= 50 ? 300 : 0);
    show(sample, phase, t);
    if (!sample.catchers?.frame.holding || sample.groundSpeed < 1) continue;
    heldSpeed = Math.max(heldSpeed, sample.groundSpeed);
    const member = crew.group.getObjectByName('フレームキャッチャー・' + sample.catchers.station + 'm');
    torsoPitch.push(member.getObjectByName('Torso').rotation.x);
    for (const [name, hand, sign] of [['L', '左手', -1], ['R', '右手', 1]]) {
      const grip = base.localToWorld(new Vector3(sign * .027, 1.17 + sign * .055, .67));
      assert.ok(grip.distanceTo(member.getObjectByName(hand).getWorldPosition(new Vector3())) < .001);
      assert.ok(member.getObjectByName(name + '_LegLower').scale.y < 1.01);
      const foot = member.getObjectByName(name + '_LegEnd').getWorldPosition(new Vector3());
      const onSole = Math.abs(foot.y - .078 * member.scale.y) < 1e-7;
      if (onSole && previous.has(name)) {
        assert.ok(foot.distanceTo(previous.get(name)) < .001);
        supportFrames++;
      }
      if (onSole) previous.set(name, foot);
      else previous.delete(name);
    }
  }
  assert.ok(heldSpeed > 4);
  assert.ok(supportFrames > 80);
  assert.ok(Math.max(...torsoPitch) - Math.min(...torsoPitch) > .18);
});

test('台上では手を離したあとも足を運び、傾斜面の端より手前で止まる', () => {
  const launch = launchProfile();
  const crew = createLaunchCrew(groundCrewModel);
  const pusher = crew.group.children[1];
  const distances = [];
  for (let frame = 0; frame <= 4 * 60; frame++) {
    crew.update(launch, frame / 60);
    distances.push(pusher.position.z);
  }
  const speeds = distances.slice(1).map((z, i) => (distances[i] - z) * 60);
  const peak = speeds.indexOf(Math.max(...speeds));
  assert.ok(peak > 0 && distances[peak] - distances.at(-1) > 1);
  assert.ok(speeds[peak + 12] > 1 && speeds[peak + 12] < speeds[peak]);
  assert.equal(speeds.at(-1), 0);
  assert.ok(distances.at(-1) > .5);
});

test('聯の台上の索は斜め発進でも翼と両手につながり、離脱後は翼係の手元に垂れる', () => {
  const profile = aircraftProfile('ren');
  const launch = poweredLaunch(profile, launchProfile(1, 0, 24, profile.deckClearance), 'calm', 0);
  const crew = createLaunchCrew(groundCrewModel, 'ren');
  const base = new Group();
  for (const t of [0, .4]) {
    crew.update(launch, t);
    const pose = rampSample(launch, 'calm', t, 0, profile);
    placeAircraft(base, pose);
    for (const side of [-1, 1]) {
      const member = crew.group.children[side < 0 ? 0 : 2];
      assert.ok(handlingStation>REN_STRUCTURE.wireStation);
      assert.ok(Math.abs(member.position.x)<6);
      const anchor = base.localToWorld(new Vector3(side * handlingStation, sparAt(handlingStation, side < 0 ? pose.wing.leftTip : pose.wing.rightTip), 0));
      checkHeldCord(member, anchor, 'R_ArmEnd', 'L_ArmEnd');
      const actor=crew.members[side<0?0:2];
      const face=actor.root.worldToLocal(actor.head.getWorldPosition(new Vector3()));
      for (const arm of actor.arms) assert.ok(arm.end.position.distanceTo(face)>.23);
      assert.ok(actor.arms[0].lower.position.x<actor.arms[1].lower.position.x);
    }
  }
  crew.update(launch, Infinity);
  for (const index of [0, 2]) {
    const member = crew.group.children[index];
    assert.ok(member.getObjectByName('翼の保持索').visible);
    assert.ok(cordSection(member, .5).y - cordSection(member, 0).y > .48);
  }
  assert.equal(crew.group.children[1].getObjectByName('翼の保持索'), undefined);
  crew.update(launch, 0);
  assert.ok(cordSection(crew.group.children[0], 0).y > cordSection(crew.group.children[0], .5).y);
});

test('斜めに走っても翼紐と両手は同じ高さの張線より外、翼係の足は台上に残る', () => {
  const base=new Group(), v=new Vector3();
  for (const id of ['ren','nagoya']) {
    const profile=aircraftProfile(id);
    const crew=createLaunchCrew(groundCrewModel,id);
    for (const degrees of [-30,0,30]) {
      const launch=poweredLaunch(profile,launchProfile(1,0,degrees,profile.deckClearance),'calm',0);
      for (let t=0; t<launch.duration+1; t+=.1) {
        crew.update(launch,t);
        const pose=rampSample(launch,'calm',t,0,profile);
        placeAircraft(base,pose);
        for (const actor of crew.members) {
          if(!actor.line)continue;
          assert.ok(Math.abs(actor.root.position.x)<5.62);
          if(t>actor.handoff.at)continue;
          const tip=pose.wing[actor.side<0 ? 'leftTip' : 'rightTip'];
          const top=sparAt(REN_STRUCTURE.wireStation,tip);
          const mesh=actor.line.mesh, points=mesh.geometry.attributes.position;
          // The flying wire goes from the frame at y=-.27 to the spar.
          const outside=world=>{
            const p=base.worldToLocal(world);
            const fraction=Math.min(1,(p.y+.27)/(top+.27));
            const x=.05+(REN_STRUCTURE.wireStation-.05)*fraction;
            assert.ok(actor.side*p.x > x*spanRatio(profile)+.3);
          };
          for(const arm of actor.arms) outside(arm.end.getWorldPosition(v));
          for(let j=0; j<points.count; j++)outside(mesh.localToWorld(v.fromBufferAttribute(points,j)));
        }
      }
    }
  }
});

test('右翼を擦って旋回しても走者の保持点と両手が一致し、刻み幅で制動が変わらない', () => {
  const crew = createRunwayCrew(groundCrewModel, vanModel.clone()), base = new Group();
  let lifted = false, line = false, brake = false;
  const result = landing(15, { steps: 120, observePose(sample, phase) {
    placeAircraft(base, sample);
    crew.update(sample, phase, sample.t, base);
    if (phase !== 'rollout') return;
    const { frame, tail, left, right, station } = sample.catchers;
    if (!frame.holding && !tail.holding) assert.equal(sample.catcherBrakeN, 0);
    if (sample.catcherBrakeN > 0) brake = true;
    for (const [runner, label, side] of [[left, '左翼', -1], [right, '右翼', 1]]) {
      const person = crew.group.getObjectByName(label + 'キャッチャー・' + station + 'm');
      const cord = crew.group.getObjectByName(label + '・回収索');
      if (!runner.holding) {
        assert.equal(Math.abs(runner.verticalN), 0);
        assert.equal(person.getObjectByName('翼の保持索'), undefined);
        continue;
      }
      // The trailing shoe used to stay anchored during a sideways
      // recovery step and pull the hips down to ankle height.
      assert.ok(person.getObjectByName('Torso').position.y > .5, sample.t + ' s ' + label);
      const direct = runner.target.direct;
      if (!direct) {
        const upper = person.getObjectByName(side > 0 ? '右手' : '左手').getWorldPosition(new Vector3());
        assert.ok(cordSection(cord, .5).distanceTo(upper) < .001);
      }
      if (direct) {
        assert.ok(runner.verticalN >= 0);
        if (runner.verticalN > 0 && Math.abs(runner.target.station) < wingGripSpan) lifted = true;
      } else {
        assert.ok(runner.verticalN <= 0);
        if (runner.verticalN < 0) line = true;
      }
      const grip = catcherTarget(sample, { side }, direct);
      for (const [name, p] of [['左手', grip.a], ['右手', grip.b]]) {
        const hand = person.getObjectByName(name).getWorldPosition(new Vector3());
        const point = new Vector3(p.x, p.y, p.z).applyAxisAngle(new Vector3(0, 1, 0), -sample.heading);
        point.x += sample.right;
        point.z -= sample.forward;
        assert.ok(hand.distanceTo(point) < .01, sample.t + ' s ' + name + ' ' + hand.distanceTo(point));
      }
    }
  } });
  assert.ok(lifted && line && brake);
  const fine = landing(15, { steps: 240 });
  assert.equal(result.outcome, '停止');
  assert.equal(fine.outcome, result.outcome);
  assert.ok(result.wheelsStoppedS > result.rearGripS && result.stoppedS > result.wheelsStoppedS);
  for (const key of ['rearGripS', 'rightGripS', 'wheelsStoppedS', 'stoppedS']) assert.ok(Math.abs(result[key] - fine[key]) < .04);
  assert.ok(Math.abs(result.peakOffsetM - fine.peakOffsetM) < .05);
});

test('翼紐の長さを超えて浮いた機体は真下からもつかめない', () => {
  const sample = { pitch: 0, bank: 0, height: 2.5, wing: { rightTip: 0 } };
  const high = catcherTarget(sample, { side: 1 });
  assert.ok(gripGap(high, high.x, high.z, 0, 1) > 0);
  const low = catcherTarget({ ...sample, height: .85 }, { side: 1 });
  assert.equal(gripGap(low, low.x, low.z, 0, 1), 0);
});

test('タイヤ横力を切った対照試験でも、後部の係が横滑りを止める', () => {
  let skid = 0;
  const run = landing(15, { corneringStiffness: 0, observePose(s, phase) {
    if (phase === 'rollout' && s.catcherBrakeN > 0) {
      skid = Math.max(skid, Math.abs(s.groundSpeed * Math.sin(s.track - s.heading)));
    }
  } });
  assert.ok(skid > .1);
  assert.equal(run.outcome, '停止');
  assert.ok(run.stoppedS > run.rearGripS);
});

test('左右の回収索は手が届く前から翼に残り、横風と回頭速度で流される', () => {
  const trial = createRunwayTrial(modelHull(createRenAircraft()));
  const crew = createRunwayCrew(groundCrewModel, vanModel.clone()), base = new Group();
  const line = crew.group.getObjectByName('右翼・回収索');
  function end(mode, yawRate) {
    const s = { ...trial.onGround, groundSpeed: 0, yawRate, height: 4 };
    placeAircraft(base, s);
    crew.update(s, 'ready', 0, base, mode);
    return cordSection(line, 1).sub(cordSection(line, 0));
  }
  const calm = end('calm', 0);
  assert.ok(Math.hypot(calm.x, calm.z) < .001 && calm.y < -2);
  const cross = end('cross', 0);
  assert.ok(cross.x > .01 && Math.abs(cross.length() - calm.length()) < .001);
  assert.ok(end('calm', .15).z < 0 && end('calm', -.15).z > 0);
});

for (const fps of [30, 60]) test(fps + ' fps・9通りの着陸で両手が近づき、準備中は荷重が伝わらない', () => {
  const roles = {
    left: ['左翼', { side: -1 }], right: ['右翼', { side: 1 }],
    frame: ['フレーム', { ...rearCatchPoints.frame, ...rearGrips.frame }],
    tail: ['テール', { ...rearCatchPoints.tail, ...rearGrips.tail }],
  };
  const up = new Vector3(0, 1, 0);
  for (const bank of [-15, 0, 15]) for (const crosswind of [-.5, 0, .5]) {
    const crew = createRunwayCrew(groundCrewModel, vanModel.clone()), base = new Group();
    const previous = new Map(), caught = new Set();
    // Contact substeps are adaptive. Sample animation at display time.
    let nextFrame = -5;
    const run = landing(bank, { steps: 120, windField: () => ({ crosswind, headwind: 0, updraft: 0 }),
      observePose(s, phase) {
        if (phase === 'rollout' && s.t === 0) return;
        if (s.t < nextFrame - 1e-9) return;
        nextFrame += 1/fps;
        placeAircraft(base, s);
        crew.update(s, phase, s.t, base);
        if (phase !== 'rollout') return;
        const team = s.catchers;
        if (!team.frame.holding && !team.tail.holding) assert.equal(s.catcherBrakeN, 0);
        for (const [key, [label, role]] of Object.entries(roles)) {
          const runner = team[key], last = previous.get(key);
          const member = crew.group.getObjectByName(label + 'キャッチャー・' + team.station + 'm');
          assert.ok(member.getObjectByName('Torso').position.y > .5, label + ' ' + s.t);
          const target = catcherTarget(s, role, runner.target?.direct);
          let gap = 0;
          for (const [hand, p] of [['左手', target.a], ['右手', target.b]]) {
            const point = new Vector3(p.x, p.y, p.z).applyAxisAngle(up, -s.heading);
            point.x += s.right;
            point.z -= s.forward;
            gap = Math.max(gap, member.getObjectByName(hand).getWorldPosition(new Vector3()).distanceTo(point));
          }
          assert.ok(Math.abs(runner.reach - (last?.reach ?? 0)) <= 5 / fps + 1e-6);
          if (runner.holding) {
            assert.equal(runner.reach, 1);
            assert.ok(gap < .01, label + ' ' + gap);
            // At 30 fps the runner can cover 20 cm in the last frame.
            if (!last?.holding) assert.ok(last?.gap < (fps === 30 ? .10 : .03), label + ' ' + last?.gap);
            caught.add(key);
          } else if (!role.gripY) assert.equal(Math.abs(runner.verticalN), 0);
          previous.set(key, { gap, reach: runner.reach, holding: runner.holding });
        }
      } });
    assert.equal(run.outcome, '停止');
    assert.equal(caught.size, 4);
  }
});
