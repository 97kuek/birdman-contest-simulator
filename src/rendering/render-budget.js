// Browser limits are a starting point, not a GPU benchmark. Never query the
// renderer name. Tune against actual render times after loading the course.
export function renderBudget(caps, mobile, device = {}) {
  const constrained = caps.maxTextureSize <= 4096 || caps.maxSamples < 2 ||
    device.deviceMemory <= 3 || device.hardwareConcurrency <= 3;
  const compact = mobile || constrained || caps.maxTextureSize <= 8192;
  const pixels = constrained ? 1_150_000 : mobile ? 1_900_000 : compact ? 2_300_000 : 4_600_000;
  return {
    compact, pixels,
    shadow: compact ? 1024 : 2048,
    reflection: constrained ? 192 : mobile ? 256 : compact ? 384 : 640,
    maxRatio: mobile ? 2.5 : 2,
    minRatio: constrained ? 1 : mobile ? 1.5 : 1,
    minPixels: constrained ? 680_000 : mobile ? 1_050_000 : compact ? 1_240_000 : 1_950_000,
    detail: constrained ? .68 : compact ? .88 : 1,
  };
}

// Only read completed queries. On unsupported browsers the CPU-side frame
// interval remains available. A context restore invalidates outstanding queries.
export function gpuClock(gl) {
  let ext, query, pending=false, active=false, frame=0;
  function reset() {
    ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    query=ext && gl.createQuery();
    pending=active=false;
  }
  reset();
  return {
    reset,
    begin() {
      if (!query || pending || ++frame%8) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
      active=true;
    },
    end() {
      if (!active) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      active=false;
      pending=true;
    },
    read() {
      if (!pending || !gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)) return;
      pending=false;
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return;
      return gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
    },
  };
}

// Change secondary passes before reducing the main 3D buffer. Delay recovery
// so a short light scene cannot cause repeated render-target allocations.
export function adaptiveQuality(budget, dpr) {
  let load=0, gpuLoad=0, stable=0, step=0;
  return function sample(ms,width,height,gpuMs) {
    if (ms>0 && ms<250) {
      // Missing timer samples are not fast frames. Count completed samples only.
      if (Number.isFinite(gpuMs)) gpuLoad = gpuMs > 25 ? gpuLoad+1 : 0;
      load = ms>36 ? load+1 : Math.max(0,load-1);
      stable = ms<24 && !(gpuMs>19) ? stable+1 : 0;
      const overloaded = load>=12 || gpuLoad>=3;
      if (overloaded || stable>=150) {
        step=Math.min(5,Math.max(0,step+(overloaded?1:-1)));
        load=gpuLoad=stable=0;
      }
    } else {
      load=gpuLoad=stable=0;
    }
    const area=Math.max(1,width*height);
    const max=Math.min(dpr,budget.maxRatio,Math.sqrt(budget.pixels/area));
    const min=Math.min(max,budget.minRatio,Math.sqrt(budget.minPixels/area));
    return {
      ratio:step===5 ? min : Math.max(min,max-.2*Math.max(0,step-1)),
      lodScale:budget.detail*(1-.085*step),
      mirrorInterval:step>2 ? 60 : step>0 ? 32 : 0,
    };
  };
}
