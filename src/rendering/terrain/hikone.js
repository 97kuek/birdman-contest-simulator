import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { addTerrainHaze } from './assets.js';

// Beyond the detailed town, a roof and four walls are only a few pixels high.
// Share the geometry and draw just the districts entering either camera.
export function addHikone(group, footprints, compact) {
  const districts = new Map();
  for (const row of footprints) {
    const [x,z,width,length,height] = row;
    if (compact && height < 8 && width*length < 100) continue;
    const district = Math.floor(x/850)*100 + Math.floor(z/850);
    if (!districts.has(district)) districts.set(district, []);
    districts.get(district).push(row);
  }
  const shape = new BoxGeometry(1, 1, 1, 2, 1, 2);
  const surface = new MeshBasicMaterial();
  surface.name = 'Hikone distant roofs';
  addTerrainHaze('lake', surface);
  const haze = surface.onBeforeCompile;
  surface.onBeforeCompile = shader => {
    haze(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 frontage;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 dim = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        float across = dim.x > dim.z ? position.z : position.x;
        if (position.y > 0. && dim.y < 11.) {
          transformed.y += (1. - abs(across)*2.)*min(1.95,.18*min(dim.x,dim.z))/dim.y;
        }
        frontage = vec3(abs(normal.x)>.5 ? position.z*dim.z : position.x*dim.x,
          (.5-position.y)*dim.y,1.-abs(normal.y));`)
      .replace('#include <color_vertex>', `#include <color_vertex>
      vec3 facing = normalize(mat3(instanceMatrix) * normal);
      float light = max(0., dot(facing, vec3(-.87,.395,-.214)));
      vColor.rgb *= normal.y > .5 ? vec3(.29,.34,.43)
        : vec3(.58 + .60 * light) * (.76 + .48 * position.y);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 frontage;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 bay=frontage.xy/vec2(3.6,3.1);
        vec2 px=fwidth(bay);
        vec2 glass=1.-smoothstep(vec2(.31,.21)-px*.5,vec2(.31,.21)+px*.5+.001,abs(fract(bay)-.5));
        float windowArea=mix(glass.x*glass.y,.26,smoothstep(.28,.94,max(px.x,px.y)));
        diffuseColor.rgb*=mix(vec3(1.),vec3(.26,.37,.44),frontage.z*windowArea);`);
  };
  const matrix = new Matrix4(), shade = new Color();
  const palette = [0xe2dccc, 0xbdbbb4, 0xc0b19f, 0x929ba4, 0xd5c3b0, 0xc2c7c4];
  for (const rows of districts.values()) {
    const mesh = new InstancedMesh(shape, surface, rows.length);
    mesh.name = surface.name;
    rows.forEach(([x,z,width,length,height,angle,ground], i) => {
      // Extend foundations into sloping ground. Ground is in decimetres.
      matrix.makeRotationY(-angle * Math.PI / 180);
      matrix.scale({ x: width, y: height+3, z: length });
      matrix.setPosition(x, ground/10 + (height-3)*.5, z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, shade.setHex(palette[Math.abs(x + z) % palette.length]));
    });
    group.add(mesh);
  }
}
