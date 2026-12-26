// node analysis/crew-study/export.js
// Bake joint transforms in the carrier's local space. Leave root motion to the game.
import { mkdir, writeFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createAircraft } from '../../src/rendering/aircraft.js';
import { createTransport } from '../../src/rendering/transport.js';
import { readHeadlessModel, parseHeadlessModel } from '../../src/rendering/authored-models.js';
import { dressCarrier } from '../../src/rendering/crew-study/sport.js';
import { stand } from './pose.js';

const facility=new T.Group(),model=createAircraft();
facility.add(model);
const groundCrew=await readHeadlessModel('ground-crew.glb');
const move=createTransport(facility,groundCrew,dressCarrier);
const frames=[],joints=new Map();
let avatar;
for(let i=0;i<=180;i++){
  const time=i/30;
  move({model,session:{aircraftId:'ryukai',onDeck:{}}},time,1,()=>{
    const runner=model.parent.children.filter(p=>p.getObjectByName('L_ArmEnd'))[3];
    if(!avatar){
      avatar=runner.clone();
      avatar.name='WingCarrier';
      avatar.position.set(0,0,0);
      avatar.quaternion.identity();
      stand(avatar);
    }
    frames.push(time);
    runner.traverse(p=>{
      if(!p.isMesh)return;
      if(!joints.has(p.name))joints.set(p.name,{position:[],quaternion:[],scale:[]});
      const out=joints.get(p.name);
      for(const key of Object.keys(out))out[key].push(...p[key].toArray());
    });
  });
}
const tracks=[];
for(const [name,channels] of joints)for(const [key,values] of Object.entries(channels)){
  const Type=key==='quaternion'?T.QuaternionKeyframeTrack:T.VectorKeyframeTrack;
  tracks.push(new Type(name+'.'+key,frames,values));
}
const clip=new T.AnimationClip('Carry',-1,tracks).optimize();
globalThis.FileReader??=class {
  async readAsArrayBuffer(blob){
    this.result=await blob.arrayBuffer();
    this.onloadend();
  }
};
const output=await new GLTFExporter().parseAsync(avatar,{binary:true,animations:[clip]});
const verify=await parseHeadlessModel(new Uint8Array(output));
let triangles=0;
verify.traverse(p=>{if(p.isMesh)triangles+=p.geometry.index.count/3;});
let expected=0;
avatar.traverse(p=>{ if(p.isMesh)expected+=p.geometry.index.count/3; });
if(!triangles || triangles!==expected)throw Error('Missing geometry');
const dir=new URL('../../.cache/crew-study/',import.meta.url);
await mkdir(dir,{recursive:true});
await writeFile(new URL('wing-carrier.glb',dir),new Uint8Array(output));
console.log(avatar.name,triangles,clip.duration,output.byteLength);
