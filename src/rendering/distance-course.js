import * as T from 'three';
import { flightFont } from './flight-type.js';

// A single radial scale in the scoring plane, even on a crosswind launch.
// The label slides along the arc to the intersection with the flight track.
export function arcPoint(launch, sample, radius) {
  const x=sample.right-launch.edgeRight, z=sample.forward-launch.edgeForward;
  const angle=sample.track ?? sample.heading ?? launch.heading;
  const dx=Math.sin(angle), dz=Math.cos(angle);
  const along=x*dx+z*dz;
  const across=x*dz-z*dx;
  const gap=Math.abs(across)>radius ? 0 : Math.sqrt(radius*radius-across*across)-along;
  return {x:sample.right+dx*gap, z:-sample.forward-dz*gap, gap};
}

export function distanceCourse(facility,launch,best,match,lake) {
  const origin=facility.localToWorld(new T.Vector3(launch.edgeRight,0,-launch.edgeForward));
  const canvas=document.createElement('canvas');
  canvas.width=384; canvas.height=144;
  const c=canvas.getContext('2d');
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  const marker=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false,toneMapped:false,fog:false}));
  marker.visible=false;
  marker.center.set(.5,0);
  facility.add(marker);
  let target,peak=0;
  function label(metres,record) {
    target=metres;
    c.clearRect(0,0,384,144);
    c.fillStyle=record?'#943848':'#006684';
    c.strokeStyle='white';
    c.lineWidth=6;
    c.lineJoin='round';
    c.beginPath();
    const inset=record?6:68;
    c.roundRect(inset,6,384-2*inset,94,47);
    c.stroke(); c.fill();
    c.beginPath();
    c.moveTo(169,107);c.lineTo(215,107);c.lineTo(192,137);c.closePath();
    c.fillStyle=record?'#ff8074':'#49f9db';c.stroke();c.fill();
    c.fillStyle='white';c.textAlign='center';c.textBaseline='middle';
    c.font=flightFont(record?38:62);
    const text=record ? (match?'首位 ':'自己ベスト ')+metres.toFixed(2) : metres;
    c.fillText(text+' m',192,55,364-2*inset);
    map.needsUpdate=true;
  }
  return {
    update(s,view) {
      const distance=s.tailDistance ?? s.distance;
      peak=Math.max(peak,distance);
      const next=100*(1+Math.floor(peak/100));
      const record=best>peak && best<next-3 && best-peak<65 && best>next-97;
      const radius=record?best:next;
      if(target!==radius)label(radius,record);
      const {x,z,gap}=arcPoint(launch,s,radius);
      // The cockpit crosses before the tail. Let the line run underneath
      // instead of flipping the marker back through the pilot's eyes.
      // Do not show the next distance while the last crossing is celebrated.
      const pilot=view==='pilot';
      const passed=peak>=100 && peak%100<31;
      marker.visible=gap>12 && gap<145 && (!pilot || record || !passed);
      // Raise the placard above the crossed cockpit braces, keep the
      // pointer anchored to the arc in exterior views.
      marker.position.set(x,pilot?(s.height??s.bottomHeight??0)+gap*.061:.16,z);
      const width=T.MathUtils.clamp(gap*(view==='pilot'?.215:.26),2.6,27);
      marker.scale.set(width,width*144/384,1);
      marker.material.opacity=T.MathUtils.smoothstep(gap,12,25)*(1-T.MathUtils.smoothstep(gap,110,145));
      lake.setCourse(origin,next,record?best:0);
    },
    dispose() {
      lake.setCourse(null);
      marker.removeFromParent();
      marker.material.dispose();
      map.dispose();
    }
  };
}

// The lake shader already knows the wave height and exact shoreline. Draw
// on that surface, so there is no plane to flicker or cut through a crest.
// Convert the footprint to metres per pixel at grazing incidence.
export const distanceInk=`
  uniform vec4 course; // world origin XZ, next 100 m radius, record radius
  vec3 courseColour(vec3 water,vec2 p,float dist) {
    if(course.z<=0.)return water;
    vec2 offset=p-course.xy;
    float r=length(offset);
    float width=clamp(fwidth(r),.015,5.);
    float radius=100.*max(1.,floor(r*.01+.5));
    float gap=r-radius;
    float dash=abs(fract(atan(offset.x,offset.y)*floor(radius*.74+.5)/6.2831853+.5)-.5);
    float focus=1.-step(1.,abs(radius-course.z));
    float opacity=mix(.28,course.w > 0. ? .46 : .95,focus)*(1.-smoothstep(108.,235.,dist));
    float core=1.-smoothstep(.48+.6*width,.63+1.48*width,abs(gap));
    float rim=1.-smoothstep(1.06+1.25*width,1.28+2.3*width,abs(gap));
    vec3 white=vec3(1.52,1.65,1.61);
    vec3 ink=mix(vec3(.003,.33,.43),white,core);
    float tick=(1.-smoothstep(.083,.11,dash))*(1.-smoothstep(2.,2.3+width,abs(gap+1.7)));
    ink=mix(ink,vec3(.05,1.42,1.05),tick*(1.-core));
    water=mix(water,ink,opacity*max(rim,tick));
    if(course.w>0.){
      float record=1.-smoothstep(.56+.48*width,.68+1.22*width,abs(r-course.w));
      water=mix(water,vec3(1.47,.25,.15),record*(1.-smoothstep(112.,235.,dist)));
    }
    return water;
  }
`;
