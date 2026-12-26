// The virtual keyboard can make a portrait viewport wider than it is high.
// Prefer the screen's orientation to viewport dimensions in that case.
export function isLandscape(type, angle, wide) {
  if (type) return type.startsWith('landscape');
  if (Number.isFinite(angle)) return Math.abs(angle % 180) === 90;
  return wide;
}

export function setupPhonePortrait(notice) {
  const orientation = screen.orientation;
  const wide = matchMedia('(orientation: landscape)');
  const settings = document.getElementById('sound-options');
  let restoreSettings = false;
  const sync = () => {
    const sideways = isLandscape(orientation?.type, window.orientation, wide.matches);
    if (sideways === notice.open) return;
    if (sideways) {
      // showModal closes automatic popovers. Restore the previous pause
      // instead of unexpectedly resuming a flight under the settings menu.
      restoreSettings = settings.matches(':popover-open');
      notice.showModal();
    } else {
      notice.close();
      if (restoreSettings) settings.showPopover();
    }
    document.dispatchEvent(new Event('portraitchange'));
  };
  async function lock() {
    if (document.hidden) return;
    sync();
    try {
      await orientation?.lock?.('portrait-primary');
    } catch {
      // Some browsers require fullscreen. Keep the rotate prompt active
      // and retry when the player chooses fullscreen.
    }
    sync();
  }
  notice.addEventListener('cancel', event => event.preventDefault());
  orientation?.addEventListener?.('change', sync);
  window.addEventListener('orientationchange', sync);
  wide.addEventListener('change', sync);
  document.addEventListener('fullscreenchange', lock);
  document.addEventListener('visibilitychange', lock);
  document.addEventListener('pointerup', lock, { once: true });
  lock();
}
