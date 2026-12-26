import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, Vector3 } from 'three';
import { GRAVITY } from '../domain/units.js';

// A succession of thin spray sheets peels away on both sides of the hull.
// Every droplet is evaluated from its emission time so scrubbing needs no
// particle state and a slow frame never drops the first sheet.
export function entryFan(compact) {
  const count=compact?360:900;
  const geometry=new BufferGeometry();
  const positions=new Float32BufferAttribute(new Float32Array(count*3),3);
  const radii=new Float32BufferAttribute(new Float32Array(count),1);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('radius',radii);
  const surface=new ShaderMaterial({
    transparent:true, depthWrite:false, blending:AdditiveBlending,
    uniforms:{brightness:{value:1},heightPx:{value:720}},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float heightPx;
      varying float cover;
      attribute float radius;
      void main() {
        vec4 eye=modelViewMatrix*vec4(position,1.);
        cover=smoothstep(.12,.95,-eye.z);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(heightPx*projectionMatrix[1][1]*radius/max(.01,-eye.z),1.,48.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float brightness;
      varying float cover;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 uv=gl_PointCoord*2.-1.;
        float density=max(0.,1.-dot(uv,uv));
        gl_FragColor=vec4(.76,.9,.94,.24*cover*brightness*density*density);
      }`,
  });
  const mesh=new Points(geometry,surface);
  mesh.visible=mesh.frustumCulled=false;
  mesh.onBeforeRender=renderer=>{surface.uniforms.heightPx.value=renderer.domElement.height;};
  const origin=new Vector3(), axis=new Vector3();
  let speed=0, sink=0, wing=false, seed=57;
  const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const drops=Array.from({length:count},(_,i)=>({
    delay:random()**2, side:(i%2?1:-1)*(.26+random()*.8), forward:random()*.68,
    rise:.26+random()**1.8, size:.045+.19*random()**2,
  }));
  function touch(point,direction,strikeSpeed,entry) {
    origin.copy(point);
    axis.copy(direction);
    speed=Math.min(entry.groundSpeed,19);
    sink=Math.min(strikeSpeed,7);
    wing=entry.wing;
  }
  function update(age) {
    mesh.visible=false;
    if(age<0 || age>2.2) return;
    let n=0;
    const energy=Math.min(8,.21*speed+.9*sink);
    for(const drop of drops) {
      const delay=drop.delay*(wing ? .11 : .48);
      const t=age-delay;
      if(t<=0) continue;
      const strength=energy/(1+2.8*delay);
      const travel=-Math.expm1(-1.7*t)/1.7;
      const y=strength*drop.rise*travel-GRAVITY*(t-travel)/1.7;
      if(y<=0) continue;
      const along=speed*(delay/(1+1.55*delay)+travel*drop.forward/(1+3*delay));
      const across=drop.side*(.23+strength*travel);
      positions.setXYZ(n,origin.x+axis.x*along-axis.z*across,
        origin.y+y,origin.z+axis.z*along+axis.x*across);
      radii.setX(n++,drop.size*Math.min(1,y*7,t*22));
    }
    geometry.setDrawRange(0,n);
    mesh.visible=n>0;
    positions.needsUpdate=radii.needsUpdate=true;
  }
  return {mesh,touch,update,setNight(night){surface.uniforms.brightness.value=night ? .28 : 1;}};
}
