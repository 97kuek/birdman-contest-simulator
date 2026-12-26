// Steady cruise shared by coaching and instruments: airspeed within 0.5 m/s
// of the design cruise, vertical speed under 0.85 m/s, wings within 0.12 rad
// of level and no stall. `stall` accepts stallExcess (m/s) or a boolean.
export function stableGlide(speed, cruise, verticalSpeed, bank, stall) {
  return Number.isFinite(speed) && Number.isFinite(cruise) && Number.isFinite(verticalSpeed) &&
    Math.abs(speed - cruise) <= .5 && Math.abs(verticalSpeed) < .85 &&
    Math.abs(bank ?? 0) < .12 && !(stall === true || stall > 0);
}
