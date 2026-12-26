import { toCm } from './marks.js';
import { courseVersion } from '../domain/courses.js';
export const RANKED_WIND = 0;
const limit = 5;

export function rankingMark(category, score) {
  return category.aircraftId === 'ren' ? Math.round(score * 100) : toCm(score);
}
export function scoreValue(row) { return row.cs ?? row.cm; }
export function compareScores(a, b) {
  return a.cs == null ? b.cm - a.cm : a.cs - b.cs;
}

// Centimetres for glide distance, centiseconds for a completed ring course.
export function leaderboard(getStorage) {
  const local = new Map();
  function key({ aircraftId, weather, rotorMode, courseId = 1 }) {
    const version = aircraftId === 'ren' ? 'rings.' + courseVersion + (courseId > 1 ? '.' + courseId : '') : 'v1';
    return ['birdman.ranking', version, aircraftId, weather, rotorMode || 'standard'].join('.');
  }
  function read(category) {
    const name = key(category);
    if (local.has(name)) return local.get(name).slice();
    try {
      const saved = JSON.parse(getStorage().getItem(name));
      if (Array.isArray(saved)) return saved.filter(row => valid(category, row)).sort(compareScores).slice(0, limit);
    } catch { /* Blocked storage or a broken entry. */ }
    return [];
  }
  function valid(category, row) {
    const value = category.aircraftId === 'ren' ? row?.cs : row?.cm;
    return Number.isSafeInteger(value) && value >= 0 && Number.isFinite(row.angle) &&
      Number.isFinite(row.time) && Math.abs(row.time) < 8.64e15;
  }
  function add(category, score, angle) {
    const unit = category.aircraftId === 'ren' ? 'cs' : 'cm';
    const entry = { [unit]: rankingMark(category, score), angle, time: Date.now() };
    if (!valid(category, entry)) return null;
    const rows = read(category);
    const place = rows.filter(row => compareScores(row, entry) < 0).length + 1;
    if (place > limit) return null;
    rows.unshift(entry);
    rows.sort(compareScores);
    rows.splice(limit);
    const name = key(category);
    local.set(name, rows);
    try { getStorage().setItem(name, JSON.stringify(rows)); } catch { /* Keep it in this tab. */ }
    return place;
  }
  return { read, add };
}
