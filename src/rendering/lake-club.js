import * as T from 'three';
import { paintedParts } from './painted-parts.js';
import { windAt } from '../domain/weather.js';

const ivory=0xfffbee, sea=0x00b7be, ink=0x0a3554, mango=0xffbc20, red=0xfb5045;
const pinHeight = 6.25;

// The hoops, stripes and streamer all rotate around the same pin. The
// opening stays on the mast even when the sleeve hangs in still air.
function sleeve(){
  const {paint,line,finish}=paintedParts();
  for(let i=0;i<5;i++){
    const r=.74-i*.091;
    paint(new T.CylinderGeometry(r-.091,r,.99,12,1,true).rotateZ(-Math.PI/2),i%2?ivory:0xff4324,.495+.99*i);
  }
  paint(new T.TorusGeometry(.74,.056,5,16).rotateY(Math.PI/2),ink);
  for(const sign of [-1,1])line(mango,.066,[[4.92,.21*sign,0],[5.34,.15*sign,.08],[5.67,.3*sign,.14]],4);
  return finish();
}

// A training run outside the flight lane. Board, sailor, sail panels and
// handhold share the same transform. The sail is curved towards the boom.
function windsurfer(accent){
  const {paint,oval,line,finish}=paintedParts();
  oval(ivory,0,.13,0,1.79,.16,.37,14);
  oval(sea,0,.24,0,1.24,.08,.29);
  for(const s of [-1,1]){
    line(ink,.08,[[s*.31,.29,0],[s*.24+.13,.68,.19],[-.23,1,.48]],6);
    line(mango,.07,[[-.16,1.39,.71],[s*.21,1.28,.56],[s*.34,1.29,.26]],5);
    line(ink,.027,[[.49,1.27,0],[-.15,1.28,s*.27],[-1.21,1.25,0]],7);
    oval(ivory,-1.69,.032,s*.33,1.04,.044,.068);
    oval(ivory,-3.02,.018,s*.61,.7,.04,.042);
  }
  oval(mango,-.18,1.2,.56,.235,.37,.215);
  oval(0xdf9058,-.14,1.72,.74,.174,.19,.175);
  oval(ink,-.14,1.84,.74,.2,.116,.19);
  const edge=[[0,.6,-.43],[.22,.49,-1.29],[.33,.43,-1.24],[.42,.38,-1.14],[.72,.22,-.76],[.8,.18,-.64],[1,.07,-.21]];
  for(let i=1;i<edge.length;i++){
    const [a,b,c]=edge[i-1],[d,e,f]=edge[i];
    const sheet=new T.PlaneGeometry(1,1,5,1),pos=sheet.attributes.position;
    for(let j=0;j<pos.count;j++){
      const u=pos.getX(j)+.5,v=pos.getY(j)>.0;
      pos.setXYZ(T.MathUtils.lerp(v?e:b,v?f:c,u),.34+4.35*(v?d:a),.18*Math.sin(Math.PI*u));
    }
    sheet.computeVertexNormals();
    paint(sheet,[0,accent,ink,ivory,accent,ivory,sea][i]);
  }
  line(ink,.037,[[.6,.22,0],[.42,1.8,0],[.07,4.75,0]],8);
  return finish();
}

export function lakeClub(parent){
  const anchors=[[-35,100],[39,189],[-36,338],[47,525],[-52,706]];
  const deck=paintedParts();
  const cloth=new T.InstancedMesh(sleeve(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}),anchors.length);
  cloth.name='湖上の吹き流し';
  cloth.frustumCulled=false;
  const group=new T.Group(),pin=new T.Object3D();
  parent.add(group);
  group.name='松原セーリングクラブ';
  for(const [x,f] of anchors){
    deck.oval(sea,x,.09,-f,1,.53,1,12);
    deck.oval(ivory,x,.43,-f,.78,.34,.78,10);
    deck.line(ink,.083,[[x,.5,-f],[x,3,-f],[x,pinHeight+.26,-f]],2);
    deck.oval(mango,x,pinHeight+.29,-f,.15,.15,.15);
  }
  group.add(new T.Mesh(deck.finish(),new T.MeshLambertMaterial({vertexColors:true})),cloth);
  const sail=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const racers=[mango,red].map(color=>{
    const rider=new T.Mesh(windsurfer(color),sail);
    group.add(rider);
    rider.layers.enable(1);
    return rider;
  });
  let last,previous,phase,animation;
  return (mode,time,offset,t=time)=>{
    const tick=Math.floor(time*20),frame=Math.floor(t*20);
    if(last===tick && previous===mode && phase===offset && animation===frame)return;
    animation=frame;
    last=tick;
    if(previous!==mode)cloth.material.color.setHex(mode.startsWith('night')?0x96bfd9:0xffffff);
    previous=mode;
    phase=offset;
    for(let i=0;i<anchors.length;i++){
      const [x,f]=anchors[i];
      const {crosswind=0,headwind}=windAt(mode,{forward:f,right:x,height:pinHeight,pathLength:f,gustOffset:offset},time);
      const s=Math.hypot(crosswind,headwind);
      pin.position.set(x,pinHeight,-f);
      const flutter=.045*Math.min(1,s);
      pin.rotation.set(flutter*Math.sin(t*5+i),Math.atan2(-headwind,-crosswind),
        -Math.atan2(.66,s)+flutter*Math.sin(t*6+i),'YZX');
      pin.updateMatrix();
      cloth.setMatrixAt(i,pin.matrix);
    }
    cloth.instanceMatrix.needsUpdate=true;
    racers.forEach((r,i)=>{
      const a=.12*t+i*.24,side=i?1:-1;
      const leap=Math.max(0,Math.sin(2*a+i)*5-4);
      r.position.set(side*(101+25*Math.sin(a)),.05+1.6*leap*leap,-232-55*i-54*Math.cos(a));
      r.rotation.set(.16*Math.sin(3*t+i)+leap*.48,Math.atan2(-54*Math.sin(a),side*25*Math.cos(a)),
        .075*Math.sin(t*4)+leap*.39*Math.cos(2*a+i),'YXZ');
    });
  };
}
