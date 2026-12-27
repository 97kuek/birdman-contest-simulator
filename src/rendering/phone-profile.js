// Sample once at startup. Rotation must not switch asset sets mid-flight.
export const phoneQuery = '(pointer: coarse) and (hover: none) and (max-width: 1000px) and ((max-width: 600px) or (max-height: 600px))';
export const phone = typeof matchMedia === 'function' && matchMedia(phoneQuery).matches;

// Only the 3D buffer changes. The DOM, flight clock and input remain at native
// resolution/rate. Ignore isolated stalls such as a shader compile or tab switch.
export function phoneResolution(pixelRatio) {
  let ratio, slow = 0, stable = 0;
  return function update(frameMs, width = 390, height = 844) {
    // Keep high density text crisp while capping total fill on large phones.
    const pixels = Math.max(1, width*height);
    const upper = Math.min(pixelRatio, 2.5, Math.sqrt(1900000 / pixels));
    const lower = Math.min(upper, 1.5, Math.sqrt(1050000 / pixels));
    ratio = Math.max(lower, Math.min(upper, ratio ?? upper));
    if (frameMs > 0 && frameMs < 800) {
      if (frameMs > 45) {
        slow++;
        stable = 0;
      } else {
        slow = Math.max(0, slow - 1);
        stable = frameMs < 38 ? stable + 1 : 0;
      }
      if (slow >= 12 || stable >= 100) {
        ratio = slow >= 12 ? Math.max(lower,ratio-.25) : Math.min(upper,ratio+.25);
        slow = stable = 0;
      }
    } else {
      slow = stable = 0;
    }
    return ratio;
  };
}

// The deck fills the close-up. Keep faces and gestures on every frame,
// refreshing the background reflection and shadow map at separate rates.
export function deckPasses() {
  let shadow = -Infinity, reflection = -Infinity;
  return (time, closeup) => {
    if (!closeup) {
      shadow = reflection = -Infinity;
      return null;
    }
    const shadows = time-shadow >= 48;
    // Stagger the two extra renders after the first frame, even at 20 fps.
    const mirror = time-reflection >= (shadows ? 150 : 100);
    if (shadows) shadow = time;
    if (mirror) reflection = time;
    return {shadows,mirror};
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

// Opt-in diagnostics only. Group rendered frame intervals by scene, without
// accumulating flight data, sending telemetry or adding an in-game overlay.
export function frameMonitor(report) {
  const intervals=new Float32Array(120);
  let stage, n=0, last;
  function flush() {
    if (n>=5) {
      const sorted=intervals.slice(0,n).sort();
      const average=sorted.reduce((sum,t)=>sum+t,0)/n;
      report({stage,frames:n,fps:Math.round(1000/average),p95ms:Math.round(sorted[Math.ceil(.95*n)-1]),
        over50ms:sorted.filter(t=>t>50).length});
    }
    n=0;
  }
  return (next,now)=>{
    if (!next || stage!==next || now-last>1000) flush();
    else if (now>last) {
      intervals[n++]=now-last;
      if (n===intervals.length) flush();
    }
    stage=next;
    last=now;
  };
}
