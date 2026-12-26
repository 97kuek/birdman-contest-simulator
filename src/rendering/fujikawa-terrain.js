import * as THREE from 'three';

// The asphalt is raised above the DEM in Blender to separate the surfaces.
// Keep the entire set together, with tyre, shoe and vehicle contact at y=0.
export function preparePavement(landscape, lightDirection) {
  const pavement = landscape.getObjectByName('Pavement');
  pavement.geometry.computeBoundingBox();
  const box = pavement.geometry.boundingBox;
  const centre = box.getCenter(new THREE.Vector3());
  landscape.position.y -= pavement.localToWorld(centre.clone()).y;

  const receiver = new THREE.PlaneGeometry(box.max.x - box.min.x, 1).rotateX(-Math.PI/2);
  const shadow = new THREE.Mesh(receiver, new THREE.ShadowMaterial({ opacity: .32,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  shadow.name = '滑走路面の影';
  shadow.receiveShadow = true;
  shadow.position.copy(centre);
  shadow.position.y += .001; // separate the overlay with logarithmic depth
  pavement.add(shadow);

  // Bound the orthographic shadow map on the ground. Its circumradius
  // stretches by at most 1 / sin(elevation). Allow for target height too.
  const slope = Math.hypot(lightDirection.x, lightDirection.z) / lightDirection.y;
  return (target, camera) => {
    const radius = Math.hypot(Math.max(-camera.left, camera.right), Math.max(-camera.bottom, camera.top));
    const extent = radius / lightDirection.y + Math.abs(target.y) * slope;
    const low = Math.max(box.min.z, target.z - extent);
    const high = Math.min(box.max.z, target.z + extent);
    shadow.visible = high > low;
    shadow.position.z = (low + high) / 2;
    shadow.scale.z = Math.max(0, high - low);
  };
}
