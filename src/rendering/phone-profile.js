// Sample once at startup. Rotation must not switch asset sets mid-flight.
export const phoneQuery = '(pointer: coarse) and (hover: none) and (max-width: 1000px) and ((max-width: 600px) or (max-height: 600px))';
export const phone = typeof matchMedia === 'function' && matchMedia(phoneQuery).matches;

// Only the 3D buffer changes. The DOM, flight clock and input remain at native
// resolution/rate. Ignore isolated stalls such as a shader compile or tab switch.
export function phoneResolution(pixelRatio) {
  const upper = Math.min(pixelRatio, 1.25);
  const lower = Math.min(pixelRatio, 1);
  let ratio = upper;
  let slow = 0, stable = 0;
  return function update(frameMs) {
    if (frameMs > 0 && frameMs < 250) {
      if (frameMs > 42) {
        slow++;
        stable = 0;
      } else {
        slow = Math.max(0, slow - 1);
        stable++;
      }
      // Drop after repeated misses of the 30 fps budget, recover cautiously.
      if (slow >= 8) ratio = lower;
      if (stable >= 180) ratio = upper;
    } else {
      slow = stable = 0;
    }
    return ratio;
  };
}

// Only reuse the auxiliary passes while the setup view is stationary. The
// ripples, flag and main view still animate on every frame.
export function parkedPasses(camera) {
  const position = camera.position.clone();
  const rotation = camera.quaternion.clone();
  const lens = camera.projectionMatrix.clone();
  let last = -Infinity, model, light, terrain;
  return function refresh(time, parkedModel, period, shore) {
    if (!parkedModel) {
      model = null;
      return true;
    }
    if (model === parkedModel && light === period && terrain === shore &&
        time - last < 125 && position.equals(camera.position) &&
        rotation.equals(camera.quaternion) && lens.equals(camera.projectionMatrix)) return false;
    last = time;
    model = parkedModel;
    light = period;
    terrain = shore;
    position.copy(camera.position);
    rotation.copy(camera.quaternion);
    lens.copy(camera.projectionMatrix);
    return true;
  };
}
