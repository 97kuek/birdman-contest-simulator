import { breezeAt } from './lake-breeze.js';
import { WEATHER } from './weather-profiles.js';
import { GRAVITY, RADIANS_PER_DEGREE } from './units.js';

export const PLATFORM_YAW = 65 * RADIANS_PER_DEGREE;
// The three resolved bands are shared with the vertex and fragment shaders.
// Shorter waves are surface detail only. Snapshot phases use the trial's
// wind clock, independent of rendering speed, setup time and replay seeking.
const bands = [
  [9.7, .027, 0, .921, .390],
  [4.1, .021, 2, .725, .689],
  [1.82, .014, 4, .984, .178],
];
export const lakeModes = bands.flatMap(([length, amplitude, phase, x, z]) => {
  const direction = Math.atan2(z,x);
  const spread = .36 + .13 * Math.sin(phase + 1);
  function mode(k, a, angle, offset) {
    const omega = Math.sqrt(GRAVITY*k + .000073*k**3);
    return { k, omega, amplitude: a, x: Math.cos(angle), z: Math.sin(angle), phase: offset };
  }
  const k = 2 * Math.PI / length;
  return [mode(k, amplitude * .63, direction, phase),
    mode(k * 1.17, amplitude * .37, direction + spread, phase * 2.34 + 1.2)];
});

// exp(-12) leaves less than 0.00062% of the surface amplitude.
const airCutoff = 12;
const sumAmplitude = lakeModes.reduce((sum, wave) => sum + wave.amplitude, 0);
const windScale = speed => .13 + .64 * speed;
const sinc = x => Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x;

// Coordinates are right and forward from the launch platform. Head and
// crosswind are incoming components, so the waves travel downwind.
export function lakeWaves(weather, offset = 0, { airMotion = true, surfaceRelief = true } = {}) {
  const field = WEATHER[weather]?.field;
  if (!field) return null;
  const rotation = PLATFORM_YAW + Math.atan2(field.cross, field.head);
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const modes = lakeModes.map(m => ({ ...m, right: m.x*c - m.z*s, forward: -m.x*s - m.z*c }));
  // Air disturbances decay exponentially with height. Visit long waves
  // first so all remaining bands can be skipped at the original cutoff.
  const airModes = modes.slice().sort((a, b) => a.k - b.k);
  const speedMax = Math.hypot(Math.abs(field.head)+field.along, Math.abs(field.cross)+field.lateral);
  const bound = sumAmplitude * 1.24 * windScale(speedMax);
  function amplitudeAt(right, forward, time, wind = breezeAt(field, right, forward, time, offset)) {
    const group = 1 + .14*Math.cos(.10*right + .07*forward - .27*time)
      + .10*Math.cos(.04*right - .12*forward + .31*time);
    return group * windScale(Math.hypot(wind.headwind,wind.crosswind));
  }

  function sample(right, forward, time, elevation, out) {
    const scale = amplitudeAt(right, forward, time);
    let level = 0, lateral = 0, along = 0, up = 0;
    for (const mode of modes) {
      const phase = mode.k * (right*mode.right + forward*mode.forward) - mode.omega*time + mode.phase;
      const surface = mode.amplitude * Math.sin(phase);
      level += surface;
      if (out) {
        // Linear deep-water orbital velocity. Continue the surface velocity
        // above mean level, avoiding exponential growth in a crest.
        const factor = mode.omega * Math.exp(mode.k * Math.min(elevation, 0));
        lateral += mode.right * factor * surface;
        along += mode.forward * factor * surface;
        up -= factor * mode.amplitude * Math.cos(phase);
      }
    }
    if (!out) return level * scale;
    out.level = level * scale;
    out.right = lateral * scale;
    out.forward = along * scale;
    out.up = up * scale;
    return out;
  }

  // Linear potential above a travelling wave: w(0) = (∂t + U·∇)η.
  // In the air the horizontal perturbation is opposite to that in water.
  // Freeze the slowly varying envelope and ambient wind over each patch.
  function airAt(position, time, wind, axes, patch, referenceWind) {
    const { right, forward } = position;
    const height = Math.max(0, position.height);
    if (airModes[0].k * height >= airCutoff)
      return { headwind: wind.headwind, crosswind: wind.crosswind, updraft: wind.updraft, effectiveLevel: 0 };
    const verticalOnly = patch?.verticalOnly;
    const scale = amplitudeAt(right, forward, time, referenceWind);
    let level = 0, head = 0, cross = 0, up = 0;
    for (const m of airModes) {
      const kh = m.k * height;
      if (kh >= airCutoff) break;
      let weight = scale * m.amplitude * Math.exp(-kh);
      let phase = m.k * (right*m.right + forward*m.forward) - m.omega*time + m.phase;
      if (patch) {
        // Horizontal projection of chord and span. Integrate each sine
        // over the panel instead of sampling a crest at its load centroid.
        const along = m.k * (m.right*axes.sh + m.forward*axes.ch);
        const across = m.k * (m.right*axes.ch - m.forward*axes.sh);
        const kSpan = across*axes.cb + along*axes.sp*axes.sb;
        weight *= sinc(.5 * patch.chord * along * axes.cp) * sinc(.5 * patch.width * kSpan);
        phase += patch.offset * kSpan;
      }
      // Leading-edge gusts need only the vertical velocity.
      const rate = airMotion ? m.omega + m.k * (wind.headwind*m.forward + wind.crosswind*m.right) : 0;
      if (airMotion) up -= rate * weight * Math.cos(phase);
      if (verticalOnly) continue;
      const displacement = weight * Math.sin(phase);
      level += displacement;
      if (airMotion) {
        head += rate * displacement * m.forward;
        cross += rate * displacement * m.right;
      }
    }
    // Use the filtered plane only in the quasi-steady induced-drag model.
    // Collision and water forces always see the unfiltered surface.
    return { headwind: wind.headwind + head, crosswind: wind.crosswind + cross,
      updraft: wind.updraft + up, effectiveLevel: surfaceRelief ? level : 0 };
  }

  // Average the wave plane over a rectangular waterline. Over the short
  // response interval assume constant heading, speed and local wind envelope.
  // Each sine is filtered analytically, so seeking never needs frame history.
  function support({right, forward, heading, speed}, time, {length, beam, lag}) {
    const c = Math.cos(heading), s = Math.sin(heading);
    const scale = amplitudeAt(right, forward, time);
    let height = 0, along = 0, across = 0;
    for (const m of modes) {
      const kForward = m.k * (m.right*s + m.forward*c);
      const kRight = m.k * (m.right*c - m.forward*s);
      const areaMean = sinc(kForward * length/2) * sinc(kRight * beam/2);
      const phase = m.k * (right*m.right + forward*m.forward) - m.omega*time + m.phase;
      // First-order lag at the apparent frequency encountered by this hull.
      const q = (m.omega - speed*kForward) * lag;
      const weight = scale * m.amplitude * areaMean / (1 + q*q);
      const sin = Math.sin(phase), cos = Math.cos(phase);
      height += weight * (sin + q*cos);
      const gradient = weight * (cos - q*sin);
      along += kForward * gradient;
      across += kRight * gradient;
    }
    return { height, along, across };
  }
  return { bound, sample, support, airAt: airMotion || surfaceRelief ? airAt : null };
}

// Locate a point in heading axes, then rotate the sampled current back to
// those axes. A contact query needs only the elevation, not the velocity.
export function surfaceAt(waves, pose, time) {
  const c = Math.cos(pose.heading), s = Math.sin(pose.heading);
  function at(aft, side, elevation, out) {
    const right = pose.right + side*c - aft*s, forward = pose.forward - aft*c - side*s;
    const water = waves.sample(right, forward, time, elevation, out);
    if (!out) return water;
    const across = water.right*c - water.forward*s;
    water.forward = water.forward*c + water.right*s;
    water.right = across;
    return water;
  }
  return { bound: waves.bound, at };
}
