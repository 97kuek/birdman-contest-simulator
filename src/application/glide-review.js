import { toCm } from './marks.js';
import { heldCommand } from '../domain/control-travel.js';
import { RADIANS_PER_DEGREE as rad } from '../domain/units.js';
import { stableGlide } from '../domain/glide-state.js';
import { pilotMarks } from './glide-skills.js';

// Retain four positions per second and the contact point. The full replay,
// pilot inputs and design stay in the session, never in the public ranking.
export function glideTrace(run) {
  const points = [];
  let next = 0;
  for (const s of run.samples) {
    if (s.t + 1e-6 < next && s !== run.samples.at(-1)) continue;
    points.push([s.t, s.height, s.speed].map(n => Math.round(n * 100) / 100));
    next += .25;
  }
  return { cm: toCm(run.distance), points };
}

export function readTrace(raw, cm) {
  if (!raw || raw.length > 24000 || cm == null) return null;
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  const pts = data?.points;
  if (data?.cm !== cm || !Array.isArray(pts) || pts.length < 2 || pts.length > 482 ||
      !pts.every((p,i) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
        && p[0] >= 0 && p[0] <= 120 && (i ? p[0] >= pts[i-1][0] : p[0] === 0)
        && Math.abs(p[1]) < 200 && p[2] >= 0 && p[2] < 150)) return null;
  return data;
}

// Count continuous deflection in one direction, including analogue input
// that changes magnitude from frame to frame. Forward and left are negative.
function signedHoldSeconds(inputs) {
  let sign = 0, start = 0;
  return t => {
    const value = heldCommand(inputs, t)?.direction ?? 0;
    const next = Math.abs(value) < .3 ? 0 : Math.sign(value);
    if (sign !== next) start = t;
    sign = next;
    return sign * (t - start);
  };
}

// A deck-edge excursion can appear even with neutral controls. Look for a
// sustained response after release, using the full in-session input history.
export function glideNote({ samples, inputs, turnInputs }) {
  const pitchHold = signedHoldSeconds(inputs), turnHold = signedHoldSeconds(turnInputs);
  let stallStart;
  let steepOpening = false, sustainedStall = false, recovered = false, pulled=false;
  for (const { t, pitch, bank, verticalSpeed, stallExcess } of samples) {
    const held = pitchHold(t), turn = turnHold(t);
    if (t<3 && held>.25) pulled=true;
    if (t < .75) continue;
    const diving = pitch < -10 * rad && verticalSpeed < -1.5;
    if (diving && held <= -.45)
      return '機首が下がりすぎたよ　↑を早めに離そう';
    if (diving && t < 3) steepOpening = true;
    if (steepOpening && verticalSpeed>=-.35 && !diving && !(stallExcess>0)) recovered=true;
    stallStart = stallExcess > 0 ? stallStart ?? t : undefined;
    if (stallStart != null && t - stallStart >= .5) {
      sustainedStall = true;
      if (held >= .45)
        return '機首を上げ続けて失速　↓を早めに離そう';
    }
    if (Math.abs(turn) >= 1.5 && Math.abs(bank) > 5 * rad && turn * bank > 0)
      return (turn > 0 ? '右' : '左') + 'に傾いたよ　' + (turn > 0 ? '→' : '←') + 'を早めに離そう';
  }
  if (sustainedStall) return '失速が続いたよ　機首が上がったら↑で少し下げよう';
  if (recovered) return pulled ? '序盤の降下から姿勢を立て直しました' : '序盤の降下から機体が自然に回復';
  if (steepOpening && pulled) return '引き起こしが間に合わず着水　設計速度と姿勢を確認しよう';
  if (steepOpening) return '序盤に大きく降下　離台後に↓で機首を少し上げよう';
  return '水面が近づいたら　↓を短く入れて機首を少し上げよう';
}

const perSecond = rate => (rate / rad).toFixed(1);
const markText = {
  clean: m => '引き起こしで降下 ' + m.sink.toFixed(1) + ' m/s を立て直した',
  steady: m => '修正後に巡航速度で ' + m.seconds.toFixed(1) + ' 秒安定',
  crosswind: m => '当て舵で横風の流れ ' + perSecond(m.from) + ' → ' + perSecond(m.to) + ' °/秒',
  stretch: m => '着水前の伸ばしで沈下 ' + m.from.toFixed(1) + ' → ' + m.to.toFixed(1) + ' m/s',
};
const NEXT_INPUT = '水面が近づいたら　↓を短く入れて機首を少し上げよう';

// One line for the result: whether the pilot flew hands-off, then either the
// most recent technique that worked or the single change to make next time.
function debrief(manual, marks, advice) {
  const warning = /早めに離そう|失速/.test(advice);
  if (!manual) return '無操作　' + (/[↑↓←→]/.test(advice) ? advice : NEXT_INPUT);
  const latest = marks.at(-1);
  if (!warning && latest) return '操作が効いた　' + markText[latest.id](latest);
  if (!warning && advice.includes('立て直し')) return '操作が効いた　' + advice;
  return advice.includes('機体が自然に回復') ? '次は離台直後に↓で機首を少し上げよう' : advice;
}

// Summarize player input separately from the motion of the airframe.
// Only the summary is used in the debrief. Raw controls stay in this replay.
export function flyingSkills({samples,inputs=[],turnInputs=[]},cruise) {
  const meaningful=i=>Math.abs(i.direction)>.05 && i.end>i.start;
  const pull=inputs.find(i=>meaningful(i) && i.direction>0);
  const manual=inputs.some(meaningful)||turnInputs.some(meaningful);
  const read=pilotMarks(cruise), marks=[];
  let start,longest=0,lastLow,lowRun=0;
  for (const s of samples) {
    const mark=read(s,heldCommand(inputs,s.t)?.direction ?? 0,heldCommand(turnInputs,s.t)?.direction ?? 0);
    if (mark) marks.push(mark);
    const stable=Math.abs(s.verticalSpeed)<.85 && !(s.stallExcess>0) && Math.abs(s.bank??0)<.12;
    if(stableGlide(s.speed,cruise,s.verticalSpeed,s.bank,s.stallExcess) && s.bottomHeight>0) {
      start??=s.t;
      longest=Math.max(longest,s.t-start);
    } else start=undefined;
    if (s.bottomHeight>0 && s.bottomHeight<=1 && stable && Number.isFinite(s.pathLength)) {
      lastLow??=s.pathLength;
      lowRun=Math.max(lowRun,s.pathLength-lastLow);
    } else lastLow=undefined;
  }
  return {manual,pull:pull?.start,cruise:longest,low:lowRun,marks:marks.map(m=>m.id),
    debrief:debrief(manual,marks,glideNote({samples,inputs,turnInputs}))};
}

export function controlSummary(skills) {
  if (!skills) return '';
  const {manual,pull,cruise,low}=skills;
  const action=!manual?'無操舵':pull!=null?'機首上げ '+pull.toFixed(1)+'秒後':'機首上げなし';
  return [action,cruise>=.5?'巡航 '+cruise.toFixed(1)+'秒':'',low>=5?'低空 '+Math.floor(low)+' m':''].filter(Boolean).join('　');
}
