import { Vector3, MathUtils } from 'three';

// Fit an oblique view down the wing in the space above the picker. Both
// near and far tips must stay on screen even with the maximum dihedral.
// Fit the design envelope while editing, so dragging won't move the lens.
export function wingOverview(camera, target, span, width, height, usableHeight, editing, inset=0) {
  const compact = width < height;
  const margin = editing ? 34 : 18;
  const top = editing ? Math.max(inset,width<=980 ? 109 : 83) : compact && usableHeight>380 ? Math.max(110,usableHeight*.255) : 54;
  const bottom = usableHeight - (editing ? 32 : compact ? 15 : 27);
  if (compact && editing) {
    // Follow the long diagonal of the usable area, looking through the roof.
    // The shorter side by the tip is still wide enough for a fingertip.
    const slope=MathUtils.clamp((width-2*margin)/Math.max(90,bottom-top),.36,2);
    target.set(0,1.6,.1);
    camera.position.set(-1,0,-slope*.92).setLength(15);
    camera.position.y=33;
  } else if (compact) {
    target.set(-7.6,1.8,.3);
    camera.position.set(-16.8,5.1,-4.55);
  } else {
    target.set(0,1.75,.15);
    camera.position.set(-.055,editing?.265:.37,-1).setLength(12.35).add(target);
  }
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  let x1=Infinity, y1=Infinity, x2=-Infinity, y2=-Infinity;
  function include(x,y,z) {
    const p=new Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);
    const u=p.x / -p.z, v=p.y / -p.z;
    x1=Math.min(x1,u); x2=Math.max(x2,u);
    y1=Math.min(y1,v); y2=Math.max(y2,v);
  }
  for (const side of [-1,1]) {
    for (const y of [1.27,span > 28 ? 4.8 : 4.1]) {
      for (const z of [-.65,.65]) include(side*span/2,y,z);
    }
    include(0,.4,-2);
    include(side*2,2,6);
  }
  const focal = Math.min((width-2*margin)/(x2-x1),Math.max(85,bottom-top)/(y2-y1));
  camera.fov = MathUtils.radToDeg(2 * Math.atan(height/(2*focal)));
  camera.setViewOffset(width,height,focal*(x1+x2)/2,(height-top-bottom)/2-focal*(y1+y2)/2,width,height);
  camera.updateProjectionMatrix();
}
