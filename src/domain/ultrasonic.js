import { scenarioClimate, soundSpeed } from './atmosphere.js';
import { lakeWaves } from './lake-waves.js';

// URM37 V5 nominal range. TORICA's EM_Under converts the pulse to whole
// centimetres and reports the 10 m sentinel above 8 m. Use null for no echo.
const MIN_RANGE = .02, MAX_RANGE = 8;
export function quantizeRange(metres) {
  return metres !== null && metres + 1e-12 >= MIN_RANGE && metres <= MAX_RANGE ? Math.floor(metres * 100 + 1e-9) / 100 : null;
}

// Receive-time pose in horizontal heading axes (forward, right, up).
// Treat air velocity, mount velocity and angular rate as locally constant
// over one pulse. No dependence on frame cadence or the last replay seek.
export function lakeEcho(s, mount, waves, soundSpeed) {
  const cp = Math.cos(s.pitch), sp = Math.sin(s.pitch);
  const cb = Math.cos(s.bank ?? 0), sb = Math.sin(s.bank ?? 0);
  const z = s.height + mount.forward*sp + mount.up*cp*cb;
  if (cp*cb <= 0) return null;
  const heading = s.heading ?? 0, track = (s.track ?? heading) - heading;
  const p = s.rollRate ?? 0, q = s.pitchRate ?? 0, r = s.yawRate ?? 0;
  // ω × mount, projected into the heading frame.
  const sideRate = r*mount.forward + p*mount.up;
  const upRate = q*mount.forward*cb - sideRate*sb;
  const vz = (s.verticalSpeed ?? 0) - q*mount.up*sp + upRate*cp;
  const maxDelay = 2 * MAX_RANGE / soundSpeed;
  if (z > MAX_RANGE + (waves?.bound ?? 0) + maxDelay*(Math.abs(vz) + Math.abs(s.updraft ?? 0))) return null;

  const vx = (s.groundSpeed ?? 0)*Math.cos(track) - q*mount.up*cp - upRate*sp;
  const vy = (s.groundSpeed ?? 0)*Math.sin(track) + sideRate*cb + q*mount.forward*sb;
  const wx = -(s.headwind ?? 0), wy = -(s.crosswind ?? 0), wz = s.updraft ?? 0;
  const mx = (vx-wx)/soundSpeed, my = (vy-wy)/soundSpeed, mz = (vz-wz)/soundSpeed;
  const mach2 = mx*mx + my*my + mz*mz;
  const x = mount.forward*cp - mount.up*sp*cb, y = mount.up*sb;
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const time = s.windTime ?? s.t;

  function gap(range) {
    const delay = 2*range/soundSpeed;
    // Undo the first-order rotation of the body-down axis since emission.
    const norm = 1/Math.sqrt(1 + delay*delay*(p*p + q*q));
    const u = cb + delay*p*sb;
    const dx = (sp*u - delay*q*cp)*norm;
    const dy = (delay*p*cb - sb)*norm;
    const dz = (-cp*u - delay*q*sp)*norm;
    // In the air frame the two legs sum to 2R. The return leg runs
    // from the scattering point to the receiver's current position.
    const out = range * (1 - mach2) / (1 - mx*dx - my*dy - mz*dz);
    const altitude = z - vz*delay + out*(dz + wz/soundSpeed);
    if (!waves) return altitude;
    const along = x - vx*delay + out*(dx + wx/soundSpeed);
    const across = y - vy*delay + out*(dy + wy/soundSpeed);
    return altitude - waves.sample(s.right + across*ch + along*sh,
      s.forward + along*ch - across*sh, time - delay + out/soundSpeed);
  }

  let low = 0, high = MAX_RANGE;
  let above = gap(low);
  if (above <= 0) return null;
  // Near horizontal a crest can cross the beam and fall away before 8 m.
  // Scan from the emitter at <1/30 of the shortest resolved wavelength.
  const grazing = waves && cp*cb < .5;
  const steps = grazing ? 160 : 1;
  let below;
  for (let i = 1; i <= steps; i++) {
    high = MAX_RANGE * i / steps;
    below = gap(high);
    if (below <= 1e-10) break;
    low = high;
    above = below;
  }
  if (below > 1e-10) return null;
  if (below >= 0) return high;
  // Secant interpolation is exact for a stationary, flat reflector. Fall
  // back to bisection for grazing rays where the slope can change quickly.
  for (let i = 0; i < 34; i++) {
    const range = i < 5 ? low + (high-low)*above/(above-below) : (low+high)/2;
    const residual = gap(range);
    if (Math.abs(residual) < 1e-11) return Math.min(range, MAX_RANGE);
    if (residual > 0) { low = range; above = residual; }
    else { high = range; below = residual; }
  }
  return (low+high)/2;
}

// Only keep the active trial. Changing the seed or seeking to another trial
// rebuilds the immutable wave field without accumulating past sessions.
let current;
export function lakeRange(sample, mount) {
  const { waveWeather, gustOffset } = sample;
  if (!current || current.waveWeather !== waveWeather || current.gustOffset !== gustOffset) {
    const { celsius } = scenarioClimate(waveWeather ?? 'reference', gustOffset);
    current = { waveWeather, gustOffset, waves: waveWeather && lakeWaves(waveWeather, gustOffset),
      speed: soundSpeed(celsius) };
  }
  return quantizeRange(lakeEcho(sample, mount, current.waves, current.speed));
}
