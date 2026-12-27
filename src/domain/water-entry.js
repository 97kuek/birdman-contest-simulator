import { interpolate, STEPS_PER_SECOND as HZ, clamp } from './simulation.js';
// A reduced-order water-entry model. Each station represents an effective
// waterplane area, trapped volume and opening, not the outline of a sealed hull.
import { waterFairing } from './water-fairing.js';
import { waterPoint, speedAt, waterImpulse, WATER_DENSITY } from './water-impulse.js';
import { lakeWaves, surfaceAt } from './lake-waves.js';
import { wingSplashTracker } from './wing-splash.js';
import { waterWing } from './water-wing.js';
import { wingBendShape } from './wing-structure.js';
import { waterRotor } from './water-rotor.js';
import { GRAVITY, RAD_PER_RPM } from './units.js';
import { wingRise } from './trainer.js';
import { aircraftProfile } from './aircraft-profiles.js';
import { isPowered } from './aircraft-kind.js';
import { REN_STRUCTURE, spanRatio, renSparHeight, wingHinge } from './ren-wing.js';
import { REN_TAIL, tailSection } from './ren-tail.js';
import { WEATHER, windAt } from './weather.js';
import { AIR_DENSITY, flightDensity } from './atmosphere.js';
import { CG_HEIGHT } from './aircraft-dynamics.js';

export const WATER_RUNOUT_SECONDS = 4;
const UNLOAD_SECONDS = .65;
const cached = new WeakMap();

function tailLoad(system, elevator, airAt, cb, sb, cp, sp, height, surface) {
  const { height: y, arm } = REN_TAIL.horizontal;
  const tail = waterPoint(0, y - CG_HEIGHT, arm, cb, sb, cp, sp);
  if (height + tail.height <= (surface?.bound ?? 0) &&
      height + tail.height <= (surface?.at(tail.aft, tail.side) ?? 0)) return;
  const air = airAt(tail);
  const axis = tail.forward.map((v, i) => v * cp + tail.vertical[i] * sp);
  const down = tail.forward.map((v, i) => cb * (v * sp - tail.vertical[i] * cp) - sb * tail.right[i]);
  const force = elevator(speedAt(axis, air), speedAt(down, air), 0);
  system.apply(axis, 0, force.axial);
  system.apply(down, 0, force.normal);
}

// Evaluate the first wet point once per consumer, independent of replay time.
// Positive strike speed means motion into the water, including wing rotation.
export function waterImpact(contact) {
  const waves = contact.waveWeather && lakeWaves(contact.waveWeather, contact.gustOffset);
  const startTime = contact.windTime ?? contact.t ?? 0;
  const side = contact.contactSide ?? 0, aft = contact.contactAft ?? 0;
  const sp0 = Math.sin(contact.pitch), cp0 = Math.cos(contact.pitch);
  const cb0 = Math.cos(contact.bank), sb0 = Math.sin(contact.bank);
  const q = contact.pitchRate ?? 0, r = contact.yawRate ?? 0;
  const yaw = (q * sb0 + r * cb0) / Math.max(.001, cp0);
  const bankRate = (contact.rollRate ?? 0) + yaw * sp0, pitchVelocity = q * cb0 - r * sb0;
  const impactWater = waves && surfaceAt(waves, contact, startTime).at(aft, side, contact.contactLevel, {});
  const strikeSpeed = Math.max(0, (impactWater?.up ?? 0) - contact.verticalSpeed + side * cp0 * bankRate + aft * pitchVelocity);
  // Recover the local wing vertex for the short initial slamming load.
  const aboveImpact = contact.height - (contact.contactLevel ?? 0);
  const rotatedUp = -aboveImpact * cp0 + aft * sp0;
  const impact = !contact.propellerContact && Math.abs(side) > 1 ? {
    z: aft * cp0 + aboveImpact * sp0,
    up: rotatedUp * cb0 + side * sb0,
    x: side * cb0 - rotatedUp * sb0,
  } : null;
  return { waves, startTime, side, bankRate, pitchVelocity, yaw, strikeSpeed, impact };
}

function waterHistory(contact, hull, substeps, fairingOptions) {
  if (!Number.isInteger(substeps) || substeps < 1) throw new RangeError('Invalid water substeps');
  const profile = aircraftProfile(contact.aircraftId,contact.design), powered = !!profile.propulsion;
  const mass = profile.mass, half = (profile.trainer?.span ?? profile.span) / 2;
  const { waves, startTime, side, bankRate, pitchVelocity, yaw, strikeSpeed, impact } = waterImpact(contact);
  const { airWeather, gustOffset } = contact;
  const spatialWind = WEATHER[airWeather]?.field;
  const density = airWeather ? flightDensity(airWeather, gustOffset, AIR_DENSITY) : AIR_DENSITY;
  const elevator = powered && tailSection(REN_TAIL.horizontal, density);
  // Tail and rotor consume the buffer sequentially, without retaining it.
  const localAir = powered && new Float64Array(7);
  const windAlong = contact.headwind ?? 0, windAcross = contact.crosswind ?? 0;
  const scale = powered ? spanRatio(profile) : 1;
  const hinge = powered ? wingHinge(profile.propulsion) : profile.design.aircraftId === 'qx25' ? .80 : .60;
  const panels = [-1, 1].map(sign => waterWing(contact.wing, sign, half, hinge));
  const panelIndex = x => Number(x > 0);
  const impactArea = .65; // effective area after 12 cm immersion, not at first contact
  const wingAft = profile.wingAft ?? 0;
  const wingUp = x => powered ? renSparHeight(x / scale) - CG_HEIGHT : profile.trainer ? profile.wingHeight - CG_HEIGHT + wingRise(profile.trainer,x) : profile.wingHeight + (x / half) ** 2 * 1.05;
  const unloadedTip = powered ? -REN_STRUCTURE.trimTip : 0;
  const tipAt = (x, t) => {
    const initial = contact.wing?.[x > 0 ? 'rightTip' : 'leftTip'] ?? 0;
    return unloadedTip + (initial - unloadedTip) * Math.exp(-t / UNLOAD_SECONDS);
  };
  const bendAt = (x, t) => tipAt(x, t) * wingBendShape(profile.design.aircraftId ?? 'ryukai', Math.abs(x) / half);
  const splashes = [];
  const tracker = x => wingSplashTracker(splashes, x, contact);
  const wingTips = [-half, half].map(tracker);
  const cells = [];
  function cell(x, z, up, area, volume, opening) {
    cells.push({ x, z, up, area, volume, opening, flooded: 0, splash: x && tracker(x) });
  }
  // Cockpit bays, fairing ends, tail and four wing flotation stations. Wet film and
  // damaged covering admit water; the ribs retain residual displacement.
  const keel = Math.max(-.53, Math.min(...(hull.bodyPlanar ?? hull.planar ?? hull).map(point => point[1])));
  const cockpitOpening = .003 + .006 * clamp(strikeSpeed / 3, 0, 1);
  const frames = powered && (hull.water ?? hull).fairing;
  const fairing = frames?.length > 1 && waterFairing(frames, 3 * cockpitOpening, {
    pilotVolume: (profile.mass - profile.emptyMass) / WATER_DENSITY, ...fairingOptions,
  });
  if (!fairing) {
    const cg = profile.cg ?? 0;
    for (const z of [-.62,.62]) cell(0, z-cg, keel, .21, .075, cockpitOpening);
    cell(0, -1.25-cg, keel + .28, .08, .030, cockpitOpening);
  }
  cell(0, profile.tailArm ?? 6, powered ? .54 : .35, .075, .016, .002);
  for (const sign of [-1,1]) {
    for (const fraction of [.30,.82]) {
      const x = sign * fraction * half;
      cell(x, wingAft, wingUp(x), .72, .075, .003);
    }
  }
  const rotor = powered && contact.rpm !== undefined &&
    waterRotor(profile.propulsion, profile.propulsion.shaftHeight - CG_HEIGHT, WATER_DENSITY, density, !!spatialWind, !!contact.rotorMode);
  let s = { height: contact.height ?? -keel, verticalSpeed: contact.verticalSpeed, bank: contact.bank, pitch: contact.pitch,
    leftFold: panels[0].fold, rightFold: panels[1].fold,
    ...(fairing && { displaced: 0, flooded: 0 }),
    ...(rotor && { omega: contact.rpm * RAD_PER_RPM, propellerAngle: contact.propellerAngle ?? 0, wetFraction: 0 }),
    bankRate, pitchVelocity, heading: contact.heading, yaw, forward: contact.forward, right: contact.right,
    vForward: contact.groundSpeed * Math.cos(contact.track), vRight: contact.groundSpeed * Math.sin(contact.track) };
  const samples = [s], dt = 1/(HZ * substeps);
  const shaft = rotor && new Float64Array(HZ * WATER_RUNOUT_SECONDS * substeps + 1);
  if (shaft) shaft[0] = s.omega;
  // A shaft can come to rest within a 120 Hz frame. Integrate the actual
  // non-negative substep speeds to avoid reversing when seeking near a stop.
  function spinAt(sample, index, fraction) {
    let omega = sample.omega, angle = sample.propellerAngle;
    const count = fraction * substeps;
    for (let i = 0; i < count; i++) {
      const part = Math.min(1, count - i);
      const next = omega + part * (shaft[index * substeps + i + 1] - omega);
      angle += .5 * dt * part * (omega + next);
      omega = next;
    }
    return { propellerAngle: angle, rpm: omega / RAD_PER_RPM, watts: 0 };
  }
  const brokenAt = panels.map(panel => panel.failed ? 0 : Infinity);
  const { rollInertia, pitchInertia } = profile;
  const inertia = [mass, mass, mass, rollInertia, pitchInertia, profile.yawInertia ?? rollInertia + pitchInertia];
  if (rotor) inertia.push(0); // waterRotor adds the coupled inertia
  const system = waterImpulse(inertia, dt);
  const damping = [0, 0, 0, .7, 1.4, 2.5, 0];
  let step = 0;
  function ensure(index) {
    const target = Math.min(index, HZ * WATER_RUNOUT_SECONDS) * substeps;
    while (step < target) {
      const i = ++step;
      // Predict contact geometry halfway through the impulse interval.
      // Evaluating immersion only at the start delays fast tip impacts.
      const h = dt / 2;
      const mid = {
        height: s.height + h * s.verticalSpeed, bank: s.bank + h * s.bankRate,
        pitch: s.pitch + h * s.pitchVelocity, heading: s.heading + h * s.yaw,
        forward: s.forward + h * s.vForward, right: s.right + h * s.vRight,
        ...(rotor && { omega: s.omega, propellerAngle: s.propellerAngle + h * s.omega }),
      };
      const cb = Math.cos(mid.bank), sb = Math.sin(mid.bank), cp = Math.cos(mid.pitch), sp = Math.sin(mid.pitch);
      const ch = Math.cos(mid.heading), sh = Math.sin(mid.heading);
      const rates = [s.vForward * ch + s.vRight * sh, s.vRight * ch - s.vForward * sh,
        s.verticalSpeed, s.bankRate, s.pitchVelocity, s.yaw];
      if (rotor) rates.push(s.omega);
      const t = (i - .5) * dt, moments = [0, 0], supports = [0, 0], reactions = [];
      const surface = waves && surfaceAt(waves, mid, startTime + t);
      function waterAt(point) {
        return surface && surface.at(point.aft, point.side, mid.height + point.height, {});
      }
      const speed2 = s.vForward ** 2 + s.vRight ** 2;
      const airFraction = Math.min(1, speed2 / Math.max(.0001, contact.groundSpeed ** 2)) * Math.exp(-t / UNLOAD_SECONDS);
      system.reset(rates, damping);
      system.rhs[2] += dt * (-mass * GRAVITY + (contact.airborneLiftN ?? 0) * airFraction);
      function wetPoint(x, point, flow, dragArea, dampingArea, buoyancy, center = point) {
        const { forward, right } = center;
        const { vertical } = point;
        const u = flow?.forward ?? 0, v = flow?.right ?? 0, w = flow?.up ?? 0;
        const resistance = .5 * WATER_DENSITY * dragArea * Math.hypot(speedAt(forward, rates)-u, speedAt(right, rates)-v);
        system.apply(forward, resistance, resistance * u);
        system.apply(right, resistance, resistance * v);
        const damping = .5 * WATER_DENSITY * dampingArea * Math.max(0, w - speedAt(vertical, rates));
        system.apply(vertical, damping, buoyancy + damping * w);
        if (x) reactions.push({ x, vertical, damping, buoyancy, forward, right, resistance, u, v, w });
      }
      const immersion = fairing && fairing.apply(system, rates, mid, surface, cb, sb, cp, sp, dt);
      for (const c of cells) {
        const panel = panels[panelIndex(c.x)];
        const { x, up } = c.x ? panel.position(c.x, c.up + bendAt(c.x,t)) : c;
        const point = waterPoint(x, up, c.z, cb, sb, cp, sp);
        const height = mid.height + point.height;
        const dry = height >= (surface?.bound ?? 0);
        const flow = dry ? null : waterAt(point);
        if (c.x) c.splash(t, mid, ch, sh, point.aft, point.side, height, flow?.level, surface);
        if (dry) continue;
        const depth = (flow?.level ?? 0) - mid.height - point.height;
        if (depth <= 0) continue;
        const displaced = Math.min(c.volume, c.area * depth);
        c.flooded = Math.min(c.volume * .80, c.flooded + dt * .62 * (c.x && panel.failed ? .025 : c.opening) * Math.sqrt(2 * GRAVITY * depth));
        // Frontal pressure acts halfway down the wetted face, not at the keel.
        const draft = Math.min(depth, c.volume / c.area);
        const center = waterPoint(x, up + draft / 2, c.z, cb, sb, cp, sp);
        // The three stations on a glider are sections of ONE cockpit.
        // Applying a full frontal drag area at each keel point made even
        // a shallow arrival pivot over the nose. Split that projection and
        // resolve the bow pressure along the sloping underside instead.
        const pod = !powered && !c.x && c.z <= .62;
        const wet = displaced / c.volume;
        const drag = Math.min(draft,.24) * Math.sqrt(c.area) * (pod ? .24 : .85);
        wetPoint(c.x, point, flow, drag, 1.3 * c.area * wet,
          WATER_DENSITY * GRAVITY * Math.max(0, displaced - c.flooded), center);
        if (pod) {
          // Resist vertical entrainment on both entry and emergence.
          const heave = .5 * WATER_DENSITY * c.area * wet * 2.4;
          system.apply(point.vertical, heave, heave * (flow?.up ?? 0));
          if (c.z < 0) {
            // Visual hulls do not have certified hydrodynamic sections.
            // Approximate the forefoot and the steeper nose as two ramps.
            const slope = (c.z < -1 ? .6 : .30) + mid.pitch;
            const a = Math.cos(slope), b = Math.sin(slope);
            const normal = point.vertical.map((v,i) => v*a - point.forward[i]*b);
            const water = (flow?.up ?? 0)*a - (flow?.forward ?? 0)*b;
            const closing = Math.max(0, water - speedAt(normal,rates));
            const resistance = .5 * WATER_DENSITY * c.area * Math.sqrt(wet) * closing;
            system.apply(normal, resistance, resistance*water);
          }
        }
      }
      if (impact && t < .45) {
        const panel = panels[panelIndex(side)];
        const { x, up } = panel.position(impact.x, impact.up + bendAt(impact.x,t) - bendAt(impact.x,0));
        const point = waterPoint(x, up, impact.z, cb, sb, cp, sp);
        const flow = waterAt(point);
        const wet = clamp(((flow?.level ?? 0) - mid.height - point.height)/.12, 0, 1) * (1 - t/.45);
        if (wet > 0) wetPoint(impact.x, point, flow, .10 * wet, impactArea * wet, 0);
      }
      let wetFraction = 0;
      if (rotor) {
        // Air and water use the same pose at the middle of each substep.
        // Only the dry forces see wind; water drag uses ground-relative rates.
        function airAt(point) {
          const air = localAir;
          air.set(rates);
          if (spatialWind) {
            const wind = windAt(airWeather, {
              waveFlow: contact.waveAir && waves?.airAt,
              right: mid.right + point.side * ch - point.aft * sh,
              forward: mid.forward - point.aft * ch - point.side * sh,
              height: mid.height + point.height, gustOffset,
            }, startTime + t);
            air[0] += wind.headwind * ch + wind.crosswind * sh;
            air[1] += wind.crosswind * ch - wind.headwind * sh;
            air[2] -= wind.updraft;
          } else {
            const change = mid.heading - contact.heading, ca = Math.cos(change), sa = Math.sin(change);
            air[0] += windAlong * ca + windAcross * sa;
            air[1] += windAcross * ca - windAlong * sa;
            air[2] -= contact.updraft ?? 0;
          }
          return air;
        }
        tailLoad(system, elevator, airAt, cb, sb, cp, sp, mid.height, surface);
        wetFraction = rotor(mid, system, rates, airAt, cb, sb, cp, sp, dt, surface);
      }
      const result = system.solve(!!rotor);
      for (const { x, vertical, damping, buoyancy, forward, right, resistance, u, v, w } of reactions) {
        const force = buoyancy - damping * (speedAt(vertical, result) - w);
        const normal = force * cb * cp +
          resistance * (cb * sp * (speedAt(forward, result)-u) - sb * (speedAt(right, result)-v));
        supports[panelIndex(x)] += normal;
        moments[panelIndex(x)] += normal * Math.max(0, Math.abs(x) - hinge);
      }
      panels.forEach((panel, index) => {
        const x = index ? half : -half;
        const tip = panel.position(x, wingUp(x) + bendAt(x,t));
        const high = tip.up * cb - tip.x * sb;
        const edgeAft = high * sp + wingAft * cp, edgeSide = tip.x * cb + tip.up * sb;
        const height = mid.height + high * cp - wingAft * sp;
        const level = surface && (panel.failed || height < surface.bound) ? surface.at(edgeAft, edgeSide) : undefined;
        wingTips[index](t, mid, ch, sh, edgeAft, edgeSide, height, level, surface);
        const tipHeight = height - (level ?? 0);
        panel.advance(moments[index], supports[index], airFraction, tipHeight, mid.bank, mid.pitch, dt);
        if (panel.failed && brokenAt[index] === Infinity) brokenAt[index] = i * dt;
      });
      // Smooth the final fraction of the finite replay into the settled pose.
      const settle = clamp((WATER_RUNOUT_SECONDS - i * dt) / .55, 0, 1) ** (1 / substeps);
      const vForward = (result[0] * ch - result[1] * sh) * settle;
      const vRight = (result[0] * sh + result[1] * ch) * settle;
      const v = result[2] * settle, p = result[3] * settle, q = result[4] * settle, r = result[5] * settle;
      s = { ...immersion, leftFold: panels[0].fold, rightFold: panels[1].fold, height: s.height + dt*(v+s.verticalSpeed)/2,
        ...(rotor && { wetFraction, omega: result[6] * settle,
          propellerAngle: s.propellerAngle + dt * (s.omega + result[6] * settle) / 2 }),
        verticalSpeed: v, bank: s.bank + dt*(p+s.bankRate)/2, pitch: s.pitch + dt*(q+s.pitchVelocity)/2,
        bankRate: p, pitchVelocity: q, yaw: r, heading: s.heading + dt*(r+s.yaw)/2,
        forward: s.forward + dt*(vForward+s.vForward)/2, right: s.right + dt*(vRight+s.vRight)/2, vForward, vRight };
      if (shaft) shaft[i] = s.omega;
      if (i % substeps === 0) samples.push(s);
    }
  }
  return { samples, hull, splashes, brokenAt, tipAt, half, ensure, spinAt, get modes() { return panels.map(p => p.failureMode); } };
}

// Export the same integrator for step-size comparisons. Playback advances
// only far enough to bracket the requested time and retains the 120 Hz poses.
export function simulateWaterEntry(contact, hull, substeps, fairingOptions) {
  const history = waterHistory(contact, hull, substeps, fairingOptions);
  history.ensure(HZ * WATER_RUNOUT_SECONDS);
  const { samples, brokenAt, modes } = history;
  return { samples, brokenAt, modes };
}

export function waterEntry(contact, hull, time) {
  let record = cached.get(contact);
  if (!record || record.hull !== hull) {
    record = waterHistory(contact, hull, isPowered(contact.aircraftId) ? 8 : 1);
    cached.set(contact,record);
  }
  const pos = time * HZ, index = Math.floor(pos), fraction = pos - index;
  record.ensure(index + 1);
  const a = record.samples[index], b = record.samples[index+1] ?? a;
  const s = interpolate(a, b, fraction);
  // Hermite interpolation preserves position and its first derivative when
  // seeking across physics steps, including the instant of water contact.
  function smooth(key, rateA, rateB) {
    const d = b[key] - a[key], f = fraction;
    const c2 = 3*d - (2*rateA + rateB)/HZ, c3 = -2*d + (rateA + rateB)/HZ;
    s[key] = a[key] + f*(rateA/HZ + f*(c2 + f*c3));
    return rateA + HZ*f*(2*c2 + 3*f*c3);
  }
  if (a.omega !== undefined) {
    Object.assign(s, record.spinAt(a, index, fraction));
    delete s.omega;
  }
  s.pitchVelocity = smooth('pitch',a.pitchVelocity,b.pitchVelocity);
  s.bankRate = smooth('bank',a.bankRate,b.bankRate);
  s.yaw = smooth('heading',a.yaw,b.yaw);
  s.verticalSpeed = smooth('height',a.verticalSpeed,b.verticalSpeed);
  s.vForward = smooth('forward',a.vForward,b.vForward);
  s.vRight = smooth('right',a.vRight,b.vRight);
  s.groundSpeed = Math.hypot(s.vForward, s.vRight);
  const drift = Math.atan2(s.vRight, s.vForward) - contact.track;
  s.track = s.groundSpeed ? contact.track + Math.atan2(Math.sin(drift),Math.cos(drift)) : s.heading;
  const [left, right] = record.brokenAt.map(t => time >= t);
  // Shore checks may advance ahead of playback. Never expose future hits.
  const splashes = record.splashes.filter(event => event.time <= time);
  return { ...s, splashes, leftTip: record.tipAt(-record.half,time), rightTip: record.tipAt(record.half,time),
    leftFailure: left ? record.modes[0] : null, rightFailure: right ? record.modes[1] : null,
    failedSide: left && right ? 'both' : left ? 'left' : right ? 'right' : null };
}
