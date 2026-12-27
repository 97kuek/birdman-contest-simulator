import './mobile-view.css';
import { byId } from './dom.js';

const paths = {
  trophy:'M6 3h12v5a6 6 0 0 1-12 0zM6 5H2v2a5 5 0 0 0 5 5m11-7h4v2a5 5 0 0 1-5 5m-5 2v6m-5 1h10',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  rain:'M6 15a4 4 0 0 1-.6-8A6 6 0 0 1 17 8a3.5 3.5 0 0 1 1 7M9 14l-2 5m6-5-3 7m7-7-2 5',
  horizon:'M2 17h20M5 21h14M6 17a6 6 0 0 1 12 0M12 4v3M3 9l2 2m16-2-2 2',
  moon:'M21 14A9.6 9.6 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z',
  play:'M7 4.5 19 12 7 19.5z', pause:'M7 5h3v14H7z M14 5h3v14h-3z',
  settings:'m9 3 .6-1h4.8l.6 2 1.9 1.1 2-.4 2.3 4-1.5 1.5v2.3l1.5 1.5-2.3 4-2-.4-2 1.1-.5 2h-4.8l-.6-2-2-1.1-2 .4-2.3-4 1.5-1.5v-2.3L2.7 9l2.3-4 2 .4L9 4z M15.4 11.4a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0z',
  menu:'M3 6h18M3 12h18M3 18h18',
  pin:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  plus:'M5 12h14m-7-7v14', minus:'M5 12h14', frame:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5',
  undo:'M3 6v5h5m-5 0a8 8 0 1 1 2 7', close:'m6 6 12 12m0-12L6 18'
};

export function setupViewerShell() {
  for (const el of document.querySelectorAll('[data-icon]')) {
    el.outerHTML = '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[el.dataset.icon] + '"/></svg>';
  }

  const dialog = byId('source-dialog');
  byId('map-credit').onclick = () => dialog.showModal();
  byId('open-sources').onclick = () => {
    byId('sound-options').hidePopover();
    dialog.showModal();
  };
  for (const panel of document.querySelectorAll('dialog[aria-labelledby]')) {
    panel.querySelector('.dialog-top button').onclick = () => panel.close();
    panel.onclick = event => {
      if (event.target !== panel) return;
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) panel.close();
    };
  }

  const hudToggle = byId('camera-hud-toggle');
  const hud = hudToggle.parentElement;
  const arrows = byId('show-arrows');
  const preference = 'birdman.show-arrows.v1';
  try { arrows.checked = localStorage.getItem(preference) === '1'; } catch { /* Per visit only. */ }
  const showArrows = () => document.body.toggleAttribute('data-arrows',arrows.checked);
  showArrows();
  arrows.onchange = () => {
    showArrows();
    try { localStorage.setItem(preference,arrows.checked ? '1' : '0'); } catch { /* Per visit only. */ }
  };
  const hudOpen = () => hudToggle.getAttribute('aria-expanded') === 'true';
  function closeHud(restoreFocus) {
    hudToggle.setAttribute('aria-expanded', 'false');
    // During alignment the next Space belongs to the launch button. Keep
    // native Space activation available when tabbing back to the menu.
    if (restoreFocus) {
      const target = document.body.dataset.stage === 'align' ? byId('confirm-heading') : hudToggle;
      target.focus({ preventScroll: true });
    }
  }
  hudToggle.onclick = () => {
    if (hudOpen()) closeHud(true);
    else hudToggle.setAttribute('aria-expanded', 'true');
  };
  new MutationObserver(() => closeHud(false)).observe(document.body, {attributes:true, attributeFilter:['data-stage']});
  hud.addEventListener('click', event => {
    if (!hudOpen()) return;
    if (event.target.closest('#sound-settings, #flight-action')) closeHud(false);
    else if (event.target.closest('[data-view], #camera-reset, #fullscreen, [data-watts]')) closeHud(true);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && hudOpen()) {
      event.stopPropagation();
      closeHud(true);
    }
  });
  const dismissOutside = event => {
    if (hudOpen() && !byId('portrait-notice').open && !hud.contains(event.target))
      closeHud(event.type === 'pointerdown' && document.body.dataset.stage === 'align');
  };
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);

  document.addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented ||
      e.target.closest?.('dialog,input:not(#heading-slider),select,textarea,[popover],[contenteditable=true]') ||
      document.querySelector('dialog[open],:popover-open') || byId('viewer').closest('[inert]')) return;
    if (e.code === 'KeyH' && !byId('flight-help').hidden) {
      e.preventDefault();
      hudToggle.click();
      return;
    }
    if (e.code === 'KeyC') {
      const views = [...document.querySelectorAll('[data-view]:enabled')];
      const current = views.findIndex(v => v.getAttribute('aria-pressed') === 'true');
      views[(current+1)%views.length].click();
    }
  });
  const fullscreen = byId('fullscreen');
  if (!document.fullscreenEnabled) fullscreen.hidden = true;
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullscreen.hidden = true;
    }
  };
  document.addEventListener('fullscreenchange', () => {
    const label = document.fullscreenElement ? '全画面表示を終了' : '全画面表示';
    fullscreen.title = label;
    fullscreen.setAttribute('aria-label', label);
  });

}

// Keep the runway in the area left visible by the setup or result panel.
export function trackViewportFraction(host) {
  if (matchMedia('(max-width:740px) and (orientation:portrait)').matches) return 1;
  const panel = byId(document.body.dataset.stage === 'setup' ? 'flight-settings' : 'comparison');
  return panel.hidden ? 1 : 1 - (panel.offsetWidth + 32) / host.clientWidth;
}

export function showCameraMode(mode, attached) {
  document.body.dataset.camera = mode;
  for (const button of document.querySelectorAll('[data-view]')) {
    const pressed = button.dataset.view === mode || (button.dataset.view === 'aircraft' && !attached);
    button.setAttribute('aria-pressed', String(pressed));
    if (pressed) {
      byId('camera-hud-toggle').setAttribute('aria-label', 'メニュー（現在は' + button.textContent + '）');
    }
    button.title = button.textContent + '（Cで視点切替）';
  }
}

export function bindViewerControls(host, renderer, cameraRig, onResize) {
  const { camera, setView, zoom } = cameraRig;
  for (const button of document.querySelectorAll('[data-view]')) {
    button.onclick = () => setView(button.dataset.view);
  }
  const reset=byId('camera-reset');
  function lens() {
    const level=cameraRig.magnification().toFixed(1)+'×';
    reset.textContent=level+'　標準に戻す';
    reset.setAttribute('aria-label','倍率 '+level+'、標準に戻す');
  }
  reset.onclick = () => { setView(cameraRig.view()); lens(); };
  byId('zoom-in').onclick = () => { zoom(0.78); lens(); };
  byId('zoom-out').onclick = () => { zoom(1 / 0.78); lens(); };
  new MutationObserver(lens).observe(byId('camera-hud-toggle'),{attributes:true,attributeFilter:['aria-expanded','aria-label']});

  const settings = byId('flight-settings');
  function framePanel() {
    const width = host.clientWidth, height = host.clientHeight;
    if (document.body.dataset.stage !== 'setup' || !width || !height) {
      camera.clearViewOffset();
      return;
    }
    const rect = settings.getBoundingClientRect();
    const bottomSheet = rect.width > width * 0.78;
    camera.setViewOffset(width, height, bottomSheet ? 0 : (width - rect.left) * 0.5,
      bottomSheet ? (height - rect.top) * 0.43 : 0, width, height);
  }
  new ResizeObserver(framePanel).observe(settings);

  function resize() {
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    cameraRig.setAspect(width / height);
    renderer.setSize(width, height, false);
    onResize?.();
    camera.userData.renderHeight = renderer.domElement.height;
    framePanel();
  }
  const initialView = location.hash.slice(1);
  resize();
  setView(initialView === 'pilot' || initialView === 'boat' ? initialView : 'aircraft');
  new ResizeObserver(resize).observe(host);
}
