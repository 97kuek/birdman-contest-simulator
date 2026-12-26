import * as T from 'three';
import { stand } from './pose.js';
import { loadAuthoredModel } from '../../src/rendering/authored-models.js';
import { createCrewMembers } from '../../src/rendering/crew-model.js';
import { dressTeam, roles } from '../../src/rendering/crew-study/team.js';

const canvas=document.querySelector('canvas'), select=document.querySelector('select');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,12);
const sun=new T.DirectionalLight(0xfff5db,2.15), rim=new T.DirectionalLight(0xc3ecff,2.85);
sun.position.set(3,5,-4);
rim.position.set(-2,3,3);
scene.add(sun,rim,new T.HemisphereLight(0xfffcf4,0xffeeef,1.7));
const rig=await loadAuthoredModel('ground-crew');
const members=createCrewMembers(rig,'ryukai',roles.length);
const lineup=[10,0,1,11,2,3,4,5,6,7,8,9];
for (const slot of lineup) {
  const text=document.createElement('span');
  text.textContent=roles[slot];
  canvas.parentElement.append(text);
  stand(members[slot].root);
}
let full=false,yaw=0;
function draw(){
  const {clientWidth:w,clientHeight:h}=canvas;
  const cols=matchMedia('(max-width:650px)').matches?3:4;
  const width=w/cols,cell=h/(12/cols),height=cell-22;
  renderer.setSize(w,h,false);
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  lineup.forEach((id,i)=>{
    const {root,head,scale}=members[id];
    const x=i%cols*width,y=h-(1+Math.floor(i/cols))*cell+22;
    renderer.setViewport(x,y,width,height);
    renderer.setScissor(x,y,width,height);
    root.rotation.y=yaw+(i%2===0?-.19:.19);
    scene.add(root);
    const center=full ? .945:head.getWorldPosition(new T.Vector3()).y-.075*scale;
    const radius=Math.max(full?1.02:.37,(full ? .55 : .32)*height/width);
    camera.top=radius;
    camera.bottom=-radius;
    camera.right=radius*width/height;
    camera.left=-camera.right;
    camera.position.set(0,center,-3);
    camera.lookAt(0,center,0);
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
    scene.remove(root);
  });
  canvas.dataset.ready='';
}
select.onchange=()=>{
  dressTeam(members,select.value);
  draw();
};
select.onchange();
new ResizeObserver(draw).observe(canvas);
canvas.onpointerdown=e=>canvas.setPointerCapture(e.pointerId);
canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId)){yaw+=e.movementX*.016;draw();}};
document.querySelector('button').onclick=e=>{
  full=!full;
  e.currentTarget.textContent=full?'顔':'全身';
  draw();
};
