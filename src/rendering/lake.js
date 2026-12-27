import { distanceInk } from './distance-course.js';
import * as THREE from 'three';
import { createDrizzle } from './drizzle.js';
import { phone } from './phone-profile.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { windUniforms, setWindField } from './wind-field.js';
import { entryFan } from './entry-fan.js';
import { lakeSpray, MAX_WING_RINGS } from './lake-spray.js';
import { createSkyDome } from './sky.js';
import { atmosphere, waterField } from './lake-shaders.js';

export const lakeReflectionLayer = 1;
export const sunDirection = new THREE.Vector3(-.87, .395, -.214).normalize();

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

export function addLakeAndSky(scene, compact = false, reflectionWidth = phone ? 256 : compact ? 384 : 640) {
  const drizzle=createDrizzle(scene,phone||compact);
  const sky = createSkyDome(sunDirection, 0, 1.2);
  sky.layers.enable(lakeReflectionLayer);
  scene.add(sky);
  const water=new Reflector(lakeGeometry(compact),{
    textureWidth:reflectionWidth,textureHeight:reflectionWidth*.75,multisample:0,
    shader:{name:'BiwaWater',uniforms:{
      windPlatform:{value:new THREE.Vector2()},
      waveClock:{value:0},tDiffuse:{value:null},color:{value:null},textureMatrix:{value:null},
      boatWake:{value:new THREE.Vector4()},wakeStrength:{value:0},
      impact:{value:new THREE.Vector3(0,0,-100)},impactDirection:{value:new THREE.Vector2(0,-1)},impactPower:{value:1},landMask:{value:null},landReady:{value:0},
      landBounds:{value:new THREE.Vector4(0,0,1,1)},shoreBounds:{value:new THREE.Vector4(0,0,1,1)},shoreReady:{value:0},shallowMask:{value:null},bottomPhoto:{value:null}},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #include <shadowmap_pars_vertex>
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
          vec3 flow;
          vWorld.y+=waves(vWorld.xz,0.,waveFootprint,flow).x;
        }
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vDirectionalShadowCoord[0]=directionalShadowMatrix[0]*vec4(vWorld,1.);
        #endif
        mirrorCoord=textureMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      #include <packing>
      #include <shadowmap_pars_fragment>
      #define WATER_EDGE
      #define FRAGMENT_SKY
      uniform vec4 boatWake; // stern position and aft axis, world XZ
      uniform float wakeStrength;
      uniform vec3 runout;
      uniform float courseWind;
      uniform float skim;
      uniform vec4 wingWash; // drag relief, track and wind drift, ground speed, bank bias
      uniform vec4 foil; // wing right axis, projected semi-span and clearance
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
      ${distanceInk}
      vec2 ripple(vec2 uv) {
        vec2 cell=floor(uv), f=fract(uv);
        vec2 w=f*f*(3.-2.*f);
        float a=hash(cell), b=hash(cell+vec2(1.,0.));
        float c=hash(cell+vec2(0.,1.)), d=hash(cell+1.);
        return 6.*f*(1.-f)*vec2(mix(b-a,d-c,w.y),mix(c-a,d-b,w.x));
      }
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
        vec3 flow;
        vec3 wave=waves(p,shallow,pixel,flow);
        // Three independent ripple scales. Resolve highlights using the
        // geometric mean: a grazing footprint can still resolve crests.
        float across=sqrt(max(.0000001,abs(dFdx(p.x)*dFdy(p.y)-dFdx(p.y)*dFdy(p.x))));
        vec2 drift=windDirection(vec2(.906,.423));
        vec2 st=vec2(dot(p,drift),dot(p,vec2(-drift.y,drift.x)));
        // Long, downwind lanes in the reflected sky. Advect their texture
        // on the mean wind, avoiding UV shear as a gust changes direction.
        // Gusts only affect the slope and contrast; height stays physical.
        float speed=length(flow.xy);
        float moving=clockTime*smoothstep(0.,.5,meanWind);
        float breeze=smoothstep(0.,1.5,speed)*.65+.35*smoothstep(0.,.55,speed);
        // The contact clock follows replay and the trial's wind time offset.
        float advection=clockTime==0.?0.:waveClock;
        vec2 patchCoord=(st-vec2(advection*meanWind,0.))*vec2(.064,.15);
        float windPatch=.67*noiseField(patchCoord)+.33*noiseField(patchCoord.yx*2.27);
        float lanes=smoothstep(.20,.77,windPatch)*(1.-smoothstep(.35,2.,across));
        float textureStrength=mix(.69,1.21,lanes);
        st+=.11*vec2(noiseField(st*.91),noiseField(st*.53));
        vec2 chop=ripple(st*vec2(.74,.38)-vec2(moving*.61,0.))*.046
                 +ripple(st*vec2(3.83,2.37)-vec2(moving*1.24,moving*.14))*.065*(1.-smoothstep(.09,.36,across))
                 +ripple(st*vec2(16.6,11.3)-vec2(moving*3.81,-moving*.6))*.078*(1.-smoothstep(.016,.09,across));
        chop*=breeze*textureStrength*(1.-smoothstep(.36,1.6,across));
        vec2 patchAxis=flow.xy/max(.08,speed);
        vec2 slope=wave.yz+patchAxis*chop.x+vec2(-patchAxis.y,patchAxis.x)*chop.y;
        if(rainScene>.5 && across<.12){
          // Staggered impacts in world space. Perturb reflection normals
          // only, never the physical water contact used by the solver.
          vec2 grid=p*2.6;
          vec2 cell=floor(grid);
          // Leave quiet intervals between drops without slowing each ripple.
          float cycle=.48*clockTime+hash(cell);
          float age=min(1.,fract(cycle)*3.);
          cell+=floor(cycle);
          vec2 offset=fract(grid)-.35-.30*vec2(hash(cell+8.),hash(cell-11.));
          float radius=length(offset);
          float q=radius-.33*age;
          float ring=sin(q*126.)*exp(-q*q*490.)*(1.-age);
          slope+=offset/max(.004,radius)*ring*.057*(1.-smoothstep(.014,.12,across));
        }
        slope*=mix(.78,.84,rainScene);
        vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
        float facing=clamp(dot(n,eye),0.,1.);
        // Retain the brighter reflection on the still side of a wind line.
        // Roughness also grows across a pixel at grazing incidence.
        float grazing=clamp(facing+(.195+.063*lanes)*breeze*textureStrength,0.,1.);
        float fresnel=.028+.75*pow(1.-grazing,4.);
        vec2 mirrorUV=mirrorCoord.xy/mirrorCoord.w;
        vec2 screenRight=vec2(viewMatrix[0][0],viewMatrix[2][0]);
        vec2 projectedSlopes=vec2(dot(n.xz,screenRight),dot(n.xz,normalize(eye.xz+vec2(.00001))));
        vec2 lookup=mirrorUV+projectedSlopes*vec2(.105,.26)*(1.-smoothstep(350.,1800.,dist));
        float edge=min(min(lookup.x,1.-lookup.x),min(lookup.y,1.-lookup.y));
        vec3 refl=texture2D(tDiffuse,clamp(lookup,0.,1.)).rgb;
        if(edge<.025) refl=mix(skyColor(reflect(-eye,n)),refl,smoothstep(0.,.025,edge));
        float mottling=noiseField(p*.012)*.65+noiseField(p*.003)*.35;
        vec3 deep=mix(vec3(.002,.132,.276),vec3(.009,.455,.465),mottling);
        float lit=1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          DirectionalLightShadow light=directionalLightShadows[0];
          vec4 coord=vDirectionalShadowCoord[0];
          vec2 border=abs(coord.xy-.5);
          float fade=1.-smoothstep(.43,.50,max(border.x,border.y));
          if(fade>0.) lit=mix(1.,getShadow(directionalShadowMap[0],light.shadowMapSize,
            light.shadowIntensity,light.shadowBias,light.shadowRadius,coord),fade);
        #endif
        vec3 scatter=deep*(.68+.62*max(dot(n,sunlight),0.))*(1.+.21*breeze*(lanes-.5));
        if(shallow>.001){
          vec2 bottomUV=clamp(uv+n.xz*.00012,0.,1.);
          vec3 imageColor=texture2D(bottomPhoto,vec2(bottomUV.x,1.-bottomUV.y)).rgb;
          scatter=mix(scatter,imageColor,shallow*.80);
        }
        if(nightScene>.5) scatter*=vec3(.14,.23,.39);
        // When an entire wave fits into one pixel, integrate the reflected
        // shoreline over a wider cone instead of returning a perfect mirror.
        float unresolved=smoothstep(.18,2.8,pixel);
        float rough=max(.17*unresolved,breeze*(.21+.79*unresolved));
        if(rough>.01) {
          // Spread the reflection over the unresolved slope distribution.
          // At grazing angles a row of mirror texels can span several metres.
          vec2 tap=vec2(.006,.035)*rough;
          vec3 pair=texture2D(tDiffuse,lookup+tap).rgb+texture2D(tDiffuse,lookup-tap).rgb;
          refl=mix(refl,pair*.5,.62*rough);
          float haze=smoothstep(100.,750.,dist);
          vec3 horizonLight=mix(vec3(.41,.63,.76),vec3(.045,.068,.114),nightScene);
          refl=mix(refl,horizonLight,haze*.58);
          refl=mix(refl,mix(vec3(.09,.262,.438),vec3(.027,.061,.115),nightScene),.65*rough);
        }
        vec3 water=mix(scatter*(.38+.62*lit),refl,fresnel);
        // Two lobes: individual sun glints and unresolved wind roughness.
        water=mix(water,water*vec3(.81,1.13,1.18)+vec3(.0,.044,.046),
          (1.-nightScene)*(1.-rainScene));
        // Keep a dark, rough patch ahead of an arriving gust in either
        // event. The smaller bright streaks below give its direction.
        float gustLane=smoothstep(.03,.64,speed-meanWind)*courseWind;
        float lull=smoothstep(.07,.57,meanWind-speed)*courseWind;
        water=mix(water,water*vec3(.48,.64,.73)+vec3(.082,.132,.132)*lanes,gustLane);
        water=mix(water,refl,.21*lull*(1.-smoothstep(60.,160.,dist)));
        if(rainScene>.5){
          vec3 slate=mix(vec3(.013,.165,.24),vec3(.28,.47,.62),fresnel);
          water=mix(water,slate,.43);
        }
        float cosine=max(dot(n,normalize(eye+sunlight)),0.);
        // Broaden the solar disc as individual facets become subpixel.
        // Lower its peak by the same ratio to avoid pinprick flashes.
        float resolvedSun=1./(1.+min(8.,fwidth(cosine)*690.));
        float glint=pow(cosine,1290.*resolvedSun)*9.2*resolvedSun+pow(cosine,92.)*.27;
        water+=(1.-rainScene)*mix(vec3(1.,.836,.55),vec3(.124,.214,.39),nightScene)*lit*glint*(.31+.94*fresnel);
        vec3 mist=mix(vec3(.38,.59,.74),vec3(.031,.058,.105),nightScene);
        if (twilight>.5){
          water*=vec3(.96,.69,.79);
          water+=vec3(1.,.36,.085)*glint*lit*.83;
          mist=vec3(.78,.34,.29);
        } else if(twilight<-.5){
          mist=vec3(.7,.82,.91);
          water=mix(water,mist,.38*smoothstep(25.,520.,dist));
        }
        mist=mix(mist,vec3(.37,.46,.52),rainScene);
        water=mix(water,mist,1.-exp(-dist*mix(.00019,.00047,rainScene)));
        // Advect irregular flecks on the mean wind, turning each one
        // into the local flow. Using a cell-relative axis avoids shearing
        // the entire lake when one patch of wind veers.
        if(courseWind>0. && speed>.08 && dist<130. && across<.54) {
          vec2 grid=(p-drift*(advection*meanWind))*.23;
          vec2 cell=floor(grid);
          float seed=hash(cell);
          vec2 centre=.5+.34*(vec2(seed,hash(cell+8.))-.5);
          vec2 local=fract(grid)-centre;
          float along=dot(local,patchAxis);
          float side=dot(local,vec2(-patchAxis.y,patchAxis.x))+.13*chop.y;
          float head=smoothstep(-.29,.13,along)*(1.-smoothstep(.13,.24,along));
          // The bright end points downwind. Small transverse crests peel
          // off it, so even an oblique view can distinguish head and tail.
          float width=(.013+.018*seed)*(.69+head*.62)+across*.08;
          float thread=1.-smoothstep(.0,width,abs(side));
          float neighbour=1.-smoothstep(.0,width,abs(side-.053));
          float fleck=head*(thread+.52*neighbour)*(1.-smoothstep(.26,.33,length(local)));
          float visible=(1.-smoothstep(55.,130.,dist))*(1.-smoothstep(.14,.54,across));
          float strength=visible*breeze*(.33+.67*lanes+.62*gustLane)*(.48+.52*seed);
          float phase=along*7.-advection*.54+seed;
          float ridge=1.-smoothstep(.05,.28,abs(fract(phase)-.5));
          float wake=head*(1.-smoothstep(.01,.129,abs(side)));
          fleck+=.42*ridge*wake*(1.-smoothstep(.07,.23,across))*gustLane;
          // Match the panel chevrons. The vertical component is the
          // advected field ahead, before the airframe meets each patch.
          float lift=smoothstep(.035,.17,flow.z);
          float sink=smoothstep(.035,.17,-flow.z);
          vec3 threadLight=mix(vec3(.32,.46,.49),vec3(.17,.86,.61),lift);
          threadLight=mix(threadLight,vec3(.73,.48,.19),sink);
          water+=threadLight*mix(1.,.25,nightScene)*fleck*strength;
          float current=visible*(.35+.65*lanes);
          water*=1.+current*(lift*vec3(-.14,.16,.02)+sink*vec3(.19,-.09,-.17));
        }
        // Let passing capillary highlights give a speed cue at low altitude.
        // The glints are fixed to the lake, so they follow real ground speed.
        float flecks=max(skim,.43*smoothstep(4.,9.,wingWash.z)*(1.-smoothstep(11.,20.,foil.w)));
        if(flecks>.01 && dist<31.) {
          // Break up the approaching surface with short wind-aligned
          // wavelets. Fade subpixel crests well before the horizon.
          vec2 detail=st*vec2(5.2,2.3)-vec2(moving*.91,0.);
          float crest=noiseField(detail+chop*.71);
          float fleck=noiseField(detail*vec2(2.4,1.6)+vec2(-moving,.3));
          float weight=(1.-smoothstep(5.,31.,dist))*(1.-smoothstep(.04,.24,across))
            *flecks*(.86+.74*wingWash.x);
          float cap=smoothstep(.53,.9,crest)*(.35+.65*fleck);
          water*=1.+weight*.69*(crest-.53);
          water+=mix(vec3(.19,.28,.31),vec3(.041,.067,.096),nightScene)
            *weight*(cap+.67*smoothstep(.73,.93,fleck));
        }
        // The shadow map loses the thin wing at grazing angles. Ground
        // its footprint on the lake, then trail two spreading disturbances
        // behind the outer wing. No spray until physical contact.
        if (foil.z>0. && dist<155. && length(p-runout.xy)<38.) {
          vec2 toWing=p-runout.xy;
          float side=dot(toWing,foil.xy);
          float outboard=abs(side);
          float aft=dot(toWing,vec2(-foil.y,foil.x));
          float height=foil.w;
          float blur=.23+height*.31+min(pixel,.75);
          float edge=1.-smoothstep(foil.z-.62,foil.z+blur,outboard);
          float shade=edge*(1.-smoothstep(.21,.59+blur,abs(aft+.18)));
          shade=max(shade,(1.-smoothstep(.26,.43+blur,outboard))*(1.-smoothstep(1.,2.+blur,abs(aft))));
          float proximity=1.-smoothstep(.35,7.,height);
          water*=1.-(.46+.21*wingWash.x)*shade*proximity;
          // Propagate two narrow crests away from each vortex. Follow
          // the aircraft track and drift downwind with age. Only light
          // changes here, never the collision mesh or the spray emitter.
          if(skim>.01 && aft>0. && aft<26.) {
            float age=aft/max(3.,wingWash.z);
            float spanwise=side+age*wingWash.y;
            float streak=abs(spanwise)-foil.z*.79+.86*chop.x;
            float spread=.1+age*1.33;
            float width=.17+.24*age+min(.42,across);
            float outer=1.-smoothstep(.02,width,abs(streak-spread));
            float inner=1.-smoothstep(.02,width,abs(streak+spread*.41));
            float trough=1.-smoothstep(.04,width*1.52,abs(streak-.31*spread));
            float track=1.-smoothstep(.0,.45+age,abs(abs(spanwise)-.48-age*.58));
            float lowWing=clamp(1.+sign(spanwise)*wingWash.w,.28,1.42);
            float envelope=smoothstep(0.,.11,age)*(1.-smoothstep(.31,2.1,age))
              *(1.-smoothstep(20.,26.,aft))*(1.-smoothstep(95.,155.,dist));
            float strength=skim*(.32+.68*wingWash.x)*envelope;
            float relief=(outer+.58*inner)*lowWing+.47*track*skim;
            water*=1.-.42*trough*strength;
            water+=mix(vec3(.32,.54,.55),vec3(.061,.091,.16),nightScene)
              *relief*strength*(.56+.72*lanes+chop.y);
          }
        }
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
          // Aerated water under the decelerating hull and two diverging
          // bow waves. Their length follows the actual glide after impact.
          vec2 track=runout.xy-impact.xy;
          float travel=length(track);
          if(runout.z>0. && travel>.15 && length(local)<travel+5.) {
            float k=clamp(dot(local,track)/(travel*travel),0.,1.);
            vec2 nearest=local-track*k;
            float wakeAge=age*(1.-k);
            float spread=.28+.25*(1.-k)*travel+.47*wakeAge;
            float turbulence=noiseField(p*4.+n.xz*2.-age*.36);
            float churn=noiseField(p*1.9+age*.42);
            float r=length(nearest)+.53*(turbulence-.5)+.56*(churn-.5);
            float flank=(r-spread)/(.17+.16*wakeAge);
            float bubbles=.87*exp(-r*r/(.17+.58*wakeAge))+.68*exp(-flank*flank)*smoothstep(.0,.20,k);
            float strength=(1.-smoothstep(1.,4.,age))*smoothstep(0.,.10,age);
            float froth=bubbles*strength*impactPower*(.12+.77*turbulence)*(.47+.6*churn);
            water=mix(water,mix(vec3(.78,.93,.91),vec3(.17,.32,.44),nightScene),min(.92,froth));
          }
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
        gl_FragColor=vec4(courseColour(water,p,dist),1.);
        #include <colorspace_fragment>
      }`
    }
  });
  water.material.lights = true;
  water.receiveShadow = true;
  Object.assign(water.material.uniforms, THREE.UniformsUtils.clone(THREE.UniformsLib.lights));
  const capture = water.onBeforeRender;
  const reuse = () => {};
  water.camera.layers.set(lakeReflectionLayer);
  water.camera.userData.renderHeight = water.getRenderTarget().height;
  water.camera.userData.lodScale = .6;
  water.getRenderTarget().texture.type=THREE.UnsignedByteType;
  water.rotation.order = 'YXZ';
  water.rotation.x = -Math.PI/2;
  scene.add(water);
  // Reflector clones its input. Share the atmosphere after construction.
  const uniforms = Object.assign(water.material.uniforms, sky.material.uniforms);
  Object.assign(uniforms, windUniforms());
  const spray = lakeSpray(compact);
  const fan = entryFan(compact);
  scene.add(spray.mesh,fan.mesh);
  uniforms.course={value:new THREE.Vector4(0,0,0,0)};
  uniforms.foil = { value: new THREE.Vector4() };
  uniforms.wingWash = { value: new THREE.Vector4() };
  uniforms.verticalWind = { value: 0 };
  uniforms.courseWind = { value:0 };
  uniforms.skim = { value: 0 };
  uniforms.runout = { value: new THREE.Vector3() };
  uniforms.wingRings = { value: spray.rings };
  uniforms.ringCount = { value: 0 };
  const stern=new THREE.Vector3(), aftAxis=new THREE.Vector3();
  return {
    setCourse(origin,next=0,best=0) {
      uniforms.course.value.set(origin?.x??0,origin?.z??0,next,best);
    },
    refreshReflection(refresh) {
      water.onBeforeRender = refresh ? capture : reuse;
    },
    setNight(night, direction, rain=false, twilight=0) {
      uniforms.twilight.value=twilight;
      uniforms.rainScene.value=rain?1:0;
      uniforms.nightScene.value = night ? 1 : 0;
      uniforms.sunlight.value = direction;
      fan.setNight(night);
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
      fan.touch(point,direction,sink,entry);
      uniforms.runout.value.z=entry.wing?0:1;
    },
    setShallows({photo,mask,bounds,landMask,landBounds}){
      if(landMask && landBounds){
        uniforms.landMask.value=landMask;uniforms.landBounds.value.fromArray(landBounds);
        uniforms.landReady.value=1;
      }
      uniforms.shallowMask.value=mask;uniforms.bottomPhoto.value=photo;
      uniforms.shoreBounds.value.fromArray(bounds);uniforms.shoreReady.value=1;
    },
    update(camera, focus, { visualTime, waveClock, weather, fluctuation, angle, offset, age, splashes, platformYaw, heading, semiSpan=0, skim = 0, courseWind = false, flight }) {
      uniforms.courseWind.value = courseWind || flight ? 1 : 0;
      // Same three-metre normal-flow recovery as fieldWind. The LCD and
      // sound also receive the local wave correction from the flight sample.
      uniforms.verticalWind.value = (weather.field?.vertical ?? 0)
        * THREE.MathUtils.smoothstep(flight?.height ?? 3,0,3);
      const speed = flight?.groundSpeed ?? 0;
      const sideSpeed = speed*Math.sin((flight?.track ?? heading)-heading);
      uniforms.wingWash.value.set(
        THREE.MathUtils.smoothstep(1-(flight?.groundFactor ?? 1),.15,.65),
        sideSpeed+(flight?.crosswind ?? 0), speed, semiSpan*Math.sin(flight?.bank ?? 0)*.72,
      );
      uniforms.skim.value=skim;
      const yaw=platformYaw-heading;
      uniforms.foil.value.set(Math.cos(yaw),-Math.sin(yaw),semiSpan,Math.max(0,focus.y));
      drizzle(camera,visualTime,weather,platformYaw);
      setWindField(uniforms, weather.field, waveClock, offset);
      uniforms.windPlatform.value.set(Math.cos(platformYaw),Math.sin(platformYaw));
      uniforms.waveClock.value = waveClock;
      uniforms.windRotation.value.set(Math.cos(angle),Math.sin(angle));
      uniforms.impact.value.z=age<7?age:-100;
      fan.update(age);
      uniforms.runout.value.x=focus.x;
      uniforms.runout.value.y=focus.z;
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
