import { BufferAttribute } from 'three';
import { parkGroundChunk } from './park-style.js';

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

// A low camera compresses the western mountain ranges into a few pixels.
// Apply the same smooth profile across neighbouring survey tiles. The lake,
// shoreline, built-up plain and flight coordinates stay at survey height.
function shapeHorizon(g) {
  const {position:p,normal:n}=g.attributes;
  const scale=.42;
  let changed=false;
  for(let i=0;i<p.count;i++){
    const y=p.getY(i);
    if(y<=65)continue;
    const r=Math.hypot(p.getX(i),p.getZ(i));
    const t=Math.min(1,Math.max(0,(r-6700)/12500));
    if(!t)continue;
    changed=true;
    const stretch=1+scale*t*t*(3-2*t);
    p.setY(i,65+(y-65)*stretch);
    const ny=n.getY(i)/stretch, nx=n.getX(i), nz=n.getZ(i);
    const length=Math.hypot(nx,ny,nz)||1;
    n.setXYZ(i,nx/length,ny/length,nz/length);
  }
  if(!changed)return;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const ranges=g.userData.terrainRanges;
  if(ranges){
    const {bounds,stride}=ranges;
    for(let i=0;i<g.index.count;i++){
      const top=6*Math.floor(i/stride)+4;
      bounds[top]=Math.max(bounds[top],p.getY(g.index.getX(i)));
    }
  }
}

export function prepareLakeRelief(group) {
  group.traverse(({ material, geometry }) => {
    if (!material?.userData.lakeHaze || !material.userData.relief || geometry.hasAttribute('ridge')) return;
    shapeHorizon(geometry);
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
      centroid varying vec3 groundXYZ;
      centroid varying float parkDay;`)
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
      float exposure = clamp(west * 1.86 + .69 * ridge, -1., 1.);
      float day = smoothstep(.25, .5, terrainLight.w);
      parkDay = day;
      vec3 tint = mix(vec3(.39,.71,.96), vec3(1.56,1.43,1.02), .5 + .5 * exposure);
      // By day, split slopes into broad sunlit and shaded planes with a
      // green-blue shade instead of a deep navy one. Night is unchanged.
      float planes = mix(exposure, smoothstep(-.32, .32, exposure) * 1.8 - .9, .34);
      vec3 summer = mix(vec3(.55,.76,.93), vec3(1.42,1.35,1.), .5 + .5 * planes) * exp2(.6 * planes);
      slopeTint = mix(vec3(1.), mix(tint * exp2(.76 * exposure), summer, day), hills * (.48 + .52 * day));`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      ${parkGroundChunk}
      centroid varying vec3 slopeTint;
      centroid varying vec3 groundXYZ;
      centroid varying float parkDay;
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
      // Flat summer fields on the plain, deeper greens under the forest.
      float forest = smoothstep(14.,96.,groundXYZ.y);
      diffuseColor.rgb = parkGround(diffuseColor.rgb, .62 - .14 * forest, forest);
      float cloud = hillNoise(groundXZ / 810.) * .68 + hillNoise(groundXZ / 283.) * .32;
      float shade = smoothstep(.28, .72, cloud);
      vec3 canopy = mix(vec3(.69,.79,.92),vec3(1.21,1.12,1.01), shade);
      // Fade every noise octave before it reaches half a cycle per pixel,
      // so the canopy no longer shimmers while the camera moves.
      float spacing = length(fwidth(groundXZ));
      float leaf = (hillNoise(groundXZ * .44) - .5) * (1. - smoothstep(.18, .45, spacing * .44))
        + (hillNoise(groundXZ * 1.1) - .5) * .5 * (1. - smoothstep(.18, .45, spacing * 1.1));
      float textureWeight = (1. - smoothstep(3., 9., spacing)) * smoothstep(6., 20., groundXYZ.y);
      // Sample across height as well as the plan so steep slopes retain
      // individual sunlit treetops instead of long vertical streaks.
      vec2 grove = groundXZ + groundXYZ.y * vec2(.61,-.47);
      float groveStep = length(fwidth(grove));
      float crown = hillNoise(grove*.216);
      float shadow = hillNoise(grove*.216 + vec2(.43,.29));
      float clusters = hillNoise(grove*.057);
      vec3 pine = mix(vec3(.855,1.02,.765), mix(vec3(.51,.80,.75), vec3(1.20,1.24,.78),clusters),
        1. - smoothstep(.18, .45, groveStep * .057));
      float volume = clamp(.99 + .70*(crown-shadow)*(1. - smoothstep(.18, .45, groveStep * .216))
        + .34*leaf, .57, 1.37);
      // Beyond individual trees, read alternating spurs and gullies
      // through the forest. Filter the smaller scale on the far shore.
      vec2 contour = (groundXZ + vec2(.31,-.72)*groundXYZ.y)/185.;
      float stand = hillNoise(contour) + .43*hillNoise(2.7*contour)*(1.-smoothstep(19.,61.,spacing));
      vec3 wooded = mix(vec3(.44,.71,.86),vec3(1.26,1.26,.89),smoothstep(.23,1.07,stand));
      diffuseColor.rgb *= slopeTint * canopy * mix(vec3(1.),pine*volume,textureWeight)
        * mix(vec3(1.),wooded,forest);
      // Aerial perspective by day: farther ranges lose contrast toward a
      // pale blue-green, so overlapping ridges separate before the fog.
      float range = smoothstep(1800., 15000., distance(groundXYZ, cameraPosition)) * parkDay;
      vec3 airTone = vec3(parkLuma(diffuseColor.rgb)) * vec3(.86,1.,1.2) * 1.12;
      diffuseColor.rgb = mix(diffuseColor.rgb, airTone, .42 * range);`);
}
