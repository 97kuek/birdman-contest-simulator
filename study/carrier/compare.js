import * as T from 'three';
import {stature} from '../../src/rendering/crew-study/carrier/profiles.js';
import {prepareSquad} from '../../src/rendering/crew-study/carrier/load.js';
import {loadAuthoredModel} from '../../src/rendering/authored-models.js';
import {createLaunchCrew} from '../../src/rendering/crew.js';
import {dressMember,roles} from '../../src/rendering/crew-study/team.js';
import {poseRunner,reachHand,resetRunner} from '../../src/rendering/crew-motion.js';
import {expression} from '../../src/rendering/crew-study/movement.js';
import {drape} from '../../src/rendering/crew-study/fabric.js';
import {grasp} from '../../src/rendering/crew-study/hands.js';
import {launchProfile} from '../../src/domain/launch.js';
import {vec,sin,cos,PI,step,clamp} from '../../src/rendering/crew-study/carrier/mesh.js';

const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;
renderer.setScissorTest(true);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(28,1,.05,80);
const sky=new T.HemisphereLight(0xfffcf7,0xffd8c7,1.7);
const light=new T.DirectionalLight(0xfff6e8,2.08);
light.position.set(2.1,4,-3.5);
light.castShadow=true;
light.shadow.mapSize.set(1024,1024);
Object.assign(light.shadow.camera,{left:-1.65,right:1.65,bottom:-1,top:2.3,near:.1,far:12});
light.shadow.camera.updateProjectionMatrix();
light.shadow.normalBias=.003;light.shadow.bias=-.00015;
const rim=new T.DirectionalLight(0xfff5e4,2.2);rim.position.set(-1.7,2.3,2);
const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.ShadowMaterial({opacity:.16}));
floor.rotation.x=-PI/2;floor.receiveShadow=true;
scene.add(sky,light,rim,floor);
canvas.style.background='linear-gradient(155deg,#c4f0ed,#e8f7ff 46%,#ffe9bf)';
const [ground,team]=await Promise.all([loadAuthoredModel('ground-crew'),prepareSquad()]);
const main=document.querySelector('main'),gallery=document.querySelector('#squad'),role=document.querySelector('#role');
const order=[10,2,3,0,1,4,5,6,7,8,9,11];
const roster=new Map();
function member(slot,trial){
  const key=slot+(trial?12:0);
  if(!roster.has(key)){
    const crew=createLaunchCrew(ground,'ryukai');
    const actor=crew.members[0];
    actor.scale=stature[slot];
    actor.root.scale.setScalar(actor.scale);
    if(trial)team.fit(actor,slot,'ryukai');
    else dressMember(actor,slot,'ryukai');
    roster.set(key,{actor,crew});
  }
  return roster.get(key);
}
let actors=[],index=0;
function openMember(i){
  index=(i+order.length)%order.length;
  main.classList.remove('gallery');
  gallery.hidden=true;
  const slot=order[index];
  role.textContent=roles[slot]+'  ▦';
  role.setAttribute('aria-label',roles[slot]+'・全員を見る');
  for(const item of actors)scene.remove(item.actor.root);
  actors=[member(slot,false),member(slot,true)];
  for(const item of actors)scene.add(item.actor.root);
  buttons[2].hidden=slot<2||slot>9;
  select(buttons[2].hidden&&mode===2?0:mode);
  resize();
}
function showRoster(){
  main.classList.add('gallery');
  gallery.hidden=false;
  role.textContent='メンバー 12人';
  role.disabled=true;mode=0;pitch=.015;
  for(const item of actors)scene.remove(item.actor.root);
  actors=[];
  resize();
}
for(const [i,slot] of order.entries()){
  const tile=document.createElement('button');
  const label=document.createElement('span');
  label.textContent=roles[slot];
  tile.append(label);gallery.append(tile);
  tile.onclick=()=>{role.disabled=false;openMember(i);};
}
role.onclick=showRoster;
document.querySelector('#prev').onclick=()=>openMember(index-1);
document.querySelector('#next').onclick=()=>openMember(index+1);
// One section of the trailing edge under the palms, not the whole glider.
const wing=new T.Group();
for(const [z,width,height,color] of [[0,.23,.029,0xf7faf4],[.118,.006,.03,0x008da2],[-.13,.03,.032,0x3cbcc6],[-.198,.106,.034,0xeaf8fa]]){
  const strip=new T.Mesh(new T.BoxGeometry(2.9,height,width),new T.MeshStandardMaterial({color,roughness:.55}));
  strip.position.z=z;strip.receiveShadow=true;
  wing.add(strip);
}
scene.add(wing);
const launch=launchProfile(1,0,0);
const buttons=[...document.querySelectorAll('footer nav:first-child button')];
let mode=0,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,angle=.28,pitch=.015,t=0,last=0,dirty=true;
function select(index){
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
  if(index===2 && mode!==2)pitch=.39;
  if(index!==2 && mode===2)pitch=.015;
  mode=index;dirty=true;
  for(const {actor,crew} of actors){
    if(mode===2)crew.update({...launch},0);
    actor.root.position.set(0,0,0);actor.root.rotation.set(0,0,0);resetRunner(actor);
    actor.torso.scale.y=1;
  }
}
buttons.forEach((b,i)=>b.onclick=()=>select(i));
const pause=document.querySelector('#pause');
function buttonText(){pause.textContent=paused?'再生':'一時停止';}
pause.onclick=()=>{paused=!paused;buttonText();};
buttonText();
document.querySelector('#reset').onclick=()=>{angle=pitch=0;dirty=true;};
let start;
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start=[angle,pitch,e.clientX,e.clientY];};
canvas.onpointermove=e=>{
  if(!start)return;
  angle=start[0]+(e.clientX-start[2])*.009;
  pitch=clamp(start[1]+(e.clientY-start[3])*.006,-.28,.47);
  dirty=true;
};
canvas.onlostpointercapture=()=>{start=null;};
function pose({actor},t){
  const beat=t%5.4;
  const nod=sin(PI*step(beat,1.07,1.65))**2;
  const call=step(beat,.93,1.08)*(1-step(beat,1.26,1.44));
  const blink=1-step(Math.abs(beat-.67),.018,.107)+1-step(Math.abs(beat-3.94),.014,.095);
  const mood=.38+.61*step(beat,.8,1.02)*(1-step(beat,2.55,3.15));
  const look=step(beat,.25,.95)*(1-step(beat,2.55,3.48));
  if(mode!==2){
    poseRunner(actor,0,0,null,0,0,0,0,0,false,{lean:0,roll:0,twist:.06*sin(t*1.8),shift:.013*sin(t*1.8),dip:.004*cos(t*2.9)});
    for(const a of actor.arms){
      reachHand(a,actor.torso,vec(a.sign*.245,.693,-.066+.022*a.sign*sin(t*1.8)),true);

      grasp(a,.26);
    }
  }else{
    const a=actor.arms[0].end.position;
    wing.position.set(0,actor.scale*a.y+.004,a.z*actor.scale-.111);
    wing.rotation.x=.32;
  }
  actor.head.rotation.set((mode===2?.30:0)-nod*.26+.026*sin(t*2.7),-.18*look+.026*sin(t*1.3),.054*look);
  expression(actor.head,.41*look,mood,blink,call);
  drape(actor,t,0,.21*sin(t*2.4));
}
let w,h,portrait;
function resize(){
  w=canvas.clientWidth;h=canvas.clientHeight;
  portrait=matchMedia('(max-width:740px) and (orientation:portrait)').matches;
  renderer.setSize(w,h,false);
  dirty=true;
}
new ResizeObserver(resize).observe(canvas);
if(location.hash==='#team')showRoster();
else openMember(1);
document.querySelector('#loading').hidden=true;
function portraits(){
  const cols=portrait?3:4,rows=12/cols;
  const W=w/cols,H=h/rows;
  camera.aspect=W/H;
  const dist=Math.max(.69,.50/camera.aspect)/.495;
  camera.position.set(0,1.439,-dist);camera.lookAt(0,1.439,0);camera.updateProjectionMatrix();
  wing.visible=false;
  renderer.shadowMap.enabled=false;
  for(const [i,slot] of order.entries()){
    const item=member(slot,true),{actor}=item;
    scene.add(actor.root);
    const target=1.439*actor.scale/.98;
    camera.position.y=target;camera.lookAt(0,target,0);
    actor.root.visible=true;
    actor.root.position.set(0,0,0);
    actor.root.rotation.set(0,i%2?.21:-.21,0);
    resetRunner(actor);
    pose(item,1.82+.13*(i%6));
    const x=(i%cols)*W,y=(rows-1-Math.floor(i/cols))*H;
    renderer.setViewport(x,y,W,H);renderer.setScissor(x,y,W,H);
    renderer.render(scene,camera);
    scene.remove(actor.root);
  }
  renderer.shadowMap.enabled=true;
}
function render(now){
  const dt=Math.min(.05,(now-last)/1000);
  if(!w||!h)return;
  if(!gallery.hidden){
    if(dirty){dirty=false;portraits();}
    return;
  }
  if(now-last<(portrait?32:16)||(!dirty&&paused))return;
  last=now;
  if(!paused)t+=dt;
  dirty=false;
  const W=w/(portrait?1:2),H=h/(portrait?2:1);
  camera.aspect=W/H;
  const height=[.74,2.15,1.42][mode];
  const target=[1.439*actors[0].actor.scale/.98,.94,1.095][mode];
  const dist=Math.max(height,[.58,.88,.97][mode]/camera.aspect)/.495;
  camera.position.set(sin(angle)*cos(pitch)*dist,target+sin(pitch)*dist,-cos(angle)*cos(pitch)*dist);
  camera.lookAt(0,target,0);camera.updateProjectionMatrix();
  wing.visible=mode===2;
  for(const [i,item] of actors.entries()){
    pose(item,t);
    for(const {actor} of actors)actor.root.visible=actor===item.actor;
    const x=portrait?0:i*W,y=portrait?(1-i)*H:0;
    renderer.setViewport(x,y,W,H);renderer.setScissor(x,y,W,H);
    renderer.render(scene,camera);
  }
}
renderer.setAnimationLoop(render);
