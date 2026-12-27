import { panelFixtures } from './panel-fixtures.js';
import { LOD, Vector3 } from 'three';
import { cachedModel, loadVenueModel } from '../authored-models.js';

const venueDetail = cachedModel(loadVenueModel);
const readDetail = (name, aircraftId) => name==='instrument-air-data' ? panelFixtures() :
  name==='instrument-gps' ? panelFixtures(true, aircraftId) : venueDetail(name);
const centre = new Vector3();
const retryDelayMs = 10000;

// Keep the screen on its original mount. Only the casing and its fasteners
// switch with projected size, independently for the eye and reflection passes.
export class InstrumentDetail extends LOD {
  constructor(housing, face, read = readDetail) {
    super();
    this.read = read;
    this.housing = housing;
    this.face = face;
    this.layers.mask = housing.layers.mask;
    this.userData.excludeFromHull = true;
    this.retryAt = 0;
    this.addLevel(housing, 0);
    face.geometry.computeBoundingSphere();
    this.diameter = 2 * face.geometry.boundingSphere.radius;
  }

  update(camera) {
    centre.setFromMatrixPosition(this.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const depth = camera.isPerspectiveCamera ? -centre.z : 1;
    const height = camera.userData.renderHeight ?? 1080;
    const pixels = depth > 0 ? this.diameter * this.matrixWorld.getMaxScaleOnAxis()
      * height * .5 * Math.abs(camera.projectionMatrix.elements[5]) / depth : 0;
    // A projected circle around the panel bounds the area worth streaming.
    const ndc = centre.applyMatrix4(camera.projectionMatrix);
    const margin = pixels / height;
    const close = pixels >= 64 && Math.abs(ndc.y) <= 1 + margin
      && Math.abs(ndc.x) <= 1 + margin / (camera.aspect || 1);
    this.face.visible = pixels >= 6;
    this.housing.visible = !close || !this.detail;
    if (this.detail) this.detail.visible = close;
    else if (close && !this.pending && performance.now() >= this.retryAt) this.pending = this.load();
  }

  async load() {
    try {
      const { detailAsset, aircraftId } = this.housing.userData;
      const scene = await this.read(detailAsset, aircraftId);
      this.detail = scene.clone();
      this.detail.traverse(part => {
        // A broader satin highlight keeps the recessed screw heads visible
        // from the pilot eye even when the sky probe reflects dark water.
        if (part.material?.name.startsWith('Fastener')) {
          part.material = part.material.clone();
          part.material.roughness = .45;
          part.material.metalness = .48;
        }
        part.castShadow = false;
        part.layers.mask = this.layers.mask;
      });
      this.detail.visible = false;
      this.add(this.detail);
    } catch {
      // The screen and simple housing remain operational even when offline.
      this.retryAt = performance.now() + retryDelayMs;
    } finally {
      this.pending = null;
    }
  }
}
