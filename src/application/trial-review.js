import { stamina } from '../domain/ren-practice.js';

function segmentTimes(turn,home,finish) {
  if(!Number.isFinite(turn))return [];
  return [turn,home-turn,finish-home];
}

function landingAdvice(last) {
  if(last.courseTime!=null)return '';
  if(last.courseMiss==='コースを外れました')return 'コース外　地図の内側へ';
  if(last.courseMiss)return last.courseMiss;
  if(last.recovering)return '低空では加速を温存しよう';
  if(last.turnSide && last.courseLeg===1)return '旋回で高度を残そう';
  if(!last.courseLeg)return '青旗まで機首を水平に';
  return (last.courseLeg===1?'往路':'復路')+'で着水　早めに機首を上げよう';
}

// The same sections drive the result, replay buttons and the chart.
export function trialReview(run,previous) {
  const last=run.samples.at(-1);
  const start=last.splits[0]?.elapsed;
  const turn=last.turnAt==null ? null : start+last.turnAt;
  const home=last.splits[1]?.elapsed;
  const best=segmentTimes(previous?.turnAt,previous?.splits?.[1],previous?.score);
  const advice=landingAdvice(last);
  const sections=[];
  function section(title,t,end,lead) {
    if(t==null || t>run.duration)return;
    const label=end==null?'途中':(end-t).toFixed(1)+' 秒';
    const index=sections.length;
    const gain=best[index]-(end-t);
    const compare=end!=null && Math.abs(gain)>=.05
      ? 'ベスト比 '+(gain>0?'−':'+')+Math.abs(gain).toFixed(1)+' 秒' : '';
    sections.push({kind:'trial',index,title,label,t,from:Math.max(0,t-lead),description:title+' '+label,
      gain:end!=null && Number.isFinite(gain)?gain:0,advice:end==null?advice:compare});
  }
  section('往路',start,turn,2);
  section('旋回',turn,home,5);
  section('復路',home,last.splits[2]?.elapsed,2);
  if(!sections.length)section('離台',0,null,0);
  const improved=last.courseTime!=null && last.courseTime<previous?.score;
  const standout=sections.reduce((a,b)=>(improved ? a.gain>b.gain : a.gain<b.gain)?a:b);
  const compare=last.courseTime!=null && Math.abs(standout.gain)>=.1;
  const highlight=compare ? standout.title+(improved?'で '+standout.gain.toFixed(1)+' 秒短縮':
    '　ベスト比 +'+Math.abs(standout.gain).toFixed(1)+' 秒') : '';
  const moment=last.courseTime==null ? sections.at(-1) : compare ? standout :
    sections.find(s=>s.title==='旋回') ?? sections[0];
  return {sections,moment,highlight,advice};
}

// Only build the quarter-second chart when the replay is actually opened.
export function trialChart(run,review) {
  const points=[];
  for(const s of run.samples) {
    if(s.t>=points.length/4 || s===run.samples.at(-1))
      points.push([s.t,s.bottomHeight,s.speed,stamina(s.reserve)]);
  }
  return {...review,current:{points}};
}
