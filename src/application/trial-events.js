import { courseMargin, trialById } from '../domain/time-trial.js';
import { stamina, recoveryFraction } from '../domain/ren-practice.js';

// Consume solver states, not frame counts. A dropped frame must not repeat
// a crossing or play a stale distance cue over a turn.
export function trialEvents() {
  let leg=0, segment=0, rounding=false, half=false, exit=false, prepared=false;
  let steadySince, praised=false, lastHint=-Infinity;
  let boundary=false, lastBoundary=-Infinity, landed=false, lastSteer=0, lastLevel=-Infinity;
  let lastLanding=-Infinity;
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
    if(leg===1 && !target.rounding && target.turn && s.t-lastHint>3.8 &&
       bank*target.turn<3 && (Math.abs(target.correction)>.48 ||
       (Math.abs(s.right)>100 && s.right*drift>0))) {
      return hint(target.turn);
    }
    if(leg!==1) {
      const error=target.correction;
      const correcting=bank*target.turn>3;
      if(target.through && Math.abs(bank)>3 && s.t-lastLevel>4 && (leg===2 || s.t>2)) {
        const fallingOut=target.gateX*bank*(leg===2?-1:1)>0;
        if(fallingOut || (leg===2 && !exit)) {
          if(leg===2)exit=true;
          return level();
        }
      }
      if(target.turn && !correcting && (s.t-lastHint>3.5 || (target.turn!==lastSteer && s.t-lastHint>1.8))) {
        return hint(target.turn,Math.abs(error)>.22 || target.metres<65);
      }
    }
    if(effort==='empty') { low=false; return event('empty',''); }
    if(effort==='recharged') return event('recharged','また漕げるよ！');
    if(target.rounding) {
      if(!rounding) {
        rounding=true;
        lastHint=s.t;
        return event('turn',turn+'に回ろう！','',-side*.68);
      }
      if(!exit && target.exit) {
        exit=true;
        return Math.abs(bank)>1.7 ? level() : event('level','そのまま青旗へ！');
      }
      const angle=-side*bank;
      if(!exit && s.t-lastHint>2.5 && (target.widen || target.recover || angle>11)) {
        return hint(side);
      }
      if(angle>=5 && angle<=8 && !target.widen && !target.recover) steadySince??=s.t;
      else steadySince=undefined;
      if(!exit && !praised && s.t-steadySince>=1.35 && target.degrees>=120 && target.degrees<165) {
        praised=true;
        return event('steady','いい傾き！');
      }
      if(!half && !exit && Math.sin(s.track)*side<0 && target.degrees>=90) {
        half=true;
        return event('half','','',-side*.6);
      }
      if(!exit && s.t-lastHint>3.5 && angle<4.5 && target.degrees<150 && !target.widen && !target.recover) {
        lastHint=s.t;
        return event('prepare',turn+'に傾けて！','',-side*.55);
      }
      return;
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
    if(leg===2 && !sprint && target.metres<=50) {
      sprint=true;
      return event('last','残り '+Math.ceil(target.metres)+' m');
    }
    const mark=Math.floor(target.progress*target.legLength/100+1e-6);
    if(leg && !prepared && !sprint && mark>segment && target.metres>58) {
      segment=mark;
      return event('split',leg===1?mark*100+' m 通過':'残り '+(target.legLength-mark*100)+' m');
    }
    if(leg===1 && !prepared && target.metres<125 && Math.abs(s.right)<20 && target.turn && s.t-lastHint>5)
      return hint(target.turn);
    // Offer a sprint window when the stored effort covers the last leg.
    // Defer to corrections and don't ask for an acceleration in a low bank.
    if(leg===2 && !sprint && target.through && Math.abs(bank)<4 && s.bottomHeight>1.3 &&
        s.effort<300 && !s.recovering && target.metres<145 && target.metres>55 &&
        stamina(s.reserve)>.82 && !attack) {
      attack=true;
      return event('attack','ゴールまで加速できるよ！');
    }
    if(!prepared && !sprint && !low && stamina(s.reserve)<recoveryFraction && s.effort>s.criticalPower+30) {
      low=true;
      return event('low','温存に切り替えよう！');
    }
  };
}
