import { sprintLimit, startSprint } from '../domain/ring-race.js';
import { bindButtonShortcuts, byId } from './dom.js';

export function bindPedalControls(advanceToInputTime) {
  const panel = byId('pedal-controls');
  const modes = byId('pedal-modes');
  const buttons = [...modes.querySelectorAll('[data-watts]'), ...panel.querySelectorAll('[data-watts]')];
  const cruise = buttons.find(b => Number(b.dataset.watts) === 203);
  let selected = cruise;
  const sprint = buttons.find(b => Number(b.dataset.watts) === 300);
  function update(seconds) {
    const count = Math.ceil(seconds-1e-8);
    const label = byId('sprint-left');
    const text = count + '秒';
    if (label.textContent !== text) label.textContent = text;
    sprint.style.setProperty('--charge',seconds/sprintLimit);
    sprint.disabled = count <= 0;
    if (sprint.disabled && selected === sprint) display(cruise);
  }

  function display(button) {
    selected = button;
    byId('pedal-label').textContent = selected === sprint ? '巡航へ' : '加速';
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === selected));
  }

  function select(button) {
    if (panel.hidden || button.disabled || selected === button) return;
    advanceToInputTime();
    if (!panel.hidden && !button.disabled) display(button);
  }

  const toggle = button => select(button === sprint && selected === sprint ? cruise : button);

  // A second thumb may not generate a click while the first is steering.
  // Keep release-to-select so sliding off the button cancels the change.
  for (const button of buttons) {
    button.onpointerup = e => {
      if (e.pointerType === 'touch' && button.contains(document.elementFromPoint(e.clientX, e.clientY)))
        toggle(button);
    };
    button.onclick = e => {
      if (e.pointerType !== 'touch' && !e.sourceCapabilities?.firesTouchEvents) toggle(button);
    };
  }
  bindButtonShortcuts(buttons, () => !panel.hidden, select);

  return {
    update,
    setActive(active, initialWatts) {
      if (active) update(startSprint);
      panel.hidden = modes.hidden = !active;
      if (active) display(buttons.find(button => Number(button.dataset.watts) === initialWatts) ?? cruise);
    },
    get watts() { return panel.hidden ? undefined : Number(selected.dataset.watts); },
  };
}
