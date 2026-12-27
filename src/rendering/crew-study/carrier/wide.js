import {BufferGeometry, Float32BufferAttribute, Matrix4, Skeleton, SkinnedMesh, Uint16BufferAttribute} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {sleeveRest} from './raglan.js';
import {crewFinish} from '../surface.js';

// The transport solver still poses the joint nodes. In the wide shot only
// the face needs morphs. One palette carries the entire clothed body.
export function wideBody(kit) {
  const names=[...kit.keys()].filter(name=>name!=='Head');
  const bends=names.filter(name=>name.endsWith('Lower'));
  const parts=names.map((name,index)=>{
    const source=kit.get(name),part=new BufferGeometry();
    for(const key of ['position','normal','color','finishData'])part.setAttribute(key,source.attributes[key]);
    part.setIndex(source.index);
    const count=source.attributes.position.count;
    const ids=new Uint16Array(4*count),weights=new Float32Array(4*count);
    const lower=name.endsWith('Lower');
    const sleeve=name.endsWith('ArmUpper');
    const upper=sleeve?names.length+Number(name.startsWith('R_')):lower?names.indexOf(name.replace('Lower','Upper')):index;
    // Limb vertices use the shoulder/hip origin. Shift to the lower bone's
    // rest frame using a dedicated bone inverse, as in the near rig.
    const bendIndex=names.length+2+bends.indexOf(name);
    for(let i=0;i<count;i++){
      ids[i*4]=upper;ids[i*4+1]=index;
      const bend=lower||sleeve?source.attributes.skinWeight.getY(i):0;
      const mid=lower?source.attributes.skinWeight.getZ(i):0;
      if(lower)ids[4*i+2]=bendIndex;
      weights[4*i]=1-bend-mid;weights[4*i+1]=bend;weights[4*i+2]=mid;
    }
    part.setAttribute('skinIndex',new Uint16BufferAttribute(ids,4));
    part.setAttribute('skinWeight',new Float32BufferAttribute(weights,4));
    return part;
  });
  const geometry=mergeGeometries(parts);
  const empty=new BufferGeometry();
  return actor=>{
    const joints=names.map(name=>actor.root.getObjectByName(name));
    const inverse=names.map(name=>new Matrix4().makeTranslation(0,
      name.endsWith('Lower')?(name.includes('Arm')?.315:.415):0,0));
    for(const side of [-1,1]){
      joints.push(actor.torso);
      inverse.push(sleeveRest(side));
    }
    const body=new SkinnedMesh(geometry,crewFinish);
    body.name='transport-kit';
    const frames=bends.map(name=>joints[names.indexOf(name)].getObjectByName('Bend'));
    body.bind(new Skeleton([...joints,...frames],[...inverse,...bends.map(name=>inverse[names.indexOf(name)])]),new Matrix4());
    body.frustumCulled=false;
    body.castShadow=body.receiveShadow=true;
    actor.root.add(body);
    for(const joint of joints){
      // The face is a child of Torso. Keep the transform visible but skip
      // drawing the source mesh in every camera and shadow pass.
      joint.layers.disableAll();
      joint.geometry=empty;
      joint.morphTargetInfluences=joint===actor.torso?[0]:undefined;
    }
  };
}
