import { Matrix4 } from 'three';
import { geometryAt, hullAtControls } from '../src/domain/water-contact.js';
import { placeAircraft } from '../src/rendering/aircraft-pose.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { matchingParts } from '../src/rendering/aircraft/model.js';
import { bindTyre } from '../src/rendering/aircraft/tyre.js';
import { modelHull } from '../src/rendering/collision-hull.js';

// Validate the rendered tread independently of the solver's analytical gap.
// Keep every other part of the airframe in the usual collision projection.
export function createClearanceProbe() {
  const model = createRenAircraft();
  const wheels = matchingParts(model, 'landing-wheel');
  const [front, rear] = wheels.map(bindTyre);
  for (const wheel of wheels) wheel.userData.excludeFromHull = true;
  const hull = modelHull(model);
  const world = new Matrix4();
  return s => {
    const shape = geometryAt(s.pitch, hullAtControls(hull, 0, 0, s.wing), s.bank);
    let lowest = s.height + shape.bottom;
    front(s.frontWheelAngle, s.frontCompression, s.pitch, s.bank);
    rear(s.rearWheelAngle, s.rearCompression, s.pitch, s.bank);
    placeAircraft(model, s);
    model.updateMatrix();
    for (const wheel of wheels) {
      wheel.updateMatrix();
      const m = world.multiplyMatrices(model.matrix, wheel.matrix).elements;
      const p = wheel.geometry.attributes.position;
      for (let i = 0; i < p.count; i++)
        lowest = Math.min(lowest, m[1] * p.getX(i) + m[5] * p.getY(i) + m[9] * p.getZ(i) + m[13]);
    }
    return lowest;
  };
}
