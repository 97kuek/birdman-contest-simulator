import { rankingClasses } from './ranking-classes.js';
import { toCm } from './marks.js';
import { courseVersion } from '../domain/courses.js';
import { glideVersion, validRingScore } from '../domain/glide-rings.js';
export const RANKED_WIND = 0;
const limit = 5;

function unitFor(category) {
  return category.aircraftId === 'ren' ? 'cs' : category.activity === 'rings' ? 'points' : 'cm';
}
export function rankingMark(category, score) {
  if (unitFor(category) === 'points') return score;
  return category.aircraftId === 'ren' ? Math.round(score * 100) : toCm(score);
}
export function scoreValue(row) { return row.points ?? row.cs ?? row.cm; }
export function compareScores(a, b) {
  return a.cs == null ? scoreValue(b) - scoreValue(a) : a.cs - b.cs;
}

// Store centimetres for distance, integer points for glider rings and
// centiseconds for the powered time trial. Never mix those leaderboards.
export function leaderboard(getStorage) {
  const local = new Map();
  function key({ aircraftId, weather, rotorMode, activity, wind, date, courseId = 1 }) {
    const version = aircraftId === 'ren' ? 'rings.' + courseVersion + (courseId > 1 ? '.' + courseId : '') : activity === 'rings' ? glideVersion + '.' + date + '.wind' + wind : 'v1';
    return ['birdman.ranking', version, aircraftId, weather, rotorMode || 'standard'].join('.');
  }
  function read(category) {
    return rankingClasses(category).flatMap(readOne).sort(compareScores).slice(0,limit);
  }
  function readOne(category) {
    const name = key(category);
    if (local.has(name)) return local.get(name).slice();
    try {
      const saved = JSON.parse(getStorage().getItem(name));
      if (Array.isArray(saved)) return saved.filter(row => valid(category, row)).sort(compareScores).slice(0, limit);
    } catch { /* Blocked storage or a broken entry. */ }
    return [];
  }
  function valid(category, row) {
    const value = row?.[unitFor(category)];
    if (unitFor(category) === 'points' && !validRingScore(category.weather,value)) return false;
    return Number.isSafeInteger(value) && value >= 0 && Number.isFinite(row.angle) &&
      Number.isFinite(row.time) && Math.abs(row.time) < 8.64e15;
  }
  function add(category, score, angle) {
    const unit = unitFor(category);
    const entry = { [unit]: rankingMark(category, score), angle, time: Date.now() };
    if (!valid(category, entry)) return null;
    const rows = readOne(category);
    const place = read(category).filter(row => compareScores(row, entry) < 0).length + 1;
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
