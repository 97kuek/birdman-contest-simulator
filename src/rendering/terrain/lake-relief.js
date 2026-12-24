import { BufferAttribute } from 'three';

// Mean change in slope across the edges incident on a DEM sample. Use unit
// directions so the near and far survey grids give comparable ridge weights.
export function ridgeWeights(geometry) {
  const { position: p, normal: n } = geometry.attributes;
  const indices = geometry.index.array;
  const dx = new Float32Array(p.count), dy = new Float32Array(p.count), dz = new Float32Array(p.count);
  const degree = new Uint16Array(p.count);
  function edge(a, b) {
    const x = p.getX(b) - p.getX(a), y = p.getY(b) - p.getY(a), z = p.getZ(b) - p.getZ(a);
    const length = Math.sqrt(x*x + y*y + z*z);
    if (length < .001) return;
    dx[a] -= x/length; dy[a] -= y/length; dz[a] -= z/length;
    dx[b] += x/length; dy[b] += y/length; dz[b] += z/length;
    degree[a]++;
    degree[b]++;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i+1], c = indices[i+2];
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  const weights = new Int8Array(p.count);
  for (let i = 0; i < weights.length; i++) {
    const bend = dx[i]*n.getX(i) + dy[i]*n.getY(i) + dz[i]*n.getZ(i);
    weights[i] = Math.round(127 * Math.tanh(8 * bend / (degree[i] || 1)));
  }
  return new BufferAttribute(weights, 1, true);
}

export function prepareLakeRelief(group) {
  group.traverse(({ material, geometry }) => {
    if (!material?.userData.lakeHaze || !material.userData.relief || geometry.hasAttribute('ridge')) return;
    geometry.setAttribute('ridge', ridgeWeights(geometry));
  });
}

// Broad patches of shade stay attached to the terrain, including in the
// mirrored lake camera. Above the plain, light west-facing ridges warm up.
export function shadeLakeRelief(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      attribute float ridge;
      centroid varying vec3 slopeTint;
      centroid varying vec3 groundXYZ;`)
    .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 localGround = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        localGround = instanceMatrix * localGround;
        vMapUv += (localGround.xz - instanceMatrix[3].xz) / 3992.8;
      #endif
      vec3 ground = (modelMatrix * localGround).xyz;
      groundXYZ = ground;
      float hills = smoothstep(6., 65., ground.y);
      float west = dot(slopeNormal, terrainLight.xyz) - terrainLight.y;
      float exposure = clamp(west * 2.15 + .94 * ridge, -1., 1.);
      float day = smoothstep(.25, .5, terrainLight.w);
      vec3 tint = mix(vec3(.45,.61,.79), vec3(1.54,1.32,1.03), .5 + .5 * exposure);
      slopeTint = mix(vec3(1.), tint * exp2(.90 * exposure), hills * (.48 + .52 * day));`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      centroid varying vec3 slopeTint;
      centroid varying vec3 groundXYZ;
      float hillHash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
        q += dot(q,q.yzx + 19.19);
        return fract((q.x+q.y)*q.z);
      }
      float hillNoise(vec2 p) {
        vec2 t = smoothstep(vec2(0.),vec2(1.),fract(p));
        vec2 i = floor(p);
        return mix(mix(hillHash(i), hillHash(i + vec2(1.,0.)), t.x),
                   mix(hillHash(i + vec2(0.,1.)), hillHash(i + 1.), t.x), t.y);
      }`)
    .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 groundXZ = groundXYZ.xz;
      float cloud = hillNoise(groundXZ / 810.) * .68 + hillNoise(groundXZ / 283.) * .32;
      float shade = smoothstep(.28, .72, cloud);
      vec3 canopy = mix(vec3(.69,.79,.92),vec3(1.21,1.12,1.01), shade);
      // Resolve the tree line at a metre scale and roll it off below a pixel.
      float spacing = length(fwidth(groundXZ));
      float leaf = hillNoise(groundXZ * .44) + hillNoise(groundXZ * 1.1) * .5 - .75;
      float textureWeight = (1. - smoothstep(1.2, 4., spacing)) * smoothstep(6., 20., groundXYZ.y);
      // Sample across height as well as the plan so steep slopes retain
      // individual sunlit treetops instead of long vertical streaks.
      vec2 grove = groundXZ + groundXYZ.y * vec2(.61,-.47);
      float crown = hillNoise(grove*.216);
      float shadow = hillNoise(grove*.216 + vec2(.43,.29));
      float clusters = hillNoise(grove*.057);
      vec3 pine = mix(vec3(.48,.61,.59), vec3(1.09,1.03,.78),clusters);
      float volume = clamp(.88 + 1.36*(crown-shadow) + .94*leaf, .32, 1.6);
      diffuseColor.rgb *= slopeTint * canopy * mix(vec3(1.),pine*volume,textureWeight);`);
}
