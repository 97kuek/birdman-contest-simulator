// Reference free-flight spar from the 3D outline. Station is measured outboard
// from the centreline. Height and local slope describe the same curved wing.
const rootSlope = Math.tan(4 * Math.PI / 180);
export const halfSpan = 16.1;
// Retain the ordinate, chord and mass per metre at each span fraction.
// Only the lateral coordinate changes on the short-span trial aircraft.
export const spanRatio = plane => plane.span / (2 * halfSpan);
const tipBend = 1.43, bendExponent = 2.5;

export const renBend = arm => (arm / halfSpan) ** bendExponent;
// Assumed symmetric pull per line, in N. The runner follows the wing down
// and lets go after wheel lift. These are not loads from the flying wires.
export const runwayLine = Object.freeze({ station: 13.2, takeupN: 5, releaseDelay: 1 });
export const lineBend = renBend(runwayLine.station);
export const renLiftArm = (.358 - .25) * .909; // quarter chord ahead of CG, m

export function renSparHeight(station) {
  const x = Math.abs(station);
  return 1.535 + x * rootSlope + tipBend * renBend(x);
}

export const sparAt = (station, tip) => renSparHeight(station) + renBend(Math.abs(station)) * tip;

export function renSparOutboardSlope(station) {
  return rootSlope + tipBend * bendExponent / halfSpan * (Math.abs(station) / halfSpan) ** (bendExponent - 1);
}

// Chords at the panel joints on the Windnauts three-view (2023, p.20), metres.
export const wingStations = [[0, 1.053], [4.6, 1.053], [8.7, .859], [12.7, .768], [halfSpan, .471]];
export function renWingChord(station) {
  const x = Math.min(halfSpan, Math.abs(station));
  const i = Math.max(1, wingStations.findIndex(([end]) => x <= end));
  const [a, root] = wingStations[i - 1], [b, tip] = wingStations[i];
  return root + (tip - root) * (x - a) / (b - a);
}

// The drawing gives the guy-wire pickup at 8.40 m and a positive limit
// load of 1.5 g. Ultimate strength and modal damping are game assumptions.
export const REN_STRUCTURE = Object.freeze({
  wireStation: 8.4, limitLoad: 1.5, ultimateToLimit: 1.5,
  trimTip: tipBend, halfMass: .45 * 33.2 / 2, damping: .22,
});

// Game estimate for the unsupported TT wing. The inboard 40 cm on
// each side is the rigid centre fitting. Dimensions are in metres.
export const NAGOYA_SPAR = Object.freeze({ span: 26, root: .4 });
export const cantileverCut = NAGOYA_SPAR.root / spanRatio(NAGOYA_SPAR);
export const wingHinge = plane => plane.cantilever ? NAGOYA_SPAR.root : REN_STRUCTURE.wireStation * spanRatio(plane);

// Outboard of the guy-wire eye. The runners stay on the 12 m deck.
export const handlingStation = REN_STRUCTURE.wireStation + 1.2;

// Integrate sqrt(1-x²) and x*sqrt(1-x²) exactly on each panel. Using
// the lift centroid preserves the first moment in uniform straight flight.
export function panelGeometry(start, end) {
  const integral = x => (x * Math.sqrt(1 - x*x) + Math.asin(x)) / 2;
  const a = start / halfSpan, b = end / halfSpan;
  const weight = integral(b) - integral(a);
  const arm = halfSpan * ((1-a*a)**1.5 - (1-b*b)**1.5) / (3 * weight);
  const bend = renBend(arm);
  const area = (end - start) * (renWingChord(start) + renWingChord(end)) / 2;
  return Object.freeze({ start, end, arm, area, fraction: weight / (Math.PI / 2),
    beyondWire: Math.max(0, arm - REN_STRUCTURE.wireStation),
    height: renSparHeight(arm), slope: renSparOutboardSlope(arm), bend, bendSlope: bendExponent * bend / arm });
}

// Report local speed and height at the panel containing the half-wing's
// load centroid. The other stations contribute to force and moment sums.
const wire = REN_STRUCTURE.wireStation;
const [, [inner], [middle], [outer]] = wingStations;
export const renPanels = Object.freeze([
  panelGeometry(inner, wire), panelGeometry(0, inner),
  panelGeometry(wire, middle), panelGeometry(middle, outer), panelGeometry(outer, halfSpan),
]);
const liftBend = renPanels.reduce((sum, panel) => sum + 2 * panel.fraction * panel.bend, 0);
const liftArm = renPanels.reduce((sum, panel) => sum + 2 * panel.fraction * panel.beyondWire, 0);
// Integral of the linearly tapered mass distribution (1 - .8*x)/.6
// times the unsupported arm, from the wire to the tip.
function massLever(cut) {
  const outside = 1 - cut / halfSpan;
  return halfSpan * outside**2 * (.1 + .8 * outside / 6) / .6;
}
const massArm = massLever(wire);
const freePanel = panelGeometry(cantileverCut,halfSpan);
const rootLiftArm = 2 * freePanel.fraction * (freePanel.arm - cantileverCut);
const rootMassArm = massLever(cantileverCut);

// Only the fraction of the innermost strip outside the centre fitting
// contributes to its bending moment and loses lift when it folds.
export function cantileverSection(panel) {
  const outer = panel.start < cantileverCut ? panelGeometry(cantileverCut,panel.end) : panel;
  const fraction = outer.fraction / panel.fraction;
  return { momentArm: fraction * (outer.arm - cantileverCut), fold: fraction };
}
export const cantileverFraction = freePanel.fraction;

// Integrate the same mass taper against x^n (x = span fraction).
const massIntegral = n => (1 / (n + 1) - .8 / (n + 2)) / .6;
const massBend = massIntegral(bendExponent);
const modalMass = REN_STRUCTURE.halfMass * massIntegral(2 * bendExponent);

const coupling = REN_STRUCTURE.halfMass * halfSpan * massIntegral(bendExponent + 1);
export const renRollInertia = 2 * REN_STRUCTURE.halfMass * halfSpan ** 2 * massIntegral(2);

// Positive roll moves the left tip up. Solve the symmetric mass matrix
// for roll and both elastic accelerations when the crew no longer fixes roll.
export const dryWing = Object.freeze({ modalMass, coupling, heave: REN_STRUCTURE.halfMass * massBend });
export function rollAndBend(torque, inertia, structure, wing = dryWing) {
  const { coupling, modalMass } = wing;
  const { leftTipAcceleration: left, rightTipAcceleration: right } = structure;
  const p = (torque - coupling * (left - right)) / (inertia - 2 * coupling ** 2 / modalMass);
  const reaction = coupling * p / modalMass;
  return { p, leftTipRate: left - reaction, rightTipRate: right + reaction };
}

export function renBendStiffness(mass, gravity, scale = 1) {
  return (mass * gravity / 2 * liftBend - REN_STRUCTURE.halfMass * scale * gravity * massBend) / REN_STRUCTURE.trimTip;
}

// The same load envelope applies to the static reference and resolved motion.
export function assessRenStrength(s) {
  const lb = Math.abs(s.leftMoment) / s.limitMoment, rb = Math.abs(s.rightMoment) / s.limitMoment;
  const ls = s.leftSupport / s.supportCapacity, rs = s.rightSupport / s.supportCapacity;
  const l = Math.max(lb, ls), r = Math.max(rb, rs);
  s.utilization = Math.max(l, r);
  s.failedSide = s.utilization < 1 ? null : l === r ? 'both' : l > r ? 'left' : 'right';
  s.failureMode = s.failedSide ? (Math.max(ls, rs) > Math.max(lb, rb) ? 'support' : 'bending') : null;
  return s;
}

export function createRenWingModel(mass, gravity, scale = 1, cantilever = false) {
  const halfWeight = mass * gravity / 2;
  const wingMass = REN_STRUCTURE.halfMass * scale;
  const dryArm = cantilever ? rootMassArm : massArm;
  const reference = (halfWeight * (cantilever ? rootLiftArm : liftArm) - wingMass * gravity * dryArm) * scale;
  const ultimate = REN_STRUCTURE.limitLoad * REN_STRUCTURE.ultimateToLimit;
  const capacity = reference * ultimate;
  // Net positive load carried into the fuselage by the spar and wires
  // together. The reference load excludes the mass of the wing itself.
  const supportCapacity = (halfWeight - wingMass * gravity) * ultimate;
  const stiffness = renBendStiffness(mass, gravity, scale);
  const omega = Math.sqrt(stiffness / (modalMass * scale));
  function acceleration(mode, normal, tip = 0, velocity = 0) {
    // Tip displacement is relative to the published free-flight outline.
    const target = (mode - wingMass * normal * massBend) / stiffness - REN_STRUCTURE.trimTip;
    return omega * (omega * (target - tip) - 2 * REN_STRUCTURE.damping * velocity);
  }
  return (left, right, state, deferStrength = false) => {
    const normal = state.supportedNormal ?? -(left.z + right.z) / mass;
    const s = { normal, leftTipAcceleration: acceleration(left.mode, normal, state.leftTip, state.leftTipRate),
      rightTipAcceleration: acceleration(right.mode, normal, state.rightTip, state.rightTipRate),
      leftTwist: 0, rightTwist: 0, limitMoment: capacity, supportCapacity };
    if (deferStrength) return s;
    const weight = wingMass * normal;
    s.leftMoment = left.bending - weight * dryArm * scale;
    s.rightMoment = right.bending - weight * dryArm * scale;
    if (cantilever) s.leftTension = s.rightTension = 0;
    s.leftSupport = -left.z - weight;
    s.rightSupport = -right.z - weight;
    return assessRenStrength(s);
  };
}

// Reference case for load tests with an elliptical distribution on each half.
export function renWingResponse(left, right, state, mass, gravity) {
  const uniform = lift => ({ z: -lift, bending: lift * liftArm, mode: lift * liftBend });
  return createRenWingModel(mass, gravity)(uniform(left), uniform(right), state);
}
