import { landingSeconds, trialClock, trialNavigation } from '../domain/time-trial.js';
import { turnSweep } from '../domain/trial-turn.js';
import { trialEvents } from '../application/trial-events.js';
import { RADIANS_PER_DEGREE } from '../domain/units.js';
import { coursePulse } from './course-pulse.js';
import { byId as $ } from './dom.js';

function write(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

const lines=['start','return','finish'];
function sound(event, sample) {
  document.dispatchEvent(new CustomEvent('trial-cue',{detail:{...event,leg:sample.courseLeg}}));
}

export function raceHud(reference,captions) {
  const clock = $('race-hud'), brief = $('course-brief'), gap=$('race-gap');
  let nextEvent, pulse, pace, chasing, lastPass, opponent, returnUntil, returnGap;
  let steering, course, sweep, rollingOut, pedalHint;
  const pedals = $('pedal-controls');

  function clearPedalHint() {
    pedalHint?.button.toggleAttribute('data-invite',false);
    pedalHint=null;
  }

  // End the prompt as the aircraft reaches the requested bank. Only cue
  // release if the player is still pushing, never from a delayed servo.
  function steerFeedback(sample,input) {
    if(!steering)return;
    const {aim,direction,until}=steering;
    const predicted=(sample.bank+.3*(sample.rollRate??0))/RADIANS_PER_DEGREE;
    if(sample.t>until || input*direction<0) { steering=null; captions.clearPraise(); return; }
    if((predicted-aim)*direction<0)return;
    steering=null;
    if(input*direction>.1) {
      const title='離して！';
      if(captions.show(title,950,'','guide')) sound({cue:'release',title},sample);
    } else captions.clearPraise();
  }

  function compare(s,elapsed) {
    const lead=pace?.(s,elapsed);
    if(lead==null || elapsed<2) {
      const split=!opponent && s.courseLeg===2 && s.t<returnUntil && returnGap;
      write('race-gap',split?'ベスト比　'+split:'');
      gap.toggleAttribute('data-ahead',!!split && split.startsWith('−'));
      return;
    }
    const diff=Math.abs(lead);
    const text=diff<.1?'並走':diff.toFixed(1)+' 秒'+(lead<0?'先行':'遅れ');
    const label=opponent?'':'ベスト比　';
    if(gap.textContent!==label+text) {
      gap.textContent=label+text;
      gap.toggleAttribute('data-ahead',lead<-.1);
    }
    if(lead>.35)chasing=true;
    if(lead<-.35 && chasing) {
      chasing=false;
      if(elapsed-lastPass>6) {
        lastPass=elapsed;
        sound({cue:'overtake'},s);
        pulse.play(gap,false);
      }
    }
  }
  return {
    begin(route, category, rival) {
      const best = reference.load(category);
      course=route;
      sweep=null;
      rollingOut=false;
      clearPedalHint();
      clock.toggleAttribute('data-rounding',false);
      nextEvent=trialEvents(category.aircraftId);
      steering=null;
      opponent=!!rival;
      pace=rival?rival.pace:reference.pace;
      chasing=false;
      lastPass=-Infinity;
      returnUntil=-Infinity;
      returnGap='';
      gap.textContent='';
      pulse??=coursePulse();
      write('course-name',route.name);
      clock.title=best==null?'':'自己ベスト '+best.toFixed(2)+' 秒';
    },
    stage(stage, powered) {
      if(stage!=='flight') {
        steering=null;
        clearPedalHint();
      }
      $('course-pins').hidden=!powered || !['align','flight','replay'].includes(stage);
      if(stage!=='finish') clock.hidden=true;
      pulse?.stage(stage);
      brief.hidden = !powered || stage !== 'align';
    },
    update(sample,effort,input=0) {
      const {courseLeg:leg,courseMiss}=sample;
      const target=trialNavigation(sample);
      const event=nextEvent(sample,target,reference.delta,effort);
      // Discard the previous leg's steering call and stale pacing advice.
      // Keep an active shore warning above the new clock announcement.
      const crossed=event?.cue==='turn' && steering && steering.direction===target.side;
      if(effort==='empty' || crossed || lines.includes(event?.cue) || event?.cue==='land') {
        steering=null;
        captions.clearPraise();
      }
      if(!event?.title)steerFeedback(sample,input);
      if(pedalHint && (event || sample.t>pedalHint.until || sample.recovering || pedals.dataset.pace===pedalHint.mode))
        clearPedalHint();
      if(event) {
        let audibleCall = true;
        const skill=['split','last'].includes(event.cue) ? '' : event.cue==='steady' ? 'steady' :
          lines.includes(event.cue) ? 'best' : 'guide';
        // At the exit, keep steering instructions in the centre. The
        // split belongs next to the clock, including when racing a rival.
        if(event.cue==='return') {
          returnUntil=sample.t+2;
          returnGap=event.detail;
        }
        else if(event.title) {
          const guiding=event.aim!=null;
          const shown=captions.show(event.title,guiding?2600:event.detail?1900:1750,'',skill,event.detail);
          audibleCall=shown;
          steering=shown && guiding ? {aim:event.aim,direction:event.direction,until:sample.t+5} : null;
          if(shown && event.pedal && event.pedal!==pedals.dataset.pace) {
            const button=pedals.querySelector('[data-pedal='+event.pedal+']');
            pedalHint={button,mode:event.pedal,until:sample.t+1.75};
            button.toggleAttribute('data-invite',true);
          }
        }
        if(event.cue==='split' || event.cue==='steady') {
          const detail=event.cue==='steady'?'clean':String(event.segment*100);
          document.dispatchEvent(new CustomEvent('flight-milestone',{detail}));
        }
        if(lines.includes(event.cue) || event.cue==='land')
          pulse.play($('race-time'),event.cue==='finish');
        // A shoreline warning can suppress the text. Keep the crossing
        // sound, but never speak the conflicting steering instruction.
        sound(audibleCall ? event : {...event,title:''},sample);
      }
      const elapsed=trialClock(sample);
      clock.hidden=!!courseMiss || !leg;
      if(clock.hidden)return;
      write('race-time',elapsed.toFixed(2));
      compare(sample,elapsed);
      const straight=target && !target.rounding;
      const metres=straight ? Math.ceil(target.metres) : 0;
      const landing=leg===3 && !courseMiss && sample.courseTime==null;
      // The same arc as the GPS. On final rollout the player's next input
      // can be opposite the turn direction, so stop calling it a left/right turn.
      if(target?.rounding) {
        const angle=Math.round(turnSweep(sample,course,target.side)/RADIANS_PER_DEGREE);
        if(sweep===null) {
          clock.toggleAttribute('data-rounding',true);
          clock.toggleAttribute('data-counterclockwise',target.side>0);
        }
        if(angle!==sweep) {
          sweep=angle;
          clock.style.setProperty('--turn-sweep',angle+'deg');
        }
        if(angle>=90 && (event?.cue==='level' || target.exit)) rollingOut=true;
      } else if(sweep!==null) {
        sweep=null;
        clock.toggleAttribute('data-rounding',false);
      }
      write('race-metres',landing ? '着水まで '+Math.max(0,Math.ceil(landingSeconds-(sample.t-sample.splits[2].elapsed)))+' 秒'
        : target?.rounding ? rollingOut ? '旋回出口' : (target.side<0?'右旋回':'左旋回')
        : sample.t<returnUntil ? '折り返し！' : metres ? (leg===1?'往路 ':'残り ')+metres+' m' : '');
      clock.toggleAttribute('data-return',leg===2 && sample.t<returnUntil);
      clock.toggleAttribute('data-stopped',landing);
    },
  };
}
