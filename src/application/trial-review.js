import { stamina } from '../domain/ren-practice.js';

// Keep the full-rate samples only in the active replay. The plot needs
// quarter-second spacing, with the last point exactly at the finish.
export function trialReview(run) {
  const points=[];
  for(const s of run.samples) {
    if(s.t >= points.length/4 || s===run.samples.at(-1))
      points.push([s.t,s.bottomHeight,s.speed,stamina(s.reserve)]);
  }
  const last=run.samples.at(-1);
  const start=last.splits[0]?.elapsed;
  const turn=last.turnAt==null ? null : start+last.turnAt;
  const home=last.splits[1]?.elapsed;
  const sections=[];
  function section(title,t,end,lead) {
    if(t==null || t>run.duration)return;
    const label=end==null?'途中':(end-t).toFixed(1)+' 秒';
    sections.push({kind:'trial',index:sections.length,title,label,t,from:Math.max(0,t-lead),description:title+' '+label});
  }
  section('往路',start,turn,2);
  section('旋回',turn,last.courseMiss ? null : home,5);
  section('復路',last.courseMiss && last.courseLeg===2 ? null : home,last.splits[2]?.elapsed,2);
  if(!sections.length)section('離台',0,null,0);
  const moment=sections.find(s=>s.title==='旋回') ?? sections[0];
  return {current:{points},sections,moment};
}
