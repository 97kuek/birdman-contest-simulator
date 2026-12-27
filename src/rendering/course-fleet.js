import * as T from 'three';
import { paintedParts } from './painted-parts.js';
import { launchHull } from './marine-gear.js';
import { windAt } from '../domain/weather.js';

const navy=0x103550, white=0xfff9e9, gold=0xffbe16, steel=0x94bac2;
const halfLane=18;
const buoyWaterline={length:1.38,beam:1.38,lag:.16};
const hullWaterline={length:1.88,beam:5.7,lag:.34};

// Keep the cloth in the hull draw. The last vertices are the three stripes,
// so each instance can turn its own flag without copying the hull buffers.
function rig(parts, arms, mast, w, h, accent) {
  const start=parts.vertices;
  // Separate cloth panels share a seam, never interpolate across stripes.
  for (const [lo,hi,tint] of [[-.5,-.1,accent],[-.1,.1,white],[.1,.5,accent]]) {
    const flag=new T.PlaneGeometry(w,1,14,2), p=flag.attributes.position;
    for(let i=0;i<p.count;i++) {
      const u=p.getX(i)/w+.5;
      const v=T.MathUtils.lerp(lo,hi,p.getY(i)+.5);
      p.setXYZ(i,.032+u*w,v*h*(1-.33*u),0);
    }
    flag.computeVertexNormals();
    parts.paint(flag,tint,0,mast,0);
  }
  const shape=parts.finish(), pos=shape.attributes.position;
  shape.userData.flag={start,mast,w};
  if (!arms.length) return shape;
  const wave=new T.BufferAttribute(new Float32Array(3*pos.count),3);
  for(const {first,last,elbow,dir} of arms) {
    for(let i=first;i<last;i++){
      const f=T.MathUtils.smoothstep(pos.getY(i)-elbow,0,.38)*dir;
      wave.setXYZ(i,.125*f,.018*f,.054*f);
    }
  }
  shape.morphTargetsRelative=true;
  shape.morphAttributes.position=[wave];
  return shape;
}

function weatherVane(mesh) {
  const {start,w}=mesh.geometry.userData.flag;
  const flow=new T.Vector4(0,1,0,0);
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.flyWind={value:flow};
    shader.uniforms.flyPanel={value:new T.Vector2(start,w)};
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec4 flyWind;
        uniform vec2 flyPanel;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 sailPosition=position;
        if(float(gl_VertexID)>=flyPanel.x){
          float u=(position.x-.032)/flyPanel.y;
          vec2 axis=flyWind.xy, side=vec2(-axis.y,axis.x);
          float phase=u*7.-flyWind.w;
          float reach=.032+u*flyPanel.y*max(.08,flyWind.z);
          float bend=.067*u*sin(phase)*flyWind.z;
          sailPosition.xz=reach*(axis+side*bend);
          sailPosition.y-=u*flyPanel.y*mix(.86,.05,flyWind.z);
          objectNormal.xz=side-axis*(2.*bend+.469*u*u*cos(phase)*flyWind.z);
        }`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed=sailPosition;');
  };
  return flow;
}

function mast(parts,y,base,accent) {
  const {paint,oval}=parts;
  paint(new T.CylinderGeometry(.028,.043,y-base,10),steel,0,(base+y)/2,0);
  for(const at of [base+.06,y-.12,y-.63])
    paint(new T.CylinderGeometry(.052,.052,.055,10),navy,0,at,0);
  oval(accent,0,y,0,.084,.098,.084,10);
}

function marker(accent) {
  const parts=paintedParts(), {paint,line,oval}=parts;
  // Moulded, round-shouldered float, separate waterline bumper and socket.
  const turn=(points,tint)=>paint(new T.LatheGeometry(points.map(([r,y])=>new T.Vector2(r,y)),28),tint);
  turn([[0,-.4],[.47,-.35],[.68,-.17],[.74,.05],[.74,.28],[.69,.46],[.61,.566],
    [.57,.605],[.558,.632],[.55,.822],[.544,.85],[.49,.948],[.385,1.013],[.21,1.05],[0,1.05]],accent);
  turn([[.56,.607],[.568,.632],[.558,.822],[.545,.853]],white);
  turn([[.715,.035],[.77,.066],[.783,.122],[.765,.185],[.723,.195]],navy);
  const torus=(r,t,y,c)=>paint(new T.TorusGeometry(r,t,6,28).rotateX(Math.PI/2),c,0,y,0);
  torus(.766,.015,.155,steel);
  torus(.731,.023,.307,accent);
  turn([[.2,1.028],[.19,1.095],[.112,1.129],[.103,1.207],[0,1.207]],navy);
  torus(.106,.015,1.162,steel);
  for(let j=0;j<6;j++){
    const a=j*Math.PI/3, point=(angle,r,y)=>[r*Math.cos(angle),y,r*Math.sin(angle)];
    oval(navy,...point(a,.696,.438),.064,.067,.062);
    line(white,.019,[point(a,.705,.46),point(a+.24,.781,.39),point(a+.52,.825,.31),
      point(a+.79,.781,.39),point(a+Math.PI/3,.705,.46)],9);
  }
  mast(parts,2.48,1.17,gold);
  return rig(parts,[],2.08,1.03,.54,accent);
}

function supporters(accent) {
  const parts=paintedParts(), {line,oval,box}=parts;
  launchHull(parts,accent);
  mast(parts,3.86,.67,gold);
  const arms=[];
  for(let j=0;j<4;j++) {
    const u=[-2.29,-1.08,.63,1.65][j], y=[1.55,1.64,1.58,1.66][j], z=j%2?-.16:.185;
    const skin=[0xe8a675,0xb76b43,0xffc88d,0xde905d][j], suit=j%2?gold:accent;
    const hair=j===2?0x733d23:0x242538, w=j===1?.238:.21;
    // Bench uprights reach the sloping sole. The cushion meets the hips.
    const seat=y-.53, deck=.69+.086*Math.max(0,u-.3);
    box(steel,u,(seat+deck)/2,z-.05,.39,seat-deck+.08,.36);
    box(white,u,seat,z-.05,.57,.108,.51,.041);
    oval(navy,u,y-.37,z,w,.188,.207);
    oval(white,u,y,z,w,.426,.168);
    oval(skin,u,y+.375,z,.104,.14,.11);
    for(const s of [-1,1]){
      const knee=[u+s*.145,y-.366,z+.302];
      line(navy,.103,[[u+s*.105,y-.366,z],knee,[u+s*.15,deck+.092,z+.314]],6);
      oval(white,u+s*.15,deck+.074,z+.38,.11,.08,.188);
      oval(suit,u+s*w*.55,y,z+.026,w*.58,.356,.186);
      box(white,u+s*w*.61,y+.173,z+.193,.103,.07,.024);
      const raised=s===(j%2?-1:1)||j===2;
      const hand=u+s*(raised?.372:.34), h=y+(raised?.774:-.257);
      const elbow=[u+s*.364,y+(raised?.39:-.078),z+.105];
      const shoulder=[u+s*(w-.034),y+.189,z];
      oval(white,...shoulder,.111,.117,.116);
      line(white,.103,[shoulder,elbow],3);
      oval(skin,...elbow,.076,.076,.075);
      const first=parts.vertices;
      line(skin,.069,[elbow,[hand,h,z+.21]],4);
      oval(skin,hand,h,z+.21,.088,.124,.056);
      oval(skin,hand-s*.07,h-.012,z+.211,.043,.063,.047);
      if(raised) arms.push({first,last:parts.vertices,elbow:elbow[1],dir:j%2?-1:1});
    }
    box(navy,u,y-.092,z+.201,w*1.94,.061,.027);
    box(steel,u,y-.092,z+.22,.069,.054,.018);
    const cy=y+.59;
    oval(skin,u,cy,z,.216,.249,.216,14);
    oval(hair,u,cy+.072,z-.065,.23,.235,.196,12);
    if(j%2){
      oval(suit,u,cy+.186,z,.249,.147,.24,12);
      oval(navy,u,cy+.164,z+.182,.233,.033,.184);
    } else {
      oval(hair,u+.056,cy+.15,z+.11,.185,.081,.092);
      oval(hair,u-.119,cy+.236,z-.128,.128,.134,.129);
      // Tied team headband with two short tails.
      parts.paint(new T.CylinderGeometry(.233,.232,.064,12,1,true),accent,u,cy+.114,z-.02);
      for(const s of [-1,1]) line(accent,.034,[[u,cy+.1,z-.24],[u+.16*s,cy-.073,z-.31]],2);
    }
    for(const s of [-1,1]){
      oval(skin,u+s*.205,cy,z,.047,.061,.046);
      if(j===1){
        oval(navy,u+s*.093,cy+.006,z+.202,.093,.066,.032);
        box(steel,u+s*.093-.023,cy+.035,z+.231,.044,.009,.007);
      } else {
        oval(navy,u+s*.08,cy+.006,z+.196,.024,.039,.017);
        oval(white,u+s*.08-.006,cy+.02,z+.212,.008,.01,.005,5);
      }
    }
    oval(skin,u,cy-.035,z+.209,.031,.036,.029,6);
    line(0x83382e,.012,[[u-.056,cy-.066,z+.2],[u,cy-.089,z+.202],[u+.056,cy-.066,z+.2]],6);
  }
  return rig(parts,arms,3.28,2.38,.907,accent);
}

// Positions are surveyed in the platform frame, independent of launch
// heading. Only the scoring arcs use the actual point of departure.
let templates;
export function courseFleet(facility) {
  templates??=[0xff5829,0x00b8c3].map(accent=>[marker(accent),supporters(accent)]);
  const root=new T.Group();
  root.name='湖上の応援艇';
  facility.add(root);
  const lens=new T.SphereGeometry(.118,8,6);
  const light=new T.MeshBasicMaterial({color:0xffe698,toneMapped:false});
  const stations=templates.map(([buoy,hull],i)=>[-1,1,0].map(side=>{
    const right=side ? side*halfLane : (i?1:-1)*30;
    const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.52,transparent:true,side:T.DoubleSide});
    material.forceSinglePass=true;
    const mesh=new T.Mesh(side?buoy:hull,material);
    mesh.name=side?'係留ブイ':'応援艇';
    mesh.layers.enable(1);
    const lamp=new T.Mesh(lens,light);
    lamp.position.y=side?2.48:3.86;
    lamp.layers.enable(1);
    mesh.add(lamp);
    root.add(mesh);
    return {mesh,lamp,side,flow:weatherVane(mesh),
      anchor:{right,forward:0,speed:0,heading:0,height:mesh.geometry.userData.flag.mast}};
  }));
  return {
    set visible(value){root.visible=value;},
    update(sample,t,night=false,waves,waveTime=t,weather='calm',offset=0) {
      const along=sample?.forward??0, lateral=sample?.right??0;
      const first=Math.max(1,Math.floor((along+38)/100));
      for(let n=first;n<=first+1;n++) {
        const distance=Math.sqrt((100*n)**2-halfLane**2);
        for(const {mesh,lamp,side,anchor,flow} of stations[n%2]) {
          anchor.forward=distance+(side?0:8);
          const dx=anchor.right-lateral, dz=anchor.forward-along;
          const range=Math.hypot(dx,dz);
          // Fade only the obstruction on a close pass. The opposite buoy
          // and the spectator boat must not vanish along with it.
          const clearance=T.MathUtils.smoothstep(range,side?13:16,side?19:23);
          const alpha=clearance*T.MathUtils.smoothstep(dz,-32,-12)*(1-T.MathUtils.smoothstep(range,126,159));
          mesh.visible=alpha>.006;
          lamp.visible=night && alpha>.55;
          if(!mesh.visible) continue;
          mesh.material.opacity=alpha;
          const plane=waves?.support(anchor,waveTime,side?buoyWaterline:hullWaterline);
          mesh.position.set(anchor.right,plane?.height??0,-anchor.forward);
          mesh.rotation.set(Math.atan(plane?.along??0),0,Math.atan(plane?.across??0));
          if(!side) mesh.morphTargetInfluences[0]=Math.sin(6.8*t+n);
          anchor.pathLength=anchor.forward;
          anchor.gustOffset=offset;
          const {headwind:z,crosswind=0}=windAt(weather,anchor,waveTime);
          const speed=Math.hypot(z,crosswind);
          flow.set(speed?-crosswind/speed:0,speed?z/speed:1,speed/Math.hypot(speed,.56),
            t*7+n+side*.67);
        }
      }
    },
    dispose(){
      root.removeFromParent();
      lens.dispose();
      light.dispose();
      for(const mesh of root.children)mesh.material.dispose();
    }
  };
}
