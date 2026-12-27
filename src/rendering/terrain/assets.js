import * as THREE from 'three';
import { shadeLakeRelief } from './lake-relief.js';
import { sceneAssetUrl } from '../asset-url.js';

// Each venue owns its files beneath the page URL.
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
  const dawn = new THREE.Color(.79,.84,.95), dusk = new THREE.Color(1,.65,.52);
  const overcast = new THREE.Color(.56,.62,.68), exposure = new THREE.Color();
  const materials = terrainMaterials(landscape);
  const colours = materials
    .filter(material => material.isMeshBasicMaterial)
    .map(material => [material.color, material.color.clone()]);
  // Use the same direction as the aircraft shadows, independently of camera
  // and reflection passes. Keep flat terrain at the photograph's exposure.
  const light = { value: new THREE.Vector4() };
  // RGB lights distant woods, W controls the contrast of sun-facing folds.
  // The same uniforms are used for the lake reflection and the main camera.
  const ridgeLight = { value: new THREE.Vector4(1,1,1,1) };
  const litWindows = materials.filter(m => m.userData.warmWindows);
  const lodgeLights = materials.map(m => m.userData.lodgeLight).filter(Boolean);
  for (const material of materials) {
    if (material.userData.sourceImage === 'terrain/facades.jpg') {
      // The survey walls share vertices across corners. Derivatives give a
      // crisp normal for each wall without duplicating every footprint.
      const previous = material.onBeforeCompile;
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + '|facade';
      material.onBeforeCompile = function (shader, renderer) {
        previous.call(this, shader, renderer);
        shader.uniforms.terrainLight = light;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 street;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nstreet = (modelMatrix * vec4(transformed,1.)).xyz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec4 terrainLight; varying vec3 street;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 n = normalize(cross(dFdx(street), dFdy(street)));
            float exposure = dot(n, terrainLight.xyz);
            float diffuse = clamp(.67 + .65 * exposure, .42, 1.19);
            float ground = mix(.67, 1., smoothstep(0., 4., street.y));
            diffuseColor.rgb *= mix(vec3(.69,.8,.94),vec3(1.08,1.01,.92),diffuse) * ground * diffuse;`);
      };
      continue;
    }
    if (!material.userData.relief) continue;
    const previous = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    const lake = material.userData.lakeHaze;
    material.customProgramCacheKey = () => key + (lake ? '|lakeRelief' : '|relief');
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      shader.uniforms.terrainLight = light;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec4 terrainLight;\ncentroid varying float relief;')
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
        .replace('#include <common>', '#include <common>\ncentroid varying float relief;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= relief;');
      if (lake) {
        shader.uniforms.ridgeLight = ridgeLight;
        shadeLakeRelief(shader);
      }
    };
  }
  return (night, direction, rain=false) => {
    light.value.set(direction.x, direction.y, direction.z, rain ? .14 : night ? .24 : .56);
    // The aerial photograph, beach fabric and painted treetops don't receive
    // scene lights. Grade those from the same east/west sun as the hulls.
    exposure.setRGB(1,1,1);
    const sun = THREE.MathUtils.smoothstep(direction.y,.17,.38);
    if (night) exposure.copy(tint);
    else if (rain) exposure.copy(overcast);
    else exposure.lerp(direction.x>0 ? dawn : dusk, 1-sun);
    // Mountains have no artificial fill light from the lakeside streets.
    if (night) ridgeLight.value.set(tint.r*.31, tint.g*.34, tint.b*.47, 0);
    else ridgeLight.value.set(exposure.r, exposure.g, exposure.b, rain ? .19 : .64+.36*sun);
    for (const [color, daylight] of colours) {
      color.copy(daylight).multiply(exposure);
    }
    for (const glow of lodgeLights) glow.value=night ? 1.24 : 0;
    if (night) for (const material of litWindows) material.color.setRGB(19, 6.3, 1.6);
  };
}

// Exponential layer above the water/field plus a background aerosol fraction.
// Visual calibration in metres, not measured visibility at either venue.
const hazeProfiles = {
  lake: new THREE.Vector3(205, .27, 0),
  coast: new THREE.Vector3(950, .45, 1),
};

export function addTerrainHaze(site, material) {
  material.customProgramCacheKey = () => 'haze-' + site;
  material.onBeforeCompile = shader => {
    shader.uniforms.hazeProfile = { value: hazeProfiles[site] };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 hazeProfile;\nuniform float fogDensity;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        #if defined(USE_FOG) && defined(FOG_EXP2)
          // LAKE_DEFAULT
          // Integrate exp(-height / scale) along the ray. The reflected
          // camera starts below the lake, where density stays at its maximum.
          float pathLength = length(mvPosition.xyz);
          vec4 terrainPoint = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            terrainPoint = instanceMatrix * terrainPoint;
          #endif
          vec3 worldPoint = (modelMatrix * terrainPoint).xyz;
          float terrainY = worldPoint.y;
          float lo = min(terrainY, cameraPosition.y) / hazeProfile.x;
          float hi = max(terrainY, cameraPosition.y) / hazeProfile.x;
          float depth = hi - lo;
          float meanDensity = depth < .001 ? exp(-max(0., .5 * (lo + hi)))
            : (min(hi, 0.) - min(lo, 0.) + exp(-max(lo, 0.)) - exp(-max(hi, 0.))) / depth;
          float density = mix(meanDensity, 1., hazeProfile.y);
          vFogDepth = pathLength * density;
          if (hazeProfile.z == 0. && fogDensity > 0.) {
            // Two paths: mist in low valleys and thinner air above the lake.
            // Linear optical depth keeps the far slopes below fog saturation.
            float distanceKm = pathLength * .001;
            float valley = exp(-max(0.,terrainY)/165.);
            float mist = smoothstep(.22, 4., distanceKm) * (.032 + .36 * valley);
            float extinction = fogDensity * pathLength * (.12 + .25 * density);
            // The nearest slopes retain their colour. Haze accumulates beyond
            // the first range and separates overlapping ridges in the west.
            float farAir = .22 * smoothstep(9.,17.,distanceKm)
                         + .46 * smoothstep(20.,34.,distanceKm);
            vFogDepth = sqrt(mist + extinction + farAir) / fogDensity;
            // LAKE_SCATTER
          }
          if (hazeProfile.z > 0. && fogDensity > 0.) {
            // The coastal plain adds haze before the foothills. Combine
            // transmittances in optical depth, leaving one fog colour mix.
            float coast = .20 * smoothstep(1600., 6500., pathLength)
                        + .26 * smoothstep(6500., 28000., pathLength);
            float optical = vFogDepth * fogDensity;
            vFogDepth = sqrt(optical*optical - log(1. - coast * meanDensity)) / fogDensity;
          }
        #endif`);
    if (site !== 'lake') return;
    // Three's fog mix runs in output colour space. Express the extra
    // scattering as a relative tint so reflection targets follow the same sun.
    const varying = 'centroid varying vec3 lakeAir;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + varying)
      .replace('// LAKE_DEFAULT','lakeAir=vec3(1.);')
      .replace('// LAKE_SCATTER', `
        vec3 sight = (worldPoint-cameraPosition)/max(.1,pathLength);
        float glow = pow(max(0.,dot(sight,normalize(vec3(-.87,.395,-.214)))),7.);
        float daytime = smoothstep(.000065,.00008,fogDensity)*(1.-smoothstep(.00009,.00028,fogDensity));
        float layer = smoothstep(.1,6.,distanceKm);
        vec3 blue = mix(vec3(.58,.81,1.04),vec3(1.04,1.04,1.),valley);
        vec3 amber = vec3(1.58,1.15,.89);
        lakeAir = mix(vec3(1.),mix(blue,amber,glow),layer*daytime);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + varying)
      .replace('#include <fog_fragment>', `
        #if defined(USE_FOG) && defined(FOG_EXP2)
          float depthAir = fogDensity*vFogDepth;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor*lakeAir, 1.-exp(-depthAir*depthAir));
        #else
          #include <fog_fragment>
        #endif`);
  };
}
