import { isPowered } from '../domain/aircraft-kind.js';
import { ringOutcome } from '../domain/glide-rings.js';
import { skies } from './forecast.js';
import { metres, toCm, trialResult } from './marks.js';
import { GLIDER_RECORDS } from './flight-records.js';

const bookKey = 'birdman.stamps.1';
const ringStamps = [
  ['ringFirst','輪くぐり','初めて輪を通過'],
  ['center','ど真ん中','中心点が16点以上'],
  ['surface','水切り','最後の輪から低空で40 m'],
  ['ring-easy','銅の輪','初級で全通過'],
  ['ring-normal','銀の輪','中級で全通過'],
  ['ring-hard','金の輪','上級で全通過'],
];
const distanceStamps = [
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

const trialStamps = [
  ['trial-easy','湖上デビュー','初級を完走'],
  ['trial-normal','沖までひとこぎ','中級を完走'],
  ['trial-hard','湖上の鉄人','上級を完走'],
  ['hairpin','小回り上手','旋回35秒以内で完走'],
  ['sprint','ラストスパート','復路で加速しスタミナ10%以下で完走'],
  ['rival','昨日の自分へ','タイムトライアルで自己ベスト更新'],
];

export const stamps = [...distanceStamps,...ringStamps,...trialStamps];
export function albumFor(activity) {
  if (activity === 'trial') return [...trialStamps,...distanceStamps,...ringStamps];
  return activity === 'rings' ? [...ringStamps,...distanceStamps,...trialStamps] : stamps;
}
// Prefer a goal that can actually be earned on the next flight.
export function nextStamp(owned,{aircraftId,weather,activity}) {
  const [sky,difficulty]=weather.split('-');
  if (isPowered(aircraftId)) {
    const id=['trial-'+difficulty,'hairpin','sprint','rival'].find(key=>!owned.has(key));
    return stamps.find(item=>item[0]===id);
  }
  if (activity==='rings') {
    const id=['ringFirst','center','ring-'+difficulty,'surface'].find(key=>!owned.has(key));
    return stamps.find(item=>item[0]===id);
  }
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

export function earnedStamps({ distance, weather, aircraftId, samples = [] },trial,skills,gates) {
  if (isPowered(aircraftId)) {
    if (!trial?.course?.trial || !(trial.seconds>0)) return [];
    const earned=['trial-'+weather.split('-')[1]];
    if (trial.rounding<=35) earned.push('hairpin');
    if (trial.sprintFinish) earned.push('sprint');
    if (trialResult(trial).improved) earned.push('rival');
    return earned;
  }
  if (!Number.isFinite(distance) || distance < 0) return [];
  const cm = toCm(distance);
  const [sky, difficulty] = weather.split('-');
  if (gates) {
    const earned = gates.passed ? ['ringFirst'] : [];
    if (gates.centers) earned.push('center');
    if (gates.skim>=40) earned.push('surface');
    if (gates.passed===gates.total) earned.push('ring-'+difficulty);
    return earned;
  }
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
    record(flight,trial,skills,gates) {
      merge();
      const fresh = earnedStamps(flight,trial,skills,gates).filter(id => !owned.has(id));
      if (fresh.length) {
        fresh.forEach(id => owned.add(id));
        try { storage().setItem(bookKey,JSON.stringify([...owned])); } catch { /* In-memory album */ }
      }
      return fresh;
    },
  };
}

// One flight each. A void turn is distinct from a valid zero.
const points = mark => mark==null ? '—' : mark+' 点';
export function matchCall(pilot, others, format = metres) {
  const {mark} = pilot;
  if (mark == null) return {text:'記録なし'};
  const rival = Math.max(-1,...others.map(p=>p.mark ?? -1));
  if (rival < 0) return {text:'最初の記録'};
  if (mark > rival) return {text:'逆転！',lead:true};
  if (mark === rival) return {text:'同点で首位！'};
  return {text:'首位まで '+format(rival-mark)};
}

export function turnGoal(match) {
  const rival = Math.max(-1,...match.pilots.map(p=>p.mark ?? -1));
  return rival < 0 ? '' : match.format(rival+1)+' で逆転';
}

export function lakeMatch(names,rings=false) {
  if (![2,3,4].includes(names.length)) throw new RangeError('2–4 pilots');
  const pilots = names.map((name,id) => ({name:name.trim() || (id+1)+'P',id,mark:null}));
  let turn = 0;
  return {
    pilots, rings, format:rings ? points : metres,
    get current() { return pilots[turn]; },
    get lastWon() {
      const mark=pilots[turn-1]?.mark;
      return mark!=null && pilots.every(p=>p.mark==null || mark>=p.mark);
    },
    get done() { return turn === pilots.length; },
    get leader() { return Math.max(...pilots.map(p => p.mark ?? 0)) / (rings ? 1 : 100); },
    submit(value) {
      if (this.done) throw new Error('Match is complete');
      const pilot = pilots[turn++];
      pilot.mark = Number.isFinite(value) && value >= 0 ? (rings ? value : toCm(value)) : null;
      return pilot;
    },
    standings() {
      return [...pilots].sort((a,b) => (b.mark ?? -1) - (a.mark ?? -1)).map(p => ({
        ...p, place:p.mark == null ? null : 1 + pilots.filter(other => (other.mark ?? -1) > p.mark).length,
      }));
    },
  };
}

export function landingBeat(score, motion, pilot) {
  if (score?.timeTrial) {
    const {seconds} = score.timeTrial;
    const {improved,perfect,close} = trialResult(score.timeTrial);
    const complete = seconds != null;
    return {success:complete && !close, highlight:improved, perfect, close,
      hold:motion && pilot ? (complete ? .81 : .52) : 0,
      duration:complete ? (motion ? improved ? 4.12 : 3.25 : 2) : 1.8,
      lead:motion && complete ? (improved ? 1.25 : .84) : 0};
  }
  if (score?.gates) {
    const {passed, total} = score.gates;
    const {complete,perfect}=ringOutcome(score.gates);
    return {success:complete, highlight:complete, perfect, close:passed === total-1,
      hold:motion && pilot ? .78 : 0, duration:motion ? (perfect ? 3.75 : complete ? 3.1 : 2.15) : 1.5,
      lead:motion && complete ? .92 : 0};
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
