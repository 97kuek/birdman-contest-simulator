import * as THREE from 'three';
import { terrainAssets, terrainMaterials } from './assets.js';
import { gradePhoto, parkGroundChunk } from './park-style.js';

let grainPromise;

// Start these alongside the GLB so a slow model parse doesn't delay terrain
// requests. Only the grain tile is shared between the two sites.
export async function loadGroundTextures(assets) {
  grainPromise ??= terrainAssets('terrain').texture('flatland-grain.webp').catch(error => {
    grainPromise = undefined;
    throw error;
  });
  const [grain, mask] = await Promise.all([grainPromise, assets.texture('flatland-mask.png')]);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.anisotropy = 8;
  mask.flipY = false;
  mask.anisotropy = 4;
  return { grain, mask };
}

// Sand, stones and cut grass share the existing grain atlas. One UV repeat spans
// grainScale metres in the Blender mesh, independent of camera movement.
function addCloseGrain(material, grain, scale) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  // Local axes stay fixed to the Blender surface at grazing viewing angles.
  const sand = material.userData.sourceImage === 'terrain/matsubara-sand-grain.webp';
  const grass = material.userData.sourceImage === 'fujikawa/mown-grass.webp';
  material.customProgramCacheKey = () => key + (sand ? '|matsubaraSand' : grass ? '|cutGrass' : '|closeGrain');
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    if(sand) {
      shader.vertexShader='varying float beachHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n beachHeight=position.y;');
      shader.fragmentShader='varying float beachHeight;\n'+shader.fragmentShader;
    }
    shader.uniforms.closeGrain = { value: grain };
    shader.uniforms.grainScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 grainUv;\nuniform float grainScale;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        grainUv = position.xz / grainScale;
        #ifdef USE_INSTANCING
          grainUv += fract(instanceMatrix[3].xz) + position.y * vec2(.52, .73) / grainScale;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 grainUv;\nuniform sampler2D closeGrain;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${sand ? `
          vec2 ripple=texture2D(closeGrain,grainUv*.19).rg-.5;
          float strand=beachHeight+.056*ripple.x+.012*sin(grainUv.y*1.3+grainUv.x*.47);
          float dry = smoothstep(.08,.75,strand);
          float swash=(1.-smoothstep(.004,.032,abs(strand-.033)))*smoothstep(-.14,.17,ripple.y);
          vec3 base = mix(vec3(.48,.31,.16),vec3(.97,.78,.47),dry);
          float tone = dot(diffuseColor.rgb,vec3(.3,.58,.12));
          diffuseColor.rgb = mix(diffuseColor.rgb,base*(.53+.59*tone),.64);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.79,.91,.82),.43*swash);
        ` : ''}
        vec2 dx = dFdx(grainUv), dy = dFdy(grainUv);
        // At grazing angles the far end of a pixel can cover several
        // centimetres while its width still resolves individual blades.
        // Fade by the geometric mean. Retain full gradients for filtering.
        float footprint = sqrt(abs(dx.x*dy.y - dx.y*dy.x));
        vec2 detailUv = mat2(.8,-.6,.6,.8) * grainUv * ${grass ? 'vec2(.94,.23)' : 'vec2(.37)'};
        vec2 detailDx = dFdx(detailUv), detailDy = dFdy(detailUv);
        if (footprint < .055) {
          vec3 grain = textureGrad(closeGrain, grainUv, dx, dy).rgb - .5;
          float contrast = dot(grain, vec3(.8,.43,1.55));
          if (footprint < .036) {
            vec3 flecks = textureGrad(closeGrain, detailUv, detailDx, detailDy).rgb - .5;
            float relief = dot(flecks, vec3(1.5,-1.1,1.2));
            contrast += relief * (1.0 - smoothstep(.005,.036,footprint));
          }
          float amount = 1.0 - smoothstep(.009,.055,footprint);
          diffuseColor.rgb *= clamp(1.0 + contrast * amount, .38, 1.85);
        }`);
  };
}

// The Blender material stores a north-up land-use mask and its footprint in metres.
// The three mask channels identify cultivated/playing fields, roads, and shingle.
// Lake relief grades its own photograph in shadeLakeRelief.
export function addFlatlandDetail(landscape, { grain, mask }) {
  for (const material of terrainMaterials(landscape)) {
    const spec = material.userData;
    if (spec.grainScale) addCloseGrain(material, grain, spec.grainScale);
    const matsubara = spec.sourceImage === 'terrain/matsubara.webp';
    const graded = (spec.flatlandMask || matsubara) && !(spec.relief && spec.lakeHaze);
    if (!spec.flatlandMask) {
      // Photographed roofs beside the beach.
      if (graded) gradePhoto(material, .6);
      continue;
    }
    const previous = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () => previousKey + '|flatland';
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      shader.uniforms.flatlandMask = { value: mask };
      shader.uniforms.surfaceGrain = { value: grain };
      shader.uniforms.fieldMetres = { value: new THREE.Vector2(...spec.flatlandSize) };
      shader.uniforms.fieldAxis = { value: new THREE.Vector2(...spec.flatlandAxis) };
      shader.uniforms.rowSpacing = { value: spec.flatlandRows };
      shader.uniforms.rowContrast = { value: spec.flatlandContrast };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float landViewDepth;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nlandViewDepth = -mvPosition.z;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          ${parkGroundChunk}
          uniform sampler2D flatlandMask, surfaceGrain;
          uniform vec2 fieldMetres, fieldAxis;
          uniform float rowSpacing, rowContrast;
          varying float landViewDepth;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Derivatives must be taken outside the divergent mask branches.
          vec2 uvDx = dFdx(vMapUv), uvDy = dFdy(vMapUv);
          // Paint bleached paving, bare soil and grass as flat summer fields.
          ${graded ? `diffuseColor.rgb = parkGround(diffuseColor.rgb, ${matsubara ? '.78' : '.66'}, 0.);` : ''}
          if (landViewDepth < 360.0) {
            vec3 landUse = textureGrad(flatlandMask, vMapUv, uvDx, uvDy).rgb;
            if (any(greaterThan(landUse, vec3(0.)))) {
              mat2 rows = mat2(fieldAxis.x,-fieldAxis.y,fieldAxis.y,fieldAxis.x);
              vec2 field = rows * (vMapUv * fieldMetres);
              vec2 dx = rows * (uvDx * fieldMetres), dy = rows * (uvDy * fieldMetres);
              vec2 pixel = abs(dx) + abs(dy);
              vec3 grains = textureGrad(surfaceGrain, field / 5.1, dx / 5.1, dy / 5.1).rgb - .5;
              mat2 patchScale = mat2(.8, -.6, .6, .8) / 24.7;
              vec3 patches = textureGrad(surfaceGrain, patchScale * field, patchScale * dx, patchScale * dy).rgb - .5;
              grains += patches * .55 * (1.0 - smoothstep(.65, 2.8, length(pixel)));
              float bands = cos(6.2831853 * field.x / rowSpacing + .20 * sin(field.y * .094))
                * (1.0 - smoothstep(.16, .49, pixel.x / rowSpacing));
              float landContrast = dot(landUse, vec3(grains.g * .86 + bands * rowContrast,
                grains.r * .75, grains.b * 1.2));
              diffuseColor.rgb *= 1.0 + landContrast * (1.0 - smoothstep(95.0, 360.0, landViewDepth));
            }
          }`);
    };
    material.needsUpdate = true;
  }
}
