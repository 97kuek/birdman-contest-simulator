import * as THREE from 'three';
import { sceneAssetUrl } from '../asset-url.js';

// Each venue owns its files beneath the page URL (including on GitHub Pages).
export function terrainAssets(directory) {
  const loader = new THREE.TextureLoader();
  const url = name => sceneAssetUrl(directory + '/' + name);

  async function json(name) {
    const response = await fetch(url(name));
    if (!response.ok) throw new Error(`Terrain asset ${directory}/${name}: ${response.status}`);
    return response.json();
  }

  return { json, texture: name => loader.loadAsync(url(name)) };
}

// Meshes can share materials, so adjust each material just once.
export function terrainMaterials(landscape) {
  const materials = new Set();
  landscape.traverse(({ material }) => {
    if (material) materials.add(material);
  });
  return [...materials];
}

export function terrainLighting(landscape, nightTint) {
  const tint = new THREE.Color(nightTint);
  const materials = terrainMaterials(landscape);
  const colours = materials
    .filter(material => material.isMeshBasicMaterial)
    .map(material => [material.color, material.color.clone()]);
  // Use the same direction as the aircraft shadows, independently of camera
  // and reflection passes. Keep flat terrain at the photograph's exposure.
  const light = { value: new THREE.Vector4() };
  for (const material of materials) {
    if (!material.userData.relief) continue;
    const previous = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '|relief';
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      shader.uniforms.terrainLight = light;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec4 terrainLight;\nvarying float relief;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 localNormal = normal;
          #ifdef USE_INSTANCING
            mat3 basis = mat3(instanceMatrix);
            localNormal = basis * (normal / vec3(dot(basis[0],basis[0]),
              dot(basis[1],basis[1]), dot(basis[2],basis[2])));
          #endif
          vec3 slopeNormal = normalize(mat3(modelMatrix) * localNormal);
          float incidence = max(0.0, dot(slopeNormal, terrainLight.xyz));
          relief = 1.0 + terrainLight.w * (incidence - terrainLight.y);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float relief;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= relief;');
    };
  }
  return (night, direction) => {
    light.value.set(direction.x, direction.y, direction.z, night ? .24 : .56);
    for (const [color, daylight] of colours) {
      color.copy(daylight);
      if (night) color.multiply(tint);
    }
  };
}

// Exponential layer above the water/field plus a background aerosol fraction.
// Visual calibration in metres, not measured visibility at either venue.
const hazeProfiles = {
  lake: new THREE.Vector3(110, .18, 0),
  coast: new THREE.Vector3(950, .45, 1),
};

export function addTerrainHaze(site, material) {
  material.onBeforeCompile = shader => {
    shader.uniforms.hazeProfile = { value: hazeProfiles[site] };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 hazeProfile;\nuniform float fogDensity;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        #if defined(USE_FOG) && defined(FOG_EXP2)
          // Integrate exp(-height / scale) along the ray. The reflected
          // camera starts below the lake, where density stays at its maximum.
          float pathLength = length(mvPosition.xyz);
          float terrainY = (modelMatrix * vec4(transformed, 1.0)).y;
          float lo = min(terrainY, cameraPosition.y) / hazeProfile.x;
          float hi = max(terrainY, cameraPosition.y) / hazeProfile.x;
          float depth = hi - lo;
          float meanDensity = depth < .001 ? exp(-max(0., .5 * (lo + hi)))
            : (min(hi, 0.) - min(lo, 0.) + exp(-max(lo, 0.)) - exp(-max(hi, 0.))) / depth;
          float density = mix(meanDensity, 1., hazeProfile.y);
          vFogDepth = pathLength * density;
          if (hazeProfile.z > 0. && fogDensity > 0.) {
            // The coastal plain adds haze before the foothills. Combine
            // transmittances in optical depth, leaving one fog colour mix.
            float coast = .20 * smoothstep(1600., 6500., pathLength)
                        + .26 * smoothstep(6500., 28000., pathLength);
            float optical = vFogDepth * fogDensity;
            vFogDepth = sqrt(optical*optical - log(1. - coast * meanDensity)) / fogDensity;
          }
        #endif`);
  };
}
