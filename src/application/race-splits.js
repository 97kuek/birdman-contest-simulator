import { courseVersion } from '../domain/courses.js';

// Keep the old storage key to read existing splits without replaying the flight.
export function raceSplits(storage) {
  const memory = new Map();
  let key, best;
  return {
    load({ weather, courseId }) {
      key = ['birdman.ghost', courseVersion, weather, courseId].join('.');
      best = memory.get(key);
      if (!best) {
        try {
          const data = JSON.parse(storage().getItem(key));
          if (Number.isFinite(data?.score) && Array.isArray(data.splits) && data.splits.every(Number.isFinite)) best = data;
        } catch { /* Invalid or unavailable storage. */ }
      }
      return best?.score;
    },
    delta(leg, score) {
      const reference = best?.splits[leg - 1];
      return reference == null ? null : score - reference;
    },
    save(finish) {
      if (best && finish.courseTime >= best.score) return;
      best = { score: finish.courseTime, splits: finish.splits.map(s => s.score) };
      memory.set(key,best);
      try { storage().setItem(key,JSON.stringify(best)); } catch { /* Session only. */ }
    },
  };
}
