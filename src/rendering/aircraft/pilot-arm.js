import { MathUtils, Vector3 } from 'three';

// Work in pilot coordinates. All aircraft use the same two-link solution,
// but each rig supplies its own bone axis and preferred elbow direction.
export function armSolver(axis, scaleToReach = false) {
  const reach = new Vector3(), elbow = new Vector3(), direction = new Vector3();
  function align(part, start, end) {
    direction.subVectors(end, start);
    if (scaleToReach) part.scale.z = direction.length() * .5 + .011;
    part.position.copy(start).lerp(end, .5);
    part.quaternion.setFromUnitVectors(axis, direction.normalize());
  }
  return (upper, lower, shoulder, wrist, bend, upperLength, lowerLength) => {
    reach.subVectors(wrist, shoulder);
    const d = reach.length();
    reach.divideScalar(d);
    const projection = MathUtils.clamp((d*d + upperLength**2 - lowerLength**2)/(2*d), 0, upperLength);
    bend.addScaledVector(reach, -bend.dot(reach)).normalize();
    elbow.copy(shoulder).addScaledVector(reach, projection)
      .addScaledVector(bend, Math.sqrt(Math.max(0, upperLength**2 - projection**2)));
    align(upper, shoulder, elbow);
    align(lower, elbow, wrist);
  };
}
