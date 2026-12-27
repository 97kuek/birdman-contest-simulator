import { stamina } from '../domain/ren-practice.js';

function segmentTimes(turn,home,finish) {
  if(!Number.isFinite(turn))return [];
  return [turn,home-turn,finish-home];
}

function landingAdvice(last) {
  if(last.courseTime!=null)return '';
  if(last.gateCorrection!=null) {
    const metres=Math.abs(last.gateCorrection);
    const distance=metres<1 ? Math.ceil(metres*10)/10 : Math.ceil(metres);
    return '青旗まで'+(last.gateCorrection>0?'右':'左')+'にあと '+distance+' m';
  }
  if(last.courseMiss==='コースを外れました') {
    if(last.courseLeg===1 && last.turnSide)return 'コース外　早めに旋回を始めよう';
    return last.courseLeg===1?'コース外　ポールへ向きを戻そう':'コース外　青旗の間を目指そう';
  }
  if(last.courseMiss)return last.courseMiss;
  if(last.recovering)return 'スタミナ切れ　早めに巡航へ';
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
    const label=end==null ? last.courseMiss?'失格':'途中' : (end-t).toFixed(1)+' 秒';
    const index=sections.length;
    const gain=best[index]-(end-t);
    const compare=end!=null && Math.abs(gain)>=.05
      ? 'ベスト比 '+(gain>0?'−':'+')+Math.abs(gain).toFixed(1)+' 秒' : '';
    // Replay the approach to a miss, not the start of a minute-long leg.
    const at=end==null ? run.duration : t;
    sections.push({kind:'trial',index,title,label,t:at,from:Math.max(0,at-(end==null?6:lead)),description:title+' '+label,
      gain:end!=null && Number.isFinite(gain)?gain:0,advice:end==null?advice:compare});
  }
  section('往路',start,turn,2);
  section('旋回',turn,home,5);
  section('復路',home,last.splits[2]?.elapsed,2);
  if(last.courseTime==null && last.splits[2])section('着水',last.splits[2].elapsed,null,0);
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
