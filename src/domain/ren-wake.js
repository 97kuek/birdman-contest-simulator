import { rings } from './ren-swirl.js';
import { modalMean, DEFAULT_MODES } from './lifting-line.js';
import { halfSpan, spanRatio, renPanels, renSparHeight, renSparOutboardSlope } from './ren-wing.js';
import { REN_TAIL } from './ren-tail.js';

// Keep wing circulation, gusts and rotor wash in separate regions.
export const jonesCount = 4 * renPanels.length;
export const transportCells = 16;
export const separationStart = jonesCount;
export const downStart = separationStart + 2 * renPanels.length, sideStart = downStart + transportCells;
export const gustStart = sideStart + transportCells;
const rudderStart = gustStart + 4 * renPanels.length;
export const slipStart = rudderStart + 2;
const finCells = 2;
const slipCells = transportCells + finCells;
export const slipRight = slipStart + slipCells;
const slipDown = slipRight + slipCells;
export const wakeSize = slipDown + slipCells;
export const swirlSize = rings.length * slipCells;
export const aftSwirlStart = wakeSize + rings.length * transportCells;

function convectSwirl(wake, rate, i, frequency, input) {
  const start = wakeSize + i * rings.length;
  const reverse = frequency < 0;
  const from = start + (reverse ? rings.length : -rings.length);
  for (let k = 0; k < rings.length; k++) {
    const upstream = reverse ? (i + 1 < slipCells ? wake[from + k] : 0)
      : (i ? wake[from + k] : input[k]);
    rate[start + k] = Math.abs(frequency) * (upstream - wake[start + k]);
  }
}

// Jones approximation of Wagner's circulatory step. Return the
// correction to the steady value, so a step starts at half strength.
export function wagnerCorrection(state, i, input) {
  return .165 * state[i] + .335 * state[i + 1] - .5 * input;
}

export function wagnerRates(state, rate, i, input, reducedRate) {
  rate[i] = .0455 * reducedRate * (input - state[i]);
  rate[i + 1] = .3 * reducedRate * (input - state[i + 1]);
}

// Only all-moving fin deflection excites this pair. Wing sidewash and
// rotor wake already travel to the fin through their own histories.
export function rudderCorrection(state, rate, angle, axial, k) {
  if (!state || axial <= 0) return 0;
  const { span, area } = REN_TAIL.vertical;
  // Solve c = .5 (angle - k c) + memory, c = CL/(2π).
  // The static fin slope already includes the induced angle k c.
  const memory = wagnerCorrection(state, rudderStart, 0);
  const c = (.5 * angle + memory) / (1 + .5 * k);
  wagnerRates(state, rate, rudderStart, angle - k * c, 2 * axial * span / area);
  return (1 + k) * c - angle;
}

// Two-term Küssner response to a leading-edge gust. Independent of the
// Wagner history: a step in wind, unlike a step in wing incidence, starts
// at zero circulatory lift. The clock runs in half-chords travelled.
export function gustResponse(state, rate, i, input, reducedRate) {
  rate[i] = .13 * reducedRate * (input - state[i]);
  rate[i+1] = reducedRate * (input - state[i+1]);
  return .5 * (state[i] + state[i+1]);
}

// Wing-fixed axes are forward, right, down. For a unit sine mode of
// circulation integrate the bound vortex along the curved spar and
// the trailing sheet of semi-infinite filaments of strength -dΓ/dy.
// Evaluate the component normal to the receiving tail surface.
export function modalWash(plane, tail, n, vertical, core, slices = 1024, samples = 32) {
  const half = plane.span / 2, arm = tail.arm, scale = spanRatio(plane);
  const step = Math.PI / slices;
  let result = 0;
  for (let j = 0; j < slices; j++) {
    const theta = (j + .5) * step;
    const y = half * Math.cos(theta);
    const height = renSparHeight(y / scale);
    const dzdy = -Math.sign(y) * renSparOutboardSlope(y / scale) / scale;
    const bound = Math.sin(n * theta) * half * Math.sin(theta);
    const trailing = n * Math.cos(n * theta);
    for (let k = 0; k < samples; k++) {
      const offset = ((k + .5) / samples - .5) * tail.span;
      const dy = (vertical ? 0 : offset) - y;
      const dz = height - tail.height - (vertical ? offset : 0);
      const transverse2 = dy * dy + dz * dz + core * core;
      const radius2 = arm * arm + transverse2, inv = 1 / Math.sqrt(radius2);
      result += bound * arm * (vertical ? -dzdy : 1) * inv / radius2
        + trailing * (vertical ? dz : -dy) * (1 + arm * inv) / transverse2;
    }
  }
  // Γ = 2 S /(π b) Σ A_n sin(nθ), Biot-Savart factor 1/(4π).
  return result * step * plane.area / (2 * Math.PI ** 2 * plane.span * samples);
}

// The trim geometry is fixed. Integrate it once, never inside a flight step.
const cache = new WeakMap();
function tailInfluence(plane, modes = DEFAULT_MODES, core = .15) {
  if (!cache.has(plane)) cache.set(plane, new Map());
  const table = cache.get(plane), key = modes + '/' + core;
  if (table.has(key)) return table.get(key);
  const down = new Float64Array(renPanels.length), side = new Float64Array(renPanels.length);
  for (let n = 1; n <= modes; n++) {
    const vertical = n % 2 === 0;
    const tail = vertical ? REN_TAIL.vertical : REN_TAIL.horizontal;
    const gain = modalWash(plane, tail, n, vertical, core);
    const row = vertical ? side : down;
    for (let i = 0; i < row.length; i++) row[i] += gain * modalMean(renPanels[i], halfSpan, n);
  }
  const elliptical = renPanels.reduce((sum, p, i) => sum + 2 * p.fraction * down[i], 0);
  const influence = { down, side, elliptical };
  table.set(key, influence);
  return influence;
}

// First-order upwind transport of induced flow angle. Mean travel time
// is arm / forward speed. No history denotes a steady test fixture.
export function convect(wake, rate, start, input, speed, arm) {
  if (!wake) return input;
  const frequency = transportCells * speed / arm;
  for (let i = start; i < start + transportCells; i++) {
    rate[i] = frequency * (input - wake[i]);
    input = wake[i];
  }
  return input;
}

// Use the trim incidence to cancel only the reference ellipse. Loading
// changes from spanwise variations of airspeed must still reach the tail.
export function createTailWake(plane, designCL, { modes, core, omitWash, instantWash } = {}) {
  const { down, side, elliptical } = tailInfluence(plane, modes, core);
  const trim = designCL * elliptical;
  return (stations, axial, wake, rate) => {
    let normal = 0, lateral = 0, mean = 0;
    for (let i = 0; i < down.length; i++) {
      const l = stations[2*i], r = stations[2*i + 1];
      const gl = l.force.circulation * (1 - l.fold), gr = r.force.circulation * (1 - r.fold);
      normal += down[i] * (gl + gr);
      lateral += side[i] * (gr - gl);
      mean += (l.speed + r.speed) * l.panel.fraction;
    }
    const speed = Math.max(0, axial);
    const downInput = mean ? normal / mean - trim : 0;
    const sideInput = mean ? lateral / mean : 0;
    const downAngle = convect(wake, rate, downStart, downInput, speed, REN_TAIL.horizontal.arm);
    const sideAngle = convect(wake, rate, sideStart, sideInput, speed, REN_TAIL.vertical.arm);
    return {
      downwash: omitWash ? 0 : speed * (instantWash ? downInput : downAngle),
      sidewash: omitWash ? 0 : speed * (instantWash ? sideInput : sideAngle),
    };
  };
}

// NASA CR-3887, (11)–(12): axial induction grows downstream and
// continuity sets the local streamtube radius. One-sided flow only.
function wakeRadius(radius, axial, induction, gain) {
  const disk = axial + induction, local = axial + gain * induction;
  return disk > 0 && local > 0 ? radius * Math.sqrt(disk / local) : 0;
}

// Clip the streamtube chord to the span. The extra force from the wash
// acts at the midpoint of that overlap (uniform chord approximation).
function overlap(span, radius, along, normal) {
  const half = Math.sqrt(Math.max(0, radius ** 2 - normal ** 2));
  const lo = Math.max(-span / 2, along - half);
  const hi = Math.min(span / 2, along + half);
  return hi > lo ? { fraction: (hi - lo) / span, arm: (lo + hi) / 2 } : { fraction: 0, arm: 0 };
}

// Advect transverse displacement with the local flow. Wind samples are
// aircraft-relative velocities, so air drifts in the opposite direction.
// p rotates the right/down coordinates around the moving shaft line.
function convectAxis(wake, rate, i, frequency, side, down, p) {
  const y = slipRight + i, z = slipDown + i;
  const back = frequency < 0;
  const inside = back ? i + 1 < slipCells : i > 0;
  const step = back ? 1 : -1;
  const speed = Math.abs(frequency);
  rate[y] = speed * ((inside ? wake[y + step] : 0) - wake[y]) - side + p * wake[z];
  rate[z] = speed * ((inside ? wake[z + step] : 0) - wake[z]) - down - p * wake[y];
}

export function createSlipstream(plane, legacy = false) {
  const { horizontal, vertical } = REN_TAIL;
  const { radius, shaftHeight, shaftForward } = plane;
  const hOffset = horizontal.height - shaftHeight, vOffset = vertical.height - shaftHeight;
  // Track the centreline and disk-equivalent induction. Both tail centres
  // are cell endpoints, so the fin receives the same disturbance later.
  const dx = (shaftForward + horizontal.arm) / transportCells;
  const finDx = (vertical.arm - horizontal.arm) / finCells;
  const gains = Array.from({ length: slipCells }, (_, i) => {
    const z = i < transportCells ? (i + .5) * dx
      : transportCells * dx + (i - transportCells + .5) * finDx;
    return 1 + z / Math.hypot(radius, z);
  });
  const gainAt = ({ arm }) => 1 + (shaftForward + arm) / Math.hypot(radius, shaftForward + arm);
  const hGain = gainAt(horizontal), vGain = gainAt(vertical);

  return (axial, induced, wake, rate, flow, p = 0, swirl) => {
    const transportSpin = swirl && wake && !legacy;
    if (transportSpin && wake.length !== wakeSize + swirlSize) throw new RangeError('Invalid swirl history');
    const skew = wake && !legacy && flow;
    let h = induced, v = induced;
    let hRight = 0, hDown = 0, vRight = 0, vDown = 0;
    if (wake && !legacy) {
      // Upwind transport at the local air speed, including self-advection
      // during stationary spin-up. Split positive and negative fluxes so
      // reversed inflow flushes the axis from the ambient aft boundary.
      // Interpolate station velocities on the shaft line. The tail samples
      // already include pitch and yaw rates. Remove roll due to their height.
      const hub = flow?.hub, tail = flow?.tailFlow, fin = flow?.finFlow;
      const tailSide = flow ? tail.side - p * hOffset : 0;
      const finSide = flow ? fin.side - p * vOffset : 0;
      let previous = induced;
      for (let i = 0; i < gains.length; i++) {
        const j = slipStart + i, gain = gains[i];
        const value = wake[j], next = i + 1 < slipCells ? wake[j + 1] : 0;
        const upstream = Math.max(0, axial + gain * previous);
        const here = axial + gain * value;
        const downstream = Math.min(0, axial + gain * next);
        const width = i < transportCells ? dx : finDx;
        rate[j] = (upstream ** 2 - here * Math.abs(here) - downstream ** 2) / (2 * gain * width);
        if (transportSpin) convectSwirl(wake, rate, i, here / width, swirl);
        if (flow) {
          const fore = i < transportCells;
          const t = fore ? (i + .5) / transportCells : (i - transportCells + .5) / finCells;
          const side = fore ? hub.side + t * (tailSide - hub.side) : tailSide + t * (finSide - tailSide);
          const down = fore ? hub.down + t * (tail.down - hub.down) : tail.down + t * (fin.down - tail.down);
          convectAxis(wake, rate, i, here / width, side, down, p);
        }
        previous = value;
      }
      h = wake[slipStart + transportCells - 1];
      v = wake[slipRight - 1];
      if (flow) {
        hRight = wake[slipRight + transportCells - 1];
        hDown = wake[slipDown + transportCells - 1];
        vRight = wake[slipDown - 1];
        vDown = wake[wakeSize - 1];
      }
    }
    const hr = legacy ? radius : wakeRadius(radius, axial, h, hGain);
    const vr = legacy ? radius : wakeRadius(radius, axial, v, vGain);
    const horizontalHit = overlap(horizontal.span, hr, hRight, hDown + hOffset);
    const verticalHit = overlap(vertical.span, vr, vDown + vOffset, vRight);
    // A steady fixture with no time history passes the reduced swirl
    // directly from the stabiliser to the fin in the same solve.
    const spin = transportSpin ? wake : swirl && swirl.slice();
    // The first cell behind the horizontal tail receives its outgoing
    // circulation, after that surface has extracted angular momentum.
    const outflow = transportSpin ? Math.max(0, axial + gains[transportCells] * wake[slipStart + transportCells]) / finDx : 0;
    const instant = 2 * Math.min(Math.max(0, axial + induced), induced);
    return {
      horizontal: legacy ? instant : hGain * h,
      vertical: legacy ? instant : vGain * v,
      horizontalFraction: horizontalHit.fraction, verticalFraction: verticalHit.fraction,
      horizontalArm: skew || swirl ? horizontalHit.arm : 0,
      verticalArm: skew || swirl ? verticalHit.arm : 0,
      hRight, hDown, vRight, vDown,
      horizontalSwirl: swirl && { spin, start: transportSpin ? aftSwirlStart - rings.length : 0,
        rate, outflow, steady: !transportSpin, radius: hr, centre: hRight, offset: hDown + hOffset, direction: 1 },
      verticalSwirl: swirl && { spin, start: transportSpin ? wakeSize + swirlSize - rings.length : 0,
        radius: vr, centre: vDown + vOffset, offset: vRight, direction: -1 },
    };
  };
}
