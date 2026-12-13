// Fixed views measure submitted geometry, not device frame rates.
import { Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { loadVenueModel } from '../src/rendering/authored-models.js';

function sample(scene, centre, category) {
  const details = category === 'detail';
  const camera = new PerspectiveCamera(66, 16/9, .1, 65000);
  if (details) camera.userData.renderHeight = 900;
  const frustum = new Frustum();
  let full = 0, trimmed = 0, views = 0, draws = 0;
  const sphere = new Sphere();
  for (const height of [2, 10, 30]) {
    for (let degree = 0; degree < 360; degree += 10) {
      camera.position.copy(centre);
      camera.position.y += height;
      camera.rotation.y = degree * Math.PI / 180;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      views++;
      scene.traverseVisible(mesh => {
        if (mesh.isLOD) mesh.update(camera);
        const g = mesh.geometry;
        const ranges = g?.userData.terrainRanges;
        const radius = mesh.userData.contactShade || (mesh.isInstancedMesh
          ? mesh.parent.parent?.userData.detailRadius : ranges?.detailRadius);
        if (category === 'field') {
          if (!mesh.isInstancedMesh || !mesh.parent.isLOD) return;
        } else if (category === 'large') {
          if (!mesh.isMesh || mesh.isInstancedMesh || !g.index || g.index.count < 3 * 18000) return;
        } else if (details ? !radius : mesh.isInstancedMesh || !mesh.material?.userData.relief) return;
        // Count the unpartitioned mesh only once under its original bounding sphere.
        if (category === 'relief' && !mesh.terrainStrip?.start) {
          if (!g.boundingSphere) g.computeBoundingSphere();
          if (frustum.intersectsSphere(sphere.copy(g.boundingSphere).applyMatrix4(mesh.matrixWorld))) full += g.index.count / 3;
        }
        if (!frustum.intersectsObject(mesh)) return;
        mesh.onBeforeRender(null, scene, camera, g);
        const triangles = Math.min(g.index.count - g.drawRange.start, g.drawRange.count) / 3;
        trimmed += triangles * (mesh.isInstancedMesh ? mesh.count : 1);
        if (triangles > 0) draws++;
        mesh.onAfterRender(null, scene, camera, g);
      });
    }
  }
  return category !== 'relief'
    ? { views, trianglesPerView: Math.round(trimmed/views), drawsPerView: +(draws/views).toFixed(2) }
    : { full, trimmed, savedPercent: (100 * (1 - trimmed/full)).toFixed(1) };
}

for (const name of ['biwa', 'fujikawa']) {
  const scene = await loadVenueModel(name + '-scenery');
  scene.updateMatrixWorld();
  const centre = new Vector3();
  if (name === 'fujikawa') scene.getObjectByName('DEM_runway').localToWorld(centre);
  const verge = name === 'biwa' ? new Vector3(157.98, 0, 72.83) : new Vector3(-16, 0, -410);
  console.log(name, {
    relief: sample(scene, centre, 'relief'),
    detail: sample(scene, verge, 'detail'),
    large: sample(scene, verge, 'large'),
    field: sample(scene, verge, 'field'),
  });
}
