import { MathUtils, Vector3 } from 'three';
import { aircraftProfile } from '../../domain/aircraft-profiles.js';
import { limitBodyShift } from '../../domain/pilot-shift.js';
import { hipLimit, pronePose, runningHipOffset, torsoFraction } from '../../domain/trainer-pilot.js';
import { boardingTime, pilotJumpLift, poseLaunchLegs } from './pilot-launch.js';
import { armSolver } from './pilot-arm.js';
import { matchingParts } from './model.js';

// The edited shoulder sockets, hand grips, knees and ankles are rig datums.
// Use the same two-link IK during a live launch and while seeking the replay.
export function bindGliderPilot(aircraft, id) {
  const ryukai = id === 'ryukai';
  const pilot = aircraft.getObjectByName('pilot');
  const torso = pilot.getObjectByName(ryukai ? 'pilot-torso' : 'qx-pilot-torso');
  const moving = pilot.getObjectByName('pilot-weight-shift');
  const eye = pilot.getObjectByName('pilot-eye');
  const eyeRest = eye.position.y;
  const restHeight = torso.position.y;
  const neutralHeight = pronePose(0).shoulder[1];
  const clearance = aircraftProfile(id).deckClearance;
  const legs = matchingParts(pilot, 'pilot-hip').map(hip => {
    const knee = hip.getObjectByName('pilot-knee');
    const shoe = knee.getObjectByName('ankle');
    const length = p => Math.hypot(p.position.y, p.position.z);
    const angle = p => Math.atan2(-p.position.y, p.position.z);
    return { hip, knee, shoe, side: Math.sign(hip.position.x), thighLength: length(knee),
      calfLength: length(shoe), thighAxis: angle(knee), calfAxis: angle(shoe),
      standingHip: hip.userData.standingHip, soleHeight: hip.userData.soleHeight, footAngle: hip.userData.footAngle,
      rest: { aft:hip.position.z, height: hip.position.y, hip: hip.rotation.x, knee: knee.rotation.x, shoe: shoe.rotation.x } };
  });
  const [sockets, grips, uppers, lowers] = ['shoulder-socket', 'grip-center', 'upper-arm', 'forearm']
    .map(name => matchingParts(pilot, name));
  const upperLength = ryukai ? .238 : .265, lowerLength = ryukai ? .200 : .25;
  const shoulder = new Vector3(), bend = new Vector3();
  const poseArm = armSolver(new Vector3(0, 0, 1), !ryukai);
  const hands=matchingParts(pilot,ryukai?'pilot-grip-skin':'hand');
  function poseArms() {
    torso.updateMatrix();
    // Tuck elbows as the pilot pulls back against the fixed handles.
    const pull = moving.position.z / (ryukai ? hipLimit : .14);
    for (const [i, socket] of sockets.entries()) {
      shoulder.copy(socket.position).applyMatrix4(torso.matrix).add(moving.position);
      const wrist = grips[i].position, side = Math.sign(socket.position.x);
      if (ryukai) bend.set(-side*(.17+.12*pull), 1, 0);
      else bend.set(side*(.26-.10*pull), -.8, .5);
      poseArm(uppers[i], lowers[i], shoulder, wrist, bend, upperLength, lowerLength);
      const sleeve=uppers[i].morphTargetInfluences;
      if(sleeve){
        const span=shoulder.distanceTo(wrist)/(upperLength+lowerLength);
        sleeve[0]=1-MathUtils.smoothstep(span,.4,.98);
      }
    }
    const tension=MathUtils.clamp(.19+.58*Math.abs(pull)+3*Math.abs(torso.rotation.x),0,1);
    for(const hand of hands)if(hand.morphTargetInfluences)hand.morphTargetInfluences[0]=tension;
  }
  pilot.userData.setBodyOffset = metres => {
    moving.position.z = ryukai ? limitBodyShift(metres) : MathUtils.clamp(metres, -.14, .14);
    poseArms();
  };
  return (sample, weight) => {
    // The trainer keeps the authored limb lengths and hand anchors.
    // Apply the change in ankle-to-hip reach, not a second body shift.
    const trainer=aircraft.userData.trainer;
    const travel=moving.position.z;
    // Neck extension over the supports follows the actual torso travel.
    // No camera-only offset or integrated motion that could drift on seek.
    eye.position.y=eyeRest+.085*travel*(1-weight);
    const pose=trainer && pronePose(travel);
    const torsoWeight=trainer ? torsoFraction(boardingTime(sample)) : weight;
    if(trainer) {
      // Shoulder clearance is shorter on this rig than on the drawing.
      torso.position.z=Math.min(hipLimit-travel,torsoWeight*hipLimit);
      for(const leg of legs) leg.hip.position.z=leg.rest.aft+runningHipOffset*torsoWeight;
    }
    torso.rotation.x = .13 * torsoWeight;
    const rise=trainer ? pose.shoulder[1]-neutralHeight : 0;
    torso.position.y = restHeight + rise - (ryukai ? .042 : .063) * torsoWeight + pilotJumpLift(torsoWeight);
    poseLaunchLegs(legs, sample, weight, clearance, trainer ? pose.slip-travel : 0, trainer);
    poseArms();
  };
}
