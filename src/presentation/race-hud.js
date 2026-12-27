import { landingSeconds, trialClock, trialNavigation } from '../domain/time-trial.js';
import { trialEvents } from '../application/trial-events.js';
import { coursePulse } from './course-pulse.js';
import { byId as $ } from './dom.js';

function write(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

const lines=['start','return','finish'];
export function raceHud(reference,captions) {
  const clock = $('race-hud'), brief = $('course-brief');
  let nextEvent, pulse;
  return {
    begin(route, category) {
      const best = reference.load(category);
      nextEvent=trialEvents();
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
        if (event.cue==='land') captions.clear();
        if(event.title)captions.show(event.title,event.detail?1900:1750,'',skill,event.detail);
        if(event.cue==='split' || event.cue==='steady') {
          const detail=event.cue==='steady'?'clean':event.title.match(/\d+/)[0];
          document.dispatchEvent(new CustomEvent('flight-milestone',{detail}));
        }
        if(lines.includes(event.cue) || event.cue==='land')
          pulse.play($('race-time'),event.cue==='finish');
        document.dispatchEvent(new CustomEvent('trial-cue',{detail:event}));
      }
      clock.hidden=!!courseMiss || !leg;
      write('race-time',trialClock(sample).toFixed(2));
      const straight=target && !target.rounding;
      const metres=straight ? Math.ceil(target.metres) : 0;
      const landing=leg===3 && !courseMiss && sample.courseTime==null;
      write('race-metres',landing ? '着水まで '+Math.ceil(landingSeconds-(sample.t-sample.splits[2].elapsed))+' 秒' : metres ? (leg===1?'往路 ':'残り ')+metres+' m' : '');
      clock.toggleAttribute('data-stopped',landing);
    },
  };
}
