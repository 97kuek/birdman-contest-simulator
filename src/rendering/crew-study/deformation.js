import { BufferGeometry, Float32BufferAttribute } from 'three';

// Store displacements in joint space so every instance can use its own
// weights. Rebuild the normal deltas once, never on a frame or replay seek.
export function poseTarget(g,name,sculpt){
  const {position,normal}=g.attributes;
  const shape=new BufferGeometry().setIndex(g.index);
  const moved=position.clone();
  for(let i=0;i<position.count;i++){
    sculpt(moved,i,position.getX(i),position.getY(i),position.getZ(i));
  }
  shape.setAttribute('position',moved);
  shape.computeVertexNormals();
  for(const source of [position,normal]){
    const key=source===position?'position':'normal';
    const values=shape.attributes[key].array;
    for(let i=0;i<values.length;i++) values[i]-=source.array[i];
    const attr=new Float32BufferAttribute(values,3);
    attr.name=name;
    (g.morphAttributes[key]??=[]).push(attr);
  }
  g.morphTargetsRelative=true;
}
