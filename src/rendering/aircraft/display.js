import * as THREE from 'three';
import { readout, recess } from './lcd.js';
import { InstrumentDetail } from './instrument-detail.js';
import { drawRenGps, gpsRoute, createLakeChart } from './ren-gps.js';
import { gaugeFraction, readFlightInstruments } from '../../domain/flight-instruments.js';

const WIDTH = 600, HEIGHT = 300;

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
  if (mount.name === 'cockpit-display-mount') mount.scale.multiplyScalar(1.19);
  mount.add(new InstrumentDetail(housing, face), face);
  face.material = new THREE.MeshStandardMaterial({
    map: texture, color: 0x777b78, roughness: .26, metalness: 0,
    emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: .84, toneMapped: false,
  });
  ctx.textAlign = 'center';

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
    const night = document.body?.dataset.period === 'night';
    const key = gps ? [speed, height, Math.round(next.right), Math.round(next.forward), Math.round(next.track * 90),
      bearing, next.courseId, next.courseLeg, next.crosswind?.toFixed(1), next.headwind?.toFixed(1), Math.round(next.watts), route.label, route.reserve, route.cue, route.time, night].join('/')
      : [bearing, onDeck, speed, height, rudder, night].join('/');
    if (key === previous) return;
    previous = key;
    face.material.emissiveIntensity = night ? .49 : .84;

    if (gps) {
      pending = () => drawRenGps(ctx, next, instruments, northInCourse, runway, route, chart, night);
      describe('対気速度 ' + speed + ' m/s、高度 ' + height + ' m、' + route.label +
        '、余力' + route.reserve + '%。 機首方位 ' + bearing + '度。');
      return;
    }
    pending = () => drawPanel(speed, height, bearing, night);
    const command = rudder === 0 ? '中立' : (rudder > 0 ? '右' : '左') + Math.abs(rudder) + '°';
    describe('対気速度 ' + speed + ' m/s、推定高度 ' + height + ' m' + '、機首方位 ' + bearing + '度' + (onDeck ? '' : '、ラダー ' + command) + '。');
  }

  function drawPanel(speed, height, bearing, night) {
    const paper = night ? '#162522' : '#d5dfbc';
    const ink = night ? '#ffcd7a' : '#112121';
    const inactive = night ? '#343d31' : '#c6d2b3';
    function legend(value, x, y, size) {
      ctx.font = '700 '+size+'px "Helvetica Neue", sans-serif';
      ctx.fillStyle = ink;
      ctx.fillText(value,x,y);
    }
    function channel(x,label,reading,value) {
      legend(label,x,97,35);
      readout(ctx,value,x,121,1.1,ink,inactive);
      const bars = Math.round(24*gaugeFraction(reading,Number(value)));
      for (let i=0;i<24;i++) {
        ctx.fillStyle = i<bars ? ink : inactive;
        ctx.fillRect(x-130+i*11,252,8,21);
        ctx.fillStyle = ink;
        if (i%4===0) ctx.fillRect(x-130+i*11,276,3,10);
      }
    }
    ctx.fillStyle = paper;
    ctx.fillRect(0,0,WIDTH,HEIGHT);
    ctx.fillStyle = ink;
    for (let i=-30;i<=30;i++) {
      if (Math.abs(i)<8) continue;
      ctx.fillRect(299+i*9,12,3,(bearing+i)%5 ? 13 : 26);
    }
    legend(bearing.toString().padStart(3,'0')+'°',300,43,39);
    ctx.fillRect(18,53,564,3);
    ctx.fillRect(298,54,3,232);
    channel(150,'対気速度   m/s','airspeed',speed);
    channel(450,'高度   m','altitude',height);
    recess(ctx,WIDTH,HEIGHT);
  }
  return { update, invalidate() { previous = null; }, get sample() { return sample; }, get instruments() { return instruments; } };
}
