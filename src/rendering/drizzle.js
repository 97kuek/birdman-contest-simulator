import * as T from 'three';
import { fieldWind } from '../domain/weather.js';

// A world-anchored volume follows the observer. Wrap complete drops rather
// than individual endpoints, so a streak cannot bridge opposite sides.
// The lake reflection uses a separate layer and never draws these twice.
export function createDrizzle(scene,compact) {
  const count=compact?540:1050;
  const pos=new Float32Array(count*6), ends=new Float32Array(count*2);
  let seed=8719;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<count;i++){
    const x=random(),y=random(),z=random();
    pos.set([x,y,z,x,y,z],i*6);
    ends[2*i+1]=1;
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(pos,3));
  geometry.setAttribute('tip',new T.BufferAttribute(ends,1));
  const time={value:0},drift={value:new T.Vector3()},gust={value:new T.Vector3()},observer={value:new T.Vector3()};
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{time,drift,gust,observer},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float tip;
      uniform float time;
      uniform vec3 drift,gust,observer;
      varying float opacity;
      void main(){
        float fall=1.8+1.1*position.x;
        vec3 velocity=drift+vec3(0.,-fall,0.);
        vec3 centre=mod(position*18.+time*velocity-cameraPosition+9.,18.)-9.;
        // A gust shears only the local 18 m volume. Applying it to the
        // entire elapsed time would teleport all drops as the wind veers.
        centre-=gust*(centre.y/fall);
        vec3 streak=centre+(tip-.5)*(velocity+gust-observer)*.015;
        float d=length(centre);
        opacity=(.055+.135*position.y)*(1.-.72*tip)*smoothstep(1.1,2.,d)
          *(1.-smoothstep(4.,9.,d))*step(0.,cameraPosition.y+streak.y);
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*streak,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <logdepthbuf_pars_fragment>
      varying float opacity;
      void main(){
        #include <logdepthbuf_fragment>
        gl_FragColor=vec4(.72,.84,.93,opacity);
        #include <colorspace_fragment>
      }`,
  });
  const drops=new T.LineSegments(geometry,material);
  drops.visible=false;
  drops.frustumCulled=false;
  scene.add(drops);
  const last=new T.Vector3(),eye=new T.Vector3();
  return (camera,clock,weather,yaw,windTime=clock,gustOffset=0)=>{
    const dt=clock-time.value;
    time.value=clock;
    const active=!!weather.rain && clock>0;
    if(active){
      camera.getWorldPosition(eye);
      if(drops.visible && dt>.0001 && dt<.25)
        observer.value.subVectors(eye,last).divideScalar(dt).clampLength(0,14);
      else observer.value.setScalar(0);
      last.copy(eye);
      const {cross,head}=weather.field;
      const c=Math.cos(yaw), s=Math.sin(yaw);
      const local=fieldWind(weather.field,{right:c*eye.x-s*eye.z,forward:-s*eye.x-c*eye.z,height:eye.y,gustOffset},windTime);
      drift.value.set(s*head-c*cross,0,c*head+s*cross);
      gust.value.set(s*local.headwind-c*local.crosswind,local.updraft,c*local.headwind+s*local.crosswind).sub(drift.value);
    }
    drops.visible=active;
  };
}
