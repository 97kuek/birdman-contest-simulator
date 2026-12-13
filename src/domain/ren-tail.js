import { swirlForces } from './ren-swirl.js';
import { RADIANS_PER_DEGREE } from './units.js';
import { AIR_DENSITY } from './atmosphere.js';

// Windnauts 2023 three-view, p.20. Heights locate the centres on the 3D model.
export const REN_TAIL = Object.freeze({
  horizontal: Object.freeze({ span: 3.38, area: 2.01, arm: 5.30, height: 1.53 }),
  vertical: Object.freeze({ span: 2.90, area: 2.16, arm: 6.10, height: 2.29 }),
});

// Forces in the local section plane. Positive normal velocity produces a
// restoring (negative normal) force. Both tailplanes are all-moving NACA 0009.
export function inducedSlope({ span, area }, efficiency = .8) {
  if (!(efficiency > 0 && efficiency <= 1)) throw new RangeError('Invalid tail span efficiency');
  return 2 * area / (efficiency * span ** 2);
}

export function tailSection(surface, density = AIR_DENSITY, efficiency = .8) {
  const { span, area } = surface;
  const clMax = 1.1; // estimates in absence of section polars
  const aspect = span ** 2 / area;
  const slope = 2 * Math.PI / (1 + inducedSlope(surface, efficiency));
  const stall = clMax / slope;
  const dragScale = Math.PI * efficiency * aspect;
  function force(axial, normal, incidence, correction = 0) {
    const speed = Math.sqrt(axial * axial + normal * normal);
    if (!speed) return { axial: 0, normal: 0 };
    const angle = Math.atan2(normal, axial) + incidence;
    const separation = Math.min(1, Math.max(0, (Math.abs(angle) - stall) / (15 * RADIANS_PER_DEGREE)));
    const qS = 0.5 * density * speed ** 2 * area;
    const attached = Math.max(-clMax, Math.min(clMax, slope * (angle + correction)));
    // Most samples across the wake are attached. Avoid computing
    // separated-flow trigonometry at every quadrature point.
    if (separation === 0) {
      const lift = qS * attached;
      return resolve(axial, normal, speed, lift, lift * attached / dragScale);
    }
    // A symmetric fin must not create yaw in a purely reversed flow.
    // Resolve the normal force of a separated plate in flow axes.
    const sin = (normal * Math.cos(incidence) + axial * Math.sin(incidence)) / speed;
    const cos = (axial * Math.cos(incidence) - normal * Math.sin(incidence)) / speed;
    const cl = (1 - separation) * attached + separation * 2 * sin * cos;
    const lift = qS * cl;
    const drag = (1 - separation) * lift * cl / dragScale + separation * 2 * qS * sin ** 2;
    return resolve(axial, normal, speed, lift, drag);
  }
  function resolve(axial, normal, speed, lift, drag) {
    // Zero-lift tail drag is already included in the design-point polar.
    return { axial: (lift * normal - drag * axial) / speed,
      normal: (-lift * axial - drag * normal) / speed };
  }
  return (axial, normal, incidence, slipstream, immersedFraction, arm = 0, swirl, correction = 0) => {
    const ambient = force(axial, normal, incidence, correction);
    const wet = immersedFraction > 0 && (slipstream !== 0 || !!swirl);
    const base = wet ? force(axial + slipstream, normal, incidence, correction) : ambient;
    const dx = wet ? immersedFraction * (base.axial - ambient.axial) : 0;
    const dn = wet ? immersedFraction * (base.normal - ambient.normal) : 0;
    const result = { axial: ambient.axial + dx, normal: ambient.normal + dn,
      axialMoment: arm * dx, normalMoment: arm * dn };
    if (swirl && wet) swirlForces(result, force, span, density, axial + slipstream, normal, incidence, base, swirl, correction);
    return result;
  };
}
