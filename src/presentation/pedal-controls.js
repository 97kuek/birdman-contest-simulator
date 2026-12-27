import { trialPace, recoveryFraction } from '../domain/ren-practice.js';
import { bindButtonShortcuts, byId } from './dom.js';

export function bindPedalControls(advanceToInputTime) {
  const panel = byId('pedal-controls');
  const buttons = [...panel.querySelectorAll('[data-pedal]')];
  const cruise = buttons.find(button => button.dataset.pedal==='cruise');
  const meter=byId('sprint-meter');
  meter.style.setProperty('--restart',recoveryFraction*100+'%');
  let charge,selected=cruise,exhausted=false;

  function update(fraction,recovering=false) {
    const count=Math.round(Math.max(0,Math.min(1,fraction))*100);
    if(count===charge && exhausted===recovering) return;
    charge=count;
    const locked=exhausted;
    exhausted=recovering;
    if (locked!==exhausted) display(exhausted ? null : cruise);
    for(const button of buttons)button.disabled=exhausted;
    meter.setAttribute('aria-valuenow',String(count));
    meter.setAttribute('aria-valuetext',exhausted ? '回復中 '+count+'%、'+recoveryFraction*100+'%で再開' : count+'%');
    meter.style.setProperty('--charge',count/100);
    panel.dataset.tired=count<recoveryFraction*100 ? 'yes' : 'no';
    meter.dataset.level=count<=5?'empty':count<=recoveryFraction*100?'low':'ready';
    byId('sprint-left').textContent=exhausted ? '回復中' : 'スタミナ　'+count+'%';
    if(locked!==exhausted) return exhausted?'empty':'recharged';
  }
  function display(button) {
    selected = button;
    panel.dataset.pace=button?.dataset.pedal ?? 'recover';
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === selected));
  }
  function select(button) {
    if (panel.hidden || button.disabled) return;
    if(button===selected)return;
    advanceToInputTime();
    if (panel.hidden || button.disabled) return;
    display(button);
    const cue=button.dataset.pedal;
    document.dispatchEvent?.(new CustomEvent('trial-cue',{detail:{cue}}));
  }
  for (const button of buttons) {
    button.onpointerup = e => {
      if (e.pointerType === 'touch' && button.contains(document.elementFromPoint(e.clientX, e.clientY)))
        select(button);
    };
    button.onclick = e => {
      if (e.pointerType !== 'touch' && !e.sourceCapabilities?.firesTouchEvents) select(button);
    };
  }
  bindButtonShortcuts(buttons, () => !panel.hidden, select);
  return {
    update,
    setActive(active, fraction=1) {
      panel.hidden = !active;
      if (!active) return;
      charge=undefined;
      exhausted=false;
      display(cruise);
      update(fraction);
    },
    wattsFor(aircraftId) {
      if (selected && !panel.hidden && selected!==cruise) return trialPace(aircraftId)[selected.dataset.pedal];
    },
  };
}
