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
  const scale=.30;
  let changed=false;
  for(let i=0;i<p.count;i++){
    const y=p.getY(i);
    if(y<=65)continue;
    const x=p.getX(i), z=p.getZ(i), r=Math.hypot(x,z);
    const t=Math.min(1,Math.max(0,(r-6700)/12500));
    if(!t)continue;
    changed=true;
    const stretch=1+scale*t*t*(3-2*t);
    p.setY(i,65+(y-65)*stretch);
    // The vertical scale changes with distance. Include its derivative so
    // slopes stay consistently lit through the transition between ranges.
    const gradient=(y-65)*scale*6*t*(1-t)/(12500*r);
    const ny=n.getY(i)/stretch, nx=n.getX(i)-ny*gradient*x, nz=n.getZ(i)-ny*gradient*z;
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
      uniform vec4 ridgeLight;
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
      float hills = smoothstep(10., 65., ground.y);
      float west = dot(slopeNormal, terrainLight.xyz) - terrainLight.y;
      // A single DEM vertex can represent an entire grove. Keep the
      // light-facing slope but suppress point highlights on far peaks.
      float distant = smoothstep(600.,4200.,length(mvPosition.xyz));
      float exposure = clamp(west * mix(1.50,1.10,distant)
                            + mix(.42,.10,distant) * ridge, -1., 1.);
      relief = mix(relief,1.,hills * (.28+.48*distant));
      float planes = mix(exposure, smoothstep(-.38, .38, exposure) * 1.8 - .9, .25);
      vec3 summer = mix(vec3(.57,.76,.93), vec3(1.38,1.3,1.), .5 + .5 * planes) * exp2(.54 * planes);
      slopeTint = mix(vec3(1.), summer, hills * ridgeLight.w);`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      ${parkGroundChunk}
      centroid varying vec3 slopeTint;
      centroid varying vec3 groundXYZ;
      uniform vec4 ridgeLight;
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
    .replace('#include <map_fragment>', `
      // Grade the original ortho colours, then apply exposure once, after
      // all summer colours have been mixed in. Keep opacity untouched.
      diffuseColor.rgb = vec3(1.);
      #include <map_fragment>
      vec2 groundXZ = groundXYZ.xz;
      // Flat summer fields on the plain, deeper greens under the forest.
      float forest = smoothstep(10.,52.,groundXYZ.y);
      diffuseColor.rgb = parkGround(diffuseColor.rgb, .62 - .14 * forest, forest);
      if (ridgeLight.w == 0.) {
        // At night the valley fog separates silhouettes. No sun patches
        // or small painted highlights should survive on the mountains.
        float moon = clamp(parkLuma(diffuseColor.rgb), .06, .25);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.116 + .24*moon), forest);
      } else if (forest > 0.) {
        // Two broad tonal bands follow the contours. No individual trees
        // or high-frequency noise on sub-pixel ridges.
        float distanceToGround = distance(groundXYZ, cameraPosition);
        float distant = smoothstep(500.,3800.,distanceToGround);
        vec2 contour = groundXZ + vec2(.31,-.72)*groundXYZ.y;
        float cloud = hillNoise(groundXZ / 930.);
        float stand = smoothstep(.19,.84,hillNoise(contour / 239.));
        vec3 woods = mix(vec3(.042,.152,.116),vec3(.151,.313,.101),stand);
        woods *= clamp(.84 + parkLuma(diffuseColor.rgb),.88,1.13);
        woods = mix(woods,vec3(.068,.188,.133),.42*distant);
        diffuseColor.rgb = mix(diffuseColor.rgb,woods,forest*(.78+.12*ridgeLight.w));
        vec3 cloudShade = mix(vec3(.77,.84,.97),vec3(1.17,1.11,.99),smoothstep(.22,.77,cloud));
        diffuseColor.rgb *= slopeTint*mix(vec3(1.), cloudShade, forest*ridgeLight.w);
        // Far slopes lose contrast and saturation before the valley fog.
        float layer = smoothstep(1800., 15000., distanceToGround);
        vec3 airTone = vec3(parkLuma(diffuseColor.rgb)) * vec3(.86,1.,1.2) * 1.12;
        diffuseColor.rgb = mix(diffuseColor.rgb, airTone, .42 * layer * forest);
      }
      diffuseColor.rgb *= mix(diffuse, ridgeLight.rgb, forest);`);
}
