import { courseVersion } from '../domain/courses.js';

// Store a sparse track in decimetres. Replay on the GPS by elapsed flight
// time, while the gate comparisons use the adjusted race clock.
export function paceGhost(storage) {
  const memory = new Map();
  let key, best;
  return {
    load({ weather, courseId }) {
      key = ['birdman.ghost', courseVersion, weather, courseId].join('.');
      best = memory.get(key);
      if (!best) {
        try {
          const data = JSON.parse(storage().getItem(key));
          if (Number.isFinite(data?.score) && data.splits?.every(Number.isFinite) &&
              data.path?.length >= 6 && data.path.length % 3 === 0 && data.path.every(Number.isFinite)) best = data;
        } catch { /* Invalid or unavailable storage. */ }
      }
      return best?.score;
    },
    delta(leg, score) {
      const reference = best?.splits[leg - 1];
      return reference == null ? null : score - reference;
    },
    save(samples, finish) {
      if (best && finish.courseTime >= best.score) return;
      const path = [];
      function add(s) {
        path.push(Math.round(s.t*100), Math.round(s.right*10), Math.round(s.forward*10));
      }
      for (let i=0; i<samples.length && samples[i].t < finish.t; i+=5) add(samples[i]);
      add(finish);
      best = { score: finish.courseTime, splits: finish.splits.map(s => s.score), path };
      memory.set(key,best);
      try { storage().setItem(key,JSON.stringify(best)); } catch { /* Keep this session's ghost. */ }
    },
    position(t) {
      if (!best || !Number.isFinite(t)) return null;
      const p = best.path;
      let a = 0, b = p.length - 3;
      while (b - a > 3) {
        const mid = Math.floor((a+b)/6)*3;
        if (p[mid] < t*100) a = mid;
        else b = mid;
      }
      const k = Math.max(0,Math.min(1,(t*100-p[a])/(p[b]-p[a] || 1)));
      const axis = i => (p[a+i] + (p[b+i]-p[a+i])*k)/10;
      return { right:axis(1), forward:axis(2) };
    },
  };
}
