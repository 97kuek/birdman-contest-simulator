import { CG_HEIGHT } from './aircraft-dynamics.js';
import { CRUISE_AIRCRAFT } from './powered-cruise.js';
import { sparAt } from './ren-wing.js';
import { lineReach } from './recovery-line.js';
import { wingGripSpan } from './runway-support.js';

// Coordinates in the aircraft model, before rotating about the CG.
// Rear runners stand to one side of the grip, never at the grip itself.
export const rearGrips = {
  frame: { gripY: 1.17, gripZ: .67 },
  tail: { gripY: CRUISE_AIRCRAFT.ren.shaftHeight, gripZ: 5.75, boom: true },
};
export const boomFacing = .92;
export const rearScale = 1.055;
export const torsoLean = .07;

export function rearPalm(role, sign) {
  return role.boom ? [role.side * .045, role.gripY - .03, role.gripZ + sign * .13]
    : [sign * .027, role.gripY + sign * .055, role.gripZ];
}

// In heading coordinates, +x is right and +z aft. Matches the YXZ aircraft pose.
function project(s, x, y, z) {
  const cb = Math.cos(s.bank), sb = Math.sin(s.bank), cp = Math.cos(s.pitch), sp = Math.sin(s.pitch);
  const up = (y - CG_HEIGHT) * cb - x * sb;
  return { x: x * cb + (y - CG_HEIGHT) * sb, z: z * cp + up * sp, y: s.height + up * cp - z * sp };
}

export function catcherTarget(s, role, wasDirect = false) {
  if (role.gripY) {
    const a = project(s, ...rearPalm(role, -1)), b = project(s, ...rearPalm(role, 1));
    return { a, b, centre: project(s, 0, role.gripY - (role.boom ? .03 : 0), role.gripZ), x: (a.x + b.x) / 2 + role.right - (role.boom ? role.side * .045 : 0),
      z: (a.z + b.z) / 2 + role.aft - role.gripZ };
  }
  const tip = role.side < 0 ? s.wing.leftTip : s.wing.rightTip;
  const anchor = x => project(s, x, sparAt(x, tip), 0);
  let station = role.side * wingGripSpan;
  let point = anchor(station);
  // A grounded panel must be lifted by hand. Walk inward to where the
  // underside clears a crouching runner's hands, then follow it out again.
  if (point.y < 1.15) {
    let inner = 0, outer = station;
    for (let i = 0; i < 10; i++) {
      const mid = (inner + outer) / 2;
      if (anchor(mid).y >= 1.15) inner = mid;
      else outer = mid;
    }
    station = inner;
    point = anchor(station);
  }
  // Hysteresis keeps a flexing panel from swapping palms and line
  // every few frames. Slide the hand up the line as the wing comes down.
  const direct = point.y <= (wasDirect ? 1.76 : 1.62);
  const slack = direct ? 0 : Math.min(1, Math.max(0, (point.y - 1.76) / .45));
  const handY = (point.y - .04) * (1 - slack) + Math.max(1.365, point.y - lineReach) * slack;
  // Gather the line with the inboard hand lower on either wing.
  const a = { x: point.x - .07, y: handY - (role.side > 0 ? .07 * slack : 0), z: point.z };
  const b = { x: point.x + .07, y: handY - (role.side < 0 ? .07 * slack : 0), z: point.z };
  return { a, b, x: point.x, z: point.z + .28, point, station, direct };
}

// Blender arm lengths 0.315 + 0.285 m. Allow the shoulder to move with
// a crouch or overhead reach, and up to 0.07 m of horizontal torso lean.
export function gripGap(target, x, z, facing, scale) {
  const c = Math.cos(facing), s = Math.sin(facing);
  const height = Math.max(1.05 * scale, Math.min(1.27 * scale, (target.a.y + target.b.y) / 2));
  function shortfall(p, sign) {
    const across = p.x - x - c * sign * .186 * scale;
    const aft = p.z - z + s * sign * .186 * scale;
    const reach = Math.max(0, Math.hypot(across, aft) - torsoLean * scale);
    return Math.hypot(reach, p.y - height) - .57 * scale;
  }
  return Math.max(0, shortfall(target.a, -1), shortfall(target.b, 1));
}
