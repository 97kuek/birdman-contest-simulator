import { trainerProfile, wingRise } from '../domain/trainer.js';
import { designLoads } from '../domain/aircraft-dynamics.js';
import { trainerTailTrim, trainerTrim } from '../domain/trainer-trim.js';

// Keep a marginal design flyable. Only interrupt the launch when trim is
// impossible, unstable, or requires more travel than the pilot can provide.
export function preflightAdvice(profile) {
  const speed=profile.trainer.designSpeed.toFixed(1)+' m/s';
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
  if (span===previous.span) return '翼端の矢印をドラッグして長さを調整';
  return span>previous.span ? '低速でも浮きやすく、重くてたわみやすい翼に' :
    '軽くてたわみにくい分、速度が必要です';
}

// Compare one control at a time. For example changing the spar after lengthening
// the wing must not attribute the extra bending from the longer wing to the spar.
export function designHint(key,profile,loads,previous) {
  const d=profile.trainer;
  const changed=d[key]!==previous[key];
  const larger=d[key]>previous[key];
  const before=()=>trainerProfile(profile.reference,{...d,[key]:previous[key]});
  switch (key) {
    case 'span': return spanHint(profile,previous);
    case 'angle':
    case 'joint': {
      if (d.angle===0) return key==='joint'?'上反角が0°の間は位置を変えても直線翼です':'直線翼では上反による傾きの戻りがありません';
      if (!changed) return key==='angle'?'翼端を上げると、横滑りで傾きを戻す力が強まります':'内側から曲げるほど、傾きを戻す力が強まります';
      const stronger=key==='joint'?!larger:larger;
      const rise=Math.round(100*wingRise(d,d.span/2));
      return '上反で翼端 +'+rise+' cm　傾きを戻す力は'+(stronger?'強く':'弱く');
    }
    case 'incidence':
      if (!changed) return '同じ姿勢なら角度を上げるほど失速に近づきます';
      return larger?'同じ姿勢で浮きやすく、失速にも近づきます':'同じ姿勢で揚力は減り、失速までの余裕が増えます';
    case 'wall': {
      if (!changed) return '主桁 '+profile.sparMass.toFixed(1)+' kg　厚いほど重く、たわみにくくなります';
      const original=before();
      const kg=Math.abs(profile.sparMass-original.sparMass).toFixed(1);
      const cm=Math.round(100*Math.abs(loads.wing.leftTip-designLoads(original).wing.leftTip));
      return '桁が'+kg+' kg'+(larger?'重く':'軽く')+'、たわみは'+cm+' cm'+(larger?'減':'増');
    }
    case 'boom':
      if (!changed) return '長くすると尾翼の力が遠くで働き、重心が後ろへ移ります';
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
      if (!changed) return key==='mount'?'翼を前へ → 翼から見た重心は後ろへ':'搭乗位置と同じ向きに重心が移動';
      const delta=before().wingAft-profile.wingAft;
      return '翼から見て重心が'+(delta>0?'後ろ':'前')+'へ '+(Math.abs(delta)*1000).toFixed(1)+' mm';
    }
    case 'pilot':
      return '失速目安 '+loads.stallSpeed.toFixed(1)+' m/s';
    default: return '';
  }
}
