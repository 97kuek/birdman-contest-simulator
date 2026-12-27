// The visible arch is circular. Two dashed seams mark the allowed vertical
// window. Coordinates are in the fixed platform frame, not the pilot's frame.
const gate = (forward, right, bottom, top, width, yaw = 0) => ({
  forward, right, height:(top+bottom)/2, opening:top-bottom, width, wingMargin:5.5, heightMargin:.25, yaw:yaw*Math.PI/180,
});
export const glideRings = [
  gate(65, 1, 2, 11.7, 38),
  gate(115, 3, 1, 7.5, 38),
  gate(195, 6, .75, 9.5, 38),
];
const normal = [
  gate(50, 2, 2.4, 11.3, 34),
  gate(100, 4, 1.4, 8.35, 34),
  gate(175, 19, 2.1, 9, 34, 10),
];
const hard = [
  gate(65, -3, 1.6, 8.7, 32, -7),
  gate(125, -8, 2.95, 10.8, 32, -8),
  gate(186, 3, .6, 6, 32, 8),
];

// Phases of the same advected wind field as the lake, tested with both
// stock gliders. Choose before alignment and keep it through the whole run.
export const courseWinds = {
  easy: [0,3,5,8,11,15,20,25,29],
  normal: [0,1,5.5,9.5,10,11.5,18,24,28.5],
  hard: [0,8.75,10,12,15,21,28.75],
};
export function drawCourseWind(weather, previous, random = Math.random) {
  const phases = courseWinds[weather.split('-').at(-1)].filter(n => n !== previous);
  return phases[Math.floor(random()*phases.length)];
}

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

// Let the tips brush through the marker without penalising a clean line.
// The fuselage must stay inside the arch. Report only the excess beyond
// the allowed margin, using the chord at each point’s crossing height.
function crossingError(gate, x, y, index, time) {
  const r = gate.width/2, h = gate.opening/2;
  const vertical = (Math.abs(y)-1)*h - (gate.heightMargin ?? 0);
  const side = Math.abs(x)*r - Math.sqrt(Math.max(0,r*r-y*y*h*h)) - (index ? gate.wingMargin ?? 0 : 0);
  const error = Math.max(vertical,side);
  if (error <= 1e-7) return null;
  const reason = side > vertical ? (x>0?'right':'left') : (y>0?'high':'low');
  return {reason, error, part:['body','left','right'][index], time};
}

// The three points cross at different instants, especially in a banked turn.
// Keep a miss as a split. No forces, contact events or flight state changes.
export function ringJudge(tips, course = glideRings) {
  const splits = [];
  let index = 0, crossed = 0, lastTime = 0, miss = null;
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
        const fault = crossingError(gate,x,y,i,a.t+(b.t-a.t)*f);
        if (fault && (!miss || fault.error > miss.error)) miss = fault;
        if (crossed === 7) {
          splits.push({ pass: !miss, ...miss, t: lastTime, speed: b.groundSpeed });
          crossed = lastTime = 0;
          miss = null;
          break;
        }
      }
    }
    return splits;
  }
  return { advance, splits };
}
