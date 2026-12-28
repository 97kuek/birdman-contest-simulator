import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Raycaster, Vector3 } from 'three';
import { createFlightCamera } from '../src/rendering/flight-camera.js';
import { departureCues } from '../src/application/flight-feel.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { InstrumentDetail } from '../src/rendering/aircraft/instrument-detail.js';

test('両機とも縦画面で前支柱の横から正面が見え、離台を通してGPSは枠内に残る',async()=>{
  const template=await loadAircraftTemplate('ren');
  for (const id of ['ren','nagoya']) {
    const aircraft=createRenAircraft(template,id);
    if (id==='nagoya') fitNagoya(aircraft);
    const face=aircraft.getObjectByName('cockpit-screen');
    face.parent.scale.multiplyScalar(1.19);
    const facility=new Group(),modelBase=new Group();
    facility.add(modelBase);
    modelBase.add(aircraft);
    facility.updateMatrixWorld(true);
    const canvas={style:{},addEventListener(){},removeEventListener(){},getRootNode(){return this;}};
    const rig=createFlightCamera({canvas,facility,modelBase,aircraft,reduceMotion:{matches:false},
      preparing:()=>false,onViewChange(){}});
    for (const [width,height] of [[390,844],[320,760],[320,886]]) {
      canvas.clientWidth=width;
      canvas.clientHeight=height;
      rig.setAspect(width/height);
      rig.setView('pilot');
      for (const state of [{rampTravel:0},{rampTravel:.04},{rampTravel:6},{t:0},{t:.3}]) {
        rig.update(null,null,null,null,0,null,departureCues(state));
        // Right edge of the forward strut at the pilot's eye level.
        const edge=new Vector3(.035,rig.camera.position.y,-1.04).project(rig.camera);
        assert.ok(-edge.x*width/2 >= (width===390 ? 18 : 10));
        const {position}=face.geometry.attributes;
        for(let i=0;i<position.count;i++) {
          const point=face.localToWorld(new Vector3().fromBufferAttribute(position,i)).project(rig.camera);
          assert.ok(Math.abs(point.x)<.96 && Math.abs(point.y)<.55);
          assert.ok(point.x<0);
        }
      }
    }
  }
});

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
