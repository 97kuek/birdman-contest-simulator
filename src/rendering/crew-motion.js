import * as THREE from 'three';

// Scratch vectors keep bone animation allocation-free.
const axis = new THREE.Vector3(), bend = new THREE.Vector3(), joint = new THREE.Vector3();
const segment = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
const flex = new THREE.Quaternion();

function placeBone(mesh, start, end, length) {
  segment.subVectors(end, start);
  mesh.position.copy(start);
  mesh.scale.y = segment.length() / length;
  mesh.quaternion.setFromUnitVectors(down, segment.normalize());
}

function reach(limb, from, to, pole) {
  axis.subVectors(to, from);
  const distance = Math.max(0.001, axis.length());
  axis.divideScalar(distance);
  const upper = limb.length, lower = limb.lowerLength;
  const span = THREE.MathUtils.clamp(distance, Math.abs(upper - lower) + 0.001, upper + lower - 0.0001);
  const along = (upper * upper - lower * lower + span * span) / (2 * span);
  bend.copy(pole).addScaledVector(axis, -pole.dot(axis)).normalize();
  joint.copy(from).addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along)));
  placeBone(limb.upper, from, joint, upper);
  placeBone(limb.lower, joint, to, lower);
  limb.end.position.copy(to);
}

const start = new THREE.Vector3(), pole = new THREE.Vector3(), forward = new THREE.Vector3(0,0,-1);

// Rotate the clavicle up and slightly forward before solving the elbow.
// Use the same pivot in both pelvis passes and in the final reach.
function shoulder(arm, torso, target) {
  start.set(arm.sign * .186, .45, 0).applyMatrix4(torso.matrix);
  const lift = smoothstep(target.y - start.y, -.12, .42);
  if (lift) start.set(arm.sign * (.186 - .012*lift), .45 + .052*lift, -.021*lift)
    .applyMatrix4(torso.matrix);
}

export function reachHand(arm, torso, target, limitReach = false, hold = 0, clap = 0) {
  shoulder(arm, torso, target);
  // While approaching a moving grip the hand may still be out of range.
  // Stop at extension instead of lengthening the forearm to meet the target.
  if (limitReach) {
    segment.subVectors(target, start);
    const reach = arm.length + arm.lowerLength - .0001;
    const distance = segment.length();
    if (distance > reach) {
      // The shoulder girdle can follow an overhead grip a little even
      // with the foot planted. Keep both arm segment lengths fixed.
      segment.divideScalar(distance);
      start.addScaledVector(segment, Math.min(.025 * hold, distance - reach));
      target.copy(start).addScaledVector(segment, reach);
    }
  }
  // Under an overhead spar the elbows flare out, away from the temples.
  // Blend back to a trailing elbow as the pushers release the aircraft.
  const lift = hold * smoothstep(target.y-start.y,.19,.33);
  const relaxed = smoothstep(start.y - target.y, .14, .50);
  pole.set(
    arm.sign * (.42 - .30 * relaxed + .78 * lift - .72 * clap),
    -1 + .58 * relaxed + .82 * lift,
    .38 + .62 * relaxed - .82 * lift
  );
  // When bracing against the pod, the elbow must clear the rotated rib
  // cage. Keep it outside the shoulder line as the chest turns inboard.
  const crossBody = smoothstep(-arm.sign * (target.x-start.x), .24, .44);
  pole.x += arm.sign * 1.48 * crossBody;
  pole.z -= .69 * crossBody;
  reach(arm, start, target, pole);
  // Swing from the lateral rest direction. A shortest arc starting
  // straight down would flip the sleeve as the humerus passes vertical.
  if(arm.upper.geometry?.attributes.skinWeight || arm.upper.layers.mask===0){
    segment.subVectors(arm.lower.position,start).normalize();
    arm.upper.quaternion.setFromUnitVectors(axis.set(arm.sign,0,0),segment);
    arm.upper.rotateZ(arm.sign*Math.PI/2);
    // Transport the sleeve frame through the bend. Solving each from
    // world down introduced a half-turn through the elbow overhead.
    axis.subVectors(target,arm.lower.position).normalize();
    arm.lower.quaternion.copy(arm.upper.quaternion).premultiply(flex.setFromUnitVectors(segment,axis));
  }
  // Rotate the metacarpals with the forearm as the runner releases the grip.
  segment.subVectors(target, arm.lower.position).normalize();
  arm.end.quaternion.setFromUnitVectors(forward, segment);
  // Twist around the finger axis. The palm faces the thigh at rest.
  arm.end.rotateZ(-arm.sign * 1.45 * relaxed);
}

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const cycle = 2 * Math.PI;
const stand = [0, .827, 0, -.045, 0, 0, .025, 0, 0, -.218, .755, -.084, .218, .755, -.084];
const pose = new Float64Array(stand.length), layer = new Float64Array(stand.length);

// Cubic Hermite interpolation with centred velocities. In cyclic takes
// the last key duplicates the first. One-shot poses come to rest instead.
function sampleClip(frames, fraction, values, loop = false) {
  const end = frames.length - 1;
  const at = clamp(fraction, 0, 1) * end;
  const i = Math.min(end - 1, Math.floor(at)), t = at - i;
  const a = frames[i], b = frames[i + 1];
  const prev = frames[i ? i - 1 : loop ? end - 1 : 1];
  const next = frames[i + 1 < end ? i + 2 : loop ? 1 : end - 1];
  const mix = t * t * (3 - 2 * t);
  const out = .5 * t * (1 - t) ** 2, into = .5 * t * t * (t - 1);
  for (let k = 0; k < values.length; k++) {
    values[k] = lerp(a[k], b[k], mix) + out * (b[k] - prev[k]) + into * (next[k] - a[k]);
  }
}

export function resetRunner(member, travelYaw = member.root.rotation.y) {
  member.travelYaw = travelYaw;
  member.stride = member.phase / cycle;
  member.previousFootfall = Math.floor(2 * member.stride);
  member.lastRoot ??= new THREE.Vector3();
  member.lastRoot.copy(member.root.position);
  for (const leg of member.legs) {
    leg.release ??= new THREE.Vector3();
    leg.contact ??= new THREE.Vector3();
    leg.ankle ??= new THREE.Vector3();
    leg.planted = false;
    leg.hasContact = false;
  }
  for (const arm of member.arms) {
    arm.freeHand ??= new THREE.Vector3();
    arm.grip ??= new THREE.Vector3();
  }
}

// Local sole contact points in the Blender shoe (forward is -Z). Roll
// through the heel and toe without translating the supporting tread.
const heel = .07424, toe = -.15424, soleDepth = .078;
const pivotOffset = new THREE.Vector3();
function placeFoot(leg, x, z, yaw, slopeAft, slopeRight, pitch, lift) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const along = slopeAft * c + slopeRight * s;
  const across = slopeRight * c - slopeAft * s;
  const groundPitch = -Math.atan(along);
  const roll = Math.atan(across * Math.cos(groundPitch));
  leg.end.rotation.set(groundPitch, yaw, roll, 'YXZ');
  const pivot = pitch < 0 ? toe : heel;
  const sin = Math.sin(pitch), shift = 1 - Math.cos(pitch);
  pivotOffset.set(0, pivot * sin - soleDepth * shift, pivot * shift + soleDepth * sin)
    .applyQuaternion(leg.end.quaternion);
  const height = soleDepth * Math.hypot(1, slopeAft, slopeRight) + z * slopeAft + x * slopeRight;
  leg.ankle.set(x, height + lift, z).add(pivotOffset);
  leg.end.rotateX(pitch);
}

// Retarget the Blender poses in local metres. The feet follow travel across
// the runway (also sideways when a starter faces the frame). During support,
// keep a point of the sole anchored while the hips move past it.
export function poseRunner(member, speed, dt, action, progress, weight, slopeAft = 0, slopeRight = 0, hold = 0, carrying = false, gesture = null) {
  const { root, torso, head } = member;
  const run = smoothstep(speed, .03, 3.5);
  const dx = root.position.x - member.lastRoot.x, dz = root.position.z - member.lastRoot.z;
  const distance = Math.hypot(dx, dz);
  if (distance > 1e-6) member.travelYaw = Math.atan2(-dx,-dz);
  const yaw = root.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
  const alongX = Math.sin(yaw - member.travelYaw);
  const alongZ = -Math.cos(yaw - member.travelYaw);
  const highGrip = hold && Math.min(member.arms[0].grip.y, member.arms[1].grip.y) > 1.40;
  // Shorten the stride when shuffling sideways beneath a moving wing.
  const sideways = action === 'Catch' ? Math.abs(alongX) : 0;
  // Full stride, not a single step. A pair on the gangway takes shorter
  // steps than the unladen pilot, but doesn't jog under a moving spar.
  const strideLength = carrying ? 1.24 - .16 * sideways :
    .54 + (highGrip ? 1.06 : 1.44) * smoothstep(speed, 0, 3.5) * (1 - .32 * sideways);
  const walking = smoothstep(speed, 0, .35);
  // Convert horizontal travel to distance up the sloping approach.
  const climb = carrying ? root.position.y - member.lastRoot.y : 0;
  member.stride += Math.hypot(distance,climb) / (strideLength * member.scale);
  const phase = member.stride % 1;
  sampleClip(member.clips.Run, phase, pose, true);
  for (let i = 0; i < pose.length; i++) pose[i] = lerp(stand[i], pose[i], run);
  if (action && weight > 0) {
    // The handoff can happen at any point in a stride. Preserve the loaded
    // shoulder and torso velocity until the hands start leaving the wing.
    if (action === 'Release' && progress < .21 && hold > 0) {
      sampleClip(member.clips.Push,phase,layer,true);
      for (let i = 0; i < pose.length; i++) pose[i] = lerp(pose[i],layer[i],.9);
      weight *= smoothstep(progress,0,.21);
    }
    sampleClip(member.clips[action], progress ?? phase, layer, action === 'Push' || action === 'Run');
    for (let i = 0; i < pose.length; i++) pose[i] = lerp(pose[i], layer[i], weight);
  }
  torso.position.fromArray(pose);
  torso.rotation.set(pose[3], pose[4], pose[5]);
  head.rotation.set(pose[6], pose[7], pose[8]);
  torso.scale.y = 1;
  if (carrying) {
    // Let the loaded knee give at footfall. Move the pelvis toward the
    // planted foot before solving the shoulders, elbows and planted soles.
    // Double support lasts .09 of a stride. Transfer the weight midway
    // between heel strike and toe-off, in the direction of the planted leg.
    const shift = Math.sin((phase-.045) * cycle);
    const sway = (.031 + .022 * hold) * shift;
    torso.position.x += sway * alongZ;
    torso.position.z -= sway * alongX;
    torso.position.y -= (.019 + .024 * hold) * (1 - shift * shift);
    torso.rotation.z += .054 * shift * -alongZ;
    torso.rotation.x -= .036*hold + .018*Math.sin(2*phase*cycle-.5);
    torso.rotation.y += (.10 - .045 * hold) * Math.cos(phase * cycle);
  }
  // Weight transfer belongs upstream of both leg and shoulder IK.
  if (gesture) {
    torso.position.x += gesture.shift;
    torso.position.y -= gesture.dip;
    torso.rotation.x += gesture.lean;
    torso.rotation.y += gesture.twist;
    torso.rotation.z += gesture.roll;
  }
  let overhead = 0;
  if (hold) {
    // A high boom draws the chest upright. For a low bar, bend the knees
    // and bring the shoulder girdle over the palms before extending the arms.
    const gripHeight = (member.arms[0].grip.y + member.arms[1].grip.y) / 2;
    overhead = hold * smoothstep(gripHeight, 1.30, 1.76);
    torso.rotation.x *= 1 - .78 * overhead;
    torso.scale.y += (member.overheadStretch ?? .10) * overhead;
    for (let pass = 0; pass < 2; pass++) {
      torso.updateMatrix();
      for (const arm of member.arms) {
        shoulder(arm, torso, arm.grip);
        segment.subVectors(arm.grip, start);
        const distance = segment.length();
        const excess = Math.max(0, distance - (arm.length + arm.lowerLength) * .96);
        torso.position.addScaledVector(segment, hold * excess / Math.max(.001, distance));
      }
      torso.position.x = clamp(torso.position.x, -.17, .17);
      // The supporting leg, not the swinging foot, sets pelvic height.
      // Do not follow the raised heel upward when reaching for the spar.
      const ceiling = carrying ? .832 - .012 * Math.cos((phase-.045) * cycle * 2) : .907;
      torso.position.y = clamp(torso.position.y, .63, ceiling);
      torso.position.z = clamp(torso.position.z, -.22, .16);
    }
  }
  member.animateKit?.(dt,overhead);
  torso.updateMatrix();
  member.arms[0].freeHand.fromArray(pose, 9);
  member.arms[1].freeHand.fromArray(pose, 12);

  const support = carrying ? .59 : lerp(.60, .43, run);
  for (const leg of member.legs) {
    const { sign } = leg;
    const footPhase = (phase + (sign > 0 ? .5 : 0)) % 1;
    const stance = footPhase < support;
    const swing = clamp((footPhase - support) / (1 - support), 0, 1);
    const clearance = Math.sin(Math.PI * swing);
    // Zero slope at both ends of the airborne arc eases the foot onto the sole.
    const span = strideLength * support;
    const offset = span * (stance ? .5 - footPhase / support : smoothstep(swing, 0, 1) - .5);
    const wide = action === 'Catch' ? .032 * weight : 0;
    const footX = sign * (.106 + wide) * lerp(1, -alongZ, walking);
    const footZ = sign * ((.106 + wide) * alongX * walking + .135 * (1 - walking));
    let x = footX + alongX * offset * walking;
    let z = footZ + alongZ * offset * walking;
    const planted = stance || speed < .04;
    if (leg.hasContact && dt < .30 && distance < .72) {
      const worldX = (leg.contact.x - root.position.x) / member.scale;
      const worldZ = (leg.contact.z - root.position.z) / member.scale;
      const heldX = c * worldX - s * worldZ, heldZ = s * worldX + c * worldZ;
      if (planted && leg.planted) {
        x = heldX; z = heldZ;
      } else if (!planted) {
        // Leave the previous toe-off point continuously, even through turns.
        // When a runner brakes to match the wing, the airborne foot
        // finishes beside the hips, even if the stride phase stalls.
        const flight = lerp(1, smoothstep(swing, 0, 1), walking);
        // Carry the airborne foot with the hips from toe-off. Keeping
        // the old world anchor through swing overextends the trailing leg.
        if (leg.planted) leg.release.set(heldX, 0, heldZ);
        const landing = walking * span * .5;
        x = lerp(leg.release.x, footX + alongX * landing, flight);
        z = lerp(leg.release.z, footZ + alongZ * landing, flight);
      }
    }
    const footYaw = Math.atan2(-alongX, -alongZ) * walking;
    if (planted && (!leg.planted || !leg.hasContact || dt >= .30 || distance >= .72)) {
      leg.contactYaw = yaw + footYaw;
      leg.contact.set(root.position.x + member.scale * (c * x + s * z), 0,
        root.position.z + member.scale * (-s * x + c * z));
      leg.hasContact = true;
    }
    leg.planted = planted;
    const step = footPhase / support;
    const pitch = planted
      ? .11 * (1 - smoothstep(step, 0, .16)) - .28 * smoothstep(step, .72, 1)
      : lerp(-.28, .11, smoothstep(swing, .18, .83)) - .24 * Math.sin(cycle * swing) * clearance;
    placeFoot(leg, x, z, planted ? leg.contactYaw - yaw : footYaw, slopeAft, slopeRight,
      pitch * walking, (carrying ? .068 : .035 * walking + .19 * run) * clearance ** 2);
    start.set(sign * .094, 0, 0).applyMatrix4(torso.matrix);
    const reachLength = leg.length + leg.lowerLength - .002;
    const dx = x - start.x, dz = z - start.z;
    const hipHeight = leg.ankle.y + Math.sqrt(Math.max(0, reachLength ** 2 - dx * dx - dz * dz));
    const limit = hipHeight - (start.y - torso.matrix.elements[13]);
    // Ease into the reach constraint before the knee snaps straight.
    const soften = Math.max(0, .04 - Math.abs(torso.position.y - limit));
    torso.position.y = Math.min(torso.position.y, limit) - soften * soften / .16;
  }
  // A planted foot can lower the hips after the first reach solve.
  // Let the chest lean towards the grip without moving the planted shoe
  // or stretching a forearm. Limit the extra shoulder travel to 7 cm.
  if (hold && action === 'Catch') {
    torso.updateMatrix();
    let lean = 0, pitch = 0, roll = 0;
    for (const arm of member.arms) {
      shoulder(arm, torso, arm.grip);
      segment.subVectors(arm.grip, start);
      const excess = segment.length() - arm.length - arm.lowerLength + .005;
      if (excess <= lean) continue;
      lean = excess;
      segment.normalize();
      const angle = hold * Math.min(.07, excess) / .45;
      pitch = angle * segment.z;
      roll = -angle * segment.x;
    }
    torso.rotation.x += pitch;
    torso.rotation.z += roll;
  }
  torso.updateMatrix();
  for (const leg of member.legs) {
    start.set(leg.sign * .094, 0, 0).applyMatrix4(torso.matrix);
    // Knees and toes follow the course while the upper body turns to the boom.
    reach(leg, start, leg.ankle, pole.set(leg.sign * .065 + alongX * walking, 0, lerp(-1, alongZ, walking)));
  }
  member.lastRoot.copy(root.position);
  const footfall = Math.floor(2 * member.stride);
  const landed = footfall > member.previousFootfall;
  member.previousFootfall = footfall;
  return landed;
}
