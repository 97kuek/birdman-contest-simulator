export const POWERED_SPAN_EFFICIENCY = .85;

const MIN_POST_STALL_LIFT_FRACTION = 0.45;

// Empirical bounded lift after stall, not a tunnel measurement of either section.
export function liftCoefficient(angle, slope, maximum) {
  const linear = slope * angle;
  if (Math.abs(linear) <= maximum) return linear;
  const beyondStall = Math.abs(angle) - maximum / slope;
  return Math.sign(linear) * maximum * Math.max(MIN_POST_STALL_LIFT_FRACTION, Math.cos(2 * beyondStall));
}

// At a centreline tail aft of the CG, omega × r adds q * arm to body-down
// velocity. Spanwise flow does not contribute to the tail's section lift.
export function horizontalTailLoad({ axialSpeed, downSpeed, alpha }, pitchRate, arm,
  density, area, slope, incidenceOffset, maxLiftCoefficient, compliance=0) {
  const localDown = downSpeed + pitchRate * arm;
  const localAlpha = Math.atan2(localDown, axialSpeed);
  const pressure = 0.5 * density * (axialSpeed ** 2 + localDown ** 2);
  const demand = localAlpha + incidenceOffset;
  const normalScale = pressure * area * Math.cos(localAlpha);
  // Upward tail load bends the boom up, reducing stabilizer incidence.
  // Solve the linear branch exactly. Beyond stall iterate the bounded polar.
  const feedback = normalScale * compliance;
  let angle = demand/(1+feedback*slope);
  if (feedback && Math.abs(angle*slope)>maxLiftCoefficient) {
    for(let i=0;i<6;i++) angle=demand-feedback*liftCoefficient(angle,slope,maxLiftCoefficient);
  }
  const sectionLift = pressure * area * liftCoefficient(angle, slope, maxLiftCoefficient);
  // Resolve one force into CG wind axes for translation and body axes for torque.
  const rotation = localAlpha - alpha;
  return {
    lift: sectionLift * Math.cos(rotation),
    drag: -sectionLift * Math.sin(rotation),
    upwardNormal: sectionLift * Math.cos(localAlpha),
  };
}
