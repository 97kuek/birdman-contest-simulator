import { isPowered } from '../domain/aircraft-kind.js';
import { grasp, turnPalm } from './crew-study/hands.js';
import { drape } from './crew-study/fabric.js';
import * as THREE from 'three';
import { LAUNCH, RAMP_LENGTH, rampAt } from '../domain/launch.js';
import { aircraftProfile } from '../domain/aircraft-profiles.js';
import { parkedWing } from '../domain/powered-launch.js';
import { sparAt, handlingStation } from '../domain/ren-wing.js';
import { createCrewMembers } from './crew-model.js';
import { braking, runnerHandoff } from '../domain/launch-crew.js';
import { deckHeight, deckRun, deckSlope } from './launch-deck.js';
import { poseRunner, reachHand, resetRunner } from './crew-motion.js';
import { createWingHandlingLine, holdLine } from './wing-handling-line.js';
import { expression, waitingFaces } from './crew-study/movement.js';

export function createLaunchCrew(model, team = 'ryukai', prepareCrew) {
  const group = new THREE.Group();
  const members = createCrewMembers(model, team);
  prepareCrew?.(members,team);
  group.name = 'プラットホームのプッシャー';
  group.add(...members.map(member => member.root));
  let previousTime = -1, previousLaunch = null;
  const target = new THREE.Vector3();
  const idle = waitingFaces(members);

  const releaseWheelAft = aircraftProfile(team).releaseWheelAft ?? 0;
  const parkedTip = isPowered(team) ? parkedWing(aircraftProfile(team)).leftTip : 0;
  const fuselageCrew = team === 'qx25';
  if (isPowered(team)) {
    for (const member of members.filter(m => m.side)) member.line = createWingHandlingLine(model, member);
  }
  const stations = {
    ryukai: [{ lateral: 3.12, aft: 1.15, y: .535, z: .565 }, { lateral: .29, aft: 1.79, y: .34, z: 1.32 }],
    qx25: [{ lateral: .58, aft: 1.31, y: .38, z: .93, grip: .23 }, { lateral: .18, aft: 1.96, y: .43, z: 1.43 }],
    ren: [{ lateral: 5.24, aft: 1.03, y: .84, z: .03 }, { lateral: .21, aft: 1.85, y: .62, z: 1.31 }],
  };
  const [sideStation, rearStation] = stations[isPowered(team) ? 'ren' : team];
  const spanRatio = isPowered(team) ? aircraftProfile(team).span / aircraftProfile('ren').span : 1;

  function update(launch, elapsed, onFootfall) {
    const time = Math.min(elapsed, launch.duration + 1.1);
    if (previousLaunch === launch && previousTime === time) return;
    idle(null);
    const reset = previousLaunch !== launch || time < previousTime;
    const dt = reset ? 0 : time - previousTime;
    previousTime = time;
    previousLaunch = launch;
    const cos = Math.cos(launch.heading), sin = Math.sin(launch.heading);
    for (const member of members) {
      // The rope crew stay aft of the wires. On an angled run the outside
      // runner must let go earlier instead of moving under a loaded wire.
      const station = member.side ? sideStation : rearStation;
      const inboard = member.side && !fuselageCrew && !member.line ? 1.65 * Math.abs(sin) : 0;
      const runner = launch.crew?.[member.side+1];
      const lateral = runner?.x ?? (member.side || 1) * (station.lateral - inboard);
      const aft = runner?.behind ?? station.aft - releaseWheelAft;
      const startX = cos * lateral - sin * aft;
      const startZ = deckRun + sin * lateral + cos * aft;
      if (reset) member.handoff = runner?.handoff ?? runnerHandoff(launch, startX, startZ);
      const handoff = member.handoff;
      const age = Math.max(0, time - handoff.at);
      const relax = THREE.MathUtils.smoothstep(age, 0, .55);
      const rolling = rampAt(launch, Math.min(time, handoff.at));
      const brakingTime = Math.min(handoff.duration, age);
      const speed = age ? Math.max(0, handoff.speed - braking * brakingTime) : rolling.speed;
      const travel = rolling.travel + brakingTime * (handoff.speed + speed) / 2;
      const x = startX + travel * launch.rightStep, z = startZ - travel * launch.forwardStep;
      member.root.position.set(x, deckHeight(z), z);
      member.root.rotation.y = -launch.heading;
      if (reset) resetRunner(member);
      const action = age ? 'Release' : 'Push';
      const weight = age ? 1 - THREE.MathUtils.smoothstep(age, .60, 1.05) : .9;
      const slope = z < deckRun ? deckSlope : 0;
      const aircraftY = launch.edgeHeight + (RAMP_LENGTH - travel) * launch.dropStep + (launch.deckClearance ?? LAUNCH.deckClearance);
      const gripY = aircraftY + station.y - member.root.position.y;
      for (const arm of member.arms) {
        const { sign } = arm;
        const gripX = member.side
          ? (fuselageCrew ? member.side * station.grip - lateral + sign * .065 : sign * .174)
          : sign * .08 - lateral;
        arm.grip.set(gripX, gripY, station.z - station.aft + 0.056).divideScalar(member.scale);
        if (runner) {
          const tip=member.side<0 ? rolling.leftTip : rolling.rightTip;
          const h=runner.up+runner.bend*tip;
          const x=member.side ? lateral+sign*.174 : sign*.08;
          const high=h*Math.cos(rolling.bank)-x*Math.sin(rolling.bank);
          const across=x*Math.cos(rolling.bank)+h*Math.sin(rolling.bank);
          const lift=high*Math.cos(rolling.pitch)-runner.z*Math.sin(rolling.pitch);
          const back=runner.z*Math.cos(rolling.pitch)+high*Math.sin(rolling.pitch);
          arm.grip.set(across-lateral,rolling.height+lift-member.root.position.y,back-aft+.056).divideScalar(member.scale);
        }
        if (member.line) holdLine(arm,member.side*.19);
      }
      // Ryukai's aft skin rises roughly 20 mm over the last 60 mm.
      // Centre the pads above it. The design rig supports the underside.
      const wingHold=member.side && !fuselageCrew && !member.line;
      if(wingHold && member.animateKit){
        for(const arm of member.arms)arm.grip.y+=runner?-.029:.007;
      }
      // On QX both hands press the same side of the tapered cowling.
      // Separate them vertically; a lateral split buries the inner wrist.
      const pod=member.side && fuselageCrew && member.animateKit;
      if(pod)for(const arm of member.arms){
        const high=-arm.sign*member.side;
        arm.grip.x=(member.side*(.238-.005*high)-lateral)/member.scale;
        arm.grip.y+=high*.064/member.scale;
      }
      // Both palms press the same side. Turn the rib cage towards the
      // grip and counter-turn the head to keep sight of the runway.
      const brace = pod ? member.side*(1-relax) : 0;
      const brake = relax*(1-THREE.MathUtils.smoothstep(age,.53,1.08));
      const load=1-THREE.MathUtils.smoothstep(time,.025,.31);
      const drive = Math.sin(Math.PI*THREE.MathUtils.smoothstep(time,0,.53));
      const unweight=Math.sin(Math.PI*THREE.MathUtils.smoothstep(age,0,.41));
      const footfall = poseRunner(member, speed, dt, action, age ? relax : null, weight, cos * slope, sin * slope, 1 - relax, false, {
        shift:.029*member.side*brake, dip:.054*load+.035*drive+.061*brake-.018*unweight,
        lean:-.056*load-.113*drive+.154*brake-.07*unweight, twist:.13*member.side*brake+.66*brace,roll:-.06*member.side*brake,
      });
      if (footfall && speed > .1 && Number.isFinite(elapsed)) onFootfall?.(member.side, member.previousFootfall);

      for (const arm of member.arms) {
        const lag=arm.sign===(member.side||1)?.045:0;
        const follow=THREE.MathUtils.smoothstep(age,lag,.48+lag);
        target.copy(arm.grip).lerp(arm.freeHand, follow);
        target.y+=.066*unweight*(1+.28*arm.sign);
        target.z-=.095*unweight;
        target.x += arm.sign*(.12+.065*arm.sign*member.side)*brake;
        target.z -= .14*brake;
        reachHand(arm, member.torso, target, relax===1, 1-relax);
        // Finger pressure falls away before the wrists leave the airframe.
        const release=THREE.MathUtils.smoothstep(age,lag,lag+.112);
        const recover=THREE.MathUtils.smoothstep(age,.28,.84);
        const grip=member.line ? .94 : wingHold || pod ? .082 : .64;
        grasp(arm,grip*(1-release)+.32*recover, .22+.64*release-.65*recover,
          0, Math.sin(Math.PI*release)+.28*recover);
        if(pod)turnPalm(arm,1-relax,0,-member.side*.21,-member.side*Math.PI/2);
        else if(wingHold && runner)turnPalm(arm,1-relax,rolling.pitch,arm.sign*.11,arm.sign*Math.PI);
        else if(!member.line)turnPalm(arm,1-relax, .32,arm.sign*.11);
      }
      drape(member,time,speed/8);
      // Stabilise the gaze against the forward lean. Wing runners glance
      // inboard at release, then follow the aircraft out over the lake.
      const glance = member.side * (.12 + .27 * Math.sin(Math.PI*relax));
      member.head.rotation.y += glance * (1-relax) - .51*brace;
      member.head.rotation.x += .33 * (-member.torso.rotation.x - member.head.rotation.x) + .12 * relax;
      member.gaze = member.head.rotation.x;
      const watch=THREE.MathUtils.smoothstep(age,.31,.96);
      member.head.rotation.x+=.116*watch;
      expression(member.head, -glance*(1-watch), -.25*load+.42*watch,undefined,.28*unweight);
      if (member.line) {
        // On the Nagoya TT the loose end leaves with the wing.
        if (team === 'nagoya') {
          member.line.mesh.visible = time <= handoff.at;
          if (!member.line.mesh.visible) continue;
        }
        const tip = (member.side < 0 ? rolling.leftTip : rolling.rightTip) ?? parkedTip;
        target.set((member.side * handlingStation * spanRatio - lateral) / member.scale,
          (aircraftY + sparAt(handlingStation, tip) - member.root.position.y) / member.scale, -station.aft / member.scale);
        member.line.pose(target, relax, speed);
      }
    }
  }

  function answer(wing, seconds) {
    idle(null);
    const side = wing === 'left' ? -1 : wing === 'right' ? 1 : 0;
    const nod = Math.sin(Math.PI * THREE.MathUtils.smoothstep(seconds, 0, .44)) ** 2;
    for (const member of members) {
      member.head.rotation.x = member.gaze - (side && member.side === side ? .34 * nod : 0);
    }
  }
  return { group, members, update, answer, idle };
}
