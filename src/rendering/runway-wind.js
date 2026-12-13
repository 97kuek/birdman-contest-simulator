import * as THREE from 'three';
import { WEATHER, windAt, RUNWAY_WIND } from '../domain/weather.js';
import { maxFoliageLean } from './terrain/scenery-lod.js';
import { terrainMaterials } from './terrain/assets.js';
import { windUniforms, setWindField, windFieldGLSL } from './wind-field.js';

// The clumps are instanced directly in runway space. Bend after applying
// instance yaw and scale so neighbouring stems agree on the wind direction.
const bend = `
  #include <project_vertex>
  #ifdef USE_INSTANCING
    float tip = clamp(position.y / flexHeight, 0., 1.);
    float nearField = 1. - smoothstep(35., 100., -mvPosition.z);
    if (tip > 0. && nearField > 0.) {
      vec2 wind = windAtPoint(instanceMatrix[3].xz * vec2(1., -1.));
      if (windOffset >= 0.) {
        // Sample at the tip height above the local roots, not runway datum.
        float height = flexHeight * length(instanceMatrix[1].xyz);
        wind *= log(1. + height / ${RUNWAY_WIND.z0}) * ${RUNWAY_WIND.scale};
      }
      float speed2 = dot(wind, wind);
      float lean = ${maxFoliageLean} * speed2 / (3. + speed2) * nearField * tip;
      vec2 drift = vec2(-wind.y, wind.x) * inversesqrt(max(.0001, speed2)) * lean;
      vec3 delta = vec3(drift.x, -.5 * lean * lean, drift.y) * position.y * instanceMatrix[1].y;
      mvPosition.xyz += mat3(modelViewMatrix) * delta;
      gl_Position = projectionMatrix * mvPosition;
    }
  #endif`;

function bendFoliage(material, uniforms) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|wind';
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms, { flexHeight: { value: material.userData.flexHeight } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float flexHeight;\n' + windFieldGLSL)
      .replace('#include <project_vertex>', bend);
  };
}

export function createRunwayWind(landscape) {
  const uniforms = windUniforms();
  for (const material of terrainMaterials(landscape)) {
    if (material.userData.flexHeight) bendFoliage(material, uniforms);
  }
  let pivot;
  landscape.traverse(part => { if (part.userData.windBearing) pivot = part; });
  const cloth = pivot.children.find(child => child.userData.windSpeedsMps);
  const speeds = cloth.userData.windSpeedsMps;
  const bands = [];
  cloth.traverse(part => {
    if (part.morphTargetInfluences) bands.push(part.morphTargetInfluences);
  });
  const mast = landscape.worldToLocal(pivot.getWorldPosition(new THREE.Vector3()));
  // The windsock stands below the runway datum on the floodplain.
  const base = landscape.worldToLocal(pivot.parent.getWorldPosition(new THREE.Vector3()));
  const site = { right: mast.x, forward: -mast.z, height: mast.y - base.y, windSurface: 'runway', gustOffset: 0 };

  return function update(mode, sample) {
    const time = sample.windTime ?? sample.t ?? 0;
    site.gustOffset = sample.gustOffset ?? 0;
    const { headwind, crosswind = 0 } = windAt(mode, site, time);
    const { field } = WEATHER[mode];
    setWindField(uniforms, field, time, site.gustOffset);
    if (!field) uniforms.localWind.value.set(headwind, crosswind, 0, 0);
    // Local -Z follows the air downstream. Interpolate adjacent Blender
    // shapes only. The unloaded, hanging sleeve is the zero-weight basis.
    const speed = Math.hypot(headwind, crosswind);
    pivot.rotation.y = speed ? Math.atan2(crosswind, -headwind) : 0;
    let i = 0;
    while (i < speeds.length - 2 && speed > speeds[i + 1]) i++;
    const weight = Math.min(1, (speed - speeds[i]) / (speeds[i + 1] - speeds[i]));
    for (const band of bands) {
      band.fill(0);
      if (i) band[i - 1] = 1 - weight;
      band[i] = weight;
    }
  };
}
