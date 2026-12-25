export const byId = (id) => document.getElementById(id);

// Keep keyboard activation in sync with the shortcut advertised on each button.
export function bindButtonShortcuts(buttons, enabled, activate = button => button.click()) {
  const shortcuts = new Map(buttons.map(button => [button.getAttribute('aria-keyshortcuts'), button]));
  window.addEventListener('keydown', event => {
    const button = shortcuts.get(event.key);
    if (!button || !enabled() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest?.('input, select, textarea, dialog, [popover], [contenteditable=true]')) return;
    event.preventDefault();
    if (!event.repeat) activate(button);
  });
}
