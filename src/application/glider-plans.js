import { toCm } from './marks.js';
import { trainerDesign, trainerSettings } from '../domain/trainer.js';

// Stable wire order. Keep the fragment independent of property enumeration,
// ranges and slider steps. Measurements are in hundredths of the editor unit.
const fields = ['span','incidence','wall','joint','angle','pilot','seat','mount',
  'boom','tailIncidence','tail','designSpeed'];
const colors = ['wing','tip','body','boom','tail','fin'];
const prefix = '#glider=1.';
const storageKey = 'custom.glider.plans.v1';
const encoded = d => fields.map(key=>Math.round(d[key]*100));

export function gliderFragment(values) {
  const d = trainerDesign(values);
  return prefix + encoded(d).join('.') + '.' + colors.map(k=>d.colors[k].slice(1).toLowerCase()).join('');
}

export function sharedGlider(hash) {
  if (typeof hash!=='string' || !hash.startsWith(prefix) || hash.length>160) return null;
  const parts = hash.slice(prefix.length).split('.');
  const paint = parts.pop();
  if (parts.length!==fields.length || !/^[0-9a-f]{36}$/.test(paint)) return null;
  const d = { colors:{} };
  fields.forEach((k,i)=>{d[k]=Number(parts[i])/100;});
  colors.forEach((k,i)=>{d.colors[k]='#'+paint.slice(i*6,i*6+6);});
  // Reject unknown, off-grid or out-of-range values, never silently clamp imports.
  return gliderFragment(d)===hash ? trainerDesign(d) : null;
}

function planName(raw) {
  if (typeof raw!=='string') return '';
  const name=raw.normalize('NFKC').trim();
  return name.length<=24 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : '';
}

// Repainting or changing a target speed alone does not change flight dynamics.
function scoreKey(design,weather) {
  return 'custom.glider.best.cm.v7.'+weather+'.'+encoded(trainerDesign(design)).slice(0,-1).join('.');
}

export function gliderPlans(storage) {
  let saved=[], transient=false, previous;
  const scores=new Map();

  // A shared link often opens a second tab. Merge with the latest browser
  // list at save time so the first tab won't undo a save from the second.
  function entries() {
    if (transient) return saved;
    try {
      const raw=storage()?.getItem(storageKey);
      if (raw===previous) return saved;
      const records=JSON.parse(raw??'[]');
      if (!Array.isArray(records)) return saved;
      const latest=[];
      const seen=new Set();
      for (const entry of records) {
        const name=planName(entry?.name);
        const design=sharedGlider(entry?.code);
        if (name && design && !seen.has(name)) {
          latest.push({name,design});
          seen.add(name);
        }
      }
      previous=raw;
      saved=latest;
    } catch { /* Storage is optional, including in private browsing. */ }
    return saved;
  }
  function commit(next) {
    saved=next;
    transient=true;
    try {
      const store=storage();
      if (!store) return false;
      const json=JSON.stringify(next.map(({name,design})=>({name,code:gliderFragment(design)})));
      store.setItem(storageKey,json);
      previous=json;
      transient=false;
      return true;
    } catch { return false; }
  }
  function best(design,weather) {
    const key=scoreKey(design,weather);
    let cm=scores.get(key)??null;
    try {
      const value=storage()?.getItem(key);
      if (value!=null && /^\d+$/.test(value) && Number.isSafeInteger(+value)) cm=Math.max(cm??0,+value);
    } catch { /* Use the best in this tab. */ }
    return cm;
  }
  return {
    get entries() { return entries(); },
    save(raw,values) {
      const name=planName(raw);
      if (!name) return {error:'機体名を24文字以内で入力してください'};
      if (name==='標準機' || entries().some(p=>p.name===name)) return {error:'同じ名前の設計があります。別の名前を付けてください'};
      const design=trainerDesign(values);
      return {name,persisted:commit([{name,design},...saved])};
    },
    remove(name) { return commit(entries().filter(p=>p.name!==name)); },
    record(design,{aircraftId,weather,distance,points}) {
      if (aircraftId!=='custom' || !Number.isFinite(distance) || distance<0) return;
      const mark=points ?? toCm(distance);
      if (mark<=(best(design,weather)??-1)) return;
      const key=scoreKey(design,weather);
      scores.set(key,mark);
      try { storage()?.setItem(key,String(mark)); } catch { /* Available for this session. */ }
    },
    best,
  };
}

export function changedSettings(left,right) {
  return fields.filter(k=>left[k]!==right[k]).map(k=>{
    const {label,unit}=trainerSettings[k];
    return [label, left[k]+' '+unit, right[k]+' '+unit];
  });
}
