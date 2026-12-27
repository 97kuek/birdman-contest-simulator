// Scenery and the aircraft picker finish independently. Keep one owner for
// the launch button so a late lake download never unlocks a pending selection.
export function bindLaunchButton(button, loadShore, launch, report = console.error, label = 'スタート') {
  let selecting = '機体', shore;
  function refresh() {
    const ready = shore === 'ready';
    const loading = selecting || (!ready && shore === 'loading' ? '湖岸' : '');
    button.disabled = Boolean(loading);
    button.setAttribute?.('aria-busy', String(button.disabled));
    if (button.dataset) button.dataset.ready = String(!loading && ready);
    button.textContent = loading ? loading + 'を準備中' :
      ready ? label : '湖岸を再読み込み';
  }
  async function prepare() {
    shore = 'loading';
    refresh();
    try {
      await loadShore();
      shore = 'ready';
    } catch (error) {
      shore = 'failed';
      report(error);
    }
    refresh();
  }
  button.onclick = () => {
    if (button.disabled) return;
    if (shore === 'failed') return prepare();
    launch();
  };
  prepare();
  return (pending = '') => {
    selecting = pending;
    refresh();
  };
}
