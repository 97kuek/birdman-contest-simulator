import { addFlatlandDetail, loadGroundTextures } from './terrain/flatland.js';
import { addTerrainHaze, terrainAssets, terrainMaterials } from './terrain/assets.js';
import { loadVenueModel } from './authored-models.js';

/** Local metres relative to launch: east +X, south +Z, lake surface Y=0. */
export async function addLandscape(scene) {
  const assets = terrainAssets('terrain');
  const [group, bounds, mask, landMask, shoreRings, ground] = await Promise.all([
    loadVenueModel('biwa-scenery'), assets.json('bounds.json'),
    assets.texture('shallows.png'), assets.texture('land-mask.png'), assets.json('flight-shore.json'), loadGroundTextures(assets),
  ]);
  let photo;
  for (const material of terrainMaterials(group)) {
    if (material.userData.sourceImage === 'terrain/matsubara.webp') photo = material.map;
    if (material.userData.lakeHaze) addTerrainHaze('lake', material);
  }
  if (!photo) throw new Error('Biwa scenery is missing the Matsubara aerial photograph');
  group.userData.shoreRings = shoreRings;
  group.userData.shallows = { photo, mask, bounds: bounds.shallows, landMask, landBounds: bounds.land };
  addFlatlandDetail(group, ground);
  scene.add(group);
  return group;
}
