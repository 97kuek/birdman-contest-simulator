import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { windUniforms, setWindField } from './wind-field.js';
import { lakeSpray, MAX_WING_RINGS } from './lake-spray.js';
import { createSkyDome } from './sky.js';
import { atmosphere, waterField } from './lake-shaders.js';

export const lakeReflectionLayer = 1;
export const sunDirection = new THREE.Vector3(0.72,0.67,-0.24).normalize();

// Cover the full wing and propeller at contact resolution, independent of camera.
// Gradually widen cells outside that box, then extend the flat lake to the skyline.
function lakeAxis(extent, step) {
  const half = [];
  for (let i = 1; i <= Math.ceil(extent / step); i++) half.push(i * step);
  while (half.at(-1) < 70) {
    step *= 1.55;
    half.push(half.at(-1) + step);
  }
  half.push(180, 800, 5000, 58000);
  return [...half.map(x => -x).reverse(), 0, ...half];
}

function lakeGeometry(compact) {
  const step = compact ? .30 : .24;
  const x = lakeAxis(17, step), y = lakeAxis(4.8, step);
  const positions = [], widths = [], indices = [];
  const spacing = (axis, i) => Math.max(axis[i] - (axis[i-1] ?? axis[i]), (axis[i+1] ?? axis[i]) - axis[i]);
  for (let j = 0; j < y.length; j++) {
    for (let i = 0; i < x.length; i++) {
      positions.push(x[i], y[j], 0);
      widths.push(Math.max(spacing(x, i), spacing(y, j)));
      if (!i || !j) continue;
      const b = j * x.length + i, a = b - x.length;
      indices.push(a-1, a, b, b, b-1, a-1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('waveFootprint', new THREE.Float32BufferAttribute(widths, 1));
  geometry.setIndex(indices);
  return geometry;
}

export function addLakeAndSky(scene, compact = false) {
  const sky = createSkyDome(sunDirection, 0, 1.2);
  sky.layers.enable(lakeReflectionLayer);
  scene.add(sky);
  const water=new Reflector(lakeGeometry(compact),{
    textureWidth:compact ? 384 : 640,textureHeight:compact ? 288 : 480,multisample:0,
    shader:{name:'BiwaWater',uniforms:{
      windPlatform:{value:new THREE.Vector2()},
      waveClock:{value:0},tDiffuse:{value:null},color:{value:null},textureMatrix:{value:null},
      boatWake:{value:new THREE.Vector4()},wakeStrength:{value:0},
      impact:{value:new THREE.Vector3(0,0,-100)},impactDirection:{value:new THREE.Vector2(0,-1)},impactPower:{value:1},landMask:{value:null},landReady:{value:0},
      landBounds:{value:new THREE.Vector4(0,0,1,1)},shoreBounds:{value:new THREE.Vector4(0,0,1,1)},shoreReady:{value:0},shallowMask:{value:null},bottomPhoto:{value:null}},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float waveFootprint;
      uniform mat4 textureMatrix;
      varying vec3 vWorld;
      varying vec4 mirrorCoord;
      ${atmosphere}
      ${waterField}
      void main(){
        vWorld=(modelMatrix*vec4(position,1.)).xyz;
        // Coarse cells retain only the fragment detail.
        if(waveFootprint<maxWaveCell && windOffset>=0.) {
          vWorld.y+=waves(vWorld.xz,0.,waveFootprint).x;
        }
        mirrorCoord=textureMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec4 boatWake; // stern position and aft axis, world XZ
      uniform float wakeStrength;
      uniform int ringCount;
      uniform vec4 wingRings[${MAX_WING_RINGS}]; // XZ, age and local impact speed
      uniform sampler2D tDiffuse;
      uniform sampler2D bottomPhoto;
      uniform sampler2D landMask;
      uniform vec4 landBounds;
      uniform float landReady;
      varying vec3 vWorld;
      varying vec4 mirrorCoord;
      ${atmosphere}
      ${waterField}
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p=vWorld.xz, uv=shoreUV(p);
        vec2 landUV=vec2((p.x-landBounds.x)/(landBounds.z-landBounds.x),(landBounds.w-p.y)/(landBounds.w-landBounds.y));
        if(landReady>.5 && all(greaterThanEqual(landUV,vec2(0.))) && all(lessThanEqual(landUV,vec2(1.)))
           && texture2D(landMask,landUV).r>.98) discard;
        float shallow=shallowness(uv);
        vec3 eye=normalize(cameraPosition-vWorld);
        float dist=length(cameraPosition-vWorld);
        float pixel=max(length(dFdx(p)),length(dFdy(p)));
        vec3 wave=waves(p,shallow,pixel);
        vec3 n=normalize(vec3(-wave.y,1.,-wave.z));
        float facing=clamp(dot(n,eye),0.,1.);
        float fresnel=.021+.979*pow(1.-facing,5.);
        vec2 mirrorUV=mirrorCoord.xy/mirrorCoord.w;
        vec2 screenRight=vec2(viewMatrix[0][0],viewMatrix[2][0]);
        vec2 projectedSlopes=vec2(dot(n.xz,screenRight),dot(n.xz,normalize(eye.xz+vec2(.00001))));
        vec2 delta=projectedSlopes*vec2(.085,.22)*(1.-smoothstep(400.,2600.,dist));
        vec2 lookup=mirrorUV+delta;
        float edge=min(min(lookup.x,1.-lookup.x),min(lookup.y,1.-lookup.y));
        vec3 refl=texture2D(tDiffuse,clamp(lookup,0.,1.)).rgb;
        if(edge<.025) refl=mix(skyColor(reflect(-eye,n)),refl,smoothstep(0.,.025,edge));
        float mottling=noiseField(p*.012)*.65+noiseField(p*.003)*.35;
        vec3 deep=mix(vec3(.018,.065,.079),vec3(.031,.140,.149),mottling);
        vec3 scatter=deep*(.84+.34*max(dot(n,sunlight),0.));
        if(shallow>.001){
          // The mask uses bottom-left UVs; the shore's glTF image uses top-left UVs.
          vec2 bottomUV=clamp(uv+n.xz*.00012,0.,1.);
          vec3 imageColor=texture2D(bottomPhoto,vec2(bottomUV.x,1.-bottomUV.y)).rgb;
          scatter=mix(scatter,imageColor,shallow*.80);
        }
        if(nightScene>.5) scatter*=vec3(.24,.33,.46);
        vec3 water=mix(scatter,refl,fresnel);
        float gloss=mix(540.,110.,clamp(pixel*.8,0.,1.));
        float highlight=pow(max(dot(n,normalize(eye+sunlight)),0.),gloss);
        water+=mix(vec3(.95,.78,.52),vec3(.63,.78,.98),nightScene)*highlight*(.13+.50*(1.-facing));
        water=mix(water,mix(vec3(.52,.65,.71),vec3(.055,.085,.13),nightScene),1.-exp(-dist*.000065));
        if(wakeStrength>.01) {
          vec2 delta=p-boatWake.xy;
          float aft=dot(delta,boatWake.zw);
          if(aft>0. && aft<18.) {
            float across=abs(dot(delta,vec2(-boatWake.w,boatWake.z)));
            float width=.85+aft*.26;
            float arm=1.-smoothstep(.07,.38+pixel,abs(across-width));
            float prop=(1.-smoothstep(.12,1.+aft*.06,across))*exp(-aft*.22);
            float foam=(.45*arm+prop)*smoothstep(0.,1.,aft)*(1.-smoothstep(5.,18.,aft));
            water=mix(water,mix(vec3(.67,.83,.81),vec3(.20,.32,.41),nightScene),min(1.,foam*wakeStrength*(.4+.6*noiseField(p*3.))));
          }
        }
        if(impact.z>=0. && impact.z<6.){
          float age=impact.z;
          vec2 local=p-impact.xy;
          float side=dot(local,vec2(-impactDirection.y,impactDirection.x));
          float along=dot(local,impactDirection)-min(age*1.3,2.);
          vec2 delta=vec2(side,along*.62);
          float front=1.35*age;
          float extent=front+1.6;
          if(dot(delta,delta)<extent*extent){
            float streak=noiseField(p*5.+n.xz*1.7);
            float radius=length(delta)+.24*(streak-.5);
            float crest=radius-front;
            float foam=exp(-crest*crest/.025)+.65*exp(-radius*radius/(.15+age*.55));
            float detail=1.-smoothstep(.025,.09,pixel);
            float grain=.5;
            if(detail>0.) grain+=detail*(noiseField(p*21.+age*.7)-.5);
            float bubbles=smoothstep(.22,.84,grain*.72+streak*.28);
            float intensity=foam*impactPower*exp(-age*.75)*smoothstep(0.,.06,age);
            water=mix(water,mix(vec3(.74,.89,.86),vec3(.25,.36,.45),nightScene),min(.92,intensity)*bubbles);
          }
        }
        for(int i=0;i<ringCount;i++){
          vec4 ring=wingRings[i];
          vec2 offset=p-ring.xy;
          if(dot(offset,offset)>6.25) continue;
          float age=ring.z;
          float grain=noiseField(p*19.+age*.6);
          float radius=length(offset)+.14*(noiseField(p*6.)-.5);
          float crest=radius-1.35*age;
          float foam=.7*exp(-crest*crest/.018)+exp(-radius*radius/(.06+age*.5));
          float strength=min(1.,ring.w*.3)*(1.-smoothstep(.0,1.6,age))*smoothstep(.0,.04,age);
          vec3 bubbles=mix(vec3(.80,.94,.97),vec3(.25,.36,.45),nightScene);
          water=mix(water,bubbles,min(.92,foam*strength*grain));
        }
        gl_FragColor=vec4(water,1.);
        #include <colorspace_fragment>
      }`
    }
  });
  water.camera.layers.set(lakeReflectionLayer);
  water.camera.userData.renderHeight = water.getRenderTarget().height;
  water.getRenderTarget().texture.type=THREE.UnsignedByteType;
  water.rotation.order = 'YXZ';
  water.rotation.x = -Math.PI/2;
  scene.add(water);
  // Reflector clones its input. Share the atmosphere after construction.
  const uniforms = Object.assign(water.material.uniforms, sky.material.uniforms);
  Object.assign(uniforms, windUniforms());
  const spray = lakeSpray(compact);
  scene.add(spray.mesh);
  uniforms.wingRings = { value: spray.rings };
  uniforms.ringCount = { value: 0 };
  const stern=new THREE.Vector3(), aftAxis=new THREE.Vector3();
  return {
    setNight(night, direction) {
      uniforms.nightScene.value = night ? 1 : 0;
      uniforms.sunlight.value = direction;
      spray.mesh.material.color.setHex(night ? 0x8fabc0 : 0xd7f0ee);
    },
    setWake(origin, strength) {
      uniforms.wakeStrength.value = strength;
      if (strength <= .01) return;
      origin.getWorldPosition(stern);
      origin.getWorldDirection(aftAxis);
      aftAxis.y = 0;
      aftAxis.normalize();
      uniforms.boatWake.value.set(stern.x, stern.z, aftAxis.x, aftAxis.z);
    },
    touch(point, direction, sink, entry) {
      const power=THREE.MathUtils.clamp(.8+sink*.35,.8,2.2);
      uniforms.impact.value.set(point.x,point.z,0);
      uniforms.impactPower.value=power;
      uniforms.impactDirection.value.set(direction.x,direction.z);
      spray.touch(point, direction, entry);
    },
    setShallows({photo,mask,bounds,landMask,landBounds}){
      if(landMask && landBounds){
        uniforms.landMask.value=landMask;uniforms.landBounds.value.fromArray(landBounds);
        uniforms.landReady.value=1;
      }
      uniforms.shallowMask.value=mask;uniforms.bottomPhoto.value=photo;
      uniforms.shoreBounds.value.fromArray(bounds);uniforms.shoreReady.value=1;
    },
    update(camera, focus, { visualTime, waveClock, weather, fluctuation, angle, offset, age, splashes, platformYaw, heading }) {
      setWindField(uniforms, weather.field, waveClock, offset);
      uniforms.windPlatform.value.set(Math.cos(platformYaw),Math.sin(platformYaw));
      uniforms.waveClock.value = waveClock;
      uniforms.windRotation.value.set(Math.cos(angle),Math.sin(angle));
      uniforms.impact.value.z=age<7?age:-100;
      uniforms.ringCount.value = spray.update(age, uniforms.impactPower.value, splashes, platformYaw);
      uniforms.clockTime.value = visualTime;
      uniforms.meanWind.value = weather.lakeWindSpeed;
      uniforms.gust.value = fluctuation;
      water.position.set(focus.x, 0, focus.z);
      water.rotation.y = platformYaw - heading;
      sky.position.copy(camera.position);
    }
  };
}
