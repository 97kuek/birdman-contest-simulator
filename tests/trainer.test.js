import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { wingRise, trainerDesign, trainerSettings } from '../src/domain/trainer.js';
import { designLoads } from '../src/domain/aircraft-dynamics.js';
import { poseAt } from '../src/domain/flight.js';
import { FlightRecords } from '../src/application/flight-records.js';
import { FlightSession } from '../src/application/flight-session.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const custom = d => aircraftProfile('custom',d);
const near = (a,b,tolerance=1e-8) => assert.ok(Math.abs(a-b)<tolerance, a+' != '+b);

test('標準自作機は竜海の基準値に合わせ、QX-20の各図の分母を区別する', () => {
  const p = custom();
  near(p.mass,100);
  near(p.emptyMass,48);
  near(p.wingMass/p.emptyMass,26.76/45);
  near(p.sparMass/p.wingMass,15.90/26.40);
  near(p.tailMass/p.emptyMass,2.87/45);
  near(designLoads(p).wing.leftTip,.753);
  near(designLoads(p).cgPercent,35);
  assert.equal(aircraftProfile().trainer,undefined);
});

test('スパン・桁厚・ブーム・尾翼の変更を質量と剛性に反映する', () => {
  const p = custom(), long = custom({span:28}), thick = custom({wall:1.4});
  assert.ok(long.wingMass>p.wingMass && long.rollInertia>p.rollInertia);
  assert.ok(designLoads(long).wing.leftTip>designLoads(p).wing.leftTip);
  assert.ok(designLoads(long).stallSpeed<designLoads(p).stallSpeed);
  assert.ok(thick.stiffness>1 && thick.mass>p.mass);
  assert.ok(designLoads(thick).wing.leftTip<designLoads(p).wing.leftTip);
  near(thick.wingMass-p.wingMass,thick.sparMass-p.sparMass);
  for (const changed of [custom({boom:3}),custom({tail:3.7})]) {
    assert.ok(changed.cg>0 && changed.pitchInertia>p.pitchInertia);
    near(changed.mass-changed.emptyMass,52);
  }
});

test('搭乗位置と主翼位置から胴体基準と翼基準の重心を求める', () => {
  const base = custom(), ref = designLoads(base);
  const seat = custom({seat:50}), wing = custom({mount:50});
  near(seat.mass,base.mass);
  near(wing.mass,base.mass);
  near(seat.cg,.05*48/100);
  near(wing.cg,.05*wing.wingMass/wing.mass);
  near(wing.tailArm,base.tailArm-wing.cg);
  near(wing.pitchInertia,base.pitchInertia+wing.wingMass*.05**2-wing.mass*wing.cg**2);
  near(designLoads(seat).npPercent,ref.npPercent);
  const moved = designLoads(wing);
  near(moved.cgPercent,35+100*(wing.cg-.05)/wing.chord);
  assert.ok(moved.cgPercent<ref.cgPercent && moved.margin>ref.margin);
  assert.ok(moved.npPercent<ref.npPercent);
  const both = custom({seat:50,mount:50});
  near(both.cg,seat.cg+wing.cg);
  near(custom({pilot:70,seat:50}).cg-custom({pilot:70}).cg,70*.05/122);
  near(custom({balance:16}).cg,0);
  const shortTail = {mount:-80,boom:2.3,tail:2.8,span:28};
  const narrow = designLoads(custom({...shortTail,seat:30}));
  assert.ok(designLoads(custom({...shortTail,seat:60})).margin<0);
  assert.ok(narrow.margin>0 && narrow.aftCgPercent>narrow.npPercent);
  assert.ok(ref.aftCgPercent<ref.npPercent);
});

test('搭乗位置は視点に、主翼位置は翼端の接触判定に反映し、再編集でも累積しない', () => {
  const build = trainerModel();
  const sample = d => {
    const p = custom(d), model = build(p);
    model.updateMatrixWorld(true);
    const z = name => model.getObjectByName(name).matrixWorld.elements[14]+p.cg;
    return { eye:z('pilot-eye'), pilot:z('pilot'), wing:z('main-wing'),
      nose:z('clear-nose'), tip:modelHull(model).wingTips.left[0]+p.cg };
  };
  const initial = sample({}), moved = sample({seat:-46,mount:65});
  near(moved.pilot-initial.pilot,-.046);
  near(moved.eye-initial.eye,-.046);
  near(moved.wing-initial.wing,.065);
  near(moved.tip-initial.tip,.065);
  near(moved.nose,initial.nose);
  assert.deepEqual(sample({}),initial);
});

test('搭乗時の質量と姿勢でCGが変わり、空力形状と剛性で中立点が変わる', () => {
  const ref = designLoads(custom()), heavy = custom({pilot:68}), loaded = designLoads(heavy);
  near(heavy.mass,120);
  near(heavy.emptyMass,48);
  near(heavy.cg,-2/120);
  near(heavy.releaseCgShift*heavy.mass/68,custom().releaseCgShift*100/48);
  // At the same dynamic pressure more gross mass reduces the incremental
  // normal acceleration and the relief from tail inertia on the boom.
  assert.ok(loaded.npPercent<ref.npPercent && loaded.npPercent>ref.npPercent-.15);
  near(loaded.margin,loaded.npPercent-loaded.cgPercent);
  assert.ok(loaded.releaseCgPercent<loaded.cgPercent && loaded.cgPercent<ref.cgPercent);
  assert.ok(loaded.stallSpeed>ref.stallSpeed && loaded.wing.leftTip>ref.wing.leftTip);
  const aft = designLoads(custom({seat:34}));
  near(aft.npPercent,ref.npPercent);
  assert.ok(aft.margin<ref.margin);
  for (const changes of [{boom:3},{tail:3.7}]) assert.ok(designLoads(custom(changes)).npPercent>ref.npPercent);
  assert.notEqual(designLoads(custom({wall:1.4})).npPercent,ref.npPercent);
});

test('保存データの補正と全4096隅での慣性・翼荷重の検証', () => {
  assert.deepEqual(trainerDesign({span:NaN,tail:Infinity}),trainerDesign());
  assert.equal(trainerDesign({span:50}).span,28);
  assert.equal(trainerDesign({wall:.764}).wall,.75);
  for (let mask=0;mask<2**Object.keys(trainerSettings).length;mask++) {
    const p = custom(Object.fromEntries(Object.entries(trainerSettings)
      .map(([key,s],i) => [key,mask & (1<<i) ? s.max : s.min])));
    const { wing, stallSpeed } = designLoads(p);
    for (const n of [p.mass,p.rollInertia,p.yawInertia,p.pitchInertia,wing.leftTip,stallSpeed])
      assert.ok(Number.isFinite(n) && n>0);
    assert.ok(wing.utilization<1);
  }
});

test('設計変更を接触形状、発進、通常の飛行・着水・リプレイまで引き継ぐ', () => {
  const build = trainerModel();
  const start = modelHull(build(custom()));
  const fly = values => {
    const profile = custom(values), hull = modelHull(build(profile));
    near(hull.wingTips.right[2],profile.trainer.span/2,1e-5);
    near(hull.hingeZ-start.hingeZ,profile.boomDelta-profile.cg);
    const session = new FlightSession(hull,'reference',undefined,undefined,'custom',undefined,{design:values});
    const attempt = session.startAttempt();
    attempt.advance(.4,0,0);
    assert.equal(attempt.advance(100,0,0).phase,'touchdown');
    const run = session.latest.run;
    assert.deepEqual(run.design,profile.trainer);
    assert.ok(Number.isFinite(poseAt(run,run.duration/2).height));
    assert.ok(Number.isFinite(session.waterPose(run,.7).height));
    return run;
  };
  const baseline = fly({});
  const longer = fly({span:28,boom:2.75,tail:3.25});
  assert.ok(longer.launch.speed<baseline.launch.speed);
  for (const changed of [longer,fly({pilot:65}),fly({incidence:3.7}),fly({seat:10}),fly({mount:10}),fly({tailIncidence:1}),fly({wall:.8})])
    assert.ok(Math.abs(changed.distance-baseline.distance)>.1);
  near(fly({}).distance,baseline.distance);
});

test('自作機の前回比と自己記録を風ごとに分け、公式比較から除外する', () => {
  const data = new Map([['custom.personal-best.cm.v6.reference','90000']]);
  const records = new FlightRecords(() => ({getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}));
  const add = (distance,aircraftId='custom',weather='reference') => records.record({aircraftId,distance,weather});
  const first=add(670);
  assert.equal(first.official,null);
  assert.equal(first.personal,'first');
  assert.equal(data.get('custom.personal-best.cm.v6.reference'),'90000');
  assert.equal(add(200,'ryukai').personal,'first');
  assert.equal(add(200,'qx25').personal,'first');
  assert.equal(add(100,'custom','other').change,undefined);
  assert.equal(add(600).change,-7000);
  const next = add(620);
  assert.equal(next.change,2000);
  assert.equal(next.best,67000);
});

test('途中上反は弾性変形と独立し、折れ点より外だけが立ち上がる', () => {
  const d=trainerDesign({span:24,angle:10,joint:50});
  near(wingRise(d,6),0);
  near(wingRise(d,12),6*Math.tan(Math.PI/18));
  near(wingRise(d,12),wingRise(d,-12));
  near(wingRise({...d,angle:0},12),0);
  assert.ok(designLoads(custom({...d,angle:0})).wing.leftTip>0);
  assert.ok(custom(d).wingMass>custom({...d,joint:75}).wingMass);
  const model=trainerModel();
  const up=modelHull(model(custom(d))).wingTips.right;
  const flat=modelHull(model(custom({...d,angle:0}))).wingTips.right;
  near(up[1]-flat[1],wingRise(d,12),1e-5);
});

test('配色を独立して保存し、機体の性能と他部品に影響させない', () => {
  const edited=trainerDesign({colors:{wing:'#234567',fin:'invalid'}});
  const original=trainerDesign();
  assert.equal(edited.colors.fin,original.colors.fin);
  const model=trainerModel();
  const first=model(custom(edited));
  const mesh=first.getObjectByName('main-wing').children[0];
  const paint=mesh.geometry.attributes.color.array.slice();
  model(custom(original));
  assert.notDeepEqual(mesh.geometry.attributes.color.array,paint);
  near(custom(edited).mass,custom(original).mass);
  near(designLoads(custom(edited)).stallSpeed,designLoads(custom(original)).stallSpeed);
});

test('桟橋の進行方向に主翼を沿わせ、右翼は岸側、左翼はプラットホーム側になる', async () => {
  const { transportPose }=await import('../src/rendering/transport.js');
  const { Vector3,Euler }=await import('three');
  const start=transportPose(0),end=transportPose(6.5);
  const right=new Vector3(1,0,0).applyEuler(new Euler(start.pitch,start.yaw,0));
  near(right.x,0);
  assert.ok(right.z>.99 && right.y<0);
  assert.ok(end.floor>start.floor && end.z<start.z);
  near((end.floor-start.floor)/(end.z-start.z),right.y/right.z);
});

test('作業場のGLBで鋼材と木材の色と金属度が保持されている', async () => {
  const { readHeadlessModel } = await import('../src/rendering/authored-models.js');
  const scene = await readHeadlessModel('workshop.glb.gz');
  const materials = new Map();
  scene.traverse(part => {
    if (part.isMesh) materials.set(part.material.name,part.material);
  });
  const steel = materials.get('919997'), timber = materials.get('cd9b62');
  assert.ok(steel.metalness > .5 && timber.metalness < .1);
  assert.ok(timber.color.r > timber.color.b * 2);
  assert.ok(steel.roughness < timber.roughness);
});
