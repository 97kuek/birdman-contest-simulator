import { skies } from './forecast.js';

// Keep original event keys for old scores. Only group at read time.
export function rankingClasses(category) {
  if (!['ryukai','qx25'].includes(category.aircraftId)) return [category];
  const [period,level] = category.weather.split('-');
  if (!level || !skies.includes(period)) return [category];
  const weather = category.activity === 'rings' ? [category.weather] : skies.map(sky => sky+'-'+level);
  return ['ryukai','qx25'].flatMap(aircraftId => weather.map(weather => ({...category,aircraftId,weather})));
}
