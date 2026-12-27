import { landingSeconds, trialClock, trialNavigation } from '../domain/time-trial.js';
import { trialEvents } from '../application/trial-events.js';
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
      $('course-pins').hidden=!powered || !['align','flight'].includes(stage);
      if(stage!=='finish') clock.hidden=true;
      pulse?.stage(stage);
      brief.hidden = !powered || stage !== 'align';
    },
    update(sample,effort) {
      const {courseLeg:leg,courseMiss}=sample;
      const target=trialNavigation(sample);
      const event=nextEvent(sample,target,reference.delta,effort);
      if(event) {
        const skill=['split','last'].includes(event.cue) ? '' : event.cue==='steady' ? 'steady' :
          lines.includes(event.cue) ? 'best' : 'guide';
        if(event.cue==='land') captions.clear();
        // At the exit, keep steering instructions in the centre. The
        // split belongs next to the clock, including when racing a rival.
        if(event.cue==='return') {
          returnUntil=sample.t+2;
          returnGap=event.detail;
        }
        else if(event.title)captions.show(event.title,event.detail?1900:1750,'',skill,event.detail);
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
      const offTrack=straight && Math.cos(sample.track)*(leg===1?1:-1)<.45;
      write('race-metres',landing ? '着水まで '+Math.max(0,Math.ceil(landingSeconds-(sample.t-sample.splits[2].elapsed)))+' 秒'
        : target?.rounding ? '旋回' : offTrack && target.turn ? (target.turn<0?'← 左へ':'右へ →')
        : sample.t<returnUntil ? '折り返し！' : metres ? (leg===1?'往路 ':'残り ')+metres+' m' : '');
      clock.toggleAttribute('data-return',leg===2 && sample.t<returnUntil);
      clock.toggleAttribute('data-stopped',landing);
    },
  };
}
