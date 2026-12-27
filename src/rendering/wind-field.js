import * as THREE from 'three';
import { windGrid, WIND_OFFSET_ROW_STRIDE, WIND_GRID_SIZE } from '../domain/lake-breeze.js';

// One repeatable field for water and vegetation, in runway or platform metres.
const texture = new THREE.DataTexture(windGrid, WIND_GRID_SIZE, WIND_GRID_SIZE);
texture.minFilter = texture.magFilter = THREE.LinearFilter;
texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
texture.needsUpdate = true;

export function windUniforms() {
  return {
    localWindGrid: { value: texture }, localWind: { value: new THREE.Vector4() },
    windOffset: { value: -1 }, fieldTime: { value: 0 }, windCellMetres: { value: 1 },
  };
}

export function setWindField(uniforms, field, seconds, offset) {
  uniforms.windOffset.value = field ? offset : -1;
  if (!field) return;
  uniforms.localWind.value.set(field.head, field.cross, field.along, field.lateral);
  uniforms.fieldTime.value = seconds;
  uniforms.windCellMetres.value = field.cellMetres;
}

export const windFieldGLSL = `
uniform sampler2D localWindGrid;
uniform vec4 localWind; // incoming head/cross, along/lateral amplitudes, in platform axes
uniform float windOffset;
uniform float fieldTime;
uniform float windCellMetres;
vec3 windAtPoint(vec2 platform,float vertical){
  vec2 cell=(platform+localWind.yx*fieldTime)/windCellMetres+windOffset*vec2(1.,${WIND_OFFSET_ROW_STRIDE}.);
  vec2 f=fract(cell);
  vec2 uv=(floor(cell)+f*f*(3.-2.*f)+.5)/${WIND_GRID_SIZE}.0;
  vec3 disturbance=texture2D(localWindGrid,uv).rgb*2.-1.;
  return vec3(localWind.xy,0.)+vec3(localWind.zw,vertical)*disturbance;
}
vec2 windAtPoint(vec2 platform){
  return windAtPoint(platform,0.).xy;
}
`;
