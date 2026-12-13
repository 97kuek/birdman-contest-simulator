import { BufferGeometry, Float32BufferAttribute, InstancedMesh, MeshBasicMaterial } from 'three';

export const shadeRange = 7; // m

// A soft occlusion footprint per stone or grass crown. Dimensions come from
// the Blender prototype. Share the visible near mesh's placement buffer.
export function contactShade(pads) {
  const positions = [], uv = [], indices = [];
  for (const [x, z, radiusX, radiusZ] of pads) {
    const first = positions.length / 3;
    for (const [u, v] of [[-1,-1], [-1,1], [1,1], [1,-1]]) {
      positions.push(x + u*radiusX*1.55, .0015, z + v*radiusZ*1.55);
      uv.push(u, v);
    }
    indices.push(first, first+1, first+2, first, first+2, first+3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const material = new MeshBasicMaterial({ color: 0x170f06, transparent: true, depthWrite: false, fog: false });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 footprint;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        footprint = vec3(uv, 1. - smoothstep(2., ${shadeRange.toFixed(1)}, -mvPosition.z));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 footprint;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float shade = max(0., 1. - dot(footprint.xy, footprint.xy));
        diffuseColor.a *= .48 * shade * shade * footprint.z;`);
  };
  return near => {
    const shade = new InstancedMesh(geometry, material, 0);
    shade.instanceMatrix = near.instanceMatrix;
    shade.count = near.count;
    shade.computeBoundingBox();
    shade.renderOrder = 1; // Above the transparent grass strip.
    shade.userData.contactShade = true;
    shade.raycast = () => {};
    near.add(shade);
    return shade;
  };
}
