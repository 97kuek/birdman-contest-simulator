import { courses, courseById, courseVersion } from '../domain/courses.js';

const key = 'birdman.ring-mastery.' + courseVersion;

// Route mastery belongs to the pilot on this device. Weather-specific times
// and the public board are independent of these personal milestones.
export function courseProgress(storage) {
  let data;
  try { data = JSON.parse(storage().getItem(key)); } catch { /* Private browsing. */ }
  const best = courses.map(({ gates }, i) => {
    const n = data?.best?.[i];
    return Number.isInteger(n) && n >= 0 && n <= gates.length ? n : -1;
  });
  let selected = Number.isInteger(data?.selected) && courseById(data.selected) ? data.selected : 1;
  function save() {
    try { storage().setItem(key, JSON.stringify({ best, selected })); } catch { /* Tab only. */ }
  }
  return {
    get current() { return courseById(selected); },
    get cleared() { return best.filter(n => n >= 0).length; },
    best: id => best[id - 1],
    choose(id) {
      if (!courseById(id)) return;
      selected = id;
      save();
    },
    finish(centers) {
      best[selected-1] = Math.max(best[selected-1], centers);
      save();
    },
  };
}
