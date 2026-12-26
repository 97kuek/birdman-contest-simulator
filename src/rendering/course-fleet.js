import * as T from 'three';
import { paintedParts } from './painted-parts.js';

const navy=0x103550, white=0xfff9e9, gold=0xffbe16;
function pennant({paint},x,y,z,w,h,accent) {
  const flag=new T.PlaneGeometry(w,h,10,5);
  const p=flag.attributes.position;
  for (let i=0;i<p.count;i++){
    const u=p.getX(i)/w+.5;
    p.setXYZ(i,u*w,p.getY(i)*(1-.24*u)-.13*u,.12*Math.sin(8*u)*u);
  }
  flag.computeVertexNormals();
  paint(flag,(px,py)=>Math.abs(py-y+.13*(px-x)/w)<h*.14?white:accent,x,y,z);
}

function stationGeometry(side,accent) {
  const parts=paintedParts(), {paint,line,box,oval,finish}=parts;
  const drum=(color,x,y,z,a,b,h)=>paint(new T.CylinderGeometry(a,b,h,12),color,x,y,z);
  for(const edge of [-1,1]){
    const x=edge*18;
    oval(navy,x,.06,0,.84,.48,.84,12);
    drum(accent,x,.62,0,.51,.75,.78);
    drum(white,x,1.14,0,.43,.51,.26);
    oval(accent,x,1.25,0,.435,.335,.435,12);
    paint(new T.TorusGeometry(.74,.057,5,16).rotateX(Math.PI/2),white,x,.27,0);
    drum(navy,x,2.06,0,.037,.052,1.35);
    oval(gold,x,2.77,0,.082,.082,.082);
    pennant(parts,x,2.46,0,1.14,.53,accent);
  }
  // Flared bow, raised foredeck, tapered gunwale and an outboard.
  const x=side*28, z=-8;
  const rim=[[-3,.5,-.88],[-1.2,.51,-1.06],[1.38,.56,-.98],[2.7,.72,-.62],[3.48,.86,0],
    [2.7,.72,.62],[1.38,.56,.98],[-1.2,.51,1.06],[-3,.5,.88],[-3,.5,0]];
  const world=rim.map(([u,v,w])=>[x+u,v,z+w]);
  line((a,b)=>b<.34?navy:b<.54?accent:white,.34,world,50,true,8);
  line(navy,.044,world.map(([u,v,w])=>[x+(u-x)*1.095,v,z+(w-z)*1.32]),44,true);
  box(navy,x-.38,.13,z,5.56,.52,1.85);
  box(white,x-.38,.45,z,5.55,.2,1.79);
  oval(white,x+2.38,.54,z,1.05,.31,.83);
  box(navy,x-3.65,.4,z,.56,1.18,.56,.14);
  box(white,x-3.65,.96,z,.59,.3,.58,.09);
  const pole=x;
  drum(navy,pole,2.37,z,.036,.047,3.68);
  pennant(parts,pole,3.54,z,2.85,1.12,accent);
  // Crew with contrasting flotation vests. Give waving arms their own
  // flex weights. Heights and phases vary so the silhouettes stay distinct.
  const skins=[0xedaa78,0xae633e,0xffc88d,0xde905d];
  const armJoints=[];
  for(let j=0;j<4;j++){
    const u=x-1.84+j*1.08, v=[1.37,1.48,1.25,1.43][j];
    const skin=skins[j], suit=j%2?gold:accent, hair=j===2?0x724129:0x262639;
    const w=j===1?.29:.245;
    oval(navy,u,v-.46,z,w,.37,.19);
    oval(white,u,v,z,w,.44,.19);
    oval(suit,u,v,z,w+.025,.348,.205);
    box(navy,u,v,z+.203,.034,.59,.025);
    box(navy,u,v-.078,z+.19,w*1.87,.052,.065);
    for(const s of [-1,1]){
      const raised=s===(j%2?-1:1)||j===2;
      const hand=u+s*(raised?.52:.44), h=v+(raised?.84:-.21);
      const elbow=[u+s*.43,v+(raised?.42:.04),z+.09];
      line(white,.103,[[u+s*(w-.062),v+.16,z],elbow],3);
      line(skin,.071,[elbow,[hand,h,z+.18]],3);
      oval(skin,hand,h,z+.18,.097,.132,.083);
      if(raised) armJoints.push([hand,h,j]);
    }
    oval(skin,u,v+.588,z,.228,.26,.226,10);
    oval(hair,u,v+.661,z-.072,.252,.249,.219,10);
    if(j%2) {
      oval(suit,u,v+.781,z,.267,.16,.265);
      oval(navy,u,v+.756,z+.185,.247,.042,.193);
    } else oval(hair,u+.124,v+.86,z-.12,.137,.148,.143);
    for(const s of [-1,1]) oval(navy,u+s*.087,v+.596,z+.205,.027,.046,.021,5);
  }
  const geometry=finish();
  const p=geometry.attributes.position;
  const wave=new T.BufferAttribute(new Float32Array(3*p.count),3);
  const flap=wave.clone();
  for(let i=0;i<p.count;i++){
    const a=p.getX(i), b=p.getY(i), c=p.getZ(i);
    const buoy=Math.abs(c)<2;
    const u=buoy?Math.abs(a)-18:(a-pole)/2.85;
    if(b>(buoy?2.08:2.96) && u>.01) {
      flap.setXYZ(i,-.06*u,.07*u,.3*u*Math.cos(6*u));
    } else if (!buoy && b>1.56 && c>z+.065) {
      for(const [hand,h,j] of armJoints) {
        if(Math.abs(a-hand)>.162 || b<h-.405) continue;
        const f=Math.min(1,(b-h+.405)/.405)*(j%2?1:-1);
        wave.setXYZ(i,.146*f,.028*f,.058*f);
        break;
      }
    }
  }
  geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=[wave,flap];
  return geometry;
}

// Templates live for the game, like the lake. A retry reuses the same
// buffers. Only transforms, two morph weights and opacity change at runtime.
let templates;
export function courseFleet(facility) {
  templates??=[stationGeometry(-1,0xff5829),stationGeometry(1,0x00b8c3)];
  const root=new T.Group();
  root.name='湖上の応援艇';
  root.visible=false;
  facility.add(root);
  const stations=templates.map(shape=>{
    const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.52,transparent:true,side:T.DoubleSide});
    material.forceSinglePass=true;
    const m=new T.Mesh(shape,material);
    m.layers.enable(1);
    m.visible=false;
    root.add(m);
    return m;
  });
  // One night-only draw for mast lamps. Depth testing keeps the small
  // lenses behind the wing and cockpit; world sizes shrink with distance.
  const bulbs=paintedParts();
  for(const s of [-1,1]) bulbs.oval(0xffce67,s*18,2.79,0,.157,.158,.157);
  bulbs.oval(0xfff2ce,-28,4.22,-8,.17,.17,.17);
  const lamps=new T.Mesh(bulbs.finish(),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  lamps.layers.enable(1);
  root.add(lamps);
  return {
    update(launch,sample,t,night=false){
      root.visible=!!launch;
      if (!launch) return;
      root.position.set(launch.edgeRight,0,-launch.edgeForward);
      root.rotation.y=-launch.heading;
      const dx=(sample?.right??launch.edgeRight)-launch.edgeRight;
      const dz=(sample?.forward??launch.edgeForward)-launch.edgeForward;
      const along=dx*Math.sin(launch.heading)+dz*Math.cos(launch.heading);
      const lateral=dx*Math.cos(launch.heading)-dz*Math.sin(launch.heading);
      const first=Math.max(1,Math.floor((along+30)/100));
      lamps.visible=false;
      for (let n=first;n<=first+1;n++){
        const mesh=stations[n%2], r=n*100;
        // Keep the floats on the radial line rather than on its tangent.
        const station=Math.sqrt(r*r-18*18), gap=station-along;
        const opacity=(1-T.MathUtils.smoothstep(gap,112,168))*T.MathUtils.smoothstep(gap,-29,-10)*
          (1-T.MathUtils.smoothstep(Math.abs(lateral),4,15)*(1-T.MathUtils.smoothstep(Math.abs(gap),18,42)));
        mesh.visible=opacity>.01;
        mesh.material.opacity=opacity;
        mesh.position.set(0,.048*Math.sin(t*2.9+n),-station);
        if(night && mesh.visible && gap>0 && !lamps.visible) {
          lamps.visible=true;
          lamps.position.copy(mesh.position);
          lamps.scale.x=n%2?-1:1;
        }
        mesh.morphTargetInfluences[0]=Math.sin(6.8*t+n);
        mesh.morphTargetInfluences[1]=Math.sin(8*t+n);
      }
    },
    dispose(){
      root.removeFromParent();
      lamps.geometry.dispose();lamps.material.dispose();
      for(const mesh of stations)mesh.material.dispose();
    }
  };
}
