import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { gpsRoute } from '../src/rendering/aircraft/ren-gps.js';
import { InstrumentDetail } from '../src/rendering/aircraft/instrument-detail.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createCockpitDisplay } from '../src/rendering/aircraft/display.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren.js';
import { instrumentCue } from '../src/presentation/flight-sound.js';

test('全機の計器でCanvasの左上をGLB表示面の左上に写す', t => {
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  t.after(() => { delete globalThis.document; });
  for (const [aircraftId, create] of [
    ['ren', createRenAircraft], ['ryukai', createAircraft], ['qx25', createQx25Aircraft],
  ]) {
    const aircraft = create();
    createCockpitDisplay(aircraft, { aircraftId, describe() {} });
    const face = aircraft.getObjectByName('cockpit-screen');
    const { position, uv } = face.geometry.attributes;
    assert.equal(face.material.map.flipY, false);
    for (let i = 0; i < position.count; i++) {
      assert.equal(uv.getX(i), position.getX(i) < 0 ? 0 : 1);
      assert.equal(uv.getY(i), position.getY(i) > 0 ? 0 : 1);
    }
  }
});

test('聯の操縦席では風防枠を隠し、両支柱の翼型外装と計器は残す',()=>{
  const plane=createRenAircraft();
  const visible=name=>plane.getObjectByName(name).visible;
  for (const external of [false,true]) {
    plane.userData.showCanopyFrame(external);
    assert.ok(visible('ren-cockpit-frame-foam'));
    assert.equal(visible('ren-cockpit-frame-'),external);
    assert.equal(visible('ren-cockpit-frame-trim'),external);
    assert.ok(visible('ren-canopy-sill'));
    assert.ok(visible('ren-cockpit-frame-carbon') && visible('cockpit-screen'));
  }
});

test('前後の翼型フェアリングがカーボン支柱の全周を覆う',()=>{
  const plane=createRenAircraft();
  plane.userData.showCanopyFrame(false);
  plane.updateMatrixWorld(true);
  const skin=plane.getObjectByName('ren-cockpit-frame-foam');
  const frame=plane.getObjectByName('ren-cockpit-frame-carbon');
  for(const [foot,station,rake] of [[.59,-1.04,0],[1.05,.72,.43/1.6]]) {
    for(let i=0; i<=8; i++) {
      const y=foot+(1.32-foot)*i/8;
      const centre=new Vector3(0,y,station+rake*(y-1.375));
      for(let j=0; j<24; j++) {
        const a=(j+.5)*Math.PI/12;
        const direction=new Vector3(Math.cos(a),0,Math.sin(a));
        const ray=new Raycaster(centre.clone().addScaledVector(direction,-.3),direction);
        const shell=ray.intersectObject(skin)[0];
        const post=ray.intersectObject(frame)[0];
        assert.ok(shell && post && shell.distance+.002 < post.distance);
      }
    }
  }
});

test('聯のGPSはペダルが一周しても操縦者から四隅まで見える', async () => {
  const aircraft = createRenAircraft();
  const screen = aircraft.getObjectByName('cockpit-screen');
  const housing = aircraft.getObjectByName('cockpit-instrument-hardware');
  const detail = new InstrumentDetail(housing, screen);
  screen.parent.add(detail);
  await detail.load();
  assert.ok(detail.detail);
  detail.detail.visible = true;
  screen.geometry.computeBoundingBox();
  const { min, max } = screen.geometry.boundingBox;
  const objects = [];
  aircraft.traverseVisible(part => {
    if (part.isMesh && !part.material.transparent) objects.push(part);
  });
  for (let step = 0; step < 24; step++) {
    aircraft.userData.poseMechanisms({ crankAngle: step * Math.PI / 12 });
    aircraft.updateMatrixWorld(true);
    const eye = aircraft.getObjectByName('pilot-eye').getWorldPosition(new Vector3());
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        const corner = screen.localToWorld(new Vector3(.96 * x, .96 * y, max.z));
        const direction = corner.sub(eye);
        const ray = new Raycaster(eye, direction.clone().normalize(), .012, direction.length() + .0001);
        assert.equal(ray.intersectObjects(objects, false)[0]?.object.name, 'cockpit-screen');
      }
    }
  }
});

test('計器は近景でのみ外装を読み込み、往復や水面反射で表示面を取り替えない', async () => {
  const camera = new PerspectiveCamera(60, 2, .02, 1000);
  camera.userData.renderHeight = 600;
  const details = [];
  for (const create of [createAircraft, createQx25Aircraft, createRenAircraft]) {
    const plane = create();
    const screen = plane.getObjectByName('cockpit-screen');
    const housing = plane.getObjectByName('cockpit-instrument-hardware');
    const lod = new InstrumentDetail(housing, screen);
    screen.parent.add(lod);
    plane.updateMatrixWorld(true);
    const centre = lod.getWorldPosition(new Vector3());
    const view = (distance, side = 0) => {
      camera.position.copy(centre);
      camera.position.z += distance;
      camera.position.x += side;
      camera.updateMatrixWorld();
      lod.update(camera);
    };
    view(60);
    assert.ok(!lod.pending && !screen.visible && housing.visible);
    view(.5, 40);
    assert.ok(!lod.pending);
    view(.5);
    assert.ok(lod.pending && screen.visible && housing.visible);
    const request = lod.pending;
    view(.5);
    assert.equal(lod.pending, request);
    await request;
    view(.5);
    assert.ok(lod.detail.visible && !housing.visible && screen.visible);
    const front = lod.detail;
    assert.equal(front.getObjectByName('cockpit-screen'), undefined);
    const meshes = [];
    front.traverse(part => { if (part.isMesh) meshes.push(part); });
    details.push(meshes[0].geometry);
    const triangles = mesh => mesh.geometry.index.count / 3;
    const total = meshes.reduce((n, m) => n + triangles(m), 0);
    if (create === createRenAircraft) {
      assert.equal(meshes.length,1);
      assert.ok(triangles(housing)<total && total<2000);
      assert.ok(front.geometry.attributes.color);
    } else assert.ok(triangles(housing) * 5 < total);
    view(60);
    assert.ok(!front.visible && housing.visible && !screen.visible);
    view(.5);
    assert.ok(front.visible && screen.visible && !housing.visible);
    assert.equal(lod.detail, front);
    assert.equal(screen, plane.getObjectByName('cockpit-screen'));
  }
  assert.equal(details[0], details[1]);
  assert.notEqual(details[1], details[2]);
});

test('精密計器を取得できない場合も表示面を残し、毎フレーム再試行しない', async () => {
  const plane = createRenAircraft();
  const screen = plane.getObjectByName('cockpit-screen');
  const housing = plane.getObjectByName('cockpit-instrument-hardware');
  let requests = 0;
  const lod = new InstrumentDetail(housing, screen, async () => { requests++; throw Error('offline'); });
  const camera = new PerspectiveCamera();
  camera.position.z = .5;
  camera.updateMatrixWorld();
  lod.update(camera);
  await lod.pending;
  lod.update(camera);
  assert.equal(requests, 1);
  assert.ok(screen.visible && housing.visible && !lod.pending);
});

test('機外から操縦席へ戻ると最新の計器値を一度だけ描き、読み上げは視点を問わず更新する', t => {
  const labels = [], descriptions = [];
  const ctx = new Proxy({ fillText: value => labels.push(value), createLinearGradient: () => ({addColorStop() {}}) },
    { get: (target, key) => target[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
  const aircraft = createRenAircraft();
  const display = createCockpitDisplay(aircraft, {
    aircraftId: 'ren', runway: { width: 30, length: 800 }, describe: value => descriptions.push(value),
  });
  const face = aircraft.getObjectByName('cockpit-screen');
  for (const speed of [6.2, 7.2])
    display.update({ speed, bottomHeight: 1.1, track: 0, forward: 80, right: 0, watts: 203 });
  assert.equal(labels.length, 0);
  assert.match(descriptions[0], /6\.2 m\/s/);
  assert.match(descriptions[1], /7\.2 m\/s/);
  face.onBeforeRender();
  face.onBeforeRender();
  assert.deepEqual(labels.slice(0,3), ['対気 m/s','高度 m','7.2']);
  assert.equal(labels.filter(value => value === '7.2').length,1);
});

test('聯の湖上GPSは読み上げだけの変化では再描画せず、自機とゴーストの進路を描き直す', t => {
  const descriptions = [];
  const ctx = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (target,key) => target[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
  const display = createCockpitDisplay(createRenAircraft(), {
    aircraftId:'ren', describe:value => descriptions.push(value),
  });
  const sample = { t:24, speed:7.2, bottomHeight:3.1, verticalSpeed:0, forward:185, right:0,
    courseId:'tt', courseLeg:1, track:0, heading:0, crosswind:.1, headwind:1.049, updraft:.09 };
  const draw = change => {
    Object.assign(sample,change);
    display.update({...sample});
    display.face.onBeforeRender();
    return display.face.material.map.version;
  };
  const first = draw({});
  assert.match(descriptions[0], /旋回ポール/);
  assert.match(descriptions[0], /上昇気流/);
  assert.equal(draw({distance:190, updraft:.1, watts:220, headwind:1.051}), first);
  assert.equal(descriptions.length,1);
  assert.equal(draw({turnSide:-1}), first);
  assert.match(descriptions.at(-1), /右旋回.*機首方位 0度/);
  assert.equal(draw({heading:Math.PI/2}), first);
  assert.match(descriptions.at(-1), /右旋回.*機首方位 90度/);
  assert.equal(draw({track:.2}), first+1);
  const ghost = {right:12,forward:190,heading:0};
  assert.equal(draw({ghost}), first+2);
  assert.equal(draw({ghost:{...ghost,heading:.3}}), first+3);
  assert.equal(draw({ghost:{...ghost,heading:.3,right:14}}), first+4);
  assert.equal(draw({ghost:null}), first+5);
  assert.equal(draw({verticalSpeed:.3}), first+6);
  assert.equal(draw({headwind:1.49,crosswind:0}), first+7);
  assert.equal(draw({headwind:1.51}), first+8);
  const count = descriptions.length;
  display.invalidate();
  assert.equal(draw({}), first+9);
  assert.equal(descriptions.length,count+1);
  assert.equal(draw({t:24.05,updraft:.046}), first+9);
  assert.equal(draw({t:24.1,updraft:.025}), first+10);
  assert.doesNotMatch(descriptions.at(-1), /気流/);
  assert.equal(draw({t:24.15,updraft:-.1}), first+11);
  assert.match(descriptions.at(-1), /下降気流/);
  assert.equal(draw({t:23,updraft:-.046}), first+12);
  assert.doesNotMatch(descriptions.at(-1), /気流/);
});

test('聯の計器は次の輪への修正方向とペナルティ・中心通過を含む記録を表示する', () => {
  const flight = { courseId:1, courseLeg:2, forward:180, right:24, height:9 };
  assert.equal(gpsRoute(flight).time,'');
  const gps = gpsRoute({...flight, t:27.22, missed:1, centers:1});
  assert.equal(gps.time,'31.2');
  assert.equal(gps.cue,'←');
  assert.equal(gps.target.number,3);
  const finish = gpsRoute({...flight,courseLeg:5,courseTime:48.2});
  assert.equal(finish.time,'');
  assert.equal(finish.cue,'');
  assert.equal(finish.label,'完走 48.2 秒');
});

test('滑空機の手元計器は機首基準の風を描き、離台後も巡航帯と昇降を併記する', t => {
  const labels = [];
  const ctx = new Proxy({fillText: text=>labels.push(text),createLinearGradient:()=>({addColorStop(){}})},
    {get:(target,key)=>target[key]??(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  const plane=createQx25Aircraft();
  const display=createCockpitDisplay(plane,{aircraftId:'qx25',weather:()=> 'head',describe(){}});
  const draw=sample=>{
    labels.length=0;
    display.update({heading:0,speed:10,bottomHeight:6,forward:0,right:0,...sample});
    plane.getObjectByName('cockpit-screen').onBeforeRender();
    return [...labels];
  };
  assert.deepEqual(draw({}),['向かい風','1.2 m/s','速さ m/s','10.0','高さ m','6.0']);
  draw({t:1,verticalSpeed:-.2});
  assert.equal(display.instruments.stable,true);
  draw({t:1,verticalSpeed:-2.7});
  assert.equal(display.instruments.stable,false);
  draw({t:1,verticalSpeed:-.2,bank:.35});
  assert.equal(display.instruments.stable,false);
  assert.equal(draw({heading:Math.PI/2})[0],'左から');
  assert.deepEqual(draw({t:1,distance:10.3,verticalSpeed:-.4}),['10 m','向かい風','1.2 m/s','速さ m/s','10.0','高さ m','6.0']);
  assert.deepEqual(draw({t:1.1,distance:11,verticalSpeed:.5}),['11 m','向かい風','1.2 m/s','速さ m/s','10.0','高さ m','6.0']);
});

test('計器は10の境で文字の高さと一桁の幅を保つ', t => {
  const rows = [];
  const ctx=new Proxy({
    fillText(value,x,y,width) {
      if (/^\d+\.\d$/.test(value)) rows.push({value,width,font:this.font});
    }
  },{get:(target,key)=>target[key]??(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  const display=createCockpitDisplay(createQx25Aircraft(),{aircraftId:'qx25',describe(){}});
  for (const value of [9.9,10]) {
    display.update({heading:0,speed:value,bottomHeight:value,forward:0,right:0});
    display.face.onBeforeRender();
  }
  assert.deepEqual(rows.map(row=>row.value),['9.9','9.9','10.0','10.0']);
  for (const i of [0,1]) {
    assert.match(rows[i].font,/"M PLUS 1"/);
    assert.equal(rows[i].font,rows[i+2].font);
    assert.ok(Math.abs(rows[i].width / rows[i+2].width - .72) < .01);
  }
});

test('滑空時は機体基準の風・鉛直風を読み、巻き戻しと着水に追従する', t => {
  let spoken, arrow;
  const labels = [];
  const ctx = new Proxy({fillText: text=>labels.push(text),rotate: angle=>{arrow=angle;},
    createLinearGradient:()=>({addColorStop(){}})}, {get:(target,key)=>target[key]??(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  const display=createCockpitDisplay(createQx25Aircraft(),{aircraftId:'qx25',weather:()=> 'head',
    describe:value=>{spoken=value;}});
  const draw=sample=>{
    labels.length=0;
    display.update({t:5,heading:.68,speed:10,bottomHeight:.9,tailDistance:87.4,distance:92,
      crosswind:1.1,headwind:0,updraft:.1,groundFactor:.48,...sample});
    display.face.onBeforeRender();
    return [...labels];
  };
  assert.deepEqual(draw({}).slice(0,3),['87 m','右から','1.1 m/s']);
  assert.equal(arrow,-Math.PI/2);
  assert.ok(!labels.includes('水面効果'));
  assert.match(spoken,/上昇気流/);
  const before=display.face.material.map.version;
  draw({rudderDeg:-7,heading:.8});
  assert.match(spoken,/ラダー 左7°/);
  assert.equal(display.face.material.map.version,before);
  draw({updraft:-.1});
  assert.match(spoken,/下降気流/);
  draw({crosswind:-1.1,groundFactor:.65});
  assert.equal(arrow,Math.PI/2);
  assert.match(spoken,/左から/);
  assert.ok(!draw({t:1,groundFactor:.92}).includes('水面効果'));
  assert.ok(!draw({bottomHeight:0}).includes('水面効果'));
});

test('水面1 mの水平飛行は静かに保ち、降下時だけ計器と警報音が同時に切り替わる', t => {
  globalThis.document = {createElement:()=>({getContext:()=>({})})};
  t.after(()=>{delete globalThis.document;});
  for (const [aircraftId, create] of [['ryukai',createAircraft],['qx25',createQx25Aircraft]]) {
    let description;
    const panel=createCockpitDisplay(create(),{aircraftId,describe:text=>{description=text;}});
    const read=(verticalSpeed,values={})=>{
      panel.update({t:5,heading:0,pitch:0,bank:0,bottomHeight:1,height:1.5,speed:8,verticalSpeed,...values});
      return instrumentCue(panel.instruments,5);
    };
    for (const speed of [0,-.12,.5]) {
      assert.equal(read(speed),undefined);
      assert.doesNotMatch(description,/低高度|着水注意/);
    }
    const caution=read(-.6);
    assert.equal(caution[0],710);
    assert.match(description,/低高度/);
    const urgent=read(-1.5);
    assert.ok(urgent[1]<caution[1]);
    assert.match(description,/着水注意/);
    assert.deepEqual(read(0,{bottomHeight:.15}),urgent);
    assert.equal(read(0,{bottomHeight:0}),undefined);
    assert.equal(read(-.12),undefined);
    assert.doesNotMatch(description,/低高度|着水注意/);
  }
});

test('滑空機の巡航目安は機体と設計に追従し、警告と操縦量はリプレイ位置で再描画する', t => {
  const labels = [], markers = [];
  let description;
  const ctx = new Proxy({
    fillText: text => labels.push(text), arc: (x,y) => markers.push([x,y]),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get:(target,key) => target[key] ?? (()=>{}) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
  let design = 8.2;
  function panel(aircraftId) {
    const plane = aircraftId === 'qx25' ? createQx25Aircraft() : createAircraft();
    const display = createCockpitDisplay(plane, { aircraftId, designSpeed: () => design,
      describe: value => { description = value; } });
    return sample => {
      labels.length = 0;
      display.update({ heading:0, pitch:0, bank:0, speed:9.5, bottomHeight:6, height:6.45, ...sample });
      plane.getObjectByName('cockpit-screen').onBeforeRender();
      return [...labels];
    };
  }
  panel('ryukai')({});
  assert.ok(description.includes('巡航目安 10–11 m/s'));
  const custom = panel('custom');
  custom({});
  assert.ok(description.includes('巡航目安 7.7–8.7 m/s'));
  design = 12;
  custom({});
  assert.ok(description.includes('巡航目安 11.5–12.5 m/s'));
  const qx = panel('qx25');
  const low = { bottomHeight:1.1, stallExcess:.03 };
  assert.doesNotMatch(qx(low).join(), /低高度|失速/);
  assert.match(qx({ ...low, t:2 }).join(), /失速注意,9\.5,低高度,1\.1/);
  assert.match(description, /失速注意。低高度。.*巡航目安 9–10/);
  assert.ok(markers.length>0);
  const move = { ...low, t:2, bodyShift:-.09, rudderDeg:17 };
  qx(move);
  assert.match(description,/体重移動 前90 mm、.*ラダー 右17°/);
  qx({ ...move, elevatorDeg:-6 });
  assert.match(description, /体重移動 前90 mm、昇降舵 下げ6°、ラダー 右17°/);
  assert.doesNotMatch(qx({ ...move, t:.1, elevatorDeg:-6 }).join(), /失速/);
  assert.doesNotMatch(description, /失速/);
  assert.doesNotMatch(qx({ ...low, t:4, bottomHeight:0 }).join(), /低高度|失速/);
});

test('夜間のプラットホームでは最初の描画から飛行時と同じ夜間配色を使う', t=>{
  const colours=[];
  const ctx=new Proxy({
    fillText(value){if(value==='10.0')colours.push(this.fillStyle);},
    createLinearGradient:()=>({addColorStop(){}}),
  },{get:(obj,key)=>obj[key]??(()=>{})});
  globalThis.document={body:{dataset:{period:'day'}},createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  const plane=createAircraft();
  let mode='night-easy';
  const display=createCockpitDisplay(plane,{aircraftId:'ryukai',weather:()=>mode,describe(){}});
  const paint=t=>{
    display.update({t,heading:0,speed:10,bottomHeight:6,forward:0,right:0});
    display.face.onBeforeRender();
  };
  paint();
  document.body.dataset.period='night';
  paint(1);
  mode='day-easy';
  paint();
  assert.equal(colours.length,3);
  assert.equal(colours[0],colours[1]);
  assert.notEqual(colours[0],colours[2]);
});

test('0.4 m付近で下降率が境界をまたいでも警告が点滅せず、回復と巻き戻しに追従する', t=>{
  globalThis.document={createElement:()=>({getContext:()=>({})})};
  t.after(()=>{delete globalThis.document;});
  const panel=createCockpitDisplay(createQx25Aircraft(),{aircraftId:'qx25',describe(){}});
  const read=(t,v,h=.4)=>{
    panel.update({t,bottomHeight:h,verticalSpeed:v,speed:9.5,pitch:0,heading:0,bank:0});
    return panel.instruments.approach;
  };
  assert.equal(read(5,-.16),'skim');
  assert.equal(read(5.05,-.17),'low');
  assert.equal(read(5.1,-.16),'low');
  assert.equal(read(5.15,-.47),'imminent');
  assert.equal(read(5.2,-.41),'imminent');
  assert.equal(read(5.25,.15),'skim');
  assert.equal(read(5.3,.15,.19),'imminent');
  assert.equal(read(5,-.16),'skim');
});

test('同じ液晶で自作機を再設計した直後、表示と読み上げは選択中の設計速度を使う', t=>{
  globalThis.document={createElement:()=>({getContext:()=>({})})};
  t.after(()=>{delete globalThis.document;});
  let design={designSpeed:10.5}, spoken;
  const panel=createCockpitDisplay(createAircraft(),{aircraftId:'custom',currentDesign:()=>design,
    describe:message=>{spoken=message;}});
  const onDeck={pitch:0,speed:0,bank:0,heading:0,bottomHeight:10,height:11,forward:0};
  panel.update(onDeck);
  assert.match(spoken,/10–11 m\/s/);
  design={designSpeed:9.4};
  panel.update(onDeck);
  assert.equal(panel.instruments.cruise,9.4);
  assert.match(spoken,/8\.9–9\.9 m\/s/);
});
