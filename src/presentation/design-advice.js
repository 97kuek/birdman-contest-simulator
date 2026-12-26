import { trainerProfile, wingRise, trainerSettings } from '../domain/trainer.js';
import { designLoads } from '../domain/aircraft-dynamics.js';
import { trainerTailTrim, trainerTrim } from '../domain/trainer-trim.js';

// Keep a marginal design flyable. Only interrupt the launch when trim is
// impossible, unstable, or requires more travel than the pilot can provide.
export function preflightAdvice(profile) {
  const speed=profile.trainer.designSpeed.toFixed(1)+' m/s';
  const loads=designLoads(profile);
  if (loads.margin<=0 || loads.aftCgPercent>=loads.npPercent)
    return profile.trainer.seat<=trainerSettings.seat.min ?
      {key:'mount',title:'重心が後ろ寄りです',detail:'主翼の取付位置を尾翼側にずらしてみましょう。'} :
      {key:'seat',title:'重心が後ろ寄りです',detail:'搭乗位置を前にずらすと、機首を上げたときの安定性が増します。'};
  const target=trainerTailTrim(profile);
  if (target.reason==='lift') {
    return {key:'designSpeed',title:'揚力が足りません',
      detail:speed+' では機体を支えきれません。設計速度を上げてみましょう。'};
  }
  if (target.reason==='range') {
    return {key:'designSpeed',title:'尾翼の調整範囲を超えています',
      detail:speed+' で体を中央に置くには、設計速度か重心の見直しが必要です。'};
  }
  if (target.reason==='stability'||target.stable===false) {
    return {key:'designSpeed',title:'姿勢が安定しません',
      detail:speed+' で釣り合いを取っても揺れが収まりません。別の設計速度を試してください。'};
  }
  const trim=trainerTrim(profile);
  if (!trim?.reachable) {
    return {key:'tailIncidence',title:'体重移動では釣り合いません',
      detail:speed+' で滑空するには、水平尾翼を標準比 '+target.incidence.toFixed(2)+'° に合わせてください。'};
  }
  return null;
}

export function spanHint(profile,previous) {
  const {span}=profile.trainer;
  if (span===previous.span) return '翼の先をドラッグ。長い翼ほど低速でも浮きやすくなります';
  return span>previous.span ? '低速でも浮きやすい分、翼は重く、たわみやすくなります' :
    '翼が軽くなる分、浮くにはより速く飛ぶ必要があります';
}

// Compare one control at a time. For example changing the spar after lengthening
// the wing must not attribute the extra bending from the longer wing to the spar.
export function designHint(key,profile,loads,previous,{showHeight=true}={}) {
  const d=profile.trainer;
  const changed=d[key]!==previous[key];
  const larger=d[key]>previous[key];
  const before=()=>trainerProfile(profile.reference,{...d,[key]:previous[key]});
  switch (key) {
    case 'span': return spanHint(profile,previous);
    case 'angle':
    case 'joint': {
      if (d.angle===0) return key==='joint'?'翼端の角度が0°の間は位置を変えても直線翼です':'直線翼では翼の曲がりによる傾きの戻りがありません';
      if (!changed) return key==='angle'?'翼の先を上げると、横滑りで傾きを戻す力が強まります':'内側から曲げるほど、傾きを戻す力が強まります';
      const stronger=key==='joint'?!larger:larger;
      const rise=Math.round(100*wingRise(d,d.span/2));
      return (showHeight?'翼の先の高さ +'+rise+' cm　':'')+'傾きを戻す力は'+(stronger?'強く':'弱く')+'なります';
    }
    case 'incidence':
      if (!changed) return '主翼の角度を上げると、同じ姿勢でも浮きやすくなります';
      return larger?'同じ姿勢で浮きやすく、失速にも近づきます':'同じ姿勢で浮く力は減り、失速までの余裕が増えます';
    case 'wall': {
      if (!changed) return '翼を支える桁は厚いほど重く、たわみにくくなります';
      const original=before();
      const kg=Math.abs(profile.sparMass-original.sparMass).toFixed(1);
      const cm=Math.round(100*Math.abs(loads.wing.leftTip-designLoads(original).wing.leftTip));
      return '桁が'+kg+' kg'+(larger?'重く':'軽く')+'、たわみは'+cm+' cm'+(larger?'減':'増');
    }
    case 'boom':
      if (!changed) return 'ブームを伸ばすと尾翼が遠くなり、重心が後ろへ移ります';
      return larger?'尾翼が遠くなり、重心は後ろへ移ります':'尾翼が近づき、重心は前へ移ります';
    case 'tail': {
      if (!changed) return '尾翼を広げると機首の傾きを戻しやすく、重くなります';
      const original=before();
      const gain=loads.margin-designLoads(original).margin;
      if (loads.margin<=0) return '姿勢が戻りにくい設計です。胴体で重心を確認';
      return (larger?'重くなり、':'軽くなり、')+'機首の傾きが戻り'+(gain>0?'やすく':'にくく')+'なります';
    }
    // The body panel keeps its trim guidance. These shorter hints fit below the scale.
    case 'mount':
    case 'seat': {
      if (!changed) return key==='mount'?'主翼を前へ動かすと、翼から見た重心は後ろへ':'重心も一緒に移動';
      const delta=before().wingAft-profile.wingAft;
      return (key==='mount'?'主翼から見た重心は':'重心は')+(delta>0?'後ろ':'前')+'へ '+(Math.abs(delta)*1000).toFixed(1)+' mm';
    }
    case 'pilot':
      return '失速目安 '+loads.stallSpeed.toFixed(1)+' m/s';
    default: return '';
  }
}

// The status and the launch sheet share their thresholds. Warnings always
// link to a control, even when the pilot is looking at another component.
export function readiness(profile,loads,trim,target) {
  if (loads.margin<=0 || loads.aftCgPercent>=loads.npPercent)
    return profile.trainer.seat<=trainerSettings.seat.min ?
      {level:'warn',key:'mount',text:'主翼を後ろへ'} : {level:'warn',key:'seat',text:'重心を前へ'};
  if (target.reason || target.stable===false)
    return {level:'warn',key:'designSpeed',text:target.reason==='lift'?'設計速度を上げる':'設計速度を見直す'};
  if (!trim?.reachable) return {level:'warn',key:'tailIncidence',text:'尾翼の調整が必要'};
  if (target.incidence!==profile.trainer.tailIncidence)
    return {level:'adjust',key:'tailIncidence',text:'尾翼を調整'};
  return {level:'ready',text:'飛行準備OK'};
}

// Predicted still-air glide while editing. Both designs use the same rule:
// their own design speed with the tail set for zero pilot travel. The editor
// already solves that trim once per draft, so this only formats the result.
const glideReasons={lift:'失速域　予想なし',range:'釣り合わず予想なし',stability:'不安定　予想なし'};

// No ratio without a converged, attached-flow and decaying trim.
export function glideForecast(target,loads) {
  if (loads && (loads.margin<=0 || loads.aftCgPercent>=loads.npPercent)) return {reason:'stability'};
  if (!target || target.reason) return {reason:target?.reason ?? 'lift'};
  if (target.stable===false) return {reason:'stability'};
  if (!(target.glideRatio>0)) return {reason:'lift'};
  return {ratio:target.glideRatio};
}

// From the same height the distance scales with the glide ratio. Whole
// percent only: the model ignores ground effect and the launch dive.
export function glideComparison(current,base) {
  if (!current?.ratio) return {level:'warn',text:glideReasons[current?.reason] ?? glideReasons.lift};
  if (!base?.ratio) return {level:'plain',text:'1 m降下で約'+Math.round(current.ratio)+' m'};
  const change=Math.round(100*(current.ratio/base.ratio-1)) || 0;
  if (!change) return {level:'even',change,text:'滑空は変更前並み'};
  return {level:change>0?'gain':'loss',change,text:change>0?'+'+change+'% 遠くへ':'−'+(-change)+'% 手前'};
}

// The reference touchdown stays fixed so it does not move while dragging.
export function glideEnds(current,base,{start=9,reach=38,limit=61}={}) {
  const reference=base?.ratio ?? current?.ratio;
  const end=f=>f?.ratio && reference ? Math.min(limit,start+reach*f.ratio/reference) : null;
  return {now:end(current),base:end(base)};
}

// Start each example from the standard airframe. The stall speed scales
// with the pilot's weight, so the three targets keep similar speed margins.
export function designExamples(profile) {
  const {pilot,colors}=profile.trainer;
  function example(name,settings,factor,describe) {
    const p=trainerProfile(profile.reference,{pilot,colors,...settings});
    const speed=+(designLoads(p).stallSpeed*factor).toFixed(1);
    const trim=trainerTailTrim(p,speed);
    const design={...p.trainer,designSpeed:speed,tailIncidence:trim.incidence};
    return {name,design,description:describe(trim),speed:speed.toFixed(1)};
  }
  return [
    example('安定重視',{seat:-25,tail:3.6,angle:10},1.28,
      ()=>'座席を25 mm前へ。尾翼を3.6 mに広げ、重くなる分、機首の傾きを戻しやすくします。'),
    example('低速で粘る',{span:27.5,wall:.85},1.06,
      ()=>'主翼は27.5 m、桁は0.85 mm。ゆっくりでも浮きやすく、翼が大きくたわみます。'),
    example('滑空比重視',{span:28,wall:1.15,angle:6},1.11,
      trim=>'主翼は28 m。無風で1 m下がる間に約'+trim.glideRatio.toFixed(1)+' m進みます。横の傾きは戻りにくくなります。'),
  ];
}
