import { landingSeconds, trialClock, trialNavigation } from '../domain/time-trial.js';
import { trialEvents } from '../application/trial-events.js';
import { RADIANS_PER_DEGREE } from '../domain/units.js';
import { coursePulse } from './course-pulse.js';
import { byId as $ } from './dom.js';

function write(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

const lines=['start','return','finish'];
const sound=(cue,pan)=>document.dispatchEvent(new CustomEvent('trial-cue',{detail:{cue,pan}}));

export function raceHud(reference,captions) {
  const clock = $('race-hud'), brief = $('course-brief'), gap=$('race-gap');
  let nextEvent, pulse, pace, chasing, lastPass, opponent, returnUntil, returnGap;
  let steering;

  // End the prompt as the aircraft reaches the requested bank. Only cue
  // release if the player is still pushing, never from a delayed servo.
  function steerFeedback(sample,input) {
    if(!steering)return;
    const {aim,direction,until}=steering;
    const predicted=(sample.bank+.3*(sample.rollRate??0))/RADIANS_PER_DEGREE;
    if(sample.t>until || input*direction<0) { steering=null; captions.clearPraise(); return; }
    if((predicted-aim)*direction<0)return;
    steering=null;
    if(input*direction>.1) captions.show('離して！',800,'','guide');
    else captions.clearPraise();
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
        sound('overtake');
        pulse.play(gap,false);
      }
    }
  }
  return {
    begin(route, category, rival) {
      const best = reference.load(category);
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
      if(stage!=='flight')steering=null;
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
      if(effort==='empty' || lines.includes(event?.cue) || event?.cue==='land') {
        steering=null;
        captions.clearPraise();
      }
      if(!event?.title)steerFeedback(sample,input);
      if(event) {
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
          steering=shown && guiding ? {aim:event.aim,direction:event.direction,until:sample.t+5} : null;
        }
        if(event.cue==='split' || event.cue==='steady') {
          const detail=event.cue==='steady'?'clean':event.title.match(/\d+/)[0];
          document.dispatchEvent(new CustomEvent('flight-milestone',{detail}));
        }
        if(lines.includes(event.cue) || event.cue==='land')
          pulse.play($('race-time'),event.cue==='finish');
        sound(event.cue,event.pan);
      }
      const elapsed=trialClock(sample);
      clock.hidden=!!courseMiss || !leg;
      if(clock.hidden)return;
      write('race-time',elapsed.toFixed(2));
      compare(sample,elapsed);
      const straight=target && !target.rounding;
      const metres=straight ? Math.ceil(target.metres) : 0;
      const landing=leg===3 && !courseMiss && sample.courseTime==null;
      write('race-metres',landing ? '着水まで '+Math.max(0,Math.ceil(landingSeconds-(sample.t-sample.splits[2].elapsed)))+' 秒'
        : target?.rounding ? (target.side<0?'右旋回':'左旋回')
        : sample.t<returnUntil ? '折り返し！' : metres ? (leg===1?'往路 ':'残り ')+metres+' m' : '');
      clock.toggleAttribute('data-return',leg===2 && sample.t<returnUntil);
      clock.toggleAttribute('data-stopped',landing);
    },
  };
}
