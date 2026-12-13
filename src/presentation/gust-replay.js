// The mesh, WebGL and controls are optional. Opening the graphs requires
// none of them. Keep a single canvas and draw only when its pose changes.
export function gustReplay(panel, createView) {
  const show = panel.querySelector('#show-gust');
  const view = panel.querySelector('#gust-view');
  const play = panel.querySelector('#gust-play');
  const scrub = panel.querySelector('#gust-scrub');
  const time = panel.querySelector('output');
  const scale = panel.querySelector('#gust-scale');
  const status = panel.querySelector('[role=status]');
  let scene, frame, samples, offset, markers;
  function draw() {
    if (!scene || !samples) return;
    const t = scrub.valueAsNumber;
    const sample = samples[Math.round((samples.length - 1) * t / samples.at(-1).t)];
    time.textContent = t.toFixed(2) + ' 秒';
    scene.pose(sample, offset, Number(scale.value));
    for (const line of markers) {
      const x = line.xAt(t);
      line.node.setAttribute('visibility', 'visible');
      line.node.setAttribute('x1', x);
      line.node.setAttribute('x2', x);
    }
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = null;
    play.textContent = '再生';
  }
  play.onclick = () => {
    if (frame != null) return pause();
    const from = scrub.valueAsNumber >= Number(scrub.max) ? 0 : scrub.valueAsNumber;
    const start = performance.now();
    play.textContent = '停止';
    function tick(now) {
      if (!samples || !panel.getClientRects().length) return pause();
      scrub.value = from + (now - start) / 1000;
      draw();
      if (scrub.valueAsNumber >= Number(scrub.max)) pause();
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  };
  scrub.oninput = () => { pause(); draw(); };
  scale.onchange = draw;
  panel.querySelector('#gust-reset').onclick = () => scene.reset();
  show.onclick = async () => {
    show.disabled = true;
    status.textContent = '聯を読み込み中…';
    try {
      scene = await createView(view.querySelector('canvas'));
      show.hidden = true;
      status.textContent = '';
      view.hidden = false;
      draw();
    } catch (error) {
      console.error(error);
      show.disabled = false;
      status.textContent = '3D表示を開始できませんでした。グラフは引き続き使えます。';
    }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  return (next, axis, cursors) => {
    pause();
    samples = next;
    markers = cursors;
    offset = axis;
    panel.hidden = !next;
    draw();
  };
}
