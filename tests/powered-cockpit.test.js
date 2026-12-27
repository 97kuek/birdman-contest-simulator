import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { InstrumentDetail } from '../src/rendering/aircraft/instrument-detail.js';

test('聯と名大TTは近景の計器外装を1描画にまとめ、銘板と液晶はペダル一周を通して見える', async t=>{
  const template=await loadAircraftTemplate('ren');
  const labels=[];
  globalThis.document={createElement:()=>({getContext:()=>({
    fillRect(){},fillText(text){labels.push(text);},
  })})};
  t.after(()=>{delete globalThis.document;});
  const cases=new Map();
  for(const id of ['ren','nagoya','ren']) {
    const plane=createRenAircraft(template,id);
    if(id==='nagoya')fitNagoya(plane);
    const face=plane.getObjectByName('cockpit-screen'), mount=face.parent;
    const lod=new InstrumentDetail(plane.getObjectByName('cockpit-instrument-hardware'),face);
    mount.add(lod);
    mount.scale.multiplyScalar(1.19);
    await lod.load();
    const panel=lod.detail;
    assert.ok(panel.isMesh && !panel.children.length && !panel.geometry.groups.length);
    assert.ok(mount.userData.excludeFromHull && lod.userData.excludeFromHull);
    assert.ok(panel.geometry.index.count/3<2000);
    assert.ok(panel.material.map.isCanvasTexture);
    if(cases.has(id)) {
      assert.equal(cases.get(id).geometry,panel.geometry);
      assert.equal(cases.get(id).material,panel.material);
      continue;
    }
    cases.set(id,panel);
    const {position,uv}=panel.geometry.attributes;
    const plate=[];
    for(let i=0;i<uv.count;i++) if(uv.getY(i)>0) {
      const p=new Vector3().fromBufferAttribute(position,i);
      assert.ok(p.y<-.076 && Math.abs(p.x)<.038);
      plate.push(p);
    }
    assert.equal(plate.length,4);
    panel.visible=true;
    lod.housing.visible=false;
    const parts=[];
    plane.traverseVisible(p=>{if(p.isMesh && !p.material.transparent)parts.push(p);});
    for(let step=0;step<12;step++) {
      plane.userData.poseMechanisms({crankAngle:step*Math.PI/6});
      plane.updateMatrixWorld(true);
      const eye=plane.getObjectByName('pilot-eye').getWorldPosition(new Vector3());
      for(const p of plate) {
        const target=mount.localToWorld(new Vector3(p.x*.96,p.y+.0003*Math.sign(-.0885-p.y),p.z));
        const ray=new Raycaster(eye,target.clone().sub(eye).normalize(),.02,eye.distanceTo(target)+.0001);
        const hit=ray.intersectObjects(parts,false)[0];
        assert.ok(hit?.object===panel && hit.uv.y>0,id+' plate '+step+' '+hit?.object.name);
        const corner=face.localToWorld(new Vector3(Math.sign(p.x)*.045,Math.sign(p.y+.0885)*.075,.0015));
        ray.set(eye,corner.clone().sub(eye).normalize());
        ray.far=eye.distanceTo(corner)+.0001;
        assert.equal(ray.intersectObjects(parts,false)[0]?.object.name,'cockpit-screen');
      }
    }
  }
  assert.deepEqual(labels,['聯','名大TT']);
  assert.notEqual(cases.get('ren').geometry,cases.get('nagoya').geometry);
});
