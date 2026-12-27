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
