import { clamp } from './simulation.js';
import { breezeAt } from './lake-breeze.js';
import { lakeWaves } from './lake-waves.js';
import { WEATHER } from './weather-profiles.js';

export { WEATHER };
export const WIND_RISE_METRES = Object.freeze({ current: 40, previous: 100 });

// Repeatable scenario waves. Signed periods encode travel direction.
// Horizontal amplitudes are fractions of gustSpeed, vertical amplitudes are m/s.
const SWELL = { wavelength: 116, period: 43, phase: 0, amplitude: 0.70 };
const RIPPLE = { wavelength: 37, period: -19, phase: 0.8, amplitude: 0.30 };
const LIFT = { wavelength: 96, period: 52, phase: -0.65, amplitude: 0.29 };
const SINK = { wavelength: 46, period: -31, phase: 0.55, amplitude: 0.11 };
const FULL_TURN = 2 * Math.PI;

function wave({ wavelength, period, phase, amplitude }, pathLength, elapsed) {
  return amplitude * Math.sin(FULL_TURN * (pathLength / wavelength + elapsed / period) + phase);
}

// Neutral surface layer. Use z + z0 so the ratio stays finite through
// water entry and wheel contact. z0 values (m) represent open water and
// a flat grass field; neither venue has a measured roughness profile.
const WIND_REFERENCE_HEIGHT = 10;
const profile = z0 => Object.freeze({ z0, scale: 1 / Math.log1p(WIND_REFERENCE_HEIGHT / z0) });
export const RUNWAY_WIND = profile(.03);
const lakeWind = profile(.001);

export function windHeightFactor(height, surface) {
  const { z0, scale } = surface === 'runway' ? RUNWAY_WIND : lakeWind;
  return Math.log1p(Math.max(0, height) / z0) * scale;
}

// A simulation evaluates the same weather at many positions per substep.
// Resolve the weather preset and wave field once outside that inner loop.
export function fieldWind(field, position, elapsed, waveFlow = position.waveFlow) {
  const wind = breezeAt(field, position.right ?? 0, position.forward ?? position.pathLength ?? 0, elapsed, position.gustOffset);
  const height = position.height ?? WIND_REFERENCE_HEIGHT;
  const ratio = windHeightFactor(height, position.windSurface);
  // Normal flow recovers independently over an assumed 3 m layer.
  const heightFraction = clamp(height / 3, 0, 1);
  const ambient = { headwind: wind.headwind * ratio, crosswind: wind.crosswind * ratio,
    updraft: wind.updraft * (heightFraction ** 2 * (3 - 2 * heightFraction)) };
  if (!waveFlow || position.windSurface === 'runway') return ambient;
  return waveFlow(position, elapsed, ambient, position.axes, position.patch, wind);
}

// Longitudinal wind for the custom aircraft's telemetry comparison only.
// Fixed in platform coordinates. No dependence on flight time or pilot input.
export function trainerReferenceWind({forward=0}) {
  const deck = clamp(1+forward/10,0,1);
  const lake = clamp(forward/WIND_RISE_METRES.current,0,1);
  return {headwind:.55+.50*deck+.45*lake, updraft:0};
}

export function windAt(mode, position, elapsed, riseLength = WIND_RISE_METRES.current) {
  if (!Object.hasOwn(WEATHER, mode)) throw new RangeError('Unknown weather mode: ' + mode);
  const weather = WEATHER[mode];
  const pathLength = typeof position === 'number' ? position : position.pathLength ?? 0;
  if (weather.field) {
    // Replay records the wave flag. Live stations already share the wave field.
    const waveFlow = position.waveFlow ?? (position.waveAir && position.windSurface !== 'runway'
      && lakeWaves(mode, position.gustOffset ?? 0).airAt);
    return fieldWind(weather.field, position, elapsed, waveFlow);
  }
  if (weather.headwind !== undefined) return { headwind: weather.headwind, crosswind: weather.crosswind, updraft: 0 };
  const exposure = clamp(pathLength / riseLength, 0, 1);
  const mean = weather.lakeWindSpeed * exposure;
  if (!weather.gustSpeed || exposure === 0) return { headwind: mean, updraft: 0 };

  const blend = exposure * exposure * (3 - 2 * exposure);
  return {
    headwind: mean + blend * weather.gustSpeed * (wave(SWELL, pathLength, elapsed) + wave(RIPPLE, pathLength, elapsed)),
    updraft: blend * (wave(LIFT, pathLength, elapsed) + wave(SINK, pathLength, elapsed)),
  };
}

// Incoming components resolved along the nose and the right wing. Preserve
// the sign when crossing the timing line in the opposite direction.
export function windInHeading({ headwind, crosswind = 0, updraft = 0 }, heading) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return { headwind: headwind*c + crosswind*s, crosswind: crosswind*c - headwind*s, updraft };
}

// Angles on the wind dial are clockwise from the aircraft nose, pointing downwind.
export function windDial({ headwind, crosswind }) {
  return { speed: Math.hypot(headwind, crosswind), angle: Math.atan2(-crosswind, -headwind) };
}

export function windReading(mode, heading, position, elapsed) {
  return windDial(windInHeading(windAt(mode, position, elapsed), heading));
}
