import { trialPace, recoveryFraction, sprintBudget, sprintSeconds } from '../domain/ren-practice.js';
import { bindButtonShortcuts, byId } from './dom.js';

export function bindPedalControls(advanceToInputTime, canControl) {
  const panel = byId('pedal-controls');
  const buttons = [...panel.querySelectorAll('[data-pedal]')];
  const cruise = buttons.find(button => button.dataset.pedal==='cruise');
  const meter=byId('sprint-meter');
  meter.style.setProperty('--restart',recoveryFraction*100+'%');
  let charge,pace,seconds,selected=cruise,exhausted=false;

  function update(fraction,recovering=false) {
    const count=Math.round(Math.max(0,Math.min(1,fraction))*100);
    const remaining=!recovering && selected?.dataset.pedal==='sprint'
      ? Math.max(1,Math.ceil(sprintSeconds(fraction*sprintBudget,pace))) : null;
    if(count===charge && exhausted===recovering && remaining===seconds) return;
    seconds=remaining;
    charge=count;
    const locked=exhausted;
    exhausted=recovering;
    if (locked!==exhausted) display(exhausted ? null : cruise);
    for(const button of buttons)button.disabled=exhausted;
    meter.setAttribute('aria-valuenow',String(count));
    const label=exhausted ? '回復中' : remaining ? '加速 あと'+remaining+'秒' : 'スタミナ　'+count+'%';
    meter.setAttribute('aria-valuetext',exhausted ? '回復中 '+count+'%、'+recoveryFraction*100+'%で再開' : label);
    meter.style.setProperty('--charge',count/100);
    panel.dataset.tired=count<recoveryFraction*100 ? 'yes' : 'no';
    meter.dataset.level=count<=5?'empty':count<=recoveryFraction*100?'low':'ready';
    byId('sprint-left').textContent=label;
    if(locked!==exhausted) return exhausted?'empty':'recharged';
  }
  function display(button) {
    selected = button;
    panel.dataset.pace=button?.dataset.pedal ?? 'recover';
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === selected));
  }
  const enabled = () => !panel.hidden && canControl();
  function select(button) {
    if (!enabled() || button.disabled) return;
    if(button===selected)return;
    advanceToInputTime();
    if (!enabled() || button.disabled) return;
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
  bindButtonShortcuts(buttons, enabled, select);
  return {
    update,
    setActive(active, fraction=1, aircraftId) {
      panel.hidden = !active;
      if (!active) return;
      pace=trialPace(aircraftId);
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
