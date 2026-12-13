import { bladeElements, renPropeller } from './ren-propeller.js';
import { bladeWindModel } from './ren-blade-wind.js';
import { propInertia } from './ren-drive.js';
import { AIR_DENSITY } from './atmosphere.js';
import { speedAt, waterPoint, submergedFraction } from './water-impulse.js';

// Effective resistance of an intact wetted strip. No measured water polar
// exists for this rotor. Retain both normal pressure and in-plane friction.
const normalCd = 1.2, surfaceCd = .012;
export function waterRotor(plane, hubUp, density, airDensity = AIR_DENSITY, spatialWind = true, oblique = false) {
  const uniform = renPropeller(plane, airDensity);
  const dryAir = (spatialWind || oblique) && bladeWindModel(plane, airDensity, { perStrip: oblique });
  const exposedAir = bladeWindModel(plane, airDensity, { perStrip: true });
  const { strips } = bladeElements(plane);
  const dr = strips[1].r - strips[0].r;
  const area = strips.reduce((sum, strip) => sum + strip.dA, 0);
  const elements = strips.map(({ r, dA, pitch }) =>
    ({ r, area: dA/2, width: dA/(2*dr), cos: Math.cos(pitch), sin: Math.sin(pitch) }));
  const dry = [new Float64Array(elements.length), new Float64Array(elements.length)];
  const normal = new Float64Array(7), chord = new Float64Array(7);
  const flow = { forward: 0, right: 0, up: 0, level: 0 };
  const point = {};
  return (s, system, rates, airAt, cb, sb, cp, sp, dt, surface) => {
    const hub = waterPoint(0, hubUp, -plane.shaftForward, cb, sb, cp, sp);
    const angle = s.propellerAngle - s.bank;
    const c = Math.cos(angle), a = Math.sin(angle);
    const axis = hub.forward.map((v, i) => cp * v + sp * hub.vertical[i]);
    const tangent = hub.right.map((v, i) => c * v + a * (cp * hub.vertical[i] - sp * hub.forward[i]));
    const height = s.height + hub.height;
    const maxWave = surface?.bound ?? 0;
    function drag(row, weight) {
      const waterSpeed = row[0]*flow.forward + row[1]*flow.right + row[2]*flow.up;
      const resistance = weight * Math.abs(speedAt(row, rates) - waterSpeed);
      system.apply(row, resistance, resistance * waterSpeed);
    }
    // Absolute spin = relative spin - bank rate + yaw rate * sin(pitch).
    // The rank-one inertia couples shaft and body. Gyroscopic reactions
    // between pitch and yaw do no work at the evaluation rates.
    const spin = [0, 0, 0, -1, 0, sp, 1];
    const momentum = propInertia * speedAt(spin, rates);
    system.apply(spin, propInertia / dt, momentum / dt);
    system.rhs[4] += dt * momentum * cp * rates[5];
    system.rhs[5] -= dt * momentum * cp * rates[4];

    let wet = 0;
    for (let blade = 0; blade < 2; blade++) {
      const sign = blade ? -1 : 1;
      const radial = sign * c * cp;
      const span = dr * Math.abs(radial);
      dry[blade].fill(1);
      for (let j = 0; j < elements.length; j++) {
        const { r, cos, sin, area, width } = elements[j];
        const elevation = height - r * radial;
        const across = width * Math.abs(sin * sp + sign * cos * a * cp);
        if (elevation > maxWave + (span + across) / 2) continue;
        surface?.at(hub.aft - sign*r*c*sp, hub.side + sign*r*a, elevation, flow);
        const fraction = submergedFraction((surface ? flow.level : 0) - elevation, span, across);
        if (!fraction) continue;
        dry[blade][j] = 1 - fraction;
        const wetted = area * fraction;
        wet += wetted;
        // Velocity Jacobians at this radius. The last DOF is relative spin.
        for (let i = 0; i < 7; i++) {
          const axial = axis[i] + (i === 4 ? sign * r * c : i === 5 ? -sign * r * a * cp : 0);
          const sweep = sign * tangent[i] + (i === 3 ? -r : i === 5 ? r * sp : i === 6 ? r : 0);
          normal[i] = cos * axial - sin * sweep;
          chord[i] = sin * axial + cos * sweep;
        }
        const scale = .5 * density * wetted;
        drag(normal, scale * normalCd);
        drag(chord, scale * surfaceCd);
      }
    }
    if (wet >= area * (1 - 1e-14)) return 1;

    // Continue the atmospheric field through contact. Evaluate air loads
    // only on the exposed part of each strip, preserving its lever arm.
    const hubAir = airAt(hub);
    const axial = speedAt(axis, hubAir);
    const transverse = oblique ? Math.hypot(speedAt(hub.right, hubAir),
      cp * speedAt(hub.vertical, hubAir) - sp * speedAt(hub.forward, hubAir)) : 0;
    const axialRate = rates[4] * c - rates[5] * a * cp;
    const sweepRate = -rates[3] + rates[5] * sp;
    function flowAt(r) {
      point.aft = hub.aft - r*c*sp;
      point.side = hub.side + r*a;
      point.height = hub.height - r*c*cp;
      const air = spatialWind ? airAt(point) : hubAir;
      if (!oblique) return speedAt(axis, air);
      return { axial: speedAt(axis, air) + r * axialRate, sweep: speedAt(tangent, air) + r * sweepRate };
    }
    // If both blades are entirely out of the water use the flight solver.
    const loads = wet ? exposedAir(s.omega, axial, oblique || spatialWind ? flowAt : null, dry, transverse)
      : (dryAir && dryAir(s.omega, axial, flowAt, undefined, transverse)) || uniform(s.omega, axial, 0, 0);
    system.apply(axis, 0, loads.thrust);
    if (loads.tangent) system.apply(tangent, 0, loads.tangent);
    const arm = loads.moment ?? 0;
    system.rhs[4] += dt * c * arm;
    system.rhs[5] -= dt * a * cp * arm;
    system.apply(spin, 0, loads.shaftTorque);
    return wet / area;
  };
}
