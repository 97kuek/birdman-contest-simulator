import { GRAVITY } from './units.js';

// Both the cockpit map and the race clock follow the position around
// the actual pole, not the heading. Yawing in place earns no progress.
export function turnSweep(s, course, side) {
  return Math.atan2(Math.max(0,s.forward-course.buoy),side*s.right);
}

// Full-stick step responses near cruise in the simulator. Turn efficiency
// accounts for sideslip: a faster roll need not mean a smaller radius.
// Estimates for the chart and boatman only. Never feed them to the solver.
const response = {
  nagoya: { roll: 3.9, turn: .76 },
  ren: { roll: 1.8, turn: .65 },
};

export function turnForecast(aircraftId, s) {
  const profile = response[aircraftId];
  if (!profile || !(s.groundSpeed > 0) || !Number.isFinite(s.track)) return null;
  const vx = s.groundSpeed * Math.sin(s.track), vz = s.groundSpeed * Math.cos(s.track);
  // The simulator reports wind *from* head and right, in body axes.
  const heading = s.heading ?? s.track;
  const sn = Math.sin(heading), cs = Math.cos(heading);
  const head = s.headwind ?? 0, cross = s.crosswind ?? 0;
  const wx = -head * sn - cross * cs, wz = -head * cs + cross * sn;
  const ax = vx - wx, az = vz - wz;
  const air = Math.max(3, Math.hypot(ax, az));
  return { ax, az, wx, wz, air, omega: GRAVITY * profile.turn / air, roll: profile.roll };
}

// At constant bank the air velocity rotates around the centre of the arc.
// The wind keeps its original bearing throughout.
export function arcPoint({ ax, az, wx, wz, omega }, s, seconds) {
  const spin = omega * Math.tan(s.bank ?? 0);
  const angle = spin * seconds;
  const along = Math.abs(angle) < 1e-6 ? seconds : Math.sin(angle) / spin;
  const across = Math.abs(angle) < 1e-6 ? 0 : (1 - Math.cos(angle)) / spin;
  return {
    right: s.right + ax * along + az * across + wx * seconds,
    forward: s.forward + az * along - ax * across + wz * seconds,
  };
}
