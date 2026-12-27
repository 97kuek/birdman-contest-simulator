import { courseMargin, trialById } from '../domain/time-trial.js';
import { trialGuidance } from './trial-guidance.js';
import { trialPace, sprintSeconds } from '../domain/ren-practice.js';

// Consume solver states, not frame counts. A dropped frame must not repeat
// a crossing or play a stale distance cue over a turn.
export function trialEvents(aircraftId) {
  const pace=trialPace(aircraftId);
  let leg=0, segment=0, rounding=false, half=false, exit=false, prepared=false;
  let steadySince, praised=false, lastHint=-Infinity, entrySide=0;
  let deepenCount=0, lastDeepen=-Infinity;
  let boundary=false, lastBoundary=-Infinity, landed=false, lastSteer=0, lastLevel=-Infinity;
  let lastLanding=-Infinity, lastDistance=-Infinity;
  let attack=false, approach=false, sprint=false, low=false, missed=false;
  return (s,target,delta,effort) => {
    const side=s.turnSide || target?.side;
    const turn=side<0?'右':'左';
    const event=(cue,title,detail='',pan=0)=>({cue,title,detail,pan});
    if(s.courseMiss) {
      if(missed)return;
      missed=true;
      return event('miss',s.courseMiss);
    }
    if(landed)return;
    if (s.courseTime!=null) {
      landed=true;
      return event('finish','');
    }
    if(s.courseLeg>leg) {
      leg=s.courseLeg;
      segment=0;
      prepared=false;
      if(leg===1)return event('start','スタート！');
      if(leg===2) {
        const split=s.splits[1].score;
        const gap=delta(2,split);
        const lead=gap==null?'':(gap<0?'−':'+')+Math.abs(gap).toFixed(1)+' 秒';
        return event('return','折り返し！',lead);
      }
      lastLanding=s.t;
      return event('land',s.bottomHeight<1 && s.verticalSpeed<0?'そのまま着水！':'青旗通過！ 機首を下げて');
    }
    if(leg===3 && s.t-lastLanding>=4 && s.bottomHeight>1 && s.verticalSpeed>-.35) {
      lastLanding=s.t;
      return event('prepare','機首を下げて着水！');
    }
    if(!target)return;
    const bank=(s.bank??0)*180/Math.PI;
    const level=()=>{
      lastLevel=lastHint=s.t;
      return event('level',bank>0?'左に戻して水平に！':'右に戻して水平に！','',-Math.sign(bank)*.55);
    };
    if (Math.abs(bank)>12 && s.bottomHeight<2.5 && s.t-lastLevel>2.5 &&
        Math.sign(bank)*(s.rollRate??0)>=-.01) return level();
    function hint(direction,urgent=false) {
      lastHint=s.t;
      lastSteer=direction;
      const where=direction>0?'右':'左';
      return event('prepare',urgent?where+'へ！ 青旗の内側に':where+'へ少し','',direction*.55);
    }
    // A wide but safe return already heading back in needs no warning.
    const course=trialById(s.courseId);
    const plan=trialGuidance(aircraftId,s,target,course);
    // Prefer the forecast through the rollout. Both times use ground
    // motion along the course, so a headwind cannot buy a longer sprint.
    const closing=leg===2 ? -s.groundSpeed*Math.cos(s.track) : 0;
    const eta=closing>0 ? Math.max(target.metres/closing,plan?.gateSeconds??0) : Infinity;
    const safeExit=exit && plan?.through && target.through;
    const levelThreshold=safeExit ? 3.5 : 2;
    function paceHint() {
      if(s.recovering || !Number.isFinite(s.reserve) || s.t-lastHint<1.8)return;
      const left=sprintSeconds(s.reserve,pace);
      // Don't start the sprint call if a continuing roll would trigger a
      // correction before the player has had time to read it.
      const rate=(s.rollRate??0)*180/Math.PI;
      const settled=Math.abs(bank)<=(safeExit?2.5:2) && Math.abs(bank+rate*1.75)<=levelThreshold &&
        Math.abs(s.rudderDeg??0)<3 && Math.abs(rate)<.86;
      if(left>6)low=false;
      if(s.effort>pace.cruise+30) {
        // Never tell a rider with enough charge to back off at the finish.
        if(!low && left<4 && eta>left+.75) {
          low=true;
          return event('low',s.bottomHeight>1.5 ? 'いったん温存！' : '巡航に戻そう！');
        }
      } else if(!attack && leg===2 && target.through && (!plan || plan.through) &&
          settled && s.t-lastDistance>1.25 && s.bottomHeight>1.3 && eta>2.5 && eta+.65<=left) {
        attack=true;
        return event('attack','ここから加速！');
      }
    }
    const drift=Math.sin(s.track);
    const sideways=Math.abs(s.right)>courseMargin-80 && s.right*drift>=0;
    const deep=s.forward>(course?.buoy??Infinity)+courseMargin-65 && Math.cos(s.track)>0;
    if(!sideways && !deep)boundary=false;
    if((sideways || deep) && (!boundary || s.t-lastBoundary>3.8)) {
      boundary=true;
      // Near perpendicular flight, steering by the sign of cos(track)
      // alone would reverse the instruction at 90 degrees.
      const steer=target.turn || Math.sign(target.correction);
      if(steer && bank*steer<4) {
        lastBoundary=lastHint=s.t;
        return event('prepare',(steer>0?'右':'左')+'へ！ コースの内側に','',steer*.55);
      }
    }
    // Call for the roll a little before the pole, but leave the horn at
    // the actual crossing. An approach too close to the pole takes priority.
    if(plan?.ready && !entrySide && s.t-lastHint>2) {
      entrySide=side;
      lastHint=s.t;
      return event('prepare',turn+'に回ろう！','',-side*.68);
    }
    // In the last few metres don't ask the pilot to move out, then
    // immediately ask for the opposite input to round the buoy.
    if(leg===1 && !target.rounding && (entrySide || plan?.finalApproach))return paceHint();
    if(leg===1 && !target.rounding && target.turn && s.t-lastHint>3.8 &&
       bank*target.turn<3 && (Math.abs(target.correction)>.48 ||
       (Math.abs(s.right)>100 && s.right*drift>0))) {
      return hint(target.turn);
    }
    if(leg!==1) {
      // When still turning, the current tangent can miss a flag although
      // the rollout will clear it. Do not undo a correction already in hand.
      const steer=plan?.gate==null ? target.turn : plan.through ? 0 : Math.sign(plan.gate);
      const unwinding=bank*(s.rudderDeg??0)<0 || bank*(s.rollRate??0)<-.05;
      const fallingOut=target.gateX*bank*(leg===2?-1:1)>0;
      const aligned=plan ? plan.level || (plan.through && (exit || side*bank>=0))
        : target.through && (fallingOut || leg===2 && !exit) && s.t>2;
      // Don't repeat the rollout cue for a small residual bank on a safe line.
      if(Math.abs(bank)>levelThreshold && !unwinding && s.t-lastLevel>3 &&
        (aligned || steer*bank<0)) {
        if(leg===2)exit=true;
        return level();
      }
      if(steer && !unwinding && bank*steer<3 && (s.rudderDeg??0)*steer<4 &&
         (s.t-lastHint>3.5 || (steer!==lastSteer && s.t-lastHint>1.8))) {
        return hint(steer,Math.abs(target.correction)>.22 || target.metres<65);
      }
    }
    if(effort==='empty') { low=false; return event('empty',''); }
    if(effort==='recharged') return event('recharged','また漕げるよ！');
    if(target.rounding) {
      if(!rounding) {
        rounding=true;
        lastHint=s.t;
        return event('turn',entrySide===side?'':turn+'に回ろう！','',-side*.68);
      }
      if(!exit && (plan ? plan.level : target.exit)) {
        exit=true;
        if(Math.abs(bank)>1.7) {
          if(!plan?.easing) return level();
        } else if(!plan || plan.through) return event('level','そのまま青旗へ！');
      }
      const angle=-side*bank;
      if(!exit && s.t-lastHint>2.5 && !plan?.easing && (target.widen || plan?.tight || angle>12)) {
        return hint(side);
      }
      if(plan?.stable) steadySince??=s.t;
      else steadySince=undefined;
      if(!exit && !praised && s.t-steadySince>=1.35 && target.degrees>=120 && target.degrees<165) {
        praised=true;
        return event('steady','いい傾き！');
      }
      if(!half && !exit && Math.sin(s.track)*side<0 && target.degrees>=90) {
        half=true;
        return event('half','','',-side*.6);
      }
      if(!exit && s.t-lastHint>3.5 && deepenCount<2 && s.t-lastDeepen>9 &&
         (angle<4.5 || plan?.wide && angle<11) &&
         !plan?.rolling && !plan?.easing && target.degrees<150 && !target.widen && !target.recover) {
        deepenCount++;
        lastDeepen=lastHint=s.t;
        return event('prepare',angle<4.5 ? turn+'に傾けて！' : 'もう少し'+turn+'へ','',-side*.55);
      }
      return paceHint();
    }
    if(s.t-lastHint<2)return;
    if(leg===0 && !approach && target.metres<=30) {
      approach=true;
      return event('ready','スタートまで '+Math.ceil(target.metres)+' m');
    }
    if(leg===1 && !prepared && target.metres<=58) {
      prepared=true;
      lastHint=s.t;
      const projected=s.right+Math.tan(s.track)*target.metres;
      if(side*projected<8) return hint(side);
      return event('prepare','ポールを'+turn+'に見て！','',-side*.55);
    }
    const advice=paceHint();
    if(leg===2 && !sprint && target.metres<=50) {
      sprint=true;
      lastDistance=s.t;
      return advice ?? event('last','残り '+Math.ceil(target.metres)+' m');
    }
    const mark=Math.floor(target.progress*target.legLength/100+1e-6);
    if(leg && !prepared && !sprint && mark>segment && target.metres>58) {
      segment=mark;
      lastDistance=s.t;
      return advice ?? event('split',leg===1?mark*100+' m 通過':'残り '+(target.legLength-mark*100)+' m');
    }
    if(leg===1 && !prepared && target.metres<125 && Math.abs(s.right)<20 && target.turn && s.t-lastHint>5)
      return hint(target.turn);
    return advice;
  };
}
