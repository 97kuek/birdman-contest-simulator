// One visible circle for both rendering and judging. No hidden height band.
export const glideVersion = weather => weather.endsWith('-easy') ? 'glide-v3' : 'glide-v2';
const gate = (forward, right, height, width, yaw=0) => ({forward,right,height,width,yaw:yaw*Math.PI/180});
export const glideRings = [
  gate(65, 3.5, 6.4, 30),
  gate(115, 8.5, 5.2, 30, 4),
  gate(195, 15.3, 4.6, 30, 5),
];
const normal = [
  gate(42, 1, 7, 22),
  gate(85, 2.4, 2.1, 10),
  gate(150, 10, 6, 20, 10),
  gate(197, 23, 3.5, 19, 12),
];
const hard = [
  gate(42, 0, 6, 20),
  gate(85, -2.5, 1.85, 9.8),
  gate(132, -5, 7, 17, 6),
  gate(164, 4, 3, 18, 13),
  gate(201, 16, 3, 18, 10),
];

// Phases of the same advected wind field as the lake, tested with both
// stock gliders. Choose before alignment and keep it through the whole run.
export const courseWinds = {
  easy: [0,3,5,8,11,15,20,25,29],
  normal: [0,1,5.5,9.5,10,11.5,18,24,28.5],
  hard: [0,8.75,10,12,15,21,28.75],
};
// IDs are stable positions in each difficulty's list. Append new winds at
// the end so existing records always describe the same flight conditions.
const dayMs = 86400000;
const jst = 9 * 3600000;

// The same local calendar day drives the course, the on-device board and D1.
export function dailyCourse(weather, now=Date.now()) {
  const day = Math.floor((now+jst)/dayMs);
  const date = new Date(day*dayMs).toISOString().slice(0,10);
  const winds = courseWinds[weather.split('-').at(-1)];
  // A step of five visits all nine (or seven) phases without consecutive repeats.
  const index = (day*5)%winds.length;
  return {date, wind:index+1, offset:winds[index]};
}
export function ringOutcome({passed,total,points}) {
  const complete = passed===total;
  return {complete, perfect:complete && points===120*total};
}

export function ringsForWeather(weather) {
  if (weather.endsWith('-hard')) return hard;
  if (weather.endsWith('-normal')) return normal;
  return glideRings;
}

export function validRingScore(weather, points) {
  return Number.isSafeInteger(points) && ringsForWeather(weather).some((_,i)=>
    points >= (i+1)*100 && points <= (i+1)*120);
}

// Remaining distance along the forward axis at the pilot's lateral position.
// Negative after crossing, including when an angled gate is approached off-centre.
export function gateDistance(s,g) {
  return g.forward-s.forward-(s.right-g.right)*Math.tan(g.yaw);
}

function crossing(a,b,g) {
  const sn = Math.sin(g.yaw), cs = Math.cos(g.yaw);
  const from = -gateDistance(a,g), to = -gateDistance(b,g);
  if (from >= 0 || to < 0) return;
  const f = -from/(to-from);
  const at = key => a[key] + (b[key]-a[key])*f;
  const x = (at('right')-g.right)*cs - (at('forward')-g.forward)*sn;
  const y = at('height')-g.height;
  const radius = g.width/2, offset = Math.hypot(x,y);
  const error = Math.max(0,offset-radius);
  const pass = error < 1e-7;
  const reason = pass ? null : Math.abs(x) > Math.abs(y) ? (x>0?'right':'left') : (y>0?'high':'low');
  const accuracy = pass ? Math.round(20*Math.max(0,1-offset/radius)) : 0;
  return {pass,reason,error,forward:at('forward'),t:at('t'),x,y,accuracy,points:pass ? 100+accuracy : 0};
}

// Only the centre of the fuselage counts. Wings may brush the fabric.
// Skimming after the last ring earns a stamp, never extra competition points.
export function ringJudge(course = glideRings) {
  const splits = [];
  let index = 0, metres = 0;
  function advance(samples) {
    while (index + 1 < samples.length) {
      const a = samples[index++], b = samples[index];
      const gate = course[splits.length];
      if (gate) {
        const split = crossing(a,b,gate);
        if (split) splits.push(split);
      } else if (metres < 40 && b.bottomHeight >= 0 && b.bottomHeight <= 1 && splits.some(s=>s.pass)) {
        metres = Math.min(40,metres+Math.max(0,b.pathLength-a.pathLength));
      }
    }
    return splits;
  }
  function stretch(sample) {
    if(splits.length!==course.length || !sample || sample.t<splits.at(-1).t) return 0;
    return Math.max(0,sample.forward-splits.at(-1).forward);
  }
  function score() {
    const hits = splits.filter(s=>s.pass);
    const precision = hits.reduce((sum,s)=>sum+s.accuracy,0);
    return {passed:hits.length,total:course.length,precision,points:hits.length*100+precision,
      skim:metres,centers:hits.filter(s=>s.accuracy>=16).length};
  }
  return { advance, splits, score, stretch };
}
