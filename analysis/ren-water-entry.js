import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { modelHull } from '../src/rendering/collision-hull.js';
import { createFlight, REN_DESIGN } from '../src/domain/flight.js';
import { simulateWaterEntry } from '../src/domain/water-entry.js';
import { STEPS_PER_SECOND as HZ } from '../src/domain/simulation.js';
import { RAD_PER_RPM, RADIANS_PER_DEGREE as DEG } from '../src/domain/units.js';

const hull = modelHull(createRenAircraft());
const cases = [
  ['直進', 0, 0, 0, 0],
  ['急降下', 0, -1, 0, 203],
  ['右旋回', 30, 0, 1, 0],
  ['左旋回', 30, 0, -1, 0],
];
for (const [label, coast, pitch, turn, watts] of cases) {
  const flight = createFlight(REN_DESIGN, hull, { weather: 'calm' });
  if (coast) flight.advanceTo(coast, 0, 0, 300);
  flight.advanceTo(150, pitch, turn, watts);
  const contact = flight.result.samples.at(-1);
  console.log(label, contact.t.toFixed(5), contact.propellerContact ? '羽根' : '機体', contact.contactSide.toFixed(2));
  const rows = [];
  for (const substeps of [1, 2, 4, 8, 16, 32]) {
    const { samples, brokenAt, modes } = simulateWaterEntry(contact, hull, substeps);
    const end = samples.at(-1);
    rows.push({ Hz: HZ * substeps, rpm05: (samples[HZ/2].omega / RAD_PER_RPM).toFixed(2),
      w075: samples[HZ*3/4].verticalSpeed.toFixed(3),
      peakUp: Math.max(...samples.map(s => s.verticalSpeed)).toFixed(2),
      pitch: (end.pitch / DEG).toFixed(2), bank: (end.bank / DEG).toFixed(2),
      yawChange: ((end.heading - contact.heading) / DEG).toFixed(2),
      failure: modes.map((mode,i) => mode ? mode + '@' + brokenAt[i].toFixed(3) : '–').join(' / ') });
  }
  console.table(rows);
  if (label === '急降下') compareFairing(contact);
}

function compareFairing(contact) {
  const legacy = { ...hull.water, fairing: null };
  console.table([
    ['従来の3点', {}, legacy],
    ['動圧なし', { pressureScale: 0 }],
    ['動圧半分', { pressureScale: .5 }],
    ['浸水なし', { openingScale: 0 }],
    ['身体の体積なし', { pilotVolume: 0 }],
    ['周方向48分割', { sectors: 48 }],
    ['周方向16分割', {}],
  ].map(([model, options, shape = hull]) => {
    const { samples } = simulateWaterEntry(contact, shape, 8, options);
    const mid = samples[HZ/2], end = samples.at(-1);
    return { model, pitch05: (mid.pitch / DEG).toFixed(3), forward05: mid.vForward.toFixed(3),
      pitch4: (end.pitch / DEG).toFixed(3), height4: end.height.toFixed(3),
      floodedLitres: end.flooded == null ? '–' : (end.flooded * 1000).toFixed(2) };
  }));
}
