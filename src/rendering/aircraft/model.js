import { cachedModel, loadVenueModel } from '../authored-models.js';

export const loadAircraftTemplate = cachedModel(async id => {
  const scene = await loadVenueModel('aircraft-' + id);
  const [root] = scene.children;
  root.traverse(part => {
    const data = part.userData;
    if (data.partName) part.name = data.partName;
    if (data.hidden) part.visible = false;
    if (part.isGroup && data.wingSide) {
      // glTF exposes a mesh with multiple materials as one mesh per primitive.
      for (const [i, child] of part.children.entries()) {
        Object.assign(child.userData, data);
        child.userData.partName = data.partName + (i ? '-film' : '');
      }
      part.name += '-panels';
    }
    if (!part.isMesh) return;
    part.castShadow = data.shadow !== 0 && !data.excludeFromHull;
    part.receiveShadow = true;
    part.renderOrder = data.renderLayer ?? 0;
    if (data.wingSide) part.frustumCulled = false;
    if (part.material.userData.depthWrite !== undefined) part.material.depthWrite = part.material.userData.depthWrite;
  });
  return root;
});

export function matchingParts(root, name) {
  return root.getObjectsByProperty('name', name)
    .sort((a, b) => a.userData.partIndex - b.userData.partIndex);
}
