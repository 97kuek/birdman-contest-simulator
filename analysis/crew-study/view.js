import { stand } from './pose.js';
import * as T from 'three';
import { createTransport } from '../../src/rendering/transport.js';
import { createAircraft } from '../../src/rendering/aircraft.js';
import { loadAuthoredModel } from '../../src/rendering/authored-models.js';
import { crewFinish } from '../../src/rendering/crew-study/surface.js';
import { sportKit } from '../../src/rendering/crew-study/sport.js';

const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
renderer.setPixelRatio(Math.min(2,devicePixelRatio));
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;
const camera=new T.PerspectiveCamera(27,1,.01,20);
const scene=new T.Scene();
scene.add(new T.HemisphereLight(0xfffcf4,0xffeeef,1.75));
const sun=new T.DirectionalLight(0xfff4de,2.05);
sun.position.set(3,5,-4);
sun.castShadow=true;
Object.assign(sun.shadow.camera,{left:-1.55,right:1.55,top:2.1,bottom:-1,near:1,far:11});
sun.shadow.mapSize.set(1024,1024);
sun.shadow.normalBias=.004;
scene.add(sun);
const rim=new T.DirectionalLight(0xb7ecff,2.6);
rim.position.set(-2,2,3);
scene.add(rim);
const floor=new T.Mesh(new T.PlaneGeometry(12,12),new T.ShadowMaterial({color:0x265970,opacity:.17}));
floor.rotation.x=-Math.PI/2;
floor.receiveShadow=true;
scene.add(floor);
const crew=await loadAuthoredModel('ground-crew');
const original=createAircraft(), facility=new T.Group();
facility.add(original);
const move=createTransport(facility,crew);
const flight={model:original,session:{aircraftId:'ryukai',onDeck:{}}};
const kit=sportKit();
let pair,wing;
function animateRig(seconds) {
  move(flight,seconds,1,()=>{
    // Fourth carrier holds the starboard wing. Sample BOTH outfits from that same pose.
    const runner=original.parent.children.filter(c=>c.getObjectByName('L_ArmEnd'))[3];
    const panel=original.getObjectByName('main-wing');
    if(!pair){
      pair=[runner.clone(),runner.clone()];
      pair[1].traverse(p=>{if(p.isMesh){p.geometry=kit.get(p.name);p.material=crewFinish;p.updateMorphTargets();}});
      for(const [i,avatar] of pair.entries()){
        scene.add(avatar);
        let triangles=0;
        avatar.traverse(p=>{if(p.isMesh)triangles+=(p.geometry.index?.count??p.geometry.attributes.position.count)/3;});
        document.querySelector(i?'#after':'#before').textContent='三角形 '+triangles.toLocaleString()+' 枚';
        avatar.position.set(0,0,0);
        avatar.rotation.set(0,0,0);
      }
      wing=panel.clone();
      wing.traverse(p=>{p.castShadow=false;});
      scene.add(wing);
    }
    if(mode!=='carry')return;
    const inv=runner.matrixWorld.clone().invert();
    const local=new T.Matrix4().makeScale(...runner.scale.toArray()).multiply(inv).multiply(panel.matrixWorld);
    local.decompose(wing.position,wing.quaternion,wing.scale);
    for(const avatar of pair) avatar.traverse(p=>{
      if(!p.isMesh)return;
      const src=runner.getObjectByName(p.name);
      p.position.copy(src.position);p.quaternion.copy(src.quaternion);p.scale.copy(src.scale);
    });
  });
}

let mode='standing',angle=-.34,seconds=0,playing=false;
animateRig(0);
pair.forEach(stand);
function render(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  if(canvas.width!==Math.floor(w*renderer.getPixelRatio()) || canvas.height!==Math.floor(h*renderer.getPixelRatio())) renderer.setSize(w,h,false);
  renderer.setScissorTest(true);
  wing.visible=mode==='carry';
  camera.aspect=w*.5/h;
  const close=mode==='closeup',mid=close?1.51:.86;
  const distance=Math.max(close?1.67:4.99,(close?1.05:2.18)/camera.aspect);
  camera.position.set(Math.sin(angle)*distance,mid+(close?.035:.29),-Math.cos(angle)*distance);
  camera.lookAt(0,mid,0);
  camera.setViewOffset(w/2,h,0,Math.min(h*.054,32),w/2,h);
  for(const i of [0,1]){
    pair[0].visible=i===0;pair[1].visible=i===1;
    renderer.setViewport(i*w/2,0,w/2,h);
    renderer.setScissor(i*w/2,0,w/2,h);
    renderer.render(scene,camera);
  }
}
let last=0;
function tick(t){
  const dt=Math.min(.06,(t-last)/1000);last=t;
  if(playing){
    if(mode==='carry'){seconds+=dt;animateRig(seconds%6);}
    else angle+=dt*.6;
    render();
  }
  requestAnimationFrame(tick);
}
const play=document.querySelector('#play');
function playback(on){
  playing=on;
  play.textContent=on?'停止':mode==='carry'?'再生':'自動回転';
}
play.onclick=()=>playback(!playing);
for(const button of document.querySelectorAll('nav button'))button.onclick=()=>{
  mode=button.id;
  canvas.parentElement.toggleAttribute('data-close',mode==='closeup');
  for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-pressed',b===button);
  angle=mode==='carry'?.64:-.34;
  seconds=0;
  if(mode==='carry')animateRig(0);else pair.forEach(stand);
  playback(mode==='carry'&&!matchMedia('(prefers-reduced-motion: reduce)').matches);
  render();
};
let x;
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);playback(false);x=e.clientX;};
canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId)){angle+=(e.clientX-x)*.012;x=e.clientX;render();}};
new ResizeObserver(render).observe(canvas);
render();
requestAnimationFrame(tick);
if(location.hash==='#portrait')document.querySelector('#closeup').click();
