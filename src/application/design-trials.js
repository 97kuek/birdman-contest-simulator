import { glideVersion } from '../domain/glide-rings.js';
import { gliderFragment, sharedGlider } from './glider-plans.js';
import { trainerSettings } from '../domain/trainer.js';
import { toCm, metres } from './marks.js';

const labels = {incidence:'主翼角',tailIncidence:'尾翼角',mount:'主翼位置',seat:'搭乗位置',joint:'曲げ位置',pilot:'体重'};
export function revision(current, prior) {
  if (!prior) return null;
  const keys=Object.keys(trainerSettings).filter(k=>current[k]!==prior[k]);
  if (!keys.length) return null;
  const key=keys[0], {label,unit}=trainerSettings[key];
  const title=labels[key]??label;
  const movement=key==='seat'||key==='mount';
  const format=v=>movement ? v===0?'中央':(v<0?'前':'後')+Math.abs(v)+unit : v+unit;
  return {key, text:keys.length>1 ? title+'ほか'+(keys.length-1)+'項目を変更' :
    title+' '+format(prior[key])+' → '+format(current[key])};
}

// The last five distinct airframes per weather class, newest first.
// No flight samples or design data leave the device.
export const trialClass=(weather,wind)=>wind ? weather+'.'+glideVersion(weather)+'.'+wind : weather;
export const trialMark=row=>row.points!=null ? row.points+'点' : metres(row.cm);
const limit=5;
export function designTrials(storage) {
  const cache=new Map();
  function load(weather) {
    if (!cache.has(weather)) {
      let rows=[];
      try {
        const data=JSON.parse(storage().getItem('custom.trials.v1.'+weather));
        if (Array.isArray(data)) for (const row of data.slice(0,limit)) {
          const design=sharedGlider(row?.code);
          if (design && Number.isSafeInteger(row.cm) && row.cm>=0) rows.push({design,cm:row.cm,...(Number.isSafeInteger(row.points)?{points:row.points}:{})});
        }
      } catch { /* tab-only */ }
      cache.set(weather,rows);
    }
    return cache.get(weather);
  }
  return {
    record(design,{weather,distance,points}) {
      const history=load(weather);
      const [last,older]=history;
      const delta=revision(design,last?.design);
      const prior=delta ? last : older;
      const cm=toCm(distance);
      const rows=[{design,cm,points},...history.filter(row=>revision(design,row.design))].slice(0,limit);
      cache.set(weather,rows);
      try {
        storage().setItem('custom.trials.v1.'+weather,JSON.stringify(rows.map(r=>({code:gliderFragment(r.design),cm:r.cm,points:r.points}))));
      } catch { /* tab-only */ }
      return {cm,points,delta,prior,change:delta ? (points==null ? cm-last.cm : points-last.points) : null};
    },
    history(design,weather) {
      return load(weather).filter(row=>revision(design,row.design)).map((row,i)=>({
        ...row,trial:true,name:(i? '履歴 '+(i+1) : '前の設計')+'　'+trialMark(row),
      }));
    },
    previous(design,weather) {
      const row=load(weather).find(r=>revision(design,r.design));
      if (row) return {...row,name:'前の設計 '+trialMark(row),trial:true};
    },
  };
}
