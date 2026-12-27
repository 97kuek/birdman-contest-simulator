// One local best per course and weather. Sample at 5 Hz starting exactly
// at the first gate, and pack only the six degrees of freedom.
const fields = ['right', 'height', 'forward', 'pitch', 'heading', 'bank'];
const scales = [100, 100, 100, 1000, 1000, 1000];
export const publicRate = 2;
const stride = fields.length;

export function packTrial(samples, start, duration, rate=5) {
  if (!samples?.length || !(duration > 0) || duration > 900 || !Number.isFinite(start)) return;
  const trace = [];
  let cursor = 1;
  for (let i = 0; i <= Math.ceil(duration * rate); i++) {
    const t = start + Math.min(duration, i / rate);
    while (cursor < samples.length - 1 && samples[cursor].t < t) cursor++;
    const a = samples[cursor-1], b = samples[cursor];
    if (!b || t < a.t || t > b.t + .01) return;
    const f = Math.min(1, (t - a.t) / (b.t - a.t));
    for (let j = 0; j < stride; j++) {
      const key = fields[j];
      const d = b[key] - a[key];
      const diff = key === 'heading' ? Math.atan2(Math.sin(d), Math.cos(d)) : d;
      trace.push(Math.round((a[key] + f * diff) * scales[j]));
    }
  }
  return trace.every(Number.isSafeInteger) ? trace : undefined;
}

export function ghostTrack({ trace, score } = {},rate=5) {
  if (!Array.isArray(trace) || !(score > 0) || score > 900 ||
      trace.length !== (Math.ceil(score * rate) + 1) * stride || !trace.every(Number.isSafeInteger)) return;
  return elapsed => {
    if (!(elapsed >= 0 && elapsed < score)) return;
    const i = Math.floor(elapsed * rate);
    const f = (elapsed - i/rate) / Math.min(1/rate, score - i/rate);
    const pose = {};
    for (let j = 0; j < stride; j++) {
      const k = i * stride + j;
      const a = trace[k] / scales[j];
      const d = trace[k+stride] / scales[j] - a;
      pose[fields[j]] = a + f * (fields[j] === 'heading' ? Math.atan2(Math.sin(d), Math.cos(d)) : d);
    }
    return pose;
  };
}

// Compare the same station on the same leg. A race from the other side of
// the pole is valid too. A projected lead has no meaning during the turn.
export function ghostPace(at, course, score, rate=5) {
  if (!at || !course?.trial || !(score>0 && score<=900)) return;
  const length=course.buoy-course.line;
  const outward=new Float32Array(length+1).fill(NaN);
  const home=new Float32Array(length+1).fill(NaN);
  let previous=0, inbound=false;
  outward[0]=0;
  for(let i=1; i<=Math.ceil(score*rate); i++) {
    const t=Math.min(score,i/rate);
    const distance=t===score ? 0 : at(t).forward-course.line;
    if(!inbound && previous>=length && distance<length) {
      inbound=true;
      home[0]=(i-1)/rate+(t-(i-1)/rate)*(previous-length)/(previous-distance);
    }
    const a=inbound ? length-previous : previous;
    const b=inbound ? length-distance : distance;
    const times=inbound ? home : outward;
    const start=(i-1)/rate;
    // Only keep the first passage if a pilot backtracks.
    for(let j=Math.max(0,Math.floor(a)+1);j<=Math.min(length,b);j++)
      if(!Number.isFinite(times[j]))times[j]=start+(t-start)*(j-a)/(b-a);
    previous=distance;
  }
  if(!inbound)return;
  return (sample,elapsed)=>{
    const leg=sample.courseLeg;
    if(leg!==2 && (leg!==1 || sample.turnSide))return;
    const d=leg===1 ? sample.forward-course.line : course.buoy-sample.forward;
    if(d<0 || d>length)return;
    const times=leg===1 ? outward : home;
    const j=Math.min(Math.floor(d),length-1);
    const gap=elapsed-(times[j]+(times[j+1]-times[j])*(d-j));
    if(Number.isFinite(gap))return gap;
  };
}
