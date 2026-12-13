import { startWingTrial } from './presentation/powered-cruise.js';

startWingTrial(async canvas => {
  const { createGustView } = await import('./rendering/gust-view.js');
  return createGustView(canvas);
});
