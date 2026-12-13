import * as THREE from 'three';
import { drawNorth } from './north-indicator.js';
import { InstrumentDetail } from './instrument-detail.js';
import { drawRenGps, gpsRoute } from './ren-gps.js';
import { readFlightInstruments } from '../../domain/flight-instruments.js';

const WIDTH = 600, HEIGHT = 300;
const INK = '#172f33', PAPER = '#d7e3d7', SECONDARY = '#aec2b4';
// A single LCD mounted inside the glider. The telemetry also describes the WebGL
// canvas for readers that cannot see the texture.
export function createCockpitDisplay(aircraft, { describe, aircraftId, northInCourse = 0, runway }) {
  const canvas = document.createElement('canvas');
  const gps = aircraftId === 'ren';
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
  mount.add(new InstrumentDetail(housing, face), face);
  face.material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  ctx.textAlign = 'center';

  function text(value, x, y, size, color = INK, maxWidth = WIDTH) {
    ctx.font = 'bold ' + size + 'px sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  }
  function primary(label, value, unit, x, top) {
    text(label, x, top + 33, 35);
    text(value, x, top + 133, 100, INK, 245);
    text(unit, x, top + 171, 29);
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
    sample = next;
    instruments = readFlightInstruments(next, aircraftId);
    const onDeck = next.t === undefined;
    const speed = instruments.airspeed.toFixed(1), height = instruments.altitude.toFixed(1);
    const rudder = Math.round(next.rudderDeg ?? 0);
    const north = northInCourse - (next.heading ?? 0);
    const bearing = (Math.round(-north * 180/Math.PI) % 360 + 360) % 360;
    const key = gps ? [speed, height, Math.round(next.right), Math.round(next.forward), Math.round(next.track * 90),
      bearing, next.courseLeg, Math.round(next.watts), Math.round((next.reserve ?? 0) / 40)].join('/')
      : [bearing, onDeck, speed, height, rudder].join('/');
    if (key === previous) return;
    previous = key;

    if (gps) {
      const route = gpsRoute(next, runway);
      pending = () => drawRenGps(ctx, next, instruments, northInCourse, runway, route);
      describe('対気速度 ' + speed + ' m/s、高度 ' + height + ' m、' + route.label +
        '、余力' + route.reserve + '%。 機首方位 ' + bearing + '度。');
      return;
    }
    pending = () => drawPanel(speed, height, north, bearing);
    const command = rudder === 0 ? '中立' : (rudder > 0 ? '右' : '左') + Math.abs(rudder) + '°';
    describe('対気速度 ' + speed + ' m/s、推定高度 ' + height + ' m' + '、機首方位 ' + bearing + '度' + (onDeck ? '' : '、ラダー ' + command) + '。');
  }

  function drawPanel(speed, height, north, bearing) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawNorth(ctx, 262, 36, north, 22, INK);
    text(bearing + '°', 334, 47, 35);
    const top = 56;
    primary('対気速度', speed, 'm/s', 150, top);
    primary('推定高度', height, 'm', 450, top);
    ctx.fillStyle = SECONDARY;
    ctx.fillRect(299, top + 7, 2, 164);
  }
  return { update, invalidate() { previous = null; }, get sample() { return sample; }, get instruments() { return instruments; } };
}
