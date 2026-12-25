import { LAUNCH, RAMP_LENGTH, rampAt } from './launch.js';
import { RADIANS_PER_DEGREE } from './units.js';
import layout from './biwa-platform.json' with { type: 'json' };

export const deckRun = RAMP_LENGTH * Math.cos(LAUNCH.deckDeg * RADIANS_PER_DEGREE);
export const braking = 7.5;

// Furthest safe position of a runner's feet, including stride clearance
// at both the straight sides and the curved edge of the launch fan.
export function stoppingLimit(launch, startX, startZ) {
  let low = 0, high = RAMP_LENGTH + 4;
  for (let i=0; i<24; i++) {
    const stop = (low+high)/2;
    const x = startX + stop*launch.rightStep;
    const z = startZ - stop*launch.forwardStep;
    if (Math.abs(x)<layout.deck_half_width-.39 && Math.hypot(x,Math.max(0,deckRun-z)+.52)<9.87) low=stop;
    else high=stop;
  }
  return low;
}

export function runnerHandoff(launch, startX, startZ) {
  const limit = stoppingLimit(launch,startX,startZ);
  function release(travel) {
    const at = launch.timeAtTravel?.(travel) ?? Math.sqrt(2 * travel / launch.acceleration);
    const speed = rampAt(launch, at).speed;
    return { at, travel, speed, duration: speed / braking };
  }
  const canStop = h => h.travel + .5*h.speed*h.duration <= limit;
  const requested = release(launch.pushed);
  if (canStop(requested)) return requested;
  let low = 0, high = launch.pushed;
  for (let i = 0; i < 16; i++) {
    const mid = .5 * (low + high);
    if (canStop(release(mid))) low = mid;
    else high = mid;
  }
  return release(low);
}
