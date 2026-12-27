import { poseAt, WATER_RUNOUT_SECONDS } from '../domain/flight.js';

import { glideChart } from './glide-chart.js';
import { aircraftCards } from './aircraft-picker.js';
import { byId } from './dom.js';
import { momentLines, replayFeedback } from './replay-note.js';

// Race time starts at the blue flags. The scrubber still covers the
// approach and the landing so the pilot can inspect either one.
export function replayClock(splits,time) {
  const start=splits[0]?.elapsed, end=splits[2];
  if(start==null || time<start)return '離台後 '+time.toFixed(1)+' 秒';
  if(end && time>=end.elapsed)return '青旗 '+end.score.toFixed(2)+' 秒';
  return '計時 '+(time-start).toFixed(1)+' 秒';
}

export function setupReplay({ showPose, onClose, playSplash, readTime, canControl }) {
  const panel = byId('replay-panel'),
    play = byId('replay-play'),
    seek = byId('replay-seek'),
    speed = byId('replay-speed');
  const chart = glideChart();
  const analysis = byId('replay-analysis'), graph = byId('glide-chart');
  const chip = byId('replay-moment'), mark = byId('chart-moment');
  const gates=byId('replay-gates');
  let moment = null, lines;
  function inspect(splits) {
    if (!gates) return;
    gates.hidden=!splits;
    gates.setAttribute('aria-label',splits?.[0]?.kind==='trial' ? '区間別タイム' : '輪ごとの精度');
    gates.replaceChildren(...(splits??[]).map((split,i)=>{
      const button=document.createElement('button');
      button.type='button';
      button.textContent=split.title ?? (i+1)+'輪目';
      const value=document.createElement('b');
      value.textContent=split.label;
      button.append(value);
      button.disabled=split.t==null;
      button.onclick=()=>{
        moment={...split,label:split.description};
        lines=momentLines(moment);
        const note=byId('chart-note');
        const feedback=replayFeedback(lines);
        note.textContent=feedback.text;
        note.hidden=!feedback.text;
        note.setAttribute('aria-label',feedback.aria);
        placeMoment();
        jumpToMoment();
      };
      return button;
    }));
  }
  function placeMoment() {
    if (gates && !gates.hidden) Array.from(gates.children).forEach((button,i)=>
      button.setAttribute('aria-pressed',String(i===moment?.index)));
    const at = run && moment ? Math.min(1, moment.t / endTime) : null;
    if (at == null) {
      delete seek.dataset.moment;
      seek.style?.removeProperty('--moment');
    } else {
      seek.dataset.moment = '';
      seek.style?.setProperty('--moment', String(at));
    }
    if (mark) {
      mark.hidden = at == null || !(run.duration > 0);
      if (!mark.hidden) mark.style.left = 100 * Math.min(1, moment.t / run.duration) + '%';
    }
    if (!chip) return;
    chip.hidden = at == null || (!graph.hidden && gates && !gates.hidden);
    if (chip.hidden) {
      chip.textContent = '';
      delete chip.dataset.active;
      chip.removeAttribute('aria-label');
      chip.removeAttribute('title');
      return;
    }
    chip.textContent = lines.chip;
    chip.title = lines.chip + 'の少し前から再生';
    chip.setAttribute('aria-label', chip.title);
  }
  function jumpToMoment() {
    if (!run || !moment) return;
    time = Math.min(moment.from, endTime);
    last = readTime();
    playing = true;
    display();
  }
  if (chip) chip.onclick=jumpToMoment;
  function expand(open) {
    graph.hidden = !open;
    analysis.setAttribute('aria-expanded',String(open));
    if (!run) return;
    endTime=run.duration+(open || run.airborneEnd ? 0 : WATER_RUNOUT_SECONDS);
    seek.max=String(endTime);
    if (time>=endTime) {
      time=endTime;
      playing=false;
    }
    placeMoment();
    display();
  }
  if (analysis) analysis.onclick = () => expand(graph.hidden);
  const progress = document.querySelector('.shot-tag i');
  const rates = [1, 2, 0.5];
  let endTime = 0,
    rateIndex = 0,
    run = null,
    time = 0,
    last = 0,
    playing = false;
  function setRate(index) {
    rateIndex = index;
    speed.textContent = rates[index] + '×';
    speed.title = '再生速度 ' + rates[index] + '倍（押すと' + rates[(index + 1) % rates.length] + '倍）';
    speed.setAttribute('aria-label', speed.title);
  }
  speed.onclick = () => {
    tick(readTime());
    setRate((rateIndex + 1) % rates.length);
  };
  function display() {
    if (!graph?.hidden) chart.update(time);
    if (progress) progress.style.transform = 'scaleX(' + (endTime ? time/endTime : 0) + ')';
    seek.value = String(time);
    const racing=moment?.kind==='trial';
    const splits=racing && run.samples.at(-1).splits;
    const clock=racing ? replayClock(splits,time) : time.toFixed(1) + ' / ' + endTime.toFixed(1) + ' s';
    const label=byId('replay-time');
    if(label.textContent!==clock) {
      seek.setAttribute('aria-valuetext',racing ? clock : time.toFixed(2)+'秒 / '+endTime.toFixed(2)+'秒');
      label.textContent=clock;
    }
    showPose(poseAt(run, Math.min(run.duration, time)), Math.max(0, time - run.duration));
    play.dataset.state = playing ? 'pause' : time >= endTime ? 'restart' : 'play';
    play.title = playing ? '一時停止' : time >= endTime ? '最初から再生' : '再生';
    play.setAttribute('aria-label', play.title);
    if (moment?.kind==='gate') {
      const label = Number(playbackRate().toFixed(1))+'×';
      if (label!==speed.textContent) speed.textContent=label;
    }
    if (chip && moment) {
      if (time >= moment.from && time <= moment.t + 2) chip.dataset.active = '';
      else delete chip.dataset.active;
    }
  }
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  function playbackRate() {
    if (rateIndex || motion?.matches || moment?.kind !== 'gate' || moment.index < 0) return rates[rateIndex];
    const k = Math.min(1,Math.max(0,(Math.abs(time-moment.t)-.45)/.65));
    return .4+.6*k*k*(3-2*k);
  }
  function tick(now) {
    if (!playing || now <= last) return;
    const previousTime = time;
    time = Math.min(endTime, time + ((now - last) * playbackRate()) / 1000);
    if (!run.airborneEnd && previousTime < run.duration && time >= run.duration) playSplash(run.samples.at(-1));
    last = now;
    if (time >= endTime) playing = false;
    display();
  }
  play.onclick = () => {
    if (playing) {
      tick(readTime());
      playing = false;
    } else {
      if (time >= endTime) time = 0;
      last = readTime();
      playing = true;
    }
    display();
  };
  seek.oninput = () => {
    // The range can still receive native input if a menu opened over it.
    if (!canControl()) {
      seek.value = String(time);
      return;
    }
    const selected = Number(seek.value);
    time = endTime - selected < 0.01 ? endTime : selected;
    playing = false;
    display();
  };
  window.addEventListener('keydown', event => {
    if (!run || !canControl() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        document.querySelector('dialog[open], :popover-open') ||
        event.target.closest?.('select, textarea, [contenteditable=true], input:not(#replay-seek)')) return;
    if (event.key === 'Escape') byId('replay-close').click();
    else if (event.code === 'Space' && !event.target.closest?.('button, a')) {
      if (!event.repeat) play.click();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      time = Math.min(endTime, Math.max(0, time + (event.key === 'ArrowLeft' ? -1 : 1)));
      playing = false;
      display();
    } else return;
    event.preventDefault();
  });
  byId('replay-close').onclick = () => {
    playing = false;
    run = null;
    moment = lines = null;
    placeMoment();
    panel.hidden = true;
    onClose();
  };
  return {
    tick,
    get playing() { return playing; },
    get moment() { return moment; },
    get motionRate() { return playing ? playbackRate() : 0; },
    get time() {
      return run ? time : null;
    },
    open(record, review, { moment: scene = null, inspection, mode, note } = {}) {
      run = record.run;
      endTime = run.duration + (run.airborneEnd ? 0 : WATER_RUNOUT_SECONDS);
      chart.open(review,run.duration);
      inspect(inspection);
      if (analysis) {
        analysis.hidden = graph.hidden;
        graph.hidden=true;
        analysis.setAttribute("aria-expanded","false");
      }
      moment = scene && Number.isFinite(scene.t) && Number.isFinite(scene.from) && scene.t <= run.duration ? scene : null;
      lines = moment ? momentLines(moment, mode) : null;
      const feedback = byId('chart-note');
      const {text,aria} = replayFeedback(lines,note);
      feedback.textContent = text;
      feedback.hidden = !text;
      if (aria) feedback.setAttribute('aria-label', aria);
      else feedback.removeAttribute('aria-label');
      placeMoment();
      time = ['gate','trial'].includes(moment?.kind) ? moment.from : 0;
      last = readTime();
      playing = true;
      setRate(0);
      seek.max = String(endTime);
      byId('replay-title').textContent = aircraftCards[run.aircraftId ?? 'ryukai'].name + ' ／ 試技 ' + record.number;
      panel.hidden = false;
      display();
      play.focus({ preventScroll: true });
    },
  };
}
