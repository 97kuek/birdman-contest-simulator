import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { propTurnsPerCrank } from '../../domain/ren-drive.js';
import { aircraftProfile } from '../../domain/aircraft-profiles.js';
import { bindPropellerExposure } from './propeller-exposure.js';
import { dressCyclist } from './cyclist-detail.js';
import { armSolver } from './pilot-arm.js';
import { matchingParts } from './model.js';
import { bindTyre } from './tyre.js';
import { paintedParts } from '../painted-parts.js';
import { bindWingFlex } from './wing-flex.js';
import { strutFairings } from './strut-fairing.js';
import { cowlDetail, fitRenShell } from './ren-shell.js';
import { spinnerCuff } from './cabin-finish.js';

function bindPedals(root) {
  const crank = root.getObjectByName('pedal-crank');
  const [pedals, hips, thighs, calves, knees, ankles] = [
    'pedal', 'cycling-hip', 'cycling-thigh', 'cycling-calf', 'cycling-knee', 'cycling-ankle',
  ].map(name => matchingParts(root, name));
  // The shoe is fixed to the pedal. Resolve the ankle datum once per rig.
  const offsets = ankles.map((ankle, i) => pedals[i].worldToLocal(ankle.getWorldPosition(new THREE.Vector3())));
  const meanPitch = (pedals[0].rotation.x + pedals[1].rotation.x) / 2;
  const legs = pedals.map((pedal, i) => ({
    pedal, hip: hips[i].position, thigh: thighs[i], calf: calves[i], knee: knees[i], offset: offsets[i],
    pitchAmplitude: pedal.rotation.x - meanPitch,
  }));
  const foot = new THREE.Vector3(), delta = new THREE.Vector3(), bendDirection = new THREE.Vector3();
  const thighAxis = new THREE.Vector3(), shinAxis = new THREE.Vector3();
  const x = new THREE.Vector3(), z = new THREE.Vector3(), basis = new THREE.Matrix4();
  function orient(bone, axis) {
    // Use the bone roll authored in Blender, keeping the patella facing away from the seat.
    z.set(0, -axis.z, axis.y).normalize();
    x.crossVectors(axis, z);
    bone.quaternion.setFromRotationMatrix(basis.makeBasis(x, axis, z));
  }
  let lastAngle;
  return crankAngle => {
    if (crankAngle === lastAngle) return;
    lastAngle = crankAngle;
    // The top of the crank moves toward the nose (-Z). The pedal bearing
    // lets the shoe pitch gently instead of turning over with the crank.
    crank.rotation.x = -crankAngle;
    crank.updateMatrix();
    const phase = Math.cos(crankAngle);
    for (const { pedal, hip, thigh, calf, knee, offset, pitchAmplitude } of legs) {
      pedal.rotation.x = crankAngle + meanPitch + pitchAmplitude * phase;
      // Solve in pilot space even when the aircraft is far from the origin.
      pedal.updateMatrix();
      foot.copy(offset).applyMatrix4(pedal.matrix).applyMatrix4(crank.matrix);
      delta.subVectors(foot, hip);
      const span = delta.length();
      const femur = thigh.userData.jointLength, tibia = calf.userData.jointLength;
      const along = (femur ** 2 - tibia ** 2 + span ** 2) / (2 * span);
      const bend = Math.sqrt(Math.max(0, femur ** 2 - along ** 2));
      bendDirection.set(0, -delta.z, delta.y).normalize();
      knee.position.copy(hip).addScaledVector(delta, along / span).addScaledVector(bendDirection, bend);
      thigh.position.copy(hip).lerp(knee.position, .5);
      calf.position.copy(knee.position).lerp(foot, .5);
      orient(thigh, thighAxis.subVectors(knee.position, hip).normalize());
      orient(calf, shinAxis.subVectors(foot, knee.position).normalize());
      orient(knee, delta.addVectors(thighAxis, shinAxis).normalize());
    }
  };
}

function bindControls(root, profile) {
  const bar = root.getObjectByName('ren-control-bar');
  const [shoulders, wrists, uppers, lowers] = ['ren-shoulder', 'ren-wrist', 'ren-upper-arm', 'ren-forearm']
    .map(name => matchingParts(root, name));
  const pitchRatio = bar.userData.pitchTravelDeg / profile.elevatorLimitDeg;
  const yawRatio = bar.userData.yawTravelDeg / profile.rudderLimitDeg;
  const poseArm = armSolver(new THREE.Vector3(0, 1, 0));
  const target = new THREE.Vector3(), bend = new THREE.Vector3();
  const elevator = root.getObjectByName('elevator-hinge'), rudder = root.getObjectByName('rudder-hinge');
  let lastPitch, lastTurn;
  return ({ elevatorDeg = 0, rudderDeg = 0 }) => {
    if (lastPitch === elevatorDeg && lastTurn === rudderDeg) return;
    lastPitch = elevatorDeg;
    lastTurn = rudderDeg;
    elevator.rotation.x = -THREE.MathUtils.degToRad(elevatorDeg);
    rudder.rotation.y = THREE.MathUtils.degToRad(rudderDeg);
    // Pull both grips for up elevator, the right grip for right rudder.
    bar.rotation.set(-elevator.rotation.x * pitchRatio, -rudder.rotation.y * yawRatio, 0, 'YXZ');
    bar.updateMatrix();
    for (let i = 0; i < shoulders.length; i++) {
      const shoulder = shoulders[i].position, upper = uppers[i], lower = lowers[i];
      target.copy(wrists[i].position).applyMatrix4(bar.matrix);
      bend.set(Math.sign(shoulder.x) * .26, -.35, 1);
      poseArm(upper, lower, shoulder, target, bend, upper.userData.jointLength, lower.userData.jointLength);
    }
  };
}

// Continuous canopy edge with a padded brow and latch plates. Keep these
// visual pieces out of both the collision hull and the wing load model.
let sillTemplate;
function cockpitFrame(shell,glass) {
  if (sillTemplate) return sillTemplate.clone();
  const {line,paint,finish}=paintedParts();
  cowlDetail(paint,shell);
  spinnerCuff(paint,0xf9af37);
  const p=glass.attributes.position;
  for(const side of [-1,1]) {
    // Use the actual endpoints on each canopy rib for both the welt and
    // the clamp axes. Offset the piping onto the inside of the rail.
    const rim=Array.from({length:p.count/33},(_,i)=>[
      side*Math.abs(p.getX(i*33)),p.getY(i*33),p.getZ(i*33),
    ]);
    line(0x204562,.014,rim,22,false,8);
    line(0x59bebb,.0026,rim.map(([x,y,z])=>[x-side*.010,y+.009,z]),22,false,5);
    for(const [i,[x,y,z]] of rim.slice(1,-1).entries()) {
      const tangent=new THREE.Vector3().fromArray(rim[i+2]).sub(new THREE.Vector3().fromArray(rim[i])).normalize();
      const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),tangent);
      const clamp=new THREE.CylinderGeometry(.018,.018,.037,10).applyQuaternion(rotation);
      paint(clamp,0x38576a,x,y,z);
      // A single pin with a flush head at both ends.
      paint(new THREE.CylinderGeometry(.005,.005,.038,8).rotateZ(Math.PI/2),0xb6c8c8,x,y,z);
    }
  }
  // Roll the lip around the actual bow, including the rear weather seal.
  for(const row of [0,p.count-33]) {
    const arc=Array.from({length:17},(_,i)=>new THREE.Vector3().fromBufferAttribute(p,row+2*i).toArray());
    line(0x507382,.009,arc,16,false,5);
    line(0xf6f6e8,.008,arc.map(([x,y,z])=>[x,y,z+(row ? .008 : -.008)]),16,false,5);
  }
  const sill=new THREE.Mesh(finish(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.61}));
  sill.name='ren-canopy-sill';
  sill.userData.excludeFromHull=true;
  sillTemplate=sill;
  return sill.clone();
}

export function createRenAircraft(template, id='ren') {
  const root = clone(template);

  const profile = aircraftProfile(id);
  root.getObjectByName('cockpit-instrument-hardware').userData.aircraftId = id;
  root.userData.rollingClearance = profile.deckClearance;
  root.userData.wingSpan = profile.span;
  if (id === 'nagoya') {
    // Remove the stays before binding the flex rig and extracting the
    // contact hull. Only the short handling lines remain.
    for (const wire of root.getObjectsByProperty('name', '-wire')) wire.removeFromParent();
  } else fitRenCabin(root);
  dressCyclist(root, id);
  const poseWing = bindWingFlex(root), poseLegs = bindPedals(root);
  const [front, rear] = matchingParts(root, 'landing-wheel').map(bindTyre);
  const rotor = root.getObjectByName('propeller');
  root.userData.exposeRotor = bindPropellerExposure(rotor);
  const poseControls = bindControls(root, profile);
  root.getObjectByName('pilot').userData.setBodyOffset = () => {};
  root.userData.poseMechanisms = sample => {
    poseWing(sample);
    front(sample.frontWheelAngle, sample.frontCompression, sample.pitch, sample.bank);
    rear(sample.rearWheelAngle, sample.rearCompression, sample.pitch, sample.bank);
    const angle = sample.propellerAngle ?? 0;
    rotor.rotation.z = angle;
    poseLegs(sample.crankAngle ?? angle / propTurnsPerCrank);
    poseControls(sample);
  };
  root.userData.poseMechanisms({});
  return root;
}

function fitRenCabin(root) {
  const shell=fitRenShell(root);
  root.add(cockpitFrame(shell,root.getObjectByName('windshield').geometry));
  // Cabin tape and canopy laminations are only millimetres wide.
  const trim = root.getObjectByName('ren-cockpit-frame-laminates');
  const cabin = new THREE.LOD();
  trim.parent.add(cabin);
  cabin.addLevel(trim, 0);
  cabin.addLevel(new THREE.Group(), 16, .1);
  // Both strut fairings stay on in the cockpit. Replace the two original
  // ellipsoids in the same draw, leaving the internal tubes in place.
  const foam = root.getObjectByName('ren-cockpit-frame-foam');
  foam.geometry = strutFairings();
  foam.material = foam.material.clone();
  foam.material.vertexColors = true;
  // Hide the LOD parent so distance changes cannot bring the hoops back.
  const upperFrame = root.getObjectByName('ren-cockpit-frame-');
  const exteriorSeam = root.getObjectByName('ren-cockpit-frame-trim');
  root.userData.showCanopyFrame = visible => {
    cabin.visible = visible;
    upperFrame.visible = visible;
    // The outer mould seam otherwise pokes through the inside of the pod.
    exteriorSeam.visible = visible;
  };
}
