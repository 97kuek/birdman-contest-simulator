import { ghostTrack, packTrial } from './trial-ghost.js';
import { trialById, trialVersion } from '../domain/time-trial.js';
import { courseVersion } from '../domain/courses.js';

// Keep the old storage key to read existing splits without replaying the flight.
export function raceSplits(storage) {
  const memory = new Map();
  let key, best, ghost;
  return {
    load({ weather, courseId }) {
      key = ['birdman.ghost', trialById(courseId) ? trialVersion : courseVersion, weather, courseId].join('.');
      best = memory.get(key);
      if (!best) {
        try {
          const data = JSON.parse(storage().getItem(key));
          if (Number.isFinite(data?.score) && Array.isArray(data.splits) && data.splits.every(Number.isFinite)) best = data;
        } catch { /* Invalid or unavailable storage. */ }
      }
      ghost = trialById(courseId) && ghostTrack(best);
      return best?.score;
    },
    delta(leg, score) {
      const reference = best?.splits[leg - 1];
      return reference == null ? null : score - reference;
    },
    // Keep the opponent for this run and its replay, even after a new best.
    get hasGhost() { return Boolean(ghost); },
    ghostAt(elapsed) { return ghost?.(elapsed); },
    save(finish, samples) {
      if (best && finish.courseTime >= best.score) return;
      best = { score: finish.courseTime, splits: finish.splits.map(s => s.score) };
      if (samples && trialById(finish.courseId))
        best.trace = packTrial(samples, finish.splits[0].elapsed, finish.courseTime);
      memory.set(key,best);
      try { storage().setItem(key,JSON.stringify(best)); } catch { /* Session only. */ }
    },
  };
}
