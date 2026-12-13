import { DynamicDrawUsage, Vector3 } from 'three';
import { tyreContact, tyreRadius } from '../../domain/ren-wheels.js';

const originals = new WeakMap();
export const unloadedGeometry = mesh => originals.get(mesh) ?? mesh.geometry;

// A vertex closer to the hub than the road plane cannot touch it,
// regardless of wheel rotation. Reuse the outer-to-inner order across axles.
const byRadius = new WeakMap();
function radialOrder(position) {
  if (!byRadius.has(position)) {
    const p = new Vector3();
    const radius = Float64Array.from({ length: position.count }, (_, i) => p.fromBufferAttribute(position, i).length());
    const order = Uint32Array.from(radius, (_, i) => i).sort((a, b) => radius[b] - radius[a]);
    byRadius.set(position, { radius, order });
  }
  return byRadius.get(position);
}

// A culled wheel can go several poses without a GPU upload. Include any
// pending range until the renderer consumes it.
function upload(attribute, first, last) {
  const start = first * 3, end = (last + 1) * 3;
  const [pending] = attribute.updateRanges;
  if (pending) {
    const limit = Math.max(end, pending.start + pending.count);
    pending.start = Math.min(start, pending.start);
    pending.count = limit - pending.start;
  } else attribute.addUpdateRange(start, end - start);
  attribute.needsUpdate = true;
}

// The two axles and all copies of Ren share the same Blender mesh until
// contact. Flatten the tread in wheel coordinates, never the collision hull.
export function bindTyre(wheel) {
  const original = unloadedGeometry(wheel);
  const source = original.attributes;
  const up = new Vector3(), point = new Vector3();
  let contact, radius, order;
  let loaded, previousAngle, previousCompression, previousPitch, previousBank;
  return (angle = 0, compression = 0, pitch = 0, bank = 0) => {
    // Paused, preparing and replaying a single frame need no buffer upload.
    if (angle === previousAngle && compression === previousCompression &&
        pitch === previousPitch && bank === previousBank) return;
    previousAngle = angle;
    previousCompression = compression;
    previousPitch = pitch;
    previousBank = bank;
    wheel.rotation.x = -angle;
    if (!(compression > 0)) {
      wheel.geometry = original;
      return;
    }
    if (!loaded) {
      originals.set(wheel, original);
      loaded = original.clone();
      ({ radius, order } = radialOrder(source.position));
      contact = [];
      loaded.attributes.position.setUsage(DynamicDrawUsage);
      loaded.attributes.normal.setUsage(DynamicDrawUsage);
    }
    wheel.geometry = loaded;
    const { position, normal } = loaded.attributes;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
    const plane = tyreContact(tyreRadius, cp, sp, cb, sb).bottom + compression;
    const c = Math.cos(angle), s = Math.sin(angle);
    up.set(-sb * cp, cb * cp * c + sp * s, cb * cp * s - sp * c);
    let first = position.count, last = -1;
    for (const i of contact) {
      position.copyAt(i, source.position, i);
      normal.copyAt(i, source.normal, i);
      first = Math.min(first, i);
      last = Math.max(last, i);
    }
    contact.length = 0;
    for (let j = 0; j < order.length; j++) {
      const i = order[j];
      if (radius[i] < -plane) break;
      point.fromBufferAttribute(source.position, i);
      const depth = plane - point.dot(up);
      if (depth <= 0) continue;
      first = Math.min(first, i);
      last = Math.max(last, i);
      contact.push(i);
      point.addScaledVector(up, depth);
      position.setXYZ(i, point.x, point.y, point.z);
      normal.setXYZ(i, -up.x, -up.y, -up.z);
    }
    if (last >= first) {
      upload(position, first, last);
      upload(normal, first, last);
    }
  };
}
