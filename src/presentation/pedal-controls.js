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

  // A second thumb may not generate a click while the first is steering.
  // Keep release-to-select so sliding off the button cancels the change.
  for (const button of buttons) {
    button.onpointerup = e => {
      if (e.pointerType === 'touch' && button.contains(document.elementFromPoint(e.clientX, e.clientY)))
        select(button);
    };
    button.onclick = e => {
      if (e.pointerType !== 'touch') select(button);
    };
  }
  bindButtonShortcuts(buttons, () => !panel.hidden);

  return {
    setActive(active, initialWatts) {
      panel.hidden = !active;
      if (active) display(buttons.find(button => Number(button.dataset.watts) === initialWatts) ?? cruise);
    },
    get watts() { return panel.hidden ? undefined : Number(selected.dataset.watts); },
  };
}
