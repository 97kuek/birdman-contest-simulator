import { skies } from './forecast.js';
import { metres, toCm } from './marks.js';
import { GLIDER_RECORDS } from './flight-records.js';

const bookKey = 'birdman.stamps.1';
export const stamps = [
  ['first','初フライト','初めて飛ぶ'],
  ['hundred','湖へ','100 m'],
  ['two','湖を渡る風','200 m'],
  ['three','大滑空','300 m'],
  ['four','遥か沖へ','400 m'],
  ['winner','優勝記録超え','既成機で442.99 m超'],
  ['allTime','歴代最高超え','既成機で645.15 m超'],
  ['custom','設計士','自作機で300 m'],
  ['storm','雨にも負けず','小雨で200 m'],
  ['skim','水面すれすれ','水面1 m内を50 m'],
  ['hard','風を読む','上級で200 m'],
  ['night','月光飛行','夜に200 m'],
  ['compact','小さな翼','翼幅24 m以下で250 m'],
  ['light','軽量設計','機体46 kg以下で300 m'],
  ['improve','腕試し','同じ自作機のベストを操縦で50 m更新'],
];

// Prefer a goal that can actually be earned on the next flight.
export function nextStamp(owned,{aircraftId,weather}) {
  const [sky,difficulty]=weather.split('-');
  const sequence=['first','hundred','two'];
  if(sky==='rain') sequence.push('storm');
  if(sky==='night') sequence.push('night');
  if(difficulty==='hard') sequence.push('hard');
  if(aircraftId==='custom') sequence.push('custom','compact','light','improve');
  sequence.push('three','four','skim');
  if(aircraftId!=='custom') sequence.push('winner','allTime');
  const id=sequence.find(key=>!owned.has(key));
  return stamps.find(item=>item[0]===id);
}

function skimming(samples) {
  let from;
  for (const s of samples) {
    if (s.bottomHeight >= 0 && s.bottomHeight <= 1) {
      from ??= s.pathLength;
      if (s.pathLength - from >= 50) return true;
    } else from = undefined;
  }
  return false;
}

export function earnedStamps({ distance, weather, aircraftId, samples = [] },trial,skills) {
  if (aircraftId === 'ren' || !Number.isFinite(distance) || distance < 0) return [];
  const cm = toCm(distance);
  const [sky, difficulty] = weather.split('-');
  const earned = ['first'];
  for (const [i,id] of ['hundred','two','three','four'].entries()) if (cm >= (i+1)*10000) earned.push(id);
  if (aircraftId === 'custom') {
    if (cm >= 30000) earned.push('custom');
    if (cm>=25000 && trial?.span<=24) earned.push('compact');
    if (cm>=30000 && Math.round(trial?.emptyMass*10)<=460) earned.push('light');
    if (trial?.improvement>=5000 && skills?.manual) earned.push('improve');
  } else {
    if (cm > GLIDER_RECORDS.winner2026) earned.push('winner');
    if (cm > GLIDER_RECORDS.allTime) earned.push('allTime');
  }
  if (cm >= 20000) {
    if (sky === 'rain') earned.push('storm');
    if (sky === 'night') earned.push('night');
    if (difficulty === 'hard') earned.push('hard');
  }
  if (skimming(samples)) earned.push('skim');
  return earned;
}

export function stampBook(storage, records) {
  const owned = new Set();
  function merge() {
    try {
      const saved = JSON.parse(storage().getItem(bookKey));
      if (Array.isArray(saved)) for (const [id] of stamps) if (saved.includes(id)) owned.add(id);
    } catch { /* In-memory album */ }
  }
  merge();
  // Existing records carry distance and weather, but no clearance history.
  for (const aircraftId of ['ryukai','qx25','custom']) for (const sky of skies) {
    for (const difficulty of ['easy','normal','hard']) {
      const weather = sky + '-' + difficulty;
      const distance = records.bestMetres({aircraftId,weather});
      if (distance != null) for (const id of earnedStamps({distance,weather,aircraftId})) owned.add(id);
    }
  }
  return {
    owned,
    record(flight,trial,skills) {
      merge();
      const fresh = earnedStamps(flight,trial,skills).filter(id => !owned.has(id));
      if (fresh.length) {
        fresh.forEach(id => owned.add(id));
        try { storage().setItem(bookKey,JSON.stringify([...owned])); } catch { /* In-memory album */ }
      }
      return fresh;
    },
  };
}

// One device, three alternating attempts each. A void flight uses a turn,
// but unlike a valid 0.00 m it cannot win or set a personal record.
export function matchCall(pilot, others) {
  const mark = pilot.marks.at(-1);
  if (mark == null) return {text:'記録なし'};
  const rival = Math.max(-1,...others.map(p=>p.best ?? -1));
  const prior = Math.max(-1,...pilot.marks.slice(0,-1).map(v=>v ?? -1));
  if (rival < 0) return {text:prior < 0 ? '最初の記録' : mark > prior ? '自己ベスト！' : '記録あり'};
  if (mark > rival && prior <= rival) return {text:prior<0 ? '単独首位！' : '逆転！',lead:true};
  if (mark === rival && prior <= rival) return {text:'同点で首位！'};
  if (pilot.best > rival) return {text:mark>prior ? 'リードを広げた！' : '首位をキープ'};
  if (pilot.best === rival) return {text:'同点で首位'};
  return {text:'逆転まで '+metres(rival-pilot.best+1)};
}

export function turnGoal(match) {
  const rival = Math.max(-1,...match.pilots.filter(p=>p!==match.current).map(p=>p.best ?? -1));
  if (rival < 0) return '';
  if (match.current.best > rival) return '首位　'+metres(match.current.best);
  return metres(rival+1)+' で逆転';
}

export function lakeMatch(names) {
  if (![2,3,4].includes(names.length)) throw new RangeError('2–4 pilots');
  const pilots = names.map((name,id) => ({ name:name.trim() || (id+1)+'P', id, marks:[], best:null }));
  let turn = 0;
  return {
    pilots,
    get current() { return pilots[turn % pilots.length]; },
    get round() { return Math.floor(turn / pilots.length) + 1; },
    get done() { return turn === pilots.length * 3; },
    get leader() { return Math.max(...pilots.map(p => p.best ?? 0)) / 100; },
    submit(distance) {
      if (this.done) throw new Error('Match is complete');
      const cm = Number.isFinite(distance) && distance >= 0 ? toCm(distance) : null;
      const pilot = this.current;
      pilot.marks.push(cm);
      if (cm !== null) pilot.best = Math.max(pilot.best ?? 0, cm);
      turn++;
      return pilot;
    },
    standings() {
      return [...pilots].sort((a,b) => (b.best ?? -1) - (a.best ?? -1)).map(p => ({
        ...p, place:p.best == null ? null : 1 + pilots.filter(other => other.best > p.best).length,
      }));
    },
  };
}

export function landingBeat(score, motion, pilot) {
  if (score?.gates) {
    const {passed, total} = score.gates;
    const perfect = passed === total;
    return {success:perfect, highlight:perfect, close:passed === total-1,
      hold:motion && pilot ? .78 : 0, duration:motion ? (perfect ? 3.1 : 2.15) : 1.5,
      lead:motion && perfect ? .92 : 0};
  }
  const metres = Number(score?.metres);
  const highlight = Boolean(score?.official || score?.trial?.improvement>0 || score?.personal === 'improved');
  const gap = score?.best - Math.round(metres*100);
  const close = !highlight && gap>0 && gap<=1000;
  const short = metres<80 && !highlight;
  const success = highlight || (!close && metres>=200);
  const duration = score?.official ? 4.65 : highlight ? 4.12 : short ? 1.5 : 3;
  const hold = motion && pilot ? (short ? .52 : highlight ? .96 : .81) : 0;
  // The runners react before the board arrives. Keep retry available at
  // the original time for a normal flight, and sooner for a record.
  const lead = !motion || short ? 0 : highlight ? 1.25 : close ? .86 : .74;
  return { hold, duration:motion ? duration : Math.min(duration, 2), lead, success, highlight, close };
}

// The pilot sees the first fraction of the impact in slow motion. Ease
// continuously back to real time so the wake doesn't jump at the cut.
export function landingClock(elapsed, hold) {
  if (!hold) return elapsed;
  const x = Math.max(0,elapsed-hold);
  const ramp = Math.min(.42,x);
  return .19*Math.min(elapsed,hold) + x - .81*ramp*(1-ramp/.84);
}
