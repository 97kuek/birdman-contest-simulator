import { addFlatlandDetail, loadGroundTextures } from './terrain/flatland.js';
import * as THREE from 'three';
import { loadVenueModel } from './authored-models.js';
import { addTerrainHaze, terrainAssets } from './terrain/assets.js';

// Blender splits the asphalt along each paint outline. Keep the sharp
// boundary and weather both surfaces with one shared aggregate tile.
function addPavementGrain(material, grain, width) {
  material.onBeforeCompile = shader => {
    shader.uniforms.runwayWidth = { value: width };
    shader.uniforms.surfaceGrain = { value: grain };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 pavementMetres;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npavementMetres = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 pavementMetres;\nuniform sampler2D surfaceGrain;\nuniform float runwayWidth;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 aggregate = texture2D(surfaceGrain, pavementMetres / 3.8).rgb - .5;
        vec2 patchUV = mat2(.8, -.6, .6, .8) * pavementMetres / 15.7;
        float patches = texture2D(surfaceGrain, patchUV).r - .5;
        // Preserve paint contrast as the camera crosses a runway marking.
        float asphalt = 1.0 - step(.35, vColor.r);
        float exposed = dot(aggregate,vec3(1.25,.48,1.42));
        diffuseColor.rgb *= clamp(1.0 + mix(.26, 1.0, asphalt) * (exposed + .9 * patches), .39, 1.86);
        // Scuffed aggregate and dust at the shoulder. Preserve the surveyed
        // width and leave painted markings clear.
        float metres = runwayWidth*.5 - abs(pavementMetres.x);
        float edge = 1.0 - smoothstep(.0,.27,metres + .65*aggregate.g + .42*patches);
        diffuseColor.rgb += vec3(.079,.065,.038) * asphalt * edge;`);
  };
}

function addSurfaceDetail(material, { detail, turf, waterMask, grain, riverTime, lightDirection }) {
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.anisotropy = 8;
  material.onBeforeCompile = shader => {
    shader.uniforms.riverMask = { value: waterMask };
    shader.uniforms.riverTime = riverTime;
    shader.uniforms.riverLight = { value: lightDirection };
    shader.uniforms.riverGrain = { value: grain };
    shader.uniforms.grassDetail = { value: detail };
    shader.uniforms.turf = { value: turf };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 groundMetres;\nvarying vec3 surfaceToEye, surfaceLight;\nuniform vec3 riverLight;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        groundMetres = position.xz;
        // The DEM has its own origin and is rotated into the runway frame.
        surfaceToEye = (cameraPosition - (modelMatrix * vec4(transformed, 1.)).xyz) * mat3(modelMatrix);
        surfaceLight = riverLight * mat3(modelMatrix);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 groundMetres;\nvarying vec3 surfaceToEye, surfaceLight;\nuniform sampler2D grassDetail, turf, riverGrain;\nuniform sampler2D riverMask;\nuniform float riverTime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float grass = smoothstep(0.018, 0.085, sampledDiffuseColor.g - sampledDiffuseColor.b);
        // Carry the clipped grass tile past the thresholds. Use the
        // original photograph for the large-scale colour of the floodplain.
        vec2 detailUV = groundMetres * vec2(1., -1.);
        vec2 dx = dFdx(detailUV), dy = dFdy(detailUV);
        if (grass > 0.) {
          vec2 tile = vec2(4.2, 5.2);
          vec3 stems = textureGrad(turf, detailUV / tile, dx / tile, dy / tile).rgb;
          float patchValue = textureGrad(grassDetail, -detailUV.yx / 19.3, -dx.yx / 19.3, -dy.yx / 19.3).r;
          float variation = sRGBTransferOETF(vec4(patchValue)).r - .5;
          float cut = clamp(6.0 * (stems.g - .12), -.43, .65);
          diffuseColor.rgb *= mix(vec3(1.0),vec3(.72,.85,.48),grass);
          diffuseColor.rgb *= 1.0 + grass * (cut + .25 * variation);
        }
        float mask = texture2D(riverMask, vMapUv).r;
        if (mask > .01) {
          vec2 p = groundMetres;
          float t = riverTime;
          // Downstream chop plus shorter oblique ripples, in DEM metres.
          // Flow and slopes are visual estimates. Filter before the crests
          // become smaller than a pixel, also in the van's mirror.
          float pixel = length(abs(dx) + abs(dy));
          vec2 slope = vec2(.0);
          if (pixel < 1.5) {
            vec2 scale = vec2(.08,.25);
            vec2 broad = (p - vec2(.16,1.1)*t) * scale;
            vec2 dp = dx * vec2(1.,-1.), dq = dy * vec2(1.,-1.);
            slope = textureGrad(riverGrain, broad, dp*scale, dq*scale).rg - .5;
            slope *= vec2(.47,.84) * (1. - smoothstep(.15,1.5,pixel));
            if (pixel < .16) {
              mat2 turn = mat2(.49,.37,-.37,.49);
              vec2 fine = turn * (p - vec2(-.09,.77)*t);
              vec2 chop = textureGrad(riverGrain, fine, turn*dp, turn*dq).br - .5;
              slope += chop * (.44 * (1. - smoothstep(.015,.16,pixel)));
            }
          }
          vec3 n = normalize(vec3(slope.x,1.,slope.y));
          vec3 look = normalize(surfaceToEye);
          float grazing = pow(1. - clamp(dot(n,look),0.,1.), 5.);
          float sun = max(dot(n,normalize(look + surfaceLight)),0.);
          vec3 water = mix(vec3(.034,.10,.094),vec3(.34,.54,.64),grazing);
          water *= 1. + 1.5 * dot(slope,surfaceLight.xz);
          water += vec3(1.,.97,.86) * (.055 * pow(sun,24.) + .78 * pow(sun,240.));
          diffuseColor.rgb = mix(diffuseColor.rgb, water * diffuse, mask * .87);
        }`);
  };
}

export async function addFujikawaTerrain(scene, lightDirection) {
  const assets = terrainAssets('fujikawa');
  const [landscape, waterMask, ground] = await Promise.all([
    loadVenueModel('fujikawa-scenery'),
    assets.texture('river-water.png'), loadGroundTextures(assets),
  ]);
  const runway = landscape.children.find(part => part.userData.runway)?.userData.runway;
  if (!runway) throw new Error('Fujikawa model is missing the runway reference frame');
  const facility = new THREE.Group();
  facility.name = '富士川滑空場 RWY 36';
  facility.userData.runway = runway;
  facility.position.set(runway.southThreshold[0], 0, runway.southThreshold[1]);
  facility.rotation.y = -THREE.MathUtils.degToRad(runway.trueBearingDegrees);
  facility.add(landscape);
  const riverTime = { value: 0 };
  // GLB images have top-left UVs; the water mask follows the same convention.
  waterMask.flipY = false;
  waterMask.needsUpdate = true;
  let grass, turf;
  for (const layer of ['river', 'mountains', 'fuji']) {
    addTerrainHaze('coast', landscape.getObjectByName('DEM_' + layer).material);
  }
  const textures = new Set([waterMask, ground.grain, ground.mask]);
  landscape.traverse(part => {
    const m = part.material;
    // GLTFLoader resolves missing images to an untextured material.
    if (m?.userData.sourceImage && !m.map) throw new Error('Could not load ' + m.userData.sourceImage);
    if (m?.map) textures.add(m.map);
    if (m?.userData.sourceImage === 'fujikawa/grass-detail.webp') grass = m.map;
    if (m?.userData.sourceImage === 'fujikawa/mown-grass.webp') turf = m.map;
    // Blend a second sampling direction on the grass and gravel strips.
    if (m?.transparent && m.userData.tile) {
      m.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          vec2 secondary = mat2(0.81,-0.59,0.59,0.81) * vMapUv * 0.67 + vec2(.13,.67);
          diffuseColor *= mix(texture2D(map,vMapUv),texture2D(map,secondary),.44);`);
      };
    }
  });
  if (!grass || !turf) throw new Error('Fujikawa scenery is missing the grass tile');
  addSurfaceDetail(landscape.getObjectByName('DEM_runway').material, {
    detail: grass, turf, waterMask, grain: ground.grain, riverTime, lightDirection,
  });
  const pavement = landscape.getObjectByName('Pavement');
  addPavementGrain(pavement.material, ground.grain, runway.width);
  const trackShadow = preparePavement(landscape, lightDirection);
  addFlatlandDetail(landscape, ground);
  scene.add(facility);
  return { landscape, facility, riverTime, textures, trackShadow };
}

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
