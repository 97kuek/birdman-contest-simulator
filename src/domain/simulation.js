export const STEPS_PER_SECOND = 120;

export function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// Only numeric fields vary linearly. Commands and contact events are discrete.
export function interpolate(a, b, fraction, fields = Object.keys(a)) {
  const sample = {};
  for (const key of fields) {
    const x = a[key], y = b[key];
    sample[key] = Array.isArray(x)
      ? x.map((v, i) => v + fraction * (y[i] - v))
      : x + fraction * (y - x);
  }
  return sample;
}
