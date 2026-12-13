export const WATER_DENSITY = 1000;

// Velocity components in horizontal heading axes, up, Euler rates and shaft spin.
// J maps generalized rates to one component of a wet point's velocity. Its
// transpose applies the reaction at the same point, including every moment arm.
export function waterPoint(x, up, z, cb, sb, cp, sp) {
  const h = up * cb - x * sb, side = x * cb + up * sb;
  const height = h * cp - z * sp, aft = z * cp + h * sp;
  return {
    height, aft, side,
    forward: [1, 0, 0, side * sp, -height, -side, 0],
    right: [0, 1, 0, h, 0, -aft, 0],
    vertical: [0, 0, 1, -side * cp, -aft, 0, 0],
  };
}

export function speedAt(row, rates) {
  const speed = row[0]*rates[0] + row[1]*rates[1] + row[2]*rates[2] +
    row[3]*rates[3] + row[4]*rates[4] + row[5]*rates[5];
  return rates.length === 7 ? speed + row[6]*rates[6] : speed;
}

// Freeze only the magnitude in quadratic drag. Solve all wet points together:
// (M + dt Σ k|Ju| JᵀJ) u' = M u + dt F. Even at very high entry speeds
// the drag work is non-positive. Reuse the symmetric lower triangle.
export function waterImpulse(inertia, dt) {
  if (inertia.length !== 6 && inertia.length !== 7) throw new RangeError('Expected body rates with optional shaft spin');
  const n = inertia.length, matrix = new Float64Array(n*n), rhs = new Float64Array(n);
  function reset(rates, damping) {
    matrix.fill(0);
    for (let i = 0; i < n; i++) {
      matrix[i*n+i] = inertia[i] * (1 + dt * damping[i]);
      rhs[i] = inertia[i] * rates[i];
    }
  }
  // Rigid-body coordinates always occupy the first six columns. Only
  // rotor loads also act directly on the optional seventh (shaft spin).
  function apply(row, resistance, force = 0) {
    face(row[0], row[1], row[2], row[3], row[4], row[5], resistance, force);
    if (n === 7 && row[6]) {
      const impulse = dt * row[6];
      rhs[6] += impulse * force;
      for (let j = 0; j < n; j++) matrix[6*n+j] += impulse * resistance * row[j];
    }
  }
  function face(a, b, c, d, e, f, resistance, force) {
    const u = dt*a, v = dt*b, w = dt*c, p = dt*d, q = dt*e, r = dt*f;
    rhs[0] += u*force;
    rhs[1] += v*force;
    rhs[2] += w*force;
    rhs[3] += p*force;
    rhs[4] += q*force;
    rhs[5] += r*force;
    if (resistance === 0) return;
    matrix[0] += u*resistance*a;
    matrix[n] += v*resistance*a;
    matrix[n+1] += v*resistance*b;
    matrix[2*n] += w*resistance*a;
    matrix[2*n+1] += w*resistance*b;
    matrix[2*n+2] += w*resistance*c;
    matrix[3*n] += p*resistance*a;
    matrix[3*n+1] += p*resistance*b;
    matrix[3*n+2] += p*resistance*c;
    matrix[3*n+3] += p*resistance*d;
    matrix[4*n] += q*resistance*a;
    matrix[4*n+1] += q*resistance*b;
    matrix[4*n+2] += q*resistance*c;
    matrix[4*n+3] += q*resistance*d;
    matrix[4*n+4] += q*resistance*e;
    matrix[5*n] += r*resistance*a;
    matrix[5*n+1] += r*resistance*b;
    matrix[5*n+2] += r*resistance*c;
    matrix[5*n+3] += r*resistance*d;
    matrix[5*n+4] += r*resistance*e;
    matrix[5*n+5] += r*resistance*f;
  }
  function solve(nonNegativeLast = false) {
    // Positive definite by construction. Eliminate into the lower triangle,
    // storing the factors below the diagonal for back substitution.
    for (let i = 0; i < n; i++) {
      const diagonal = matrix[i*n+i];
      rhs[i] /= diagonal;
      for (let j = i+1; j < n; j++) {
        const a = matrix[j*n+i];
        rhs[j] -= a * rhs[i];
        for (let k = i+1; k <= j; k++) matrix[j*n+k] -= a * matrix[k*n+i] / diagonal;
      }
    }
    // A one-way shaft constraint can be imposed before back substitution.
    if (nonNegativeLast && rhs[n-1] < 0) rhs[n-1] = 0;
    for (let i = n-1; i >= 0; i--) {
      for (let j = i+1; j < n; j++) rhs[i] -= matrix[j*n+i] / matrix[i*n+i] * rhs[j];
    }
    return rhs;
  }
  return { reset, apply, face, solve, rhs };
}

// Cut a rectangular strip by the local water plane. The two widths are
// vertical projections. Their sum has a trapezoidal area distribution.
export function submergedFraction(depth, span, chord) {
  const wide = Math.max(span, chord), narrow = Math.min(span, chord);
  if (!wide) return depth === 0 ? .5 : Number(depth > 0);
  const edge = .5 * (wide + narrow) - Math.abs(depth);
  if (edge <= 0) return Number(depth > 0);
  if (edge >= narrow) return .5 + depth / wide;
  const corner = edge * edge / (2 * wide * narrow);
  return depth < 0 ? corner : 1 - corner;
}
