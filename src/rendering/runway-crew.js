import * as THREE from 'three';
import { runwayLine, sparAt } from '../domain/ren-wing.js';
import { CRUISE_AIRCRAFT } from '../domain/powered-cruise.js';
import { catcherTarget, rearGrips, rearPalm, boomFacing, rearScale } from '../domain/runway-grip.js';
import { catcherStations, waitingCatcher, wingGripSpan, rearCatchPoints } from '../domain/runway-support.js';
import { createCrewMembers, waitingCrewModel } from './crew-model.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { createWingHandlingLine, createLandingLine } from './wing-handling-line.js';
import { createRunwaySupportCar } from './runway-support-car.js';

const { clamp, smoothstep } = THREE.MathUtils;
const boomHeight = CRUISE_AIRCRAFT.ren.shaftHeight;
function wingRole(side, span, aft) {
  return {
    name: side < 0 ? '左翼' : '右翼', key: side < 0 ? 'left' : 'right', wing: true,
    side, right: side * span, aft, offset: 0,
  };
}
const tail = { name: 'テール', key: 'tail', ...rearCatchPoints.tail, ...rearGrips.tail };
const catcherRoles = [
  wingRole(-1, wingGripSpan, .28),
  { name: 'フレーム', key: 'frame', ...rearCatchPoints.frame, ...rearGrips.frame },
  tail, wingRole(1, wingGripSpan, .28),
];
const frameStarters = [-1, 1].map(side => ({
  name: side < 0 ? '左フレーム' : '右フレーム', side, right: side * .28,
  aft: 2.08, gripY: boomHeight, gripZ: 1.92, boom: true,
}));
const starterRoles = [wingRole(-1, runwayLine.station, .45), ...frameStarters, tail, wingRole(1, runwayLine.station, .45)];
const target = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0), localGrip = new THREE.Matrix4();

function poseMember(member, speed, dt, hold, modelBase, action, progress, weight = 0, palms) {
  const { role, root } = member;

  if (hold && !role.wing) {
    root.updateMatrix();
    localGrip.copy(root.matrix).invert().multiply(modelBase.matrix);
  }
  if (hold) {
    for (const arm of member.arms) {
      const { sign, grip } = arm;
      if (!role.wing) grip.set(...rearPalm(role, sign)).applyMatrix4(localGrip);
      else if (palms) grip.copy(sign < 0 ? palms[0] : palms[1]);
      else grip.set(sign * .07, 1.33 + sign * .035, -.26);
      if (action === 'Catch' && hold < 1) {
        // Aim from a neutral shoulder while running. A distant target must
        // not move the hips or stretch the arm before the last stride.
        shoulder.set(sign * .186, 1.27, 0);
        grip.sub(shoulder).clampLength(0, arm.length + arm.lowerLength + .13 * hold).add(shoulder);
      }
    }
  }
  poseRunner(member, speed, dt, action, progress, weight, 0, 0, hold);
  for (const arm of member.arms) {
    const sign = arm.sign;
    target.copy(arm.freeHand);
    if (hold) {
      target.lerp(arm.grip, hold);
      if (hold >= 1) (arm.lastGrip ??= new THREE.Vector3()).copy(target);
    } else if (action === 'Release' && arm.lastGrip) {
      // Recoil relative to the departing runner. The aircraft continues ahead.
      target.lerp(arm.lastGrip, 1 - smoothstep(progress, 0, .45));
    }
    reachHand(arm, member.torso, target, action === 'Catch', hold);
    arm.end.rotation.set(-.15 * (1 - hold), sign * (role.wing ? .90 : .48) * hold, sign * .19 * hold);
  }
}

export function wingLineAnchor(target, sample, station, modelBase) {
  const side = station < 0 ? 'left' : 'right';
  const height = sparAt(station, sample.wing?.[side + 'Tip'] ?? 0);
  return target.set(station, height, 0).applyMatrix4(modelBase.matrix);
}

function runnerLineAnchor(member, sample, station, modelBase) {
  wingLineAnchor(target, sample, station, modelBase);
  return target.sub(member.root.position).applyAxisAngle(up, -member.root.rotation.y).divideScalar(member.scale);
}

function wrappedAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function move(member, x, forward, seconds, turn, gripHeading = 0, gripWeight = 0) {
  const position = member.root.position;
  const dx = x - position.x, df = forward + position.z;
  const distance = Math.hypot(dx, df);
  if (turn) {
    const course = distance > .001 ? -Math.atan2(dx, df) : member.root.rotation.y;
    const heading = course + gripWeight * wrappedAngle(gripHeading - course);
    member.root.rotation.y += clamp(wrappedAngle(heading - member.root.rotation.y), -5 * seconds, 5 * seconds);
  }
  position.set(x, 0, -forward);
  return seconds ? distance / seconds : 0;
}

export function createRunwayCrew(crewModel, van) {
  const group = new THREE.Group();
  group.name = '富士川の地上班';
  const members = createCrewMembers(crewModel, 'ren', starterRoles.length + catcherRoles.length * catcherStations.length);
  const starters = members.slice(0, starterRoles.length), catchers = members.slice(starterRoles.length);
  const car = createRunwaySupportCar(van);
  group.add(...members.map(member => member.root), car.group);
  const lines = {
    left: { side: -1, ...createLandingLine(crewModel, group, -1) },
    right: { side: 1, ...createLandingLine(crewModel, group, 1) },
  };
  const lineList = Object.values(lines);
  const waitingModels = new Map();
  for (const [i, member] of members.entries()) {
    const catcherIndex = i - starterRoles.length;
    const role = catcherIndex < 0 ? starterRoles[i] : catcherRoles[catcherIndex % catcherRoles.length];
    member.role = role;
    if (catcherIndex >= 0 || !role.wing) {
      member.scale = catcherIndex >= 0 ? (role.wing ? 1 : rearScale) : member.scale * rearScale;
      member.root.scale.setScalar(member.scale);
    }
    for (const arm of member.arms) arm.end.name = arm.sign < 0 ? '左手' : '右手';
    member.root.name = role.name + (catcherIndex < 0 ? 'スターター' : 'キャッチャー');
    if (catcherIndex < 0) {
      if (role.wing) member.line = createWingHandlingLine(crewModel, member);
      continue;
    }
    member.station = catcherStations[Math.floor(catcherIndex / catcherRoles.length)];
    member.root.name += '・' + member.station + 'm';
    resetRunner(member);
    poseMember(member, 0, 0, 0);
    if (!waitingModels.has(member.phase)) waitingModels.set(member.phase, waitingCrewModel(member));
    member.waiting = waitingModels.get(member.phase).clone();
    member.waiting.name = member.root.name + '・待機';
    member.waiting.scale.copy(member.root.scale);
    group.add(member.waiting);
  }

  let last, wingRelease, initialForward, carSpeed = 0;
  let starterRight, starterHeading;
  function reset(sample) {
    initialForward = sample.forward;
    starterRight = sample.right;
    starterHeading = sample.heading;
    wingRelease = null;
    for (const member of starters) {
      const { right, aft, wing, side } = member.role;
      member.root.position.set(right, 0, -(sample.forward - aft));
      member.root.rotation.y = wing ? 0 : side * .92;
    }
    for (const member of catchers) {
      const { side, offset } = member.role;
      const waiting = waitingCatcher(member.station, side, offset, sample.forward);
      member.root.position.set(waiting.right, 0, -waiting.forward);
      member.root.rotation.y = side * Math.PI * .55;
      member.waiting.position.copy(member.root.position);
      member.waiting.rotation.copy(member.root.rotation);
      member.root.visible = false;
      member.waiting.visible = true;
    }
    for (const member of members) {
      resetRunner(member);
      member.catchAge = 0;
      member.releaseAnchor = null;
      for (const arm of member.arms) arm.lastGrip = null;
    }
    // Rear bumper just inside the south threshold, aligned behind the aircraft.
    car.group.position.set(0, 0, -2.7);
    car.group.rotation.y = 0;
    carSpeed = 0;
  }

  function depart(sample, elapsed, dt, modelBase) {
    if (!wingRelease && sample.liftOffAt != null) {
      const at = Math.min(sample.liftOffAt + runwayLine.releaseDelay, sample.touchdownAt ?? Infinity);
      if (elapsed >= at) {
        // Interpolate the release station even when a tab skips the entire
        // takeoff. Both the animated hands and the call use this same event.
        const fraction = clamp((at - sample.liftOffAt) / Math.max(.001, sample.t - sample.liftOffAt), 0, 1);
        wingRelease = { at, speed: sample.groundSpeed, forward: sample.liftOffForward + (sample.forward - sample.liftOffForward) * fraction };
      }
    }
    if (!wingRelease && sample.liftOffAt == null && sample.starterReleasedAt != null && sample.groundSpeed < .05) {
      wingRelease = { at: elapsed, speed: 0, forward: sample.forward };
    }
    if (!wingRelease || elapsed - wingRelease.at <= dt && dt < .5) {
      starterRight = sample.right;
      starterHeading = sample.heading;
    }
    const cos = Math.cos(starterHeading), sin = Math.sin(starterHeading);
    const release = wingRelease?.forward;
    const free = release != null;
    const age = free ? Math.max(0, elapsed - wingRelease.at) : 0;
    const relax = smoothstep(age, 0, .65);
    const coast = (wingRelease?.speed ?? 0) * 1.1 * (1 - Math.exp(-age / 1.1));
    const follow = Math.min(Math.max(0, sample.forward - (release ?? sample.forward)),
      5.8 * Math.min(age, 16) + 4 * (1 - Math.exp(-Math.max(0, age - 16))));
    for (const member of starters) {
      const { side, right: x, aft, wing } = member.role;
      const along = (free ? (wing ? follow : coast) : 0) - aft;
      const outward = wing ? Math.min(5.8, age * .68) : Math.min(19 - Math.abs(x), Math.max(0, age - .35) * 2.7);
      const lateral = x + side * outward;
      const right = starterRight + lateral * cos + along * sin;
      const forward = (release ?? sample.forward) - lateral * sin + along * cos;
      if (!free) member.root.rotation.y = -starterHeading + (wing ? 0 : side * .92);
      const speed = move(member, right, forward, dt, free);
      const action = free ? 'Release' : 'Push';
      const weight = free ? 1 - smoothstep(age, .50, .90)
        : (member.role === tail ? .25 : .53 + .47 * smoothstep(sample.starterForceN, 0, 90));
      poseMember(member, speed, dt, free ? 0 : 1, modelBase, action, free ? relax : null, weight);
      if (wing) {
        member.line.mesh.visible = !free || age < .55;
        if (member.line.mesh.visible) {
          if (!free || !member.releaseAnchor) {
            (member.releaseAnchor ??= new THREE.Vector3()).copy(runnerLineAnchor(member, sample, x, modelBase));
          }
          member.line.pose(member.releaseAnchor, smoothstep(age, 0, .55), speed);
        }
      }
    }
  }

  function approach(sample, dt, modelBase) {
    for (const member of catchers) {
      const { side, offset, key } = member.role;
      const waiting = waitingCatcher(member.station, side, offset, sample.forward);
      const runner = sample.catchers?.station === member.station ? sample.catchers[key] : null;
      const position = runner ?? waiting;
      const speed = move(member, position.right, position.forward, dt, true);
      member.root.visible = Boolean(runner) || waiting.jogging;
      member.waiting.visible = !member.root.visible;
      member.waiting.position.copy(member.root.position);
      if (member.root.visible) poseMember(member, speed, dt, 0, modelBase);
    }
  }
  // The rollout supplies the same four runners that exert forces on the aircraft.
  const palms = [new THREE.Vector3(), new THREE.Vector3()];
  function receive(sample, dt, modelBase) {
    const team = sample.catchers;
    const c = Math.cos(sample.heading), s = Math.sin(sample.heading);
    for (const member of catchers) {
      const { role, root, waiting } = member;
      root.visible = member.station === team.station;
      waiting.visible = !root.visible;
      if (!root.visible) {
        waiting.position.copy(root.position);
        continue;
      }
      const { side, key } = role;
      const { right, forward, holding, reach = 0 } = team[key];
      // Reserve the last tenth of the approach for closing the hands.
      const reaching = holding ? 1 : smoothstep(reach, 0, .9);
      const gripHeading = -sample.heading + (role.wing ? 0 : side * boomFacing);
      const speed = move(member, right, forward, dt, true, gripHeading, reaching);
      member.catchAge = holding ? member.catchAge + dt : 0;
      if (role.wing && reaching) {
        const grip = catcherTarget(sample, role, team[key].target?.direct);
        const dx = sample.right - right, dz = forward - sample.forward;
        for (let i = 0; i < 2; i++) {
          const p = i ? grip.b : grip.a;
          palms[i].set(dx + c * p.x - s * p.z, p.y, dz + s * p.x + c * p.z)
            .applyAxisAngle(up, -root.rotation.y).divideScalar(member.scale);
        }
      }
      const absorb = clamp(member.catchAge / .65, 0, 1);
      // Leave the final few millimetres for closing the hands.
      poseMember(member, speed, dt, holding ? 1 : reaching * .995, modelBase, 'Catch', absorb,
        holding ? .65 + .35 * smoothstep(speed, .1, 2) : reaching, palms);
      if (role.wing) lines[key].member = member;
    }
  }

  function updateLines(sample, modelBase, weather) {
    for (const line of lineList) {
      const { member, side } = line;
      const anchor = wingLineAnchor(target, sample, side * wingGripSpan, modelBase);
      line.pose(anchor, sample, weather, member, member && sample.catchers[member.role.key]);
      line.member = null;
    }
  }

  function followCar(sample, phase, dt) {
    if (dt <= 0) return;
    // Stay behind the tail on the aircraft's track. Keep the rear team and
    // the waiting catchers clear even if the aircraft stops just after launch.
    const collecting = phase === 'landed' && sample.catchers?.tail.holding && sample.catchers?.frame.holding;
    const gap = collecting ? 20 : initialForward - 2.7;
    const desiredX = clamp(sample.right, -12.5, 12.5);
    let desiredForward = sample.forward - gap;
    for (const member of members) {
      const here = member.root.position;
      if (Math.abs(here.x - desiredX) < 2.4 && -here.z > -car.group.position.z)
        desiredForward = Math.min(desiredForward, -here.z - 4.5);
    }
    const room = Math.max(0, desiredForward + car.group.position.z);
    // Match the aircraft on the runway. After the crew secure the stationary
    // plane the driver can approach at walking speed, still behind the tail.
    const targetSpeed = collecting ? Math.min(1.6, room / 1.2) : Math.min(11, sample.groundSpeed + room / 2);
    const nextSpeed = carSpeed + clamp(targetSpeed - carSpeed, -2.4 * dt, 1.8 * dt);
    const step = Math.min(room, (carSpeed + nextSpeed) * .5 * dt);
    // Steer towards a point ahead on the runway. Turning the aircraft's
    // rudder must not swivel a camera mounted in a separate vehicle.
    if (step > 0) {
      const yawGoal = -clamp(Math.atan2(desiredX - car.group.position.x, 18), -.22, .22);
      const yawLimit = Math.min(dt * .14, step * .035);
      car.group.rotation.y += clamp(yawGoal - car.group.rotation.y, -yawLimit, yawLimit);
    }
    const dx = -Math.tan(car.group.rotation.y) * step;
    car.group.position.x = clamp(car.group.position.x + dx, -12.5, 12.5);
    car.group.position.z -= step;
    carSpeed = Math.hypot(step, dx) / dt;
    car.setDistance(-car.group.position.z, carSpeed);
  }

  function update(sample, phase, elapsed, modelBase, weather = 'calm') {
    if (phase === 'ready' || last == null || elapsed < last) {
      reset(sample);
      last = elapsed;
    }
    const dt = Math.max(0, elapsed - last);
    last = elapsed;
    modelBase.updateMatrix();
    depart(sample, elapsed, dt, modelBase);
    if (phase === 'roll' || phase === 'flight') approach(sample, dt, modelBase);
    if (phase === 'landed' || phase === 'rollout') receive(sample, dt, modelBase);
    updateLines(sample, modelBase, weather);
    followCar(sample, phase, dt);
  }
  function answer(wing, seconds) {
    const responding = wing === 'left' ? -1 : wing === 'right' ? 1 : 0;
    const nod = Math.sin(Math.PI * Math.min(1, seconds / .48)) ** 2;
    for (const member of starters) {
      if (member.role.wing && member.role.side === responding) member.head.rotation.x += .22 * nod;
    }
  }
  return { group, update, answer, supportCar: car.group,
    get supportCarSpeed() { return carSpeed; }, get wingFollowersReleased() { return Boolean(wingRelease); } };
}
