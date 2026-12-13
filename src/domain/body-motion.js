import { GRAVITY } from './units.js';

export function attitude({ heading, bank, pitch }) {
  return { sh: Math.sin(heading), ch: Math.cos(heading), sb: Math.sin(bank),
    cb: Math.cos(bank), sp: Math.sin(pitch), cp: Math.cos(pitch) };
}

// Body forces x/y/z point forward/right/down. Extra forces act along the
// horizontal heading axes and vertical up. u/v rotate with heading, w is up.
export function bodyMotion(state, axes, mass, { x, y, z, along = 0, across = 0, up = 0 }) {
  const { u, v, w, p, q, r } = state;
  const { sh, ch, sb, cb, sp, cp } = axes;
  const down = y * sb + z * cb;
  const heading = (q * sb + r * cb) / cp;
  return {
    pathLength: Math.hypot(u, v), height: w, right: u * sh + v * ch, forward: u * ch - v * sh,
    u: (x * cp + down * sp + along) / mass + heading * v,
    v: (y * cb - z * sb + across) / mass - heading * u,
    w: (x * sp - down * cp + up) / mass - GRAVITY,
    pitch: q * cb - r * sb, bank: p + sp * heading, heading,
  };
}
