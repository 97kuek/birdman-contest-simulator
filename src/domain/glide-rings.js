// Metres in the launch frame. Each ellipse is the *inside* of the ribbon.
// Its course stays fixed when the pilot adjusts the heading on the deck.
export const glideRings = [
  { forward: 65, right: 1, height: 7.4, width: 50, opening: 7.8 },
  { forward: 115, right: 3, height: 4.65, width: 48, opening: 6.9 },
  { forward: 195, right: 6, height: 5.9, width: 48, opening: 6.8 },
];

// All aircraft fly the same physical course. The intermediate dip interrupts
// the unpiloted climb around 100 m. The advanced course reverses it twice.
const radians = Math.PI / 180;
const normal = [
  { forward: 50, right: 2, height: 7.5, width: 48, opening: 7.8 },
  { forward: 100, right: 4, height: 5.6, width: 48, opening: 6.4 },
  { forward: 175, right: 21, height: 6.7, width: 48, opening: 6.4, yaw: 10*radians },
];
const hard = [
  { forward: 65, right: -3, height: 5.85, width: 48, opening: 6.1, yaw: -7*radians },
  { forward: 125, right: -9.5, height: 7.25, width: 48, opening: 6.3, yaw: -8*radians },
  { forward: 186, right: 2.5, height: 3.27, width: 48, opening: 5.35, yaw: 8*radians },
];

export function ringsForWeather(weather) {
  if (weather.endsWith('-hard')) return hard;
  if (weather.endsWith('-normal')) return normal;
  return glideRings;
}

function checkpoints(s, tips) {
  const sh = Math.sin(s.heading), ch = Math.cos(s.heading);
  const sp = Math.sin(s.pitch), cp = Math.cos(s.pitch);
  const sb = Math.sin(s.bank), cb = Math.cos(s.bank);
  function tip(side) {
    const p = tips[side], twist = s.wing[side + 'Twist'];
    const aft = p[0] + twist * p[4];
    const up = p[1] + s.wing[side + 'Tip'] * p[3] + twist * p[5];
    const lifted = up * cb - p[2] * sb;
    const across = p[2] * cb + up * sb;
    const back = aft * cp + lifted * sp;
    return {
      right: s.right + across * ch - back * sh,
      forward: s.forward - across * sh - back * ch,
      height: s.height + lifted * cp - aft * sp,
    };
  }
  return [s, tip('left'), tip('right')];
}

// Resolve the aircraft in the hoop's own frame. Positive yaw faces right.
// A point crosses when its signed depth changes from negative to positive.
export function ringAlignment(sample, tips, gate) {
  const sn = Math.sin(gate.yaw ?? 0), cs = Math.cos(gate.yaw ?? 0);
  return checkpoints(sample, tips).map(point => {
    const dx = point.right - gate.right, dz = point.forward - gate.forward;
    return {
      x: 2 * (dx * cs - dz * sn) / gate.width,
      y: 2 * (point.height - gate.height) / gate.opening,
      depth: dx * sn + dz * cs,
    };
  });
}

// Display lateral drift along the ground track at the current height.
// Only ringJudge scores actual crossings. The sight cannot steer the glider.
export function ringSightPoints(sample, tips, gate) {
  const points = ringAlignment(sample,tips,gate);
  const angle = (sample.track ?? sample.heading) - (gate.yaw ?? 0);
  const slope = Math.sin(angle) / Math.max(.2,Math.cos(angle));
  for (const point of points) point.x -= 2 * Math.min(0,point.depth) * slope / gate.width;
  return points;
}

// The three points cross at different instants, especially in a banked turn.
// Keep a miss as a split. No forces, contact events or flight state changes.
export function ringJudge(tips, course = glideRings) {
  const splits = [];
  let index = 0, crossed = 0, lastTime = 0, reason = '';
  function advance(samples) {
    while (index + 1 < samples.length && splits.length < course.length) {
      const a = samples[index++], b = samples[index], gate = course[splits.length];
      const from = ringAlignment(a,tips,gate), to = ringAlignment(b,tips,gate);
      for (let i = 0; i < from.length; i++) {
        const p = from[i], q = to[i], bit = 1 << i;
        if ((crossed & bit) || p.depth >= 0 || q.depth < 0) continue;
        const f = -p.depth / (q.depth - p.depth);
        const x = p.x + (q.x - p.x) * f;
        const y = p.y + (q.y - p.y) * f;
        crossed |= bit;
        lastTime = Math.max(lastTime, a.t + (b.t - a.t) * f);
        if (x*x + y*y > 1) reason ||= Math.abs(x) > Math.abs(y) ? (x>0?'right':'left') : (y>0?'high':'low');
        if (crossed === 7) {
          splits.push({ pass: !reason, reason, t: lastTime, speed: b.groundSpeed });
          crossed = lastTime = 0;
          reason = '';
          break;
        }
      }
    }
    return splits;
  }
  return { advance, splits };
}
