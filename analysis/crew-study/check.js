import assert from 'node:assert/strict';
import * as T from 'three';
import { createTransport } from '../../src/rendering/transport.js';
import { createAircraft } from '../../src/rendering/aircraft.js';
import { readHeadlessModel } from '../../src/rendering/authored-models.js';
import { sportKit } from '../../src/rendering/crew-study/sport.js';

const kit=sportKit();
const facility=new T.Group();
const move=createTransport(facility,await readHeadlessModel('ground-crew.glb'));
const model=createAircraft();
facility.add(model);
const wing=model.getObjectByName('main-wing');
const up=new T.Vector3(0,1,0), point=new T.Vector3();
const ray=new T.Raycaster();
let minimum=[10,10],distance=[0,0],n=0,overlap=[0,0];
for(let i=0;i<=60;i++){
  move({model,session:{aircraftId:'ryukai',onDeck:{}}},i*.1,1,()=>{
    const runner=model.parent.children.filter(p=>p.getObjectByName('L_ArmEnd'))[3];
    const head=runner.getObjectByName('Head');
    for(const [k,g] of [head.geometry,kit.get('Head')].entries()){
      const pos=g.attributes.position;
      for(let v=0;v<pos.count;v+=7){
        if(pos.getY(v)<.05)continue;
        point.fromBufferAttribute(pos,v).applyMatrix4(head.matrixWorld);
        ray.set(point.clone().addScaledVector(up,-.5),up);
        const hit=ray.intersectObject(wing,true)[0];
        if(hit){
          minimum[k]=Math.min(minimum[k],hit.distance-.5);
          if(hit.distance<.5)overlap[k]++;
        }
      }
    }
    for(const side of ['L','R']){
      const hand=runner.getObjectByName(side+'_ArmEnd');
      for(const [k,g] of [hand.geometry,kit.get(hand.name)].entries()){
        const pos=g.attributes.position;
        let highest=-Infinity;
        for(let v=0;v<pos.count;v++)highest=Math.max(highest,point.fromBufferAttribute(pos,v).applyMatrix4(hand.matrixWorld).y);
        hand.getWorldPosition(point);
        ray.set(point,up);
        const hit=ray.intersectObject(wing,true)[0];
        if(!hit)throw Error('missing support');
        distance[k]=Math.max(distance[k],Math.abs(hit.point.y-highest));
      }
      n++;
    }
  });
}
console.log({minimum,distance,n,overlap});
assert.equal(n,122);
assert.ok(Number.isFinite(minimum[1]) && minimum[1] > 0 && minimum[1] < 1);
assert.ok(distance[1] < .015);
assert.equal(overlap[1],0);
