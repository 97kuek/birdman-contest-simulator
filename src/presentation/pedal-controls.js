import { bindButtonShortcuts, byId } from './dom.js';

export function bindPedalControls(advanceToInputTime) {
  const panel = byId('pedal-controls');
  const buttons = [...panel.querySelectorAll('[data-watts]')];
  const cruise = panel.querySelector('[aria-pressed="true"]');
  let selected = cruise;

  function display(button) {
    selected = button;
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === selected));
  }

  function select(button) {
    if (panel.hidden || selected === button) return;
    advanceToInputTime();
    if (!panel.hidden) display(button);
  }

  for (const button of buttons) button.onclick = () => select(button);
  bindButtonShortcuts(buttons, () => !panel.hidden);

  return {
    setActive(active, initialWatts) {
      panel.hidden = !active;
      if (active) display(buttons.find(button => Number(button.dataset.watts) === initialWatts) ?? cruise);
    },
    get watts() { return panel.hidden ? undefined : Number(selected.dataset.watts); },
  };
}
