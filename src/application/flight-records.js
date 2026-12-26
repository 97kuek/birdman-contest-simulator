import { toCm } from './marks.js';
import { flightPath, readFlightPath } from './best-flight.js';
import { openingGain } from './glide-skills.js';
import { flyingSkills, glideNote, glideTrace, readTrace } from './glide-review.js';

// 滑空機部門の公式記録（2026年大会まで）。採点と表示はセンチメートル単位。
export const GLIDER_RECORDS = Object.freeze({
  winner2026: 44299,
  allTime: 64515,
});

function recordKey(run) {
  // Keep earlier trainer scores intact, but only compare like flight models.
  const version = run.aircraftId === 'custom' ? 'v7' : 'v1';
  return (run.aircraftId ?? 'ryukai') + '.personal-best.cm.' + version + '.' + run.weather + (run.rotorMode ? '.' + run.rotorMode : '');
}

export class FlightRecords {
  #best = new Map();
  #scores = new WeakMap();
  #storage;

  constructor(getStorage) {
    this.#storage = getStorage;
  }

  #last = new Map();
  #traces = new Map();
  #ghosts = new Map();

  ghost(run) {
    const key = recordKey(run);
    const best = this.#read(key,this.#best);
    const local = this.#ghosts.get(key);
    if (local?.cm === best) return local;
    try { return readFlightPath(this.#storage().getItem(key+'.ghost'),best); } catch { return null; }
  }

  bestMetres(run) {
    const key = recordKey(run);
    const best = this.#read(key, this.#best);
    return best == null ? null : best / 100;
  }

  #read(key, cache) {
    const memory = cache.get(key);
    let saved;
    try { saved = this.#storage().getItem(key); } catch { /* Private browsing */ }
    if (saved == null || !/^\d+$/.test(saved) || !Number.isSafeInteger(+saved)) return memory ?? null;
    return cache === this.#best ? Math.max(memory ?? 0, +saved) : (memory ?? +saved);
  }

  #write(key, value) {
    try { this.#storage().setItem(key, String(value)); } catch { /* Session history still works */ }
  }

  #trace(key, cm) {
    const cached = this.#traces.get(key);
    if (cached && cached.cm === cm) return cached;
    try { return readTrace(this.#storage().getItem(key), cm); } catch { return null; }
  }

  record(run, flight, cruise) {
    if (this.#scores.has(run)) return this.#scores.get(run);
    const cm = toCm(run.distance);
    const metres = (cm / 100).toFixed(2);
    const key = recordKey(run);
    const prior = this.#read(key, this.#best);
    const best = Math.max(prior ?? 0, cm);
    const personal = prior === null ? 'first' : cm > prior ? 'improved' : cm === prior ? 'tied' : 'below';
    let official = null;
    if (run.aircraftId !== 'ren' && run.aircraftId !== 'custom') {
      if (cm > GLIDER_RECORDS.allTime) official = 'allTime';
      else if (cm > GLIDER_RECORDS.winner2026) official = 'winner2026';
    }
    const score = { metres, personal, best, official };
    if (run.aircraftId !== 'ren') {
      if (personal === 'improved') score.gain = cm-prior;
      const lastKey = key + '.last';
      const previous = this.#read(lastKey, this.#last);
      if (previous != null) score.change = cm - previous;
      if (flight?.samples.length) {
        const current = glideTrace(flight);
        const last = this.#trace(lastKey + '.path', previous);
        const record = this.#trace(key + '.path', prior);
        score.skills=flyingSkills(flight,cruise);
        score.review = { current, last, record, skills:score.skills };
        const advice = glideNote(flight);
        const recovery=advice.includes('立て直し');
        const gain=openingGain(current,last);
        const passed=Math.floor(cm/10000)*100;
        // Measured improvements get priority over generic first-flight tips.
        // Keep explicit over-control advice in the analysis even on a record.
        score.praise=gain ?? (recovery ? advice : passed>0 && (prior??0)<passed*100 ? passed+' m 突破！' : null);
        score.controlTip=advice.includes('早めに離そう') || advice.includes('失速');
        score.note = score.controlTip ? advice : gain ?? advice;
        const save = id => {
          this.#traces.set(id, current);
          this.#write(id, JSON.stringify(current));
        };
        save(lastKey + '.path');
        if (cm === best) {
          save(key + '.path');
          const path = flightPath(flight, cm);
          if (path) {
            this.#ghosts.set(key,path);
            this.#write(key+'.ghost',JSON.stringify(path));
          }
        }
      }
      this.#last.set(lastKey, cm);
      this.#write(lastKey, cm);
    }
    this.#best.set(key, best);
    if (prior === null || cm > prior) this.#write(key, cm);
    this.#scores.set(run, score);
    return score;
  }

  forRun(run) {
    return this.#scores.get(run);
  }
}
