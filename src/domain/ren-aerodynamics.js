import { wakeSize, swirlSize, aftSwirlStart, slipStart, slipRight, separationStart, gustStart, gustResponse, wagnerCorrection, wagnerRates } from './ren-wake.js';
import { liftingLine } from './lifting-line.js';
import { airViscosity, AIR_DENSITY, REFERENCE_CELSIUS } from './atmosphere.js';
import { POWERED_SPAN_EFFICIENCY as SPAN_EFFICIENCY } from './aerodynamic-lift.js';
import { dae21, dae31, dae41, firstAngleDeg, reynolds } from './ren-section-data.js';
import { halfSpan, spanRatio, renPanels, renWingChord, renLiftArm } from './ren-wing.js';
import { clamp } from './simulation.js';
import { GRAVITY, RADIANS_PER_DEGREE } from './units.js';

// The three-view specifies root, intermediate and tip incidences. Assume
// the DAE31 station at the 8.7 m joint and interpolate on each side.
const stations = [[0, 3.9, dae21], [8.7, 2.8, dae31], [16.1, 1.8, dae41]];
// Beyond the section data, the steady polar reaches the flat-plate
// curve in another 14 degrees. Delay that transition by six half-chord
// transit times (Øye-style lag, not a measured DAE separation point).
const blendRangeDeg = 14;
export const separationHalfChords = 6;
const mix = (a, b, t) => a + t * (b - a);

// Two motion modes, two gust modes and separation per strip. Keep this
// history on the integrator only, outside the recorded render samples.
// true starts empty. For a steady trial, supply the radial profiles
// before and after the horizontal tail instead.
export function createWake(diskInduction = 0, swirl = false, behindTail = swirl) {
  const state = new Array(wakeSize + (swirl ? swirlSize : 0)).fill(0);
  if (swirl && swirl.length) {
    for (let i = wakeSize; i < state.length; i++) {
      const row = i < aftSwirlStart ? swirl : behindTail;
      state[i] = row[(i - wakeSize) % row.length];
    }
  }
  if (diskInduction) state.fill(diskInduction, slipStart, slipRight);
  return state;
}

export function advanceWake(wake, rate, dt) {
  if (!wake) return;
  const next = new Array(wake.length);
  for (let i = 0; i < wake.length; i++) next[i] = wake[i] + dt * rate[i];
  return next;
}

function sectionAt(y) {
  const [a, b] = y <= stations[1][0] ? stations : stations.slice(1);
  const t = (y - a[0]) / (b[0] - a[0]);
  const rows = a[2].map((row, i) => row.map((v, j) => mix(v, b[2][i][j], t)));
  const last = rows[0].length / 3 - 1;
  const incidence = mix(a[1], b[1], t) * RADIANS_PER_DEGREE;
  function coefficients(angle, re, liftCell) {
    const position = angle / RADIANS_PER_DEGREE - firstAngleDeg;
    const index = clamp(Math.floor(position), 0, last - 1);
    const f = clamp(position - index, 0, 1);
    let low = 0;
    while (low < reynolds.length - 2 && re > reynolds[low + 1]) low++;
    const g = clamp((re - reynolds[low]) / (reynolds[low + 1] - reynolds[low]), 0, 1);
    const l = rows[low], h = rows[low + 1];
    const at = i => mix(mix(l[i], l[i + 3], f), mix(h[i], h[i + 3], f), g);
    const j = 3 * index;
    if (liftCell) {
      liftCell.index = index;
      liftCell.cl = mix(l[j], h[j], g);
      liftCell.slope = mix(l[j + 3], h[j + 3], g) - liftCell.cl;
      return;
    }
    return { cl: at(j), cd: at(j + 1), cm: at(j + 2) };
  }
  return { incidence, coefficients, min: firstAngleDeg, max: firstAngleDeg + last };
}

const geometry = renPanels.map((panel, index) => ({ ...panel, index, ...sectionAt(panel.arm), chord: renWingChord(panel.arm) }));
const drawnArea = geometry.reduce((sum, panel) => sum + 2 * panel.area, 0);
const referenceViscosity = airViscosity(REFERENCE_CELSIUS);

// Use the documented elliptical design load as the reference, then apply
// section increments at the local Reynolds number and effective incidence.
export function renAerodynamics(plane, density = AIR_DENSITY, celsius = REFERENCE_CELSIUS, modes, lag = separationHalfChords) {
  if (!Number.isFinite(lag) || lag < 0) throw new RangeError('Invalid wing separation delay');
  const rePerSpeed = density / airViscosity(celsius);
  const aspect = plane.span ** 2 / plane.area;
  const inducedFactor = 1 / (Math.PI * SPAN_EFFICIENCY * aspect);
  // Modal coordinates are span fractions on the reference outline. The
  // actual moment arms and gust sampling positions need physical metres.
  const scale = spanRatio(plane);
  const downwash = liftingLine(geometry, 2 * halfSpan, inducedFactor, modes);
  const designPressure = .5 * AIR_DENSITY * plane.speed ** 2;
  const designCL = plane.mass * GRAVITY / (designPressure * plane.area);
  const referenceInduction = designCL * inducedFactor;
  let residualArea = plane.thrust / designPressure - plane.area * designCL * referenceInduction;
  const panels = geometry.map(panel => {
    const { chord, incidence, coefficients, min, max } = panel;
    const area = panel.area * plane.area / drawnArea;
    const trimCL = designCL * panel.fraction * plane.area / area;
    const reference = coefficients(incidence - referenceInduction, AIR_DENSITY * plane.speed * chord / referenceViscosity);
    residualArea -= 2 * area * reference.cd;
    const separation = deg => clamp(Math.max(min - deg, deg - max) / blendRangeDeg, 0, 1);
    const lower = min - blendRangeDeg, upper = max + blendRangeDeg;
    function detach(deg, wake, i) {
      if (!wake || !lag) return separation(deg);
      const history = clamp(wake[separationStart + (i >> 1)], 0, 1);
      // The attached-flow model has no reverse-flow branch. Fade its
      // remaining contribution to zero by normal incidence.
      if (deg > upper) return Math.max(history, Math.min(1, (deg - upper) / (90 - upper)));
      if (deg < lower) return Math.max(history, Math.min(1, (lower - deg) / (90 + lower)));
      return history;
    }
    // Evaluate the nonlinear polar with the gust already filtered. Only the
    // no-gust increment (including induced incidence) goes through Wagner.
    function response(increment, motion, attached, wake, i) {
      return trimCL + increment + (wake ? wagnerCorrection(wake, i, motion * attached) : 0);
    }
    function forces(speed, alpha, wake, rate, i, induction = referenceInduction, gust = 0, motionCell) {
      const re = rePerSpeed * speed * chord;
      const effective = incidence + alpha - induction;
      const point = coefficients(effective, re);
      const deg = effective / RADIANS_PER_DEGREE;
      // Continuous transition from the edge of the table to a normal
      // force on a separated flat plate. Outside the polar this is approximate.
      const detached = detach(deg, wake, i);
      const angle = alpha + incidence;
      const increment = point.cl - reference.cl;
      const motion = gust ? liftChange(motionCell, effective - gust, speed) : increment;
      if (wake) {
        // Jones approximation to Wagner's step response. Fade the
        // circulatory history away when the section is fully separated.
        const target = motion * (1 - detached);
        const reducedRate = 2 * speed / chord;
        if (lag) {
          const k = separationStart + (i >> 1);
          rate[k] = reducedRate / lag * (separation(deg) - wake[k]);
        }
        wagnerRates(wake, rate, i, target, reducedRate);
      }
      let cl = response(increment, motion, 1 - detached, wake, i), cd = point.cd;
      const circulating = cl * (1 - detached);
      if (detached > 0) {
        cl = mix(cl, Math.sin(2 * angle), detached);
        cd = mix(cd, .02 + 1.98 * Math.sin(angle) ** 2, detached);
      }
      const qS = .5 * density * speed ** 2 * area;
      const momentAC = chord * (point.cm - reference.cm);
      const moment = momentAC + renLiftArm * (cl - trimCL);
      return { detached, lift: qS * cl, profileDrag: qS * cd,
        circulation: speed * (area / plane.area) * circulating,
        acPitch: qS * momentAC * (1 - detached), pitch: qS * moment * (1 - detached), re };
    }
    // CL is piecewise linear at fixed Reynolds number. Reuse the same
    // cell within a solve. CD, CM and wake derivatives are needed only once.
    function circulation(s, wake, i) {
      const angle = incidence + s.flowAlpha - s.induction;
      const attached = 1 - detach(angle / RADIANS_PER_DEGREE, wake, i);
      s.upper = -Infinity;
      if (!attached) return 0;
      const increment = liftChange(s.cell, angle, s.speed);
      const motion = s.gust ? liftChange(s.motionCell, angle - s.gust, s.speed) : increment;
      const scale = s.speed * (area / plane.area) * attached;
      const value = scale * response(increment, motion, attached, wake, i);
      // The two lift lookups (motion and filtered gust) are linear only
      // inside their current cells. Cache their common induction interval.
      // Outside the polar, separation can vary with angle: use the full law.
      const offset = angle / RADIANS_PER_DEGREE - min - s.cell.index;
      const other = s.gust ? (angle - s.gust) / RADIANS_PER_DEGREE - min - s.motionCell.index : offset;
      s.lower = s.induction - (1 - Math.max(offset, other)) * RADIANS_PER_DEGREE;
      s.upper = s.induction + Math.min(offset, other) * RADIANS_PER_DEGREE;
      if (offset < 0 || offset > 1 || other < 0 || other > 1) s.upper = -Infinity;
      const motionSlope = s.gust ? s.motionCell.slope : s.cell.slope;
      s.slope = scale * (s.cell.slope - (wake ? .5 * attached * motionSlope : 0)) / RADIANS_PER_DEGREE;
      s.intercept = value + s.induction * s.slope;
      return value;
    }
    function liftChange(cell, angle, speed) {
      if (!cell) return coefficients(angle, rePerSpeed * speed * chord).cl - reference.cl;
      const pos = clamp(angle / RADIANS_PER_DEGREE, min, max) - min;
      if (pos < cell.index || pos > cell.index + 1)
        coefficients(angle, rePerSpeed * speed * chord, cell);
      return cell.cl + cell.slope * (pos - cell.index) - reference.cl;
    }
    return { ...panel, area, forces, circulation,
      start: panel.start * scale, end: panel.end * scale, arm: panel.arm * scale,
      beyondWire: panel.beyondWire * scale, slope: panel.slope / scale, bendSlope: panel.bendSlope / scale };
  });
  if (residualArea < 0) throw new RangeError('Wing drag exceeds the documented cruise thrust');
  const bodyDrag = speed => .5 * density * speed ** 2 * residualArea;

  // Scratch space belongs to this aircraft. Only the wake history persists
  // between steps. Solve the same equations on the ramp and in free flight.
  // Approximate dCL/dα by 2π with the initial 1/2 Jones response.
  // Solve (I + K D) w_next = K (g(w) + D w). D cancels at convergence.
  const slopes = panels.map(p => Math.PI * p.area / plane.area);
  const precondition = liftingLine(geometry, 2 * halfSpan, inducedFactor, modes, slopes);
  const cell = () => ({ index: -2, cl: 0, slope: 0 });
  const stations = panels.flatMap(panel => [-1, 1].map(sign => ({
    panel, sign, wash: 0, lower: 0, upper: 0, slope: 0, intercept: 0, cell: cell(), motionCell: cell(), speed: 0, alpha: 0,
    flowAlpha: 0, gustAngle: 0, edgeAngle: 0, gust: 0, ground: 1, fold: 0, induction: 0,
  })));
  const circulation = new Float64Array(stations.length), wash = new Float64Array(stations.length);
  function solve(wake, rate) {
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      const gustIndex = gustStart + 2*i;
      const filtered = wake ? gustResponse(wake, rate, gustIndex, s.edgeAngle ?? 0, 2*s.speed/s.panel.chord) : 0;
      s.gust = s.edgeAngle === null ? 0 : filtered;
      s.flowAlpha = wake ? s.alpha - s.gustAngle + s.gust : s.alpha;
      s.motionCell.index = -2;
      s.induction = referenceInduction;
      s.wash = s.speed * referenceInduction;
      s.cell.index = -2;
      s.upper = -Infinity;
    }
    let error, tolerance;
    for (let step = 0; step < 32; step++) {
      for (let i = 0; i < stations.length; i++) {
        const s = stations[i];
        const value = s.induction >= s.lower && s.induction <= s.upper
          ? s.intercept - s.induction * s.slope : s.panel.circulation(s, wake, 2*i);
        circulation[i] = (1 - s.fold) * value + slopes[i >> 1] * s.wash;
      }
      precondition(circulation, wash);
      error = 0;
      for (let i = 0; i < stations.length; i++) {
        const s = stations[i];
        error = Math.max(error, Math.abs(wash[i] - s.wash));
        s.wash = wash[i];
        s.induction = s.speed ? clamp(s.wash / s.speed, -.2, .2) : 0;
      }
      // A fixed absolute cutoff can reverse the weak spiral eigenvalue near trim.
      if (!step) tolerance = clamp(error * 1e-7, 1e-14, 1e-10);
      if (error < tolerance) break;
    }
    // Apply the existing empirical height correction to drag only.
    // Splitting its square root between rows and columns preserves
    // non-negative total drag even in a bank with unequal ground effect.
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      s.force = s.panel.forces(s.speed, s.flowAlpha, wake, rate, 2*i, s.induction, s.gust, s.motionCell);
      circulation[i] = (1 - s.fold) * s.force.circulation * Math.sqrt(s.ground);
    }
    downwash(circulation, wash);
    for (let i = 0; i < stations.length; i++)
      stations[i].inducedDrag = .5 * density * plane.area * circulation[i] * wash[i];
    return error;
  }

  // Symmetric, fixed-attitude test rig. Same panel polars, no wing motion,
  // free-surface effects, tail dynamics or wake history in this steady polar.
  function polar(speed, alpha) {
    let lift = 0, inducedDrag = 0, parasiteDrag = bodyDrag(speed);
    for (const s of stations) {
      s.speed = speed;
      s.alpha = alpha;
      s.gustAngle = 0;
      s.fold = 0;
      s.ground = 1;
    }
    solve();
    for (const s of stations) {
      lift += s.force.lift;
      inducedDrag += s.inducedDrag;
      parasiteDrag += s.force.profileDrag;
    }
    return { lift, inducedDrag, parasiteDrag, drag: inducedDrag + parasiteDrag };
  }
  return { panels, bodyDrag, polar, stations, solve, designCL, inducedFactor };
}
