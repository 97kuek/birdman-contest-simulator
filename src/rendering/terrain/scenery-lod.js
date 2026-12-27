import { Box3, BufferGeometry, Color, Frustum, Group, InstancedMesh, LOD, Matrix4, Mesh, Sphere, Vector3 } from 'three';
import { contactShade, shadeRange } from './contact-shade.js';

// Maximum horizontal displacement / plant height in the wind shader.
export const maxFoliageLean = .32;

const viewMatrix = new Matrix4();
const position = new Vector3();
const transform = new Matrix4();
const colour = new Color();
const referenceHeight = 1440; // Used for distance-based raycasts and cameras without a render target.

const minPixels = 1.25;
const fieldBudget = { triangles: 24000, metres: 85 };
const detailBudget = { triangles: 4500, metres: 22 };

function projectionScale(camera, world) {
  const height = camera.userData.renderHeight ?? referenceHeight;
  return (camera.userData.lodScale ?? 1) * height * .5 * Math.abs(camera.projectionMatrix.elements[5]) * world.getMaxScaleOnAxis();
}

// Support corner along the view Z row, including mirrored cameras.
function nearestDepth(camera, matrix, { min, max }) {
  if (!camera.isPerspectiveCamera) return 1;
  const m = matrix.elements;
  const nearestZ = m[14] + m[2] * (m[2] > 0 ? max.x : min.x)
    + m[6] * (m[6] > 0 ? max.y : min.y) + m[10] * (m[10] > 0 ? max.z : min.z);
  return Math.max(.01, -nearestZ);
}

// The renderer calls LOD.update separately for the flight and reflection cameras.
// All placement buffers are static, so a nested lake pass cannot overwrite them.
class SceneryCell extends LOD {
  copy(source) {
    super.copy(source);
    this.bounds = source.bounds;
    this.cullBounds = source.cullBounds;
    this.instanceRadius = source.instanceRadius;
    this.error = source.error;
    return this;
  }

  update(camera) {
    viewMatrix.multiplyMatrices(camera.matrixWorldInverse, this.matrixWorld);
    const depth = nearestDepth(camera, viewMatrix, this.bounds);
    const pixelsPerMetre = projectionScale(camera, this.matrixWorld) / depth;
    // Long verges and rows of pines have very loose bounding spheres.
    // Clip their local boxes against this pass, including oblique reflections.
    const visible = this.instanceRadius * pixelsPerMetre >= minPixels
      && inView(camera, viewMatrix, this.cullBounds);
    const [near, far] = this.children;
    near.visible = visible && (!far || this.error * pixelsPerMetre > minPixels);
    const shade = near.children[0];
    if (shade?.userData.contactShade) shade.visible = depth < shadeRange;
    if (far) far.visible = visible && !near.visible;
  }
}

// The shore furnishings are authored directly in venue space. Unlike the
// survey fields they are already one batch per feature, so retain the buffers
// and only choose visibility for each camera (including the smaller mirror).
export function addShoreDetail(group, mesh, radius) {
  const source=mesh.isInstancedMesh ? mesh : mesh.geometry;
  source.computeBoundingBox();
  const cell=new SceneryCell();
  cell.bounds=cell.cullBounds=source.boundingBox;
  cell.instanceRadius=radius;
  cell.addLevel(mesh,0);
  group.add(cell);
}

function inView(camera, localToView, bounds) {
  clip.multiplyMatrices(camera.projectionMatrix, localToView);
  return frustum.setFromProjectionMatrix(clip).intersectsBox(bounds);
}

function splitField(source, indices, triangles, emit) {
  const elements = source.instanceMatrix.array;
  const bounds = new Box3();
  for (const i of indices) bounds.expandByPoint(position.fromArray(elements, i * 16 + 12));
  const width = bounds.max.x - bounds.min.x, length = bounds.max.z - bounds.min.z;
  // Split along the field's long axis. Long, thin shorelines need few draws;
  // stop splitting if a batch is already cheap or its instances are close together.
  const budget = source.geometry.userData.venueLod.detailRadius ? detailBudget : fieldBudget;
  if (indices.length < 2 || indices.length * triangles <= budget.triangles || Math.max(width, length) < budget.metres) {
    emit(indices);
    return;
  }
  const offset = width > length ? 12 : 14;
  indices.sort((a, b) => elements[a * 16 + offset] - elements[b * 16 + offset]);
  const middle = Math.ceil(indices.length / 2);
  splitField(source, indices.slice(0, middle), triangles, emit);
  splitField(source, indices.slice(middle), triangles, emit);
}

function partitionField(source) {
  const { geometry } = source;
  // Only the stone field gets mineral grain. Its Blender vertex-colour
  // material is also used for wood, reeds and tree bark elsewhere.
  const pebbles = source.userData.groundPads && !source.material.userData.flexHeight;
  const material = pebbles ? source.material.clone() : source.material;
  if (pebbles) Object.assign(material.userData, { grainScale: .23, relief: true });
  const detail = geometry.userData.venueLod;
  const attachShade = source.userData.groundPads && contactShade(source.userData.groundPads);
  let farGeometry;
  if (detail.indices) {
    farGeometry = new BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) farGeometry.setAttribute(name, attr);
    farGeometry.setIndex(detail.indices);
  }
  const field = new Group().copy(source, false);
  geometry.computeBoundingSphere();
  splitField(source, Array.from({ length: source.count }, (_, i) => i), geometry.index.count / 3, rows => {
    const cell = new SceneryCell();
    const near = new InstancedMesh(geometry, material, rows.length);
    near.castShadow = source.castShadow;
    near.receiveShadow = source.receiveShadow;
    let maxScale = 0;
    rows.forEach((row, i) => {
      source.getMatrixAt(row, transform);
      near.setMatrixAt(i, transform);
      maxScale = Math.max(maxScale, transform.getMaxScaleOnAxis());
      if (source.instanceColor) {
        source.getColorAt(row, colour);
        near.setColorAt(i, colour);
      }
    });
    near.computeBoundingBox();
    cell.cullBounds = near.boundingBox.clone();
    cell.bounds = near.boundingBox;
    cell.instanceRadius = (detail.detailRadius ?? geometry.boundingSphere.radius) * maxScale;
    cell.error = (detail.error ?? 0) * maxScale;
    const shade = attachShade?.(near);
    if (shade) cell.cullBounds.union(shade.boundingBox);
    if (material.userData.flexHeight) {
      // Bound the runway wind shader even at full lean, in cell coordinates.
      const maxRise = Math.max(0, geometry.boundingBox.max.y) * maxScale;
      cell.cullBounds.expandByScalar(maxFoliageLean * maxRise);
    }
    near.boundingSphere = cell.cullBounds.getBoundingSphere(new Sphere());
    if (shade) shade.boundingSphere = near.boundingSphere;
    cell.addLevel(near, 0);
    if (farGeometry) {
      const far = new InstancedMesh(farGeometry, material, 0);
      far.instanceMatrix = near.instanceMatrix;
      far.instanceColor = near.instanceColor;
      far.count = near.count;
      far.boundingSphere = near.boundingSphere;
      far.castShadow = near.castShadow;
      far.receiveShadow = near.receiveShadow;
      far.visible = false;
      cell.addLevel(far, cell.error * referenceHeight * .5 / minPixels);
    }
    field.add(cell);
  });
  source.parent.add(field);
  source.removeFromParent();
}

const frustum = new Frustum();
const clip = new Matrix4();
const rangeBounds = new Box3();

// Trim only invisible ends. Keeping gaps inside the visible span avoids
// extra draws. Recompute per pass, including the reflected lake camera.
function trimTerrain(_renderer, _scene, camera, geometry) {
  const { stride, bounds, detailRadius } = geometry.userData.terrainRanges;
  viewMatrix.multiplyMatrices(camera.matrixWorldInverse, this.matrixWorld);
  clip.multiplyMatrices(camera.projectionMatrix, viewMatrix);
  frustum.setFromProjectionMatrix(clip);
  const limit = detailRadius ? detailRadius * projectionScale(camera, this.matrixWorld) / minPixels : Infinity;
  function visible(i) {
    rangeBounds.min.fromArray(bounds, i * 6);
    rangeBounds.max.fromArray(bounds, i * 6 + 3);
    return frustum.intersectsBox(rangeBounds)
      && (!detailRadius || nearestDepth(camera, viewMatrix, rangeBounds) <= limit);
  }
  let { start, end } = this.terrainStrip;
  while (start < end && !visible(start)) start++;
  while (end > start && !visible(end - 1)) end--;
  const first = Math.min(geometry.index.count, start * stride);
  geometry.setDrawRange(first, Math.min(geometry.index.count, end * stride) - first);
}

function restoreTerrain(_renderer, _scene, _camera, geometry) {
  geometry.setDrawRange(0, Infinity);
}

// Views share both GPU buffers, including the index. Only the original
// mesh participates in picking and always exposes the full geometry there.
function partitionTerrain(mesh) {
  const { geometry, material } = mesh;
  const { bounds, blocksPerStrip = bounds.length / 6 } = geometry.userData.terrainRanges;
  const blocks = bounds.length / 6;
  for (let start = 0; start < blocks; start += blocksPerStrip) {
    const part = start ? new Mesh(geometry, material) : mesh;
    const end = Math.min(start + blocksPerStrip, blocks);
    part.terrainStrip = { start, end };
    part.onBeforeRender = trimTerrain;
    part.onAfterRender = restoreTerrain;
    if (blocksPerStrip >= blocks) continue;
    const box = new Box3();
    for (let i = start; i < end; i++) {
      box.expandByPoint(position.fromArray(bounds, i * 6));
      box.expandByPoint(position.fromArray(bounds, i * 6 + 3));
    }
    part.boundingSphere = box.getBoundingSphere(new Sphere());
    if (start) {
      part.raycast = () => {};
      part.layers.mask = mesh.layers.mask;
      part.renderOrder = mesh.renderOrder;
      part.receiveShadow = mesh.receiveShadow;
      part.castShadow = mesh.castShadow;
      mesh.add(part);
    }
  }
}

// Trunks and transparent needles are separate instance batches. Vary their
// shared frame before partitioning so the two levels and shadows agree.
function varyPines(boughs) {
  const layers=boughs.parent.children.filter(m=>m.isInstancedMesh && m.count===boughs.count);
  const shape=new Matrix4();
  for(let i=0;i<boughs.count;i++){
    boughs.getMatrixAt(i,transform);
    const x=transform.elements[12],z=transform.elements[14];
    const stand=Math.sin(.037*z+.068*x);
    const fan=Math.sin(2.41*x-.74*z), height=Math.cos(.81*x+1.13*z);
    shape.makeRotationY(.86*fan).scale({
      x:1+.14*fan-.07*stand, y:1+.112*height+.065*stand, z:1-.1*fan,
    });
    transform.multiply(shape);
    // A slight prevailing lean towards shore, anchored at the original root.
    transform.elements[4]+=(.052+.081*height)*transform.elements[5];
    colour.setRGB(.96+.12*stand+.14*fan,.98+.09*stand,1-.12*stand);
    for(const layer of layers){
      layer.setMatrixAt(i,transform);
      layer.setColorAt(i,colour);
    }
  }
}

export function prepareSceneryLod(scene) {
  const fields = [], terrain = [];
  scene.traverse(part => {
    if(part.isInstancedMesh && part.material.userData.sourceImage==='terrain/matsubara-pine-bough.png') varyPines(part);
    if (part.isInstancedMesh && part.geometry.userData.venueLod) fields.push(part);
    if (part.geometry?.userData.terrainRanges) terrain.push(part);
  });
  for (const mesh of terrain) partitionTerrain(mesh);
  for (const source of fields) partitionField(source);
}
