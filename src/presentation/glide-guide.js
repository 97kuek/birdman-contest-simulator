import { bestGlide, trainerGlideCurve } from '../domain/trainer-trim.js';
import { trainerSettings } from '../domain/trainer.js';

// Compute the curve only on the speed tab. A frame budget keeps the model
// responsive on phones, and a change of panel discards unfinished work.
export function glideGuide(button, rule, choose) {
  const {min,max}=trainerSettings.designSpeed;
  const label=button.querySelector('strong');
  const graph=button.querySelector('svg');
  const line=graph.querySelector('path');
  const current=graph.querySelector('circle');
  const x=speed=>3+78*(speed-min)/(max-min);
  const samples=new Map();
  let frame, best, speed, height;
  button.onclick=()=>{ if (best && best.speed!==speed) choose(best.speed); };

  function reset() {
    cancelAnimationFrame(frame);
    samples.clear();
    frame=best=undefined;
    button.hidden=true;
  }
  function mark() {
    if (!best) return;
    rule.classList.add('has-trim');
    rule.style.setProperty('--target',(best.speed-min)/(max-min));
    const point=samples.get(speed);
    const ratio=point?.stable && point.glideRatio;
    current.style.display=ratio?'':'none';
    if (ratio) {
      current.setAttribute('cx',x(speed));
      current.setAttribute('cy',height(ratio));
    }
    button.disabled=speed===best.speed;
  }
  function finish() {
    best=bestGlide(samples.values());
    if (!best) {
      label.textContent='該当なし';
      return;
    }
    const value=best.speed.toFixed(1)+' m/s';
    label.textContent=value;
    button.setAttribute('aria-label','無風で滑空比が最大になる設計速度 '+value+' に合わせる');
    const smallest=Math.min(...[...samples.values()].map(point=>point.stable ? point.glideRatio : Infinity));
    height=ratio=>4+23*(best.glideRatio-ratio)/Math.max(1,best.glideRatio-smallest);
    let path='',start=true;
    for (const point of samples.values()) {
      if (!point.stable) { start=true; continue; }
      path+=(start?'M':'L')+x(point.speed)+' '+height(point.glideRatio);
      start=false;
    }
    line.setAttribute('d',path);
    graph.style.display='';
    mark();
  }
  function show(profile) {
    speed=profile.trainer.designSpeed;
    if (frame===undefined) {
      button.hidden=false;
      button.disabled=true;
      button.removeAttribute('aria-label');
      label.textContent='計算中…';
      graph.style.display='none';
      const curve=trainerGlideCurve(profile);
      function sample() {
        const until=performance.now()+4;
        do {
          const {done,value}=curve.next();
          if (done) return finish();
          samples.set(value.speed,value);
        } while (performance.now()<until);
        frame=requestAnimationFrame(sample);
      }
      frame=requestAnimationFrame(sample);
    }
    mark();
    return samples.get(speed);
  }
  return {show,reset};
}
