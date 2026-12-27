export function wingFoldDirection(wing, side) {
  if (wing?.failedSide !== side && wing?.failedSide !== 'both') return 0;
  if (wing[side + 'Fold'] !== undefined) return wing[side + 'Fold'];
  return (wing[side + 'Moment'] < 0 ? -1 : 1) * (wing.foldFraction ?? 1);
}

// Each vertex stores aft, up, span, bend-up, twist-aft, twist-up, fold-span
// and fold-up, followed by the two independent downward-fold coefficients. These are the same linear morph coefficients used by the mesh.
export function wingContactTree(vertices) {
  vertices.sort((a, b) => a[2] - b[2]);
  function partition(start, end) {
    const min = Array(10).fill(Infinity), max = Array(10).fill(-Infinity);
    let children, points;
    // Small leaves bound the exact vertex scan near the water, especially on dense wings.
    if (end - start > 16) {
      const middle = Math.floor((start + end) / 2);
      children = [partition(start, middle), partition(middle, end)];
      for (let j = 0; j < 10; j++) {
        min[j] = Math.min(children[0].min[j], children[1].min[j]);
        max[j] = Math.max(children[0].max[j], children[1].max[j]);
      }
    } else {
      points = vertices.slice(start, end);
      for (const p of points) {
        for (let j = 0; j < 10; j++) {
          min[j] = Math.min(min[j], p[j]);
          max[j] = Math.max(max[j], p[j]);
        }
      }
    }
    return { min, max, children, points };
  }
  return partition(0, vertices.length);
}

export function projectHalfWing(tree, tip, twist, failed, pitch, bank, shape) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
  const folded = Math.abs(failed), foldX = failed < 0 ? 8 : 6, foldY = foldX + 1;
  const bottomX = -sb * cp, bottomY = cb * cp, bottomZ = -sp;
  const aftX = -sb * sp, aftY = cb * sp, aftZ = cp;
  let vertex;
  function visit(node) {
    const { min, max } = node;
    const minX = min[2] + folded * min[foldX], maxX = max[2] + folded * max[foldX];
    const minY = min[1] + tip * (tip < 0 ? max[3] : min[3]) + twist * (twist < 0 ? max[5] : min[5]) + folded * min[foldY];
    const maxY = max[1] + tip * (tip < 0 ? min[3] : max[3]) + twist * (twist < 0 ? min[5] : max[5]) + folded * max[foldY];
    const minZ = min[0] + twist * (twist < 0 ? max[4] : min[4]), maxZ = max[0] + twist * (twist < 0 ? min[4] : max[4]);
    const bottom = bottomX * (bottomX < 0 ? maxX : minX) + bottomY * (bottomY < 0 ? maxY : minY) + bottomZ * (bottomZ < 0 ? maxZ : minZ);
    const aft = aftX * (aftX < 0 ? minX : maxX) + aftY * (aftY < 0 ? minY : maxY) + aftZ * (aftZ < 0 ? minZ : maxZ);
    if (bottom >= shape.bottom + (shape.surface?.bound ?? 0) && aft <= shape.aft) return;
    if (node.children) {
      // For a height-only query start at the low end of the span.
      // Full hull queries preserve their original tie-breaking order.
      const first = shape.aft === Infinity && bottomX < 0 ? 1 : 0;
      visit(node.children[first]);
      visit(node.children[1 - first]);
      return;
    }
    for (const p of node.points) {
      const x = p[2] + folded * p[foldX], y = p[1] + tip * p[3] + twist * p[5] + folded * p[foldY], z = p[0] + twist * p[4];
      const previous = shape.bottom;
      includeVertex(shape, z, y, x, cp, sp, cb, sb);
      if (shape.bottom < previous) vertex = p;
    }
  }
  visit(tree);
  return vertex;
}

// Rigid and deformed vertices use the same CG projection and tie-breaking.
export function includeVertex(shape, z, y, x, cp, sp, cb, sb) {
  const up = y * cb - x * sb;
  const vertical = up * cp - z * sp, back = z * cp + up * sp;
  if (vertical < shape.bottom + (shape.surface?.bound ?? 0)) {
    lowerContact(shape, vertical, back, x * cb + y * sb);
  }
  if (back > shape.aft) {
    shape.aft = back;
    shape.tailSide = x * cb + y * sb;
  }
}

export function lowerContact(shape, vertical, aft, side) {
  const level = shape.surface?.at(aft, side) ?? 0;
  const clearance = vertical - level;
  if (clearance >= shape.bottom) return false;
  shape.bottom = clearance;
  shape.contactAft = aft;
  shape.contactSide = side;
  if (shape.surface) shape.contactLevel = level;
  return true;
}
