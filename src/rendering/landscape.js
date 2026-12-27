import { addFlatlandDetail, loadGroundTextures } from './terrain/flatland.js';
import { addTerrainHaze, terrainAssets, terrainMaterials } from './terrain/assets.js';
import { prepareLakeRelief } from './terrain/lake-relief.js';
import { addTreeCrowns, shoreShadows } from './terrain/shore-light.js';
import { sunDirection } from './lake.js';
import { addLakefrontBuildings, paintLakefrontFacades } from './terrain/lakeside-architecture.js';
import { addHarbour } from './terrain/harbour.js';
import { addHikone } from './terrain/hikone.js';
import { sceneryCeiling } from './camera-clearance.js';
import { phone } from './phone-profile.js';
import { streamTown } from './terrain/town.js';
import { loadVenueModel } from './authored-models.js';

/** Local metres relative to launch: east +X, south +Z, lake surface Y=0. */
export async function loadLandscape(compact = phone) {
  const tiles = compact && typeof __BIWA_TILES__ !== 'undefined' && __BIWA_TILES__;
  const scenery = tiles
    ? loadVenueModel('biwa-core-scenery').catch(() => loadVenueModel('biwa-scenery'))
    : loadVenueModel('biwa-scenery');
  const assets = terrainAssets('terrain');
  const [group, bounds, mask, landMask, ground, town] = await Promise.all([
    scenery, assets.json('bounds.json'),
    assets.texture('shallows.png'), assets.texture('land-mask.png'), loadGroundTextures(assets),
    assets.json('hikone.json').catch(() => []),
  ]);
  prepareLakeRelief(group);
  const foliage = addTreeCrowns(group, compact);
  const quayShade = addHarbour(group, foliage, compact);
  let photo;
  for (const material of terrainMaterials(group)) {
    if (material.userData.sourceImage === 'terrain/matsubara.webp') photo = material.map;
    if (material.userData.lakeHaze) addTerrainHaze('lake', material);
  }
  if (!photo) throw new Error('Biwa scenery is missing the Matsubara aerial photograph');
  group.userData.shallows = { photo, mask, bounds: bounds.shallows, landMask, landBounds: bounds.land };
  addFlatlandDetail(group, ground);
  shoreShadows(group, bounds.shallows, sunDirection, compact, quayShade);
  paintLakefrontFacades(group);
  addLakefrontBuildings(group, compact);
  addHikone(group, town, compact);
  group.ceiling = sceneryCeiling(group);
  if (tiles && group.userData.mobileCore) group.streamTown = streamTown(tiles, group, loadVenueModel);
  return group;
}
