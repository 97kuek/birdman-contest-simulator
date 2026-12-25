import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { trainerTrim, trainerTailTrim, trainerGlideCurve, bestGlide } from '../src/domain/trainer-trim.js';
import { designLoads, trainerStaticProbe } from '../src/domain/aircraft-dynamics.js';
import { GRAVITY } from '../src/domain/units.js';
import { createFlight } from '../src/domain/flight.js';
import { PILOT_SHIFT } from '../src/domain/pilot-shift.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { modelHull } from '../src/rendering/collision-hull.js';

test('巡航の釣り合い表示は体重移動後の力とモーメントの両方に一致する',()=>{
  for(const mount of [-80,-50,0,50,80]) {
    const p=aircraftProfile('custom',{mount});
    const {speed,alpha,bodyShift,reachable}=trainerTrim(p);
    const {moment,lift,drag,stallExcess}=trainerStaticProbe(p)(speed,alpha,bodyShift);
    assert.ok(Math.abs(moment)<1e-6);
    assert.ok(Math.abs(Math.hypot(lift,drag)-p.mass*GRAVITY)<.01);
    assert.ok(stallExcess<0);
    assert.equal(reachable,Math.abs(mount)<=50);
    if(mount) assert.ok(bodyShift*mount>0);
    else assert.ok(Math.abs(bodyShift)<.0005);
  }
});

test('主翼を前後50 mm動かした機体でも巡航の釣り合いに合わせて操縦すると最初の沈み込みを回復できる',()=>{
  const build=trainerModel();
  const run=delay=>[-50,0,50].map(mount=>{
    const p=aircraftProfile('custom',{mount});
    const flight=createFlight(p.trainer,modelHull(build(p)),{weather:'day-easy'});
    flight.advanceTo(delay);
    flight.advanceTo(120,trainerTrim(p).bodyShift/PILOT_SHIFT.maxBodyTravel);
    assert.ok(flight.result.duration>10);
    return flight.result;
  });
  const immediate=run(0), delayed=run(.6);
  const distances=immediate.map(r=>r.distance);
  assert.ok(Math.max(...distances)/Math.min(...distances)<1.01);
  const low=r=>Math.min(...r.samples.filter(s=>s.t<=5).map(s=>s.height));
  assert.ok(low(delayed[2])<low(immediate[2]));
  assert.ok(delayed[2].distance<immediate[2].distance);
  assert.ok(Math.abs(delayed[1].distance-immediate[1].distance)<.001);
});

test('主翼位置が変わっても、目標の尾翼角で体重移動なしに力とモーメントが釣り合う',()=>{
  for (const mount of [-80,-50,0,50,80]) {
    const base=aircraftProfile('custom',{mount});
    const {incidence}=trainerTailTrim(base);
    if (mount) assert.ok(incidence*mount<0);
    else assert.equal(incidence,0);
    const p=aircraftProfile('custom',{mount,tailIncidence:incidence});
    assert.equal(p.cg,base.cg);
    assert.equal(p.mass,base.mass);
    assert.equal(trainerTailTrim(p).incidence,incidence);
    const {speed,alpha,bodyShift}=trainerTrim(p);
    const probe=trainerStaticProbe(p);
    const {moment,lift,drag,stallExcess}=probe(speed,alpha);
    assert.ok(Math.abs(Math.hypot(lift,drag)-p.mass*GRAVITY)<.01);
    assert.ok(Math.abs(bodyShift)<.001);
    assert.ok(Math.abs(moment)<.5);
    assert.ok(stallExcess<0);
    assert.ok(probe(speed,alpha+.0001).moment<probe(speed,alpha-.0001).moment);
    for (const delta of [-.01,.01]) {
      const next=aircraftProfile('custom',{mount,tailIncidence:incidence+delta});
      const shift=trainerTrim(next).bodyShift;
      assert.ok(shift*delta>0 && Math.abs(shift)>=Math.abs(bodyShift));
    }
  }
});

test('尾翼角の限界を超える重心では端の角度をトリム済みとしない',()=>{
  const p=aircraftProfile('custom',{mount:80,pilot:85,seat:-60,tailIncidence:-5});
  assert.deepEqual(trainerTailTrim(p),{reason:'range'});
});

test('取付角を正にすると水平尾翼の前縁が上がり、機首下げのモーメントが生じる',()=>{
  const build=trainerModel();
  for (const tailIncidence of [-5,0,5]) {
    const p=aircraftProfile('custom',{tailIncidence});
    const xyz=build(p).getObjectByName('horizontal-tail').geometry.attributes.position;
    const root=[];
    for (let i=0;i<xyz.count;i++) if (xyz.getX(i)===0) root.push(i);
    root.sort((a,b)=>xyz.getZ(a)-xyz.getZ(b));
    const front=root[0],back=root.at(-1);
    const angle=Math.atan2(xyz.getY(front)-xyz.getY(back),xyz.getZ(back)-xyz.getZ(front));
    assert.ok(Math.abs(angle*180/Math.PI-tailIncidence)<.0001);
    const {moment}=trainerStaticProbe(p)(p.cruiseSpeed,0);
    if (tailIncidence) assert.ok(moment*tailIncidence<0);
    else assert.ok(Math.abs(moment)<1e-6);
  }
});

test('設定した尾翼角は離台角速度と無操作の飛行に反映される',()=>{
  const build=trainerModel();
  const base=aircraftProfile('custom',{mount:50});
  const adjusted=aircraftProfile('custom',{mount:50,tailIncidence:trainerTailTrim(base).incidence});
  const [before,after]=[base,adjusted].map(p=>{
    const flight=createFlight(p.trainer,modelHull(build(p)),{weather:'day-easy'});
    flight.advanceTo(120);
    return flight.result;
  });
  assert.ok(after.samples[0].pitchRate>before.samples[0].pitchRate);
  assert.ok(before.duration<5 && after.duration>10);
});

test('設計速度は保存できる目標値で、尾翼を動かすまで離台・滑空を変えない',()=>{
  const build=trainerModel();
  const fly=p=>{
    const flight=createFlight(p.trainer,modelHull(build(p)),{weather:'day-easy'});
    flight.advanceTo(120);
    return flight.result;
  };
  const original=aircraftProfile('custom',{tailIncidence:0});
  assert.equal(original.trainer.designSpeed,10.5);
  const slow=aircraftProfile('custom',{designSpeed:9.12});
  assert.equal(slow.trainer.designSpeed,9.1);
  assert.equal(slow.reference.cruiseSpeed,10.5);
  const before=fly(original),unchanged=fly(slow);
  assert.equal(unchanged.distance,before.distance);
  assert.equal(unchanged.design.designSpeed,9.1);
  const trajectory=run=>run.samples.map(({t,forward,right,height,pitch,pitchRate,speed})=>
    [t,forward,right,height,pitch,pitchRate,speed]);
  assert.deepEqual(trajectory(unchanged),trajectory(before));
  const adjusted=aircraftProfile('custom',{...slow.trainer,tailIncidence:trainerTailTrim(slow).incidence});
  assert.notEqual(fly(adjusted).distance,before.distance);
});

test('速度ごとに重量とモーメントを釣り合わせ、失速域や尾翼限界を候補から外す',()=>{
  const base=aircraftProfile('custom');
  const points=[...trainerGlideCurve(base)];
  assert.equal(points.length,91);
  assert.equal(points[0].reason,'lift');
  assert.equal(points.at(-1).speed,16);
  assert.equal(bestGlide(points.filter(t=>t.reason)),undefined);
  for (const {speed,incidence,glideRatio,reason} of points) {
    if(reason) continue;
    const p=aircraftProfile('custom',{designSpeed:speed,tailIncidence:incidence});
    const trim=trainerTrim(p);
    assert.equal(trim.speed,speed);
    const {lift,drag,moment,stallExcess}=trainerStaticProbe(p)(speed,trim.alpha);
    assert.ok(stallExcess<0);
    assert.ok(Math.abs(Math.hypot(lift,drag)-p.mass*GRAVITY)<.01);
    assert.ok(Math.abs(moment)<.5);
    assert.equal(lift/drag,glideRatio);
  }
  const forward=aircraftProfile('custom',{pilot:85,mount:80,seat:-60});
  assert.equal(trainerTailTrim(forward).reason,'range');
  const feasible=bestGlide(trainerGlideCurve(forward));
  assert.ok(feasible.speed>forward.trainer.designSpeed && feasible.incidence>=-5);
});

test('トリム後の無風滑空比が最大になる速度は翼面荷重や形状で変わる',()=>{
  function check(design) {
    const p=aircraftProfile('custom',design);
    const curve=[...trainerGlideCurve(p)];
    const best=bestGlide(curve);
    assert.ok(curve.every(point=>point.reason || point.glideRatio<=best.glideRatio));
    assert.ok(best.glideRatio>trainerTailTrim(p).glideRatio);
    return {...best,loading:designLoads(p).wingLoading};
  }
  const baseline=check({}),heavy=check({pilot:85}),wide=check({span:28});
  assert.equal(baseline.speed,9.1);
  assert.equal(baseline.incidence,-1.35);
  assert.ok(heavy.loading>baseline.loading && heavy.speed>baseline.speed);
  assert.ok(wide.loading<baseline.loading && wide.speed<baseline.speed);
  assert.ok(Math.abs(heavy.speed/baseline.speed-Math.sqrt(heavy.loading/baseline.loading))<.02);
});
