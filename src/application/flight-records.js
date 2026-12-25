import { glideNote, glideTrace, readTrace } from './glide-review.js';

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

  record(run, flight) {
    if (this.#scores.has(run)) return this.#scores.get(run);
    const metres = run.distance.toFixed(2);
    const cm = Number(metres.replace('.', ''));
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
      const lastKey = key + '.last';
      const previous = this.#read(lastKey, this.#last);
      if (previous != null) score.change = cm - previous;
      if (flight?.samples.length) {
        const current = glideTrace(flight);
        const last = this.#trace(lastKey + '.path', previous);
        const record = this.#trace(key + '.path', prior);
        score.review = { current, last, record };
        score.note = glideNote(run, current, last);
        const save = id => {
          this.#traces.set(id, current);
          this.#write(id, JSON.stringify(current));
        };
        save(lastKey + '.path');
        if (cm === best) save(key + '.path');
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
