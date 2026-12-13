// Off-line equivalent inertia from the same two-legged linkage used in flight.
// de Leva's male segment fractions, pilot mass from the Ren three-view.
// Model the foot as a point mass at the pedal. See docs/ren-drive.md.
import { Vector3 } from 'three';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { CG_HEIGHT } from '../src/domain/aircraft-dynamics.js';
import { GRAVITY } from '../src/domain/units.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { matchingParts } from '../src/rendering/aircraft/model.js';

const model = createRenAircraft(), count = 360, step = 2 * Math.PI / count;
const [hips, knees, ankles, pedals] = ['cycling-hip', 'cycling-knee', 'cycling-ankle', 'pedal']
  .map(name => matchingParts(model, name));
const position = part => part.getWorldPosition(new Vector3());

function pose(angle) {
  model.userData.poseMechanisms({ crankAngle: angle });
  model.updateMatrixWorld(true);
  return hips.map((hip, i) => [hip, knees[i], ankles[i], pedals[i]].map(position));
}

function limb(before, after, joint, mass, fraction, gyration) {
  const centre = p => p[joint].clone().lerp(p[joint + 1], fraction);
  const axis = p => p[joint + 1].clone().sub(p[joint]);
  // At unit crank angular speed, 2K = m|v_com|² + I_com|ω_segment|².
  return mass * (centre(after).distanceToSquared(centre(before))
    + gyration ** 2 * axis(after).distanceToSquared(axis(before))) / step ** 2;
}

const profile = aircraftProfile('ren');
const mass = profile.mass - profile.emptyMass, hardware = .0355;
const segments = [
  { joint: 0, mass: .1416, fraction: .4095, gyration: .329 },
  { joint: 1, mass: .0433, fraction: .4459, gyration: .255 },
];

// Central differences at integer degrees. The weight moments can be projected
// onto any pitch/bank without sampling the Blender model again.
function measure(angle) {
  const before = pose(angle - step / 2), after = pose(angle + step / 2);
  const first = new Vector3(), angular = new Vector3();
  const cg = new Vector3(0, CG_HEIGHT, 0);
  // Relative angular momentum at unit crank speed about the fixed airframe
  // datum. The second term integrates rotation about each link's own COM.
  function momentum(com, a, b, weight) {
    angular.addScaledVector(com.clone().sub(cg).cross(b.clone().sub(a)), weight / step);
  }
  let inertia = 0;
  for (const [i, leg] of pose(angle).entries()) {
    for (const part of segments) {
      const { joint, mass, fraction, gyration } = part;
      inertia += limb(before[i], after[i], joint, mass, fraction, gyration);
      const centre = p => p[joint].clone().lerp(p[joint + 1], fraction);
      const axis = p => p[joint + 1].clone().sub(p[joint]);
      first.addScaledVector(centre(leg), mass);
      momentum(centre(leg), centre(before[i]), centre(after[i]), mass);
      const dAxis = axis(after[i]).sub(axis(before[i]));
      angular.addScaledVector(axis(leg).cross(dAxis), mass * gyration ** 2 / step);
    }
    first.addScaledVector(leg[3], .0137);
    momentum(leg[3], before[i][3], after[i][3], .0137);
    inertia += .0137 * before[i][3].distanceToSquared(after[i][3]) / step ** 2;
  }
  // three.js (right, up, aft) to flight (forward, right, down).
  // The crank rotates around -X in the rig.
  angular.multiplyScalar(mass);
  return [hardware + mass * inertia, mass * GRAVITY * first.y, mass * GRAVITY * first.z,
    mass * first.x, -angular.z, angular.x - hardware, -angular.y];
}

export function crankCycle() {
  const samples = Array.from({ length: count }, (_, i) => measure(i * step));
  const mean = samples[0].map((_, j) => samples.reduce((sum, row) => sum + row[j], 0) / count);
  return samples.map(([inertia, up, aft, side, roll, pitch, yaw], i) => ({
    angle: i * step, inertia, up: up - mean[1], aft: aft - mean[2], side: side - mean[3], roll, pitch, yaw,
  }));
}

if (import.meta.main) {
  const cycle = crankCycle();
  const inertia = cycle.map(s => s.inertia);
  const mean = inertia.reduce((sum, value) => sum + value, 0) / count;
  console.log({ mean, min: Math.min(...inertia), max: Math.max(...inertia) });
  console.log('mean pitch',cycle.reduce((sum, s) => sum + s.pitch, 0) / count);
  for (let n = 1; n <= 12; n++) {
    const row = [];
    for (const key of n % 2 ? ['side', 'roll', 'yaw'] : ['inertia', 'up', 'aft', 'pitch']) for (const basis of [Math.cos, Math.sin]) {
      row.push(2 * cycle.reduce((sum, s) => sum + s[key] * basis(n * s.angle), 0) / count);
    }
    console.log('[' + row.map(x => x.toFixed(8)).join(', ') + '],');
  }
}
