import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Triangle, Vector3 } from 'three';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { cowlDetail } from '../src/rendering/aircraft/ren-shell.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';

const template=await loadAircraftTemplate('ren');

for(const id of ['ren','nagoya'])test(id+'の外板と風防は端まで閉じ、退化面や未定義の法線がない',()=>{
  const model=createRenAircraft(template,id);
  if(id==='nagoya')fitNagoya(model);
  const shells=model.getObjectsByProperty('name','foam-fairing');
  assert.equal(shells.length,1);
  const glass=model.getObjectByName('windshield');
  assert.ok(glass.material.transparent && glass.material.forceSinglePass);
  const edges=new Map();
  for(const part of [...shells,glass]) {
    const {position,normal}=part.geometry.attributes;
    const keys=[];
    for(let i=0;i<position.count;i++){
      const n=new Vector3().fromBufferAttribute(normal,i);
      assert.ok(Math.abs(n.length()-1)<1e-5);
      const p=new Vector3().fromBufferAttribute(position,i);
      keys.push(p.toArray().map(x=>Math.round(x*1e5)).join(','));
    }
    const faces=part.geometry.index.array;
    for(let i=0;i<faces.length;i+=3) {
      const a=keys[faces[i]],b=keys[faces[i+1]],c=keys[faces[i+2]];
      for(const [start,end] of [[a,b],[b,c],[c,a]]) {
        assert.notEqual(start,end);
        const edge=[start,end].sort().join('/');
        edges.set(edge,(edges.get(edge)??0)+1);
      }
    }
  }
  for(const [edge,count] of edges)assert.equal(count,2,edge);
});

test('聯は元の接水断面を維持し、赤と金の帯は両側の胴体に密着する',()=>{
  const model=createRenAircraft(template);
  const shell=model.getObjectByName('foam-fairing');
  const original=template.getObjectsByProperty('name','foam-fairing');
  assert.deepEqual(Array.from(shell.geometry.attributes.position.array),
    original.flatMap(m=>Array.from(m.geometry.attributes.position.array)));
  assert.ok(!original[0].material.vertexColors);
  assert.ok(model.getObjectByName('ren-canopy-sill').userData.excludeFromHull);
  const sides=new Set();
  cowlDetail((geometry,tint)=>{
    if(![0xce3840,0xf9af37].includes(tint))return;
    const p=geometry.attributes.position, indices=geometry.index.array;
    const ray=new Raycaster(), tri=new Triangle(), mid=new Vector3();
    for(let i=0;i<indices.length;i+=3) {
      tri.setFromAttributeAndIndices(p,indices[i],indices[i+1],indices[i+2]);
      tri.getMidpoint(mid);
      const side=Math.sign(mid.x);
      sides.add(tint*side);
      ray.ray.origin.set(side,mid.y,mid.z);
      ray.ray.direction.set(-side,0,0);
      const gap=side*(mid.x-ray.intersectObject(shell)[0].point.x);
      assert.ok(gap>.001 && gap<.002,'surface gap '+gap);
    }
  },shell.geometry);
  assert.equal(sides.size,4);
});
