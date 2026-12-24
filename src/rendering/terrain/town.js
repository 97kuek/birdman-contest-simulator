import { Box3, Frustum, Matrix4, Vector3 } from 'three';
import { terrainMaterials } from './assets.js';

// Terrain, landmarks and nearby houses are already resident. Look just
// beyond the viewport for low-rise districts, one request at a time.
export function streamTown(tiles, landscape, load) {
  const materials = new Map(terrainMaterials(landscape).map(m => [m.name, m]));
  const pending = new Set(tiles.map(({ name, min, max }) => ({
    name, bounds: new Box3(new Vector3(...min), new Vector3(...max)), retry: 0,
  })));
  const frustum = new Frustum(), clip = new Matrix4(), margin = new Box3();
  let busy = false, next = -Infinity;
  return function update(camera, time) {
    if (busy || !pending.size || time < next) return;
    next = time + 200;
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let chosen, nearest = 1820;
    for (const tile of pending) {
      if (time < tile.retry) continue;
      const distance = tile.bounds.distanceToPoint(camera.position);
      if (distance >= nearest) continue;
      if (distance > 500 && !frustum.intersectsBox(margin.copy(tile.bounds).expandByScalar(80))) continue;
      chosen = tile;
      nearest = distance;
    }
    if (!chosen) return;
    busy = true;
    return load(chosen.name).then(group => {
      group.traverse(part => {
        part.layers.mask = landscape.layers.mask;
        if (!part.isMesh) return;
        const material = materials.get(part.material.name);
        if (!material) throw Error('Unknown town material: ' + part.material.name);
        part.material = material;
      });
      landscape.add(group);
      landscape.ceiling?.include(group);
      pending.delete(chosen);
    }).catch(error => {
      // Optional districts must never block a launch or cause a retry loop.
      console.warn('Could not load ' + chosen.name, error);
      chosen.retry = next + 15000;
    }).finally(() => { busy = false; });
  };
}
