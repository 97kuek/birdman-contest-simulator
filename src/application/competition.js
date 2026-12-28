import { isPowered } from '../domain/aircraft-kind.js';
import { rankingClasses } from './ranking-classes.js';
import { centiseconds, toCm } from './marks.js';
import { trialById, trialVersion } from '../domain/time-trial.js';
import { courseVersion } from '../domain/courses.js';
import { glideVersion, validRingScore } from '../domain/glide-rings.js';
export const RANKED_WIND = 0;
export const rankingLimit = 5;
const units = {
  cs: {key:'cs', suffix:'秒', scale:100, order:1},
  cm: {key:'cm', suffix:'m', scale:100, order:-1},
  points: {key:'points', suffix:'点', scale:1, order:-1},
};
export function rankingRules(category) {
  const key=unitFor(category);
  const version = key==='cs' ? (trialById(category.courseId) ? trialVersion : courseVersion) :
    key==='points' ? glideVersion(category.weather) : 'v1';
  return {...units[key],version};
}
export function formatMark(rules, mark) {
  return rules.scale===1 ? String(mark) : (mark/rules.scale).toFixed(2);
}

function unitFor(category) {
  return isPowered(category.aircraftId) ? 'cs' : category.activity === 'rings' ? 'points' : 'cm';
}
export function rankingMark(category, score) {
  if (unitFor(category) === 'points') return score;
  return isPowered(category.aircraftId) ? centiseconds(score) : toCm(score);
}
export function scoreValue(row) { return row.points ?? row.cs ?? row.cm; }
export function compareScores(a, b) {
  return (a.cs == null ? units.cm.order : units.cs.order) * (scoreValue(a) - scoreValue(b));
}

// Store centimetres for distance, integer points for glider rings and
// centiseconds for the powered time trial. Never mix those leaderboards.
export function leaderboard(getStorage) {
  const local = new Map();
  function key({ aircraftId, weather, rotorMode, activity, wind, date, courseId = 1 }) {
    if (isPowered(aircraftId) && trialById(courseId)) return ['birdman',trialVersion,aircraftId,courseId,weather].join('.');
    const version = isPowered(aircraftId) ? 'rings.' + courseVersion + (courseId > 1 ? '.' + courseId : '') : activity === 'rings' ? glideVersion(weather) + '.' + date + '.wind' + wind : 'v1';
    return ['birdman.ranking', version, aircraftId, weather, rotorMode || 'standard'].join('.');
  }
  function read(category) {
    return rankingClasses(category).flatMap(readOne).sort(compareScores).slice(0,rankingLimit);
  }
  function readOne(category) {
    const name = key(category);
    if (local.has(name)) return local.get(name).slice();
    try {
      const saved = JSON.parse(getStorage().getItem(name));
      if (Array.isArray(saved)) return saved.filter(row => valid(category, row)).sort(compareScores).slice(0, rankingLimit);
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
    if (place > rankingLimit) return null;
    rows.unshift(entry);
    rows.sort(compareScores);
    rows.splice(rankingLimit);
    const name = key(category);
    local.set(name, rows);
    try { getStorage().setItem(name, JSON.stringify(rows)); } catch { /* Keep it in this tab. */ }
    return place;
  }
  return { read, add };
}
