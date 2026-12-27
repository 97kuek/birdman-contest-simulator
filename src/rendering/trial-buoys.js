import { Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three';
import { timeTrial, trialById } from '../domain/time-trial.js';
import { windAt } from '../domain/weather.js';

// Side-mounted race banners stay readable across the course. Only the free
// edge flexes in the local wind. The float and its timing plane never drift.
function banner(body,material) {
  const turn=!body.position.x, side=Math.sign(body.position.x)||1;
  const columns=turn?9:12, rows=6;
  const cloth=new PlaneGeometry(1,1,columns,rows).toNonIndexed();
  const {position,uv}=cloth.attributes;
  position.setUsage(DynamicDrawUsage);
  const pigment=new Color(turn?0xff5505:0x006bef), white=new Color(0xfffef2);
  const strips=Array.from({length:columns+1},()=>[]);
  const colors=[];
  for(let j=0;j<position.count;j++){
    strips[Math.round(uv.getX(j)*columns)].push(j);
    const cell=Math.floor(j/6), col=cell%columns, row=Math.floor(cell/columns);
    const checked=col>=columns-3 && (row+col)%2===0;
    (checked?white:pigment).toArray(colors,j*3);
  }
  cloth.setAttribute('color',new Float32BufferAttribute(colors,3));
  const flag=new Mesh(cloth,material);
  body.add(flag);
  flag.position.set(side*(turn?.55:.12),turn?10.12:9.95,0);
  const field={right:body.position.x,height:8.5};
  return (t,weather,offset,reduced)=>{
    field.forward=field.pathLength=-body.position.z;
    field.gustOffset=offset;
    const {headwind,crosswind=0}=windAt(weather,field,t);
    const strength=Math.min(1,Math.hypot(headwind,crosswind)/3);
    const bow=reduced?0:Math.tanh(headwind*.55);
    const phase=t*5+field.right;
    for(let col=0;col<=columns;col++){
      const u=col/columns;
      const ripple=reduced?0:Math.sin(phase-8*u)*(.1+.22*strength);
      const x=side*(turn?4.35:5.8)*u;
      const y=u*(.32-ripple*.5);
      const z=u*(bow*1.15+ripple);
      for(const j of strips[col])position.setXYZ(j,x,-(1-uv.getY(j))*3.1-y,z);
    }
    position.needsUpdate=true;
  };
}

export function createTrialBuoys(template) {
  const group=new Group(), flags=[];
  const material=new MeshStandardMaterial({vertexColors:true,roughness:.59,emissive:0x15222b});
  const cloth=new MeshBasicMaterial({vertexColors:true,side:DoubleSide,toneMapped:false});
  const {line,halfWidth,buoy}=timeTrial;
  for(const x of [-halfWidth,halfWidth,0]){
    const body=new Mesh(template.getObjectByName(x?'timing':'outbound').geometry,material);
    body.position.set(x,0,x?-line:-buoy);
    group.add(body);
    flags.push(banner(body,cloth));
  }
  const anchor=new Vector3();
  let lastFrame, lastWeather;
  return {group,update(leg,t,reduced,id,weather='day-easy',offset=0){
    const course=trialById(id);
    group.visible=leg!=null && !!course;
    if (!group.visible) return;
    const frame=reduced?-1:Math.floor(t*18);
    if(lastFrame===frame && lastWeather===weather && -group.children[2].position.z===course.buoy)return;
    lastFrame=frame;
    lastWeather=weather;
    cloth.color.setScalar(weather.startsWith('night')?.65:1);
    for(const [i,b] of group.children.entries()) {
      b.position.z=b.position.x ? -course.line : -course.buoy;
      const phase=t*1.7+b.position.x;
      b.position.y=reduced?0:.07*Math.sin(phase);
      b.rotation.z=reduced?0:.018*Math.sin(phase+.5);
      flags[i](t,weather,offset,reduced);
    }
  },project(camera,pins,leg,cockpit=false) {
    // Project in the same lake coordinates as the timing planes, even after
    // changing the launch heading or orbiting the camera. No layout reads.
    if(!group.visible || pins.hidden)return;
    camera.updateMatrixWorld();
    const pin=pins.children[0];
    pin.hidden=leg!==1;
    if(pin.hidden)return;
    group.children[2].localToWorld(anchor.set(0,13,0)).project(camera);
    pin.hidden=anchor.z>1 || anchor.z< -1 || Math.abs(anchor.y)>.87;
    if(pin.hidden)return;
    const edge=Math.abs(anchor.x)>.86;
    // Keep the turn colour visible when the centre strut masks the pole.
    const covered=cockpit && Math.abs(anchor.x)*camera.aspect<.135;
    if (pin.toggleAttribute && pin.hasAttribute('data-covered')!==covered)
      pin.toggleAttribute('data-covered',covered);
    const direction=edge?(anchor.x<0?'left':'right'):'';
    if(pin.dataset.edge!==direction)pin.dataset.edge=direction;
    pin.style.left=(50+Math.min(43,Math.max(-43,anchor.x*50))).toFixed(2)+'%';
    pin.style.top=(50-anchor.y*50).toFixed(2)+'%';
  }};
}
