import * as THREE from 'three';
import { InstrumentDetail } from './instrument-detail.js';
import { drawRenGps, gpsRoute, createLakeChart } from './ren-gps.js';
import { gaugeFraction, readFlightInstruments } from '../../domain/flight-instruments.js';

const WIDTH = 600, HEIGHT = 300;
const INK = '#ffffff', PAPER = '#03131e';
// A single LCD mounted inside the glider. The telemetry also describes the WebGL
// canvas for readers that cannot see the texture.
export function createCockpitDisplay(aircraft, { describe, aircraftId, northInCourse = 0, shoreRings, runway, courseSelected }) {
  const canvas = document.createElement('canvas');
  const gps = aircraftId === 'ren';
  const chart = gps && shoreRings ? createLakeChart(shoreRings, northInCourse) : null;
  canvas.width = gps ? 360 : WIDTH;
  canvas.height = gps ? 600 : HEIGHT;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // glTF puts the top of the authored display at V = 0.
  texture.flipY = false;
  const face = aircraft.getObjectByName('cockpit-screen');
  const housing = aircraft.getObjectByName('cockpit-instrument-hardware');
  const mount = face.parent;
  if (mount.name === 'cockpit-display-mount') mount.scale.multiplyScalar(gps ? 1.14 : 1.19);
  mount.add(new InstrumentDetail(housing, face), face);
  face.material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  ctx.textAlign = 'center';

  function text(value, x, y, size, color = INK, maxWidth = WIDTH) {
    ctx.font = '700 ' + size + 'px "Helvetica Neue", sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  }
  function primary(label, value, unit, x, reading, tint) {
    text(label, x, 99, 37, tint);
    text(value, x, 211, 124, INK, 262);
    text(unit, x, 251, 34, tint);
    ctx.fillStyle = '#355466';
    ctx.fillRect(x - 119, 268, 238, 13);
    ctx.fillStyle = tint;
    ctx.fillRect(x - 119, 268, gaugeFraction(reading, Number(value))*238, 13);
    ctx.fillStyle = '#9ab7bf';
    for (let i = 0; i <= 10; i++) ctx.fillRect(x - 120 + i * 23.8, 284, 2, i % 5 ? 4 : 9);
  }
  // Keep telemetry and accessible descriptions current even in exterior
  // views. Rasterise only the last sample, when the LCD is actually drawn.
  let sample, instruments, previous, pending;
  face.onBeforeRender = () => {
    if (!pending) return;
    pending();
    pending = null;
    texture.needsUpdate = true;
  };
  function update(next) {
    const selected = gps && !runway ? courseSelected?.() : null;
    if (selected && next.courseLeg == null) next = { ...next, courseLeg: 0, courseId: selected };
    sample = next;
    instruments = readFlightInstruments(next, aircraftId);
    const onDeck = next.t === undefined;
    const speed = instruments.airspeed.toFixed(1), height = instruments.altitude.toFixed(1);
    const rudder = Math.round(next.rudderDeg ?? 0);
    const north = northInCourse - (next.heading ?? 0);
    const bearing = (Math.round(-north * 180/Math.PI) % 360 + 360) % 360;
    const route = gps ? gpsRoute(next, runway) : null;
    const key = gps ? [speed, height, Math.round(next.right), Math.round(next.forward), Math.round(next.track * 90),
      bearing, next.courseId, next.courseLeg, next.crosswind?.toFixed(1), next.headwind?.toFixed(1), Math.round(next.watts), route.label, route.reserve].join('/')
      : [bearing, onDeck, speed, height, rudder].join('/');
    if (key === previous) return;
    previous = key;

    if (gps) {
      pending = () => drawRenGps(ctx, next, instruments, northInCourse, runway, route, chart);
      describe('対気速度 ' + speed + ' m/s、高度 ' + height + ' m、' + route.label +
        '、余力' + route.reserve + '%。 機首方位 ' + bearing + '度。');
      return;
    }
    pending = () => drawPanel(speed, height, bearing);
    const command = rudder === 0 ? '中立' : (rudder > 0 ? '右' : '左') + Math.abs(rudder) + '°';
    describe('対気速度 ' + speed + ' m/s、推定高度 ' + height + ' m' + '、機首方位 ' + bearing + '度' + (onDeck ? '' : '、ラダー ' + command) + '。');
  }

  function drawPanel(speed, height, bearing) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#194258';
    ctx.fillRect(0, 0, WIDTH, 53);
    ctx.fillStyle = '#86b5c5';
    for (let i = -31; i <= 31; i++) {
      const x = 300 + i*9;
      if (Math.abs(i) < 8) continue;
      ctx.fillRect(x, 0, 3, (bearing+i)%5 ? 14 : 30);
    }
    text(bearing.toString().padStart(3,'0') + '°', 300, 40, 39);
    primary('対気速度', speed, 'm/s', 150, 'airspeed', '#76f2e0');
    primary('推定高度', height, 'm', 450, 'altitude', '#ffdb71');
    ctx.fillStyle = '#355466';
    ctx.fillRect(298, 72, 4, 208);
  }
  return { update, invalidate() { previous = null; }, get sample() { return sample; }, get instruments() { return instruments; } };
}
