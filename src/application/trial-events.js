import { courseMargin, trialById } from '../domain/time-trial.js';
import { trialGuidance } from './trial-guidance.js';
import { turnSweep } from '../domain/trial-turn.js';
import { trialPace, sprintSeconds } from '../domain/ren-practice.js';

// Consume solver states, not frame counts. A dropped frame must not repeat
// a crossing or play a stale distance cue over a turn.
export function trialEvents(aircraftId) {
  const pace=trialPace(aircraftId);
  let leg=0, segment=0, rounding=false, half=false, exit=false, prepared=false;
  let steadySince, praised=false, lastHint=-Infinity, entrySide=0;
  let deepenCount=0, lastDeepen=-Infinity;
  let lastBoundary=-Infinity, landed=false, lastSteer=0, lastLevel=-Infinity, steeredAt=-Infinity;
  let lastLanding=-Infinity, lastDistance=-Infinity;
  let attack=false, approach=false, sprint=false, low=false, missed=false;
  let sinking=false, resting=false;
  return (s,target,delta,effort) => {
    const side=s.turnSide || target?.side;
    const turn=side<0?'右':'左';
    const event=(cue,title,detail='',pan=0)=>({cue,title,detail,pan});
    const pedalCall=(cue,title,pedal)=>({...event(cue,title),pedal});
    const steerCall=(cue,title,direction,aim,volume=.55)=>({
      ...event(cue,title,'',direction*volume),aim,direction,
    });
    const turnBank=(aircraftId==='nagoya'?8:6)*-side;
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
    const unwinding=bank*(s.rudderDeg??0)<0 || bank*(s.rollRate??0)<-.05;
    const counter=bank>0?'左':'右';
    const level=(title=counter+'に戻して水平に！')=>{
      lastLevel=lastHint=s.t;
      return steerCall('level',title,-Math.sign(bank),0);
    };
    // Don't tell a pilot to save energy or increase bank when a wing is
    // nearing the surface. Wait for a real climb before rearming the call.
    const sink=Math.max(0,-(s.verticalSpeed??0));
    const lowFlight=s.bottomHeight-sink*1.5<1.2;
    if(!lowFlight && (s.bottomHeight>2 || s.verticalSpeed>.25))sinking=false;
    const danger=Math.abs(bank)>12 && s.bottomHeight<2.5 || Math.abs(bank)>4 && lowFlight;
    // The crossing horn must survive a simultaneous steering or stamina cue.
    if(target.rounding && !rounding) {
      rounding=true;
      lastHint=s.t;
      const angle=-side*bank;
      let title=entrySide===side || lowFlight || angle>=4?'':turn+'に回ろう！';
      if(!entrySide && angle>=4 && angle<=11 && Math.abs(s.right)>32 && Math.abs(s.right)<110 && s.bottomHeight>2)
        title='いい進入！';
      if(danger)title='翼が低い！ 水平に！';
      if(danger)lastLevel=s.t;
      if(danger)return steerCall('turn',title,-Math.sign(bank),0);
      if(!title || angle>=4)return event('turn',title,'',-side*.68);
      return steerCall('turn',title,-side,turnBank,.68);
    }
    if(danger && !unwinding && s.t-lastLevel>2.5)return level('翼が低い！ 水平に！');
    function hint(direction,urgent=false) {
      lastHint=steeredAt=s.t;
      lastSteer=direction;
      const where=direction>0?'右':'左';
      const laneChange=leg===1 && direction===side && target.metres<150;
      const title=urgent ? where+'へ！ 青旗の内側に' : laneChange ? where+'に寄せて！' : where+'へ少し';
      return steerCall('prepare',title,direction,direction*(urgent?5:3));
    }
    // A wide but safe return already heading back in needs no warning.
    const course=trialById(s.courseId);
    const plan=trialGuidance(aircraftId,s,target,course);
    // Prefer the forecast through the rollout. Both times use ground
    // motion along the course, so a headwind cannot buy a longer sprint.
    const closing=leg===2 ? -s.groundSpeed*Math.cos(s.track) : 0;
    const eta=closing>0 ? Math.max(target.metres/closing,plan?.gateSeconds??0) : Infinity;
    // A pilot already setting up to splash just past the flags should not
    // be asked to pull up and push down within the same second. Still warn
    // if the current descent would hit the lake before reaching the line.
    const onFinal=eta<1.6 && target.through && (!plan || plan.through) && s.bottomHeight-sink*eta>.35;
    if (onFinal && Math.abs(bank)<4) return;
    if (lowFlight && sink>.12 && Math.abs(bank)<4 && !sinking) {
      sinking=true;
      lastHint=s.t;
      return {...event('prepare','低い！ 機首を上げて'),voice:'raise'};
    }
    const safeExit=exit && plan?.through && target.through;
    // Small gusts need no opposite command. After a correction, explicitly
    // release it before the pilot's residual bank starts the next turn.
    const releasing=s.t-steeredAt<5 && bank*lastSteer>0;
    // An early nudge is enough on the long course. Wait for a persistent
    // drift so the boatman won't chase every gust.
    const strongDrift=course?.id==='tt' && Math.abs(bank)>2.5 &&
      bank*(s.rollRate??0)>=0 && Math.abs(Math.sin(s.track))>.12;
    const levelThreshold=releasing ? 2 : strongDrift ? 2.5 : 3.5;
    function paceHint() {
      if(s.recovering || !Number.isFinite(s.reserve) || s.t-lastHint<1.8)return;
      const left=sprintSeconds(s.reserve,pace);
      // Don't start the sprint call if a continuing roll would trigger a
      // correction before the player has had time to read it.
      const rate=(s.rollRate??0)*180/Math.PI;
      const settled=Math.abs(bank)<=(safeExit?2.5:2) && Math.abs(bank+rate*1.75)<=(safeExit?3.5:2) &&
        Math.abs(s.rudderDeg??0)<3 && Math.abs(rate)<.86;
      if(left>6)low=false;
      if(s.effort>=pace.cruise-30)resting=false;
      if(!resting && s.effort>0 && s.effort<pace.cruise-30 &&
         (lowFlight || s.bottomHeight<2 && s.verticalSpeed<-.1)) {
        resting=true;
        lastHint=s.t;
        return pedalCall('prepare','巡航に戻そう！','cruise');
      }
      if(s.effort>pace.cruise+30) {
        // Never tell a rider with enough charge to back off at the finish.
        if(!low && left<4 && eta>left+.75) {
          low=true;
          lastHint=s.t;
          return s.bottomHeight>1.5 && !lowFlight ? pedalCall('low','いったん温存！','rest')
            : pedalCall('low','巡航に戻そう！','cruise');
        }
      } else if(!attack && leg===2 && target.through && (!plan || plan.through) &&
          settled && !lowFlight && s.t-lastDistance>1.25 && s.bottomHeight>1.3 && eta>2.5 && eta+.65<=left) {
        attack=true;
        lastHint=s.t;
        return pedalCall('attack','ここから加速！','sprint');
      }
    }
    const drift=Math.sin(s.track);
    const sideways=Math.abs(s.right+drift*(s.groundSpeed??0)*4)>courseMargin-80 && s.right*drift>=0;
    const deep=s.forward>(course?.buoy??Infinity)+courseMargin-65 && Math.cos(s.track)>0;
    if((sideways || deep) && s.t-lastBoundary>3.8 && s.t-lastHint>1.75) {
      // Near perpendicular flight, steering by the sign of cos(track)
      // alone would reverse the instruction at 90 degrees.
      const steer=plan?.steer ?? target.turn;
      // A straight-line nudge is too shallow to finish a wide arc. Keep
      // rolling until the bank can actually bring us back inside the course.
      const wideTurn=target.rounding && steer===-side && plan?.wide && !plan.level && !lowFlight;
      const aim=wideTurn ? Math.min(11,Math.max(Math.abs(turnBank),bank*steer+2)) : 5;
      if(steer && bank*steer<4 && !unwinding && (s.rudderDeg??0)*steer<4) {
        lastBoundary=lastHint=steeredAt=s.t;
        lastSteer=steer;
        return steerCall('prepare',(steer>0?'右':'左')+'へ！ コースの内側に',steer,steer*aim);
      }
    }
    // Call for the roll a little before the pole, but leave the horn at
    // the actual crossing. An approach too close to the pole takes priority.
    if(entrySide!==side)entrySide=0;
    if(plan?.ready && !entrySide && s.t-lastHint>2 && !lowFlight) {
      entrySide=side;
      lastHint=s.t;
      return steerCall('prepare',turn+'に回ろう！',-side,turnBank,.68);
    }
    // In the last few metres don't ask the pilot to move out, then
    // immediately ask for the opposite input to round the buoy.
    if(leg===1 && !target.rounding && (entrySide || plan?.finalApproach))return paceHint();
    if(leg===1 && !target.rounding && !unwinding) {
      if(plan?.level && Math.abs(bank)>levelThreshold && s.t-lastLevel>3 && s.t-lastHint>1.8)return level();
      const steer=plan?.steer ?? (Math.abs(target.correction)>.48 ? target.turn : 0);
      // A legal approach needn't follow the exact radius drawn on the GPS.
      // Leave the pilot alone when they're already passing clear of the pole;
      // a nudge outwards here sounds like the start of a turn the wrong way.
      const clear=steer===side && target.metres<=110 && side*target.projected>=18;
      if(steer && !clear && s.t-lastHint>3.8 && bank*steer<2 && (s.rudderDeg??0)*steer<4)
        return hint(steer);
    }
    if(leg!==1) {
      // When still turning, the current tangent can miss a flag although
      // the rollout will clear it. Do not undo a correction already in hand.
      const steer=plan?.steer ?? target.turn;
      const fallingOut=target.gateX*bank*(leg===2?-1:1)>0;
      const aligned=plan ? plan.level
        : target.through && (fallingOut || leg===2 && !exit) && s.t>2;
      // Don't repeat the rollout cue for a small residual bank on a safe line.
      if(Math.abs(bank)>levelThreshold && !unwinding && s.t-lastLevel>3 && s.t-lastHint>1.8 &&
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
    if(lowFlight && sink>.12) return paceHint();
    if(target.rounding) {
      if(!exit && (plan ? plan.level : target.exit)) {
        exit=true;
        if(Math.abs(bank)>1.7) {
          if(!plan?.easing) return level(counter+'に戻して青旗へ！');
        } else if(!plan || plan.through) return event('level','そのまま青旗へ！');
      }
      const angle=-side*bank;
      if(!exit && s.t-lastHint>2.5 && !plan?.easing && angle>=0 && plan?.wrongSide) {
        lastHint=s.t;
        return event('prepare','ポールの反対側へ！','',side*.55);
      }
      if(!exit && s.t-lastHint>2.5 && !plan?.easing && angle>2 && ((plan?.tight ?? target.widen) || angle>12)) {
        lastHint=s.t;
        return event('prepare',angle>12?'傾きをゆるめて！':'大きく回ろう！','',side*.55);
      }
      if(plan?.stable) steadySince??=s.t;
      else steadySince=undefined;
      if(!exit && !praised && s.t-steadySince>=1.35 && target.degrees>=120 && target.degrees<165) {
        praised=true;
        return event('steady','いい傾き！');
      }
      if(!half && !exit && course && turnSweep(s,course,side)>=Math.PI/2) {
        half=true;
        return event('half','','',-side*.6);
      }
      // A player who released the controls early can end up travelling
      // straight for tens of seconds. Only repeat if the bank has died away.
      if(!exit && s.t-lastHint>3.5 && (deepenCount<2 || angle<3) && s.t-lastDeepen>9 &&
         !lowFlight && (angle<4.5 || plan?.wide && angle<11) &&
         !plan?.rolling && !plan?.easing && target.degrees<150 && !target.widen && !target.recover) {
        deepenCount++;
        lastDeepen=lastHint=s.t;
        return steerCall('prepare',angle<4.5 ? turn+'に傾けて！' : 'もう少し'+turn+'へ',-side,
          angle<4.5 ? turnBank : -side*Math.min(11,angle+2));
      }
      return paceHint();
    }
    // Never replace a live correction with a distance marker while the
    // pilot is waiting for the release cue, especially at the last flag.
    if(s.t-lastHint<2 || s.t-lastHint<5 && Math.abs(s.rudderDeg??0)>3)return;
    if(leg===0 && !approach && target.metres<=30 && target.through) {
      approach=true;
      lastHint=s.t;
      return event('ready','スタートまで '+Math.ceil(target.metres)+' m');
    }
    if(leg===1 && !prepared && target.metres<=58) {
      prepared=true;
      lastHint=s.t;
      if(side*target.projected<8) return hint(side);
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
      return advice ?? {...event('split',leg===1?mark*100+' m 通過':'残り '+(target.legLength-mark*100)+' m'), segment:mark};
    }
    return advice;
  };
}
