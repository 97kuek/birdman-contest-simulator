// Spanwise lifting line for mirrored panels. Integrate sin(nθ)/sin(θ)
// against the elliptical load, sin²(θ)dθ, over each strip. The first
// mode gives uniform downwash and the second resolves the roll moment.
export function modalMean({ start, end, fraction }, halfSpan, n) {
  if (n === 1) return 1;
  const primitive = theta => Math.sin((n - 1) * theta) / (n - 1) - Math.sin((n + 1) * theta) / (n + 1);
  return (primitive(Math.acos(start / halfSpan)) - primitive(Math.acos(end / halfSpan))) / (Math.PI * fraction);
}

export const DEFAULT_MODES = 6;

// Precompute the Gram matrix K = Hᵀ diag(n) H / (π e AR).
// Input is panel circulation integrated across the span and normalised
// as V S_panel CL / S, in m/s. Left and right stations alternate.
export function liftingLine(panels, span, factor, modes = DEFAULT_MODES, slopes) {
  const count = panels.length;
  if (!Number.isInteger(modes) || modes < 1 || modes > 2 * count)
    throw new RangeError('Use between one mode and one per station');
  const rows = panels.map(() => new Float64Array(count * 2));
  for (let n = 1; n <= modes; n++) {
    const means = panels.map(panel => modalMean(panel, span / 2, n));
    const parity = n % 2 === 0 ? -1 : 1;
    for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
      const term = factor * n * means[i] * means[j];
      rows[i][2*j] += term;
      rows[i][2*j + 1] += parity * term;
    }
  }
  // Sherman-Morrison updates for (I + K D)^-1 K. D is a diagonal
  // approximation to -dg/dw at cruise. Restore paired rows for flight.
  if (slopes) {
    const matrix = rows.flatMap(row => [row, row.map((_, i) => row[i ^ 1])]);
    for (const [i, row] of matrix.entries()) {
      const d = slopes[i >> 1], gain = d / (1 + d * row[i]);
      const pivot = row.slice();
      for (const target of matrix) {
        const scale = gain * target[i];
        for (let j = 0; j < target.length; j++) target[j] -= scale * pivot[j];
      }
    }
  }
  return function downwash(g, out) {
    for (let i = 0; i < count; i++) {
      const row = rows[i];
      let left = 0, right = 0;
      // Pair the same terms in both sums for exact mirror symmetry.
      for (let j = 0; j < 2 * count; j += 2) {
        left += row[j] * g[j] + row[j + 1] * g[j + 1];
        right += row[j] * g[j + 1] + row[j + 1] * g[j];
      }
      out[2*i] = left;
      out[2*i + 1] = right;
    }
  };
}
