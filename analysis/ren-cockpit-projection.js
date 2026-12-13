// Reproject a fixed mountain point during the calm Fujikawa approach.
// Pixel units match fujikawa-touchdown-film.py. This tests sensitivity,
// not the unknown lens calibration or pilot inputs in the recording.
import { pathToFileURL } from 'node:url';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { RADIANS_PER_DEGREE as rad } from '../src/domain/units.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { placeAircraft } from '../src/rendering/aircraft-pose.js';
import { pilotFov, placePilotCamera, runwayGazeDepression } from '../src/rendering/flight-camera.js';
import { flyApproach, steeringPulses } from './ren-runway-touchdown.js';

const width = 800, height = 450;
const eye = createRenAircraft().getObjectByName('pilot-eye').getWorldPosition(new Vector3());

export function projectRidge(trial, { x = 180, y = 155, range = 4500, fov = pilotFov } = {}) {
  const camera = new PerspectiveCamera(fov, width / height, .02, 56000);
  const body = new Object3D(), target = new Vector3(), screen = new Vector3();
  const samples = trial.samples.filter(s => s.t >= 0);
  const start = samples[0];
  function pose(position, attitude, heading) {
    placeAircraft(body, { forward: position.forward, right: position.offsetM, height: position.height,
      pitch: attitude.pitchDeg * rad, bank: attitude.bankDeg * rad, heading: (trial.headingDeg + heading) * rad });
    body.updateMatrixWorld();
    placePilotCamera(camera, target, body.matrixWorld, eye, runwayGazeDepression);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }
  function runwayX() {
    // The runway extends along -Z. Transform a direction to exclude parallax.
    return screen.set(0, 0, -1).transformDirection(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix).x * width / 2;
  }
  pose(start, start, 0);
  const startX = runwayX();
  const ray = new Vector3(2*x/width - 1, 1 - 2*y/height, 0).unproject(camera).sub(camera.position);
  const ridge = ray.multiplyScalar(range / Math.hypot(ray.x, ray.z)).add(camera.position);
  function displacement(position, attitude, heading) {
    pose(position, attitude, heading);
    // A fixed mast appears to move right relative to a leftward ridge.
    return x - (screen.copy(ridge).project(camera).x + 1) * width / 2;
  }
  return samples.map(s => {
    const yawPx = displacement(start, start, s.headingDeg);
    const translationPx = displacement(s, start, 0);
    const rotationPx = displacement(start, s, s.headingDeg);
    const fullPx = displacement(s, s, s.headingDeg);
    return { t: s.t, headingDeg: s.headingDeg, yawPx, translationPx, rotationPx, fullPx,
      runwayPx: startX - runwayX() };
  });
}

function timing(points, key) {
  const low = points.reduce((a, b) => b[key] < a[key] ? b : a);
  return { minimumS: low.t, minimum: low[key], returnS: points.find(p => p.t > low.t && p[key] >= 0)?.t ?? null };
}

// The first command after detection starts at the end of the tick
// containing contact, not at the fractional wheel-contact time.
function compareTurns() {
  return [[0, 0], [.4, 0], [.3, .35], [.4, .5], [.5, .5], [.4, 1]].map(([left, right]) => {
    const trial = flyApproach(steeringPulses, {
      rolloutTurn: t => t <= 1.75 + 1e-9 ? -left : t <= 3.75 + 1e-9 ? right : 0,
    });
    const points = projectRidge(trial);
    return { left, right, touch: trial.touch, grips: trial.grips, offsetM: trial.samples.at(-1).offsetM,
      heading: timing(points, 'headingDeg'), screen: timing(points, 'fullPx'), points };
  });
}

function compareViews() {
  const trial = flyApproach(steeringPulses);
  const points = projectRidge(trial);
  const summary = {};
  for (const key of ['headingDeg', 'yawPx', 'rotationPx', 'fullPx']) summary[key] = timing(points, key);
  const sensitivity = [];
  for (const fov of [60, pilotFov, 90]) for (const x of [120, 180, 260]) for (const range of [3900, 5100]) {
    const motion = projectRidge(trial, { fov, x, range });
    sensitivity.push({ fov, x, range, ...timing(motion, 'fullPx'), driftPx: motion.at(-1).translationPx });
  }
  return { summary, sensitivity, points };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(process.argv.includes('--turns') ? compareTurns() : compareViews()));
}
