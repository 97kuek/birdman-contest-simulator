import { legMomentum } from './ren-legs.js';
import { propTurnsPerCrank } from './ren-drive.js';
import { GRAVITY } from './units.js';

// Frame origin = cycle-mean CG. Relative momentum flux is integrated by
// endpoint differences, including steps containing a freewheel or pedal stop.
// Keep the airframe inertia tensor fixed, but retain moving first moments.
export function riderReaction(profile, inertia) {
  const mass = profile.mass, iz = profile.yawInertia;
  // Reuse the same initial momentum in both stages of the midpoint step.
  const a = {}, b = {};
  function momentum(s, m) {
    const angle = s.crankAngle ?? 0, speed = (s.inputOmega ?? s.omega) / propTurnsPerCrank;
    if (m.angle === angle && m.speed === speed && m.p === s.p && m.q === s.q && m.r === s.r) return;
    m.angle = angle;
    m.speed = speed;
    m.p = s.p;
    m.q = s.q;
    m.r = s.r;
    legMomentum(angle, speed, m);
    // p_rel = dS/dt + Ω × S in the rotating body frame.
    m.px += s.q*m.z - s.r*m.y;
    m.py += s.r*m.x - s.p*m.z;
    m.pz += s.p*m.y - s.q*m.x;
  }

  return (s, next, dt) => {
    momentum(s, a);
    momentum(next, b);
    const pitch = (s.pitch + next.pitch)/2, bank = (s.bank + next.bank)/2;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
    const halfTurn = (next.heading - s.heading)/2, c = Math.cos(halfTurn), h = Math.sin(halfTurn);
    const x = (a.x + b.x)/2, y = (a.y + b.y)/2, z = (a.z + b.z)/2;

    // Specific impulse of the uncorrected frame, in midpoint body axes.
    const du = (next.u-s.u)*c - (next.v+s.v)*h;
    const dv = (next.v-s.v)*c + (next.u+s.u)*h;
    const dw = next.w - s.w + GRAVITY*dt;
    const fx = cp*du + sp*dw, down = sp*du - cp*dw;
    const fy = cb*dv + sb*down, fz = cb*down - sb*dv;

    // Opposite impulse -ΔP - dt Ω × P. The pitch/roll system includes
    // apparent mass and both wing modes, just like a wheel impulse.
    // Resolve the small S × Δv and ΔΩ × S couplings by fixed point.
    // The first moment / mass is below 3 mm for the exported rig.
    let dp = 0, dq = 0, dr = 0, vx = 0, vy = 0, vz = 0, hit;
    for (let i = 0; i < 3; i++) {
      const p = (s.p + next.p + dp) * dt/2;
      const q = (s.q + next.q + dq) * dt/2;
      const r = (s.r + next.r + dr) * dt/2;
      const px = b.px + dq*b.z - dr*b.y;
      const py = b.py + dr*b.x - dp*b.z;
      const pz = b.pz + dp*b.y - dq*b.x;
      const ix = a.px - px + (r*(a.py+py) - q*(a.pz+pz))/2;
      const iy = a.py - py + (p*(a.pz+pz) - r*(a.px+px))/2;
      const downImpulse = a.pz - pz + (q*(a.px+px) - p*(a.py+py))/2;
      const roll = a.roll - b.roll + (r*(a.pitch+b.pitch) - q*(a.yaw+b.yaw))/2;
      const nose = a.pitch - b.pitch + (p*(a.yaw+b.yaw) - r*(a.roll+b.roll))/2;
      const yaw = a.yaw - b.yaw + (q*(a.roll+b.roll) - p*(a.pitch+b.pitch))/2;
      hit = inertia.impulseResponse(-downImpulse,
        nose + x*(fz+vz) - z*(fx+vx), roll + z*(fy+vy) - y*(fz+vz));
      dr = (yaw + y*(fx+vx) - x*(fy+vy))/iz;
      dp = hit.roll;
      dq = hit.pitch;
      vx = ix/mass;
      vy = iy/mass;
      vz = -hit.normal;
    }
    const vertical = sb*vy + cb*vz;
    const along = cp*vx + sp*vertical, across = cb*vy - sb*vz;
    next.u += c*along + h*across;
    next.v += c*across - h*along;
    next.w += sp*vx - cp*vertical;
    next.p += dp;
    next.q += dq;
    next.r += dr;
    next.leftTipRate += hit.left;
    next.rightTipRate += hit.right;
  };
}
