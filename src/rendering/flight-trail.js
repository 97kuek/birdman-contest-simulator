import * as THREE from 'three';
import { FLIGHT_LIMIT_SECONDS, SAMPLES_PER_SECOND } from '../domain/flight.js';

export function createFlightTrail(run, color, facility) {
  const geometry = new THREE.BufferGeometry();
  if (run) {
    const points = new THREE.BufferAttribute(new Float32Array(3 * run.samples.length), 3);
    writePoints(points, run.samples, 0);
    geometry.setAttribute('position', points);
  } else {
    const capacity = FLIGHT_LIMIT_SECONDS * SAMPLES_PER_SECOND + 2;
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setDrawRange(0, 0);
  }
  const material = new THREE.LineBasicMaterial({ color, depthTest: false });
  const line = new THREE.Line(geometry, material);
  line.renderOrder = 3;
  if (!run) line.frustumCulled = false;
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.9, 32),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false }),
  );
  marker.rotation.x = -Math.PI / 2;
  if (run && !run.airborneEnd) marker.position.set(run.tailRight, 0.05, -run.tailForward);
  marker.visible = Boolean(run && !run.airborneEnd);
  marker.renderOrder = 4;
  const group = new THREE.Group();
  group.add(line, marker);
  facility.add(group);
  return {
    extend(samples) {
      extendTrail(line, samples);
    },
    hide() {
      group.visible = false;
    },
    showContact(completed) {
      line.geometry.setDrawRange(0, completed.samples.length);
      marker.position.set(completed.tailRight, 0.05, -completed.tailForward);
      marker.visible = true;
    },
    replayTo(completed, seconds) {
      group.visible = true;
      const touched = seconds >= completed.duration;
      line.geometry.setDrawRange(
        0,
        touched ? completed.samples.length : Math.floor(seconds * SAMPLES_PER_SECOND) + 1,
      );
      marker.visible = touched && !completed.airborneEnd;
      return touched;
    },
    dispose() {
      facility.remove(group);
      line.geometry.dispose();
      marker.geometry.dispose();
      material.dispose();
      marker.material.dispose();
    },
  };
}

function extendTrail(line, samples) {
  let geometry = line.geometry;
  let positions = geometry.attributes.position;
  const start = geometry.drawRange.count;
  if (start === samples.length) return;
  // Powered flights can outlast the initial buffer sized for a glider.
  if (samples.length > positions.count) {
    const capacity = Math.max(positions.count * 2, samples.length);
    const array = new Float32Array(3 * capacity);
    array.set(positions.array);
    positions = new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage);
    geometry.dispose();
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', positions);
    line.geometry = geometry;
  }
  writePoints(positions, samples, start);
  positions.addUpdateRange(3 * start, 3 * (samples.length - start));
  positions.needsUpdate = true;
  geometry.setDrawRange(0, samples.length);
}

function writePoints(positions, samples, start) {
  for (let i = start; i < samples.length; i++) {
    const s = samples[i];
    positions.setXYZ(i, s.right, s.height, -s.forward);
  }
}
