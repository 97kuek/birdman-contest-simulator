import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Mesh,PerspectiveCamera,PlaneGeometry,Vector2} from 'three';
import {departureCues,glideCues,splashCues} from '../src/application/flight-feel.js';
import {landingBeat,landingClock} from '../src/application/lake-games.js';
import {createFlightCamera} from '../src/rendering/flight-camera.js';
import {canopyFrame,createCanopyRain} from '../src/rendering/canopy-rain.js';

test('滑空機の台端と聯の早い離台で視線・風音が連続し、巡航に戻る',()=>{
  assert.equal(departureCues({rampTravel:0}),null);
  assert.equal(departureCues({rampTravel:0, releaseTravel:0}),null);
  for (const releaseTravel of [10, 8.35]) {
    const first=departureCues({rampTravel:releaseTravel*.004,releaseTravel});
    assert.ok(first.lag>.01 && first.air===0);
    const running=departureCues({rampTravel:releaseTravel/2,releaseTravel});
    assert.ok(first.drive<running.drive && first.lag>running.lag);
    assert.equal(running.wide,.5);
    assert.ok(running.dip>0 && running.heave<0 && running.air<.1);
    const edge=departureCues({rampTravel:releaseTravel,releaseTravel});
    const lift=departureCues({t:0});
    assert.equal(edge.wide,1);
    assert.equal(edge.air,1);
    for (const key of Object.keys(edge)) assert.ok(Math.abs(edge[key]-lift[key])<1e-8);
  }
  const free=departureCues({t:.34});
  assert.ok(free.drive===0 && free.lag<0);
  assert.ok(free.dip<0 && free.heave>0 && free.air<1);
  assert.equal(departureCues({t:.8}).air,0);
  assert.equal(departureCues({t:1.2}),null);
  assert.deepEqual(departureCues({t:.34}),free);
});

const sample = Object.freeze({t:4.51,speed:11,groundSpeed:10,bottomHeight:1,stallExcess:-.18,rollRate:.15,
  wing:Object.freeze({leftTipRate:-.2,rightTipRate:.85})});

test('体重移動の方向で視線がわずかに上下し、入力を戻せば同じ姿勢に戻る',()=>{
  const rest=glideCues(sample);
  for (const direction of [-1,1]) {
    const lean=glideCues({...sample,bodyShift:.1*direction});
    assert.ok((lean.pitch-rest.pitch)*direction>0 && Math.abs(lean.pitch-rest.pitch)<.005);
    assert.ok((lean.heave-rest.heave)*direction>0 && Math.abs(lean.heave-rest.heave)<.001);
    assert.deepEqual(glideCues({...sample,bodyShift:0}),rest);
  }
});

test('翼の動きと失速余裕は飛行サンプルから復元でき、再生順や音量に依存しない',()=>{
  assert.equal(glideCues({}),null);
  const first=glideCues(sample);
  assert.equal(first.buffet,0);
  assert.ok(first.loading>0 && first.twist>0 && first.skim>0);
  assert.equal(glideCues({...sample,bottomHeight:7}).skim,0);
  assert.equal(glideCues({...sample,groundSpeed:0}).skim,0);
  assert.equal(glideCues({...sample,stallExcess:.1}).buffet,1);
  assert.equal(glideCues({...sample,t:0,stallExcess:.1}).buffet,0);
  assert.deepEqual(glideCues(sample),first);
  for(const sign of [-1,1]){
    const s=glideCues({...sample,sideslipDeg:sign*40,rollRate:sign,pitchRate:sign,stallExcess:.18});
    assert.equal(s.drift,sign);
    assert.ok(Math.abs(s.heave)<.004 && Math.abs(s.pitch)<.027 && Math.abs(s.roll)<.021);
  }
});

test('着水の演出は翼端の左右を区別し、真下からの衝撃と進入速度に応じる',()=>{
  const left=splashCues(1,8,-5),right=splashCues(1,8,5),hull=splashCues(1,8,0);
  assert.equal(left.spray,right.spray);
  assert.equal(left.offset,-right.offset);
  assert.ok(left.spray<hull.spray);
  assert.ok(splashCues(3,8,0).power>hull.power);
  assert.ok(splashCues(1,12,0).power>hull.power);
});

test('水上の時間は連続して実時間に戻り、記録発表前にチームの反応を見せる',()=>{
  const best=landingBeat({metres:'245.11',personal:'improved'},true,true);
  const close=landingBeat({metres:'245.10',best:24511},true,true);
  assert.ok(best.success && best.highlight && best.lead>1);
  assert.ok(close.close && !close.success && close.lead>0);
  assert.equal(landingBeat({metres:245,best:24500},true,true).close,false);
  assert.equal(landingBeat({metres:443,best:44500,official:'winner2026'},true,true).close,false);
  assert.equal(landingBeat({metres:7},true,true).lead,0);
  assert.equal(landingBeat({metres:278},false,true).lead,0);
  assert.equal(landingClock(.7,0),.7);
  for(const {duration,hold,lead} of [best,close]){
    assert.ok(duration-lead>hold+1);
    let prev=0;
    for(let i=1;i<=500;i++){
      const t=landingClock(i/100,hold);
      assert.ok(t>prev && t-prev<.010001);
      if(i>200)assert.ok(Math.abs(t-prev-.01)<1e-8);
      prev=t;
    }
  }
});

test('晴天の軽量描画は水が掛かる瞬間だけ背景を複製し、追走艇と省モーションには出さない',()=>{
  let copies=0,instances;
  const draw=createCanopyRain({copyFramebufferToTexture(){copies++},render(mesh){instances=mesh.geometry.instanceCount;}});
  const camera=new PerspectiveCamera(),face=new Mesh(new PlaneGeometry());
  face.position.z=-2;
  face.updateMatrixWorld();
  const size=new Vector2(390,844),hit={...splashCues(1,9,0),progress:.4};
  const frame=(view,t,water)=>canopyFrame({},view,null,t,sample,face,water,glideCues(sample));
  draw(frame('pilot',4,null),camera,size);
  assert.equal(copies,0);
  assert.equal(instances,0);
  draw(frame('pilot',5,hit),camera,size);
  assert.ok(instances>0);
  assert.equal(copies,1);
  assert.equal(frame('boat',5,hit),null);
  assert.equal(frame('pilot',0,hit),null);
});

test('視点の慣性は機体に書き戻さず、停止中の繰り返し描画でも積算しない',()=>{
  const facility=new Group(),modelBase=new Group(),eye=new Group();
  eye.name='pilot-eye';
  eye.position.y=1;
  facility.add(modelBase);
  // Close enough to require automatic framing on a narrow phone.
  const mount=new Group();
  mount.name='cockpit-display-mount';
  mount.position.set(0,.825,-.25);
  modelBase.add(eye,mount);
  const canvas={clientWidth:390,clientHeight:844,style:{},addEventListener(){},removeEventListener(){},getRootNode(){return this;}};
  const reduceMotion={matches:false};
  let landed=false;
  const rig=createFlightCamera({canvas,facility,modelBase,aircraft:modelBase,reduceMotion,
    preparing:()=>false,waterContact:()=>landed,onViewChange(){}});
  rig.setAspect(390/844);
  rig.setView('pilot');
  const before=rig.camera.matrixWorld.clone();
  const standingLens=rig.camera.fov;
  assert.ok(standingLens>80);
  const push=departureCues({rampTravel:.04});
  rig.update(null,null,null,null,0,null,push);
  assert.ok(rig.camera.position.z>.01 && eye.position.z===0);
  assert.ok(rig.camera.fov>standingLens);
  reduceMotion.matches=true;
  rig.update(null,null,null,null,0,null,push);
  assert.equal(rig.camera.fov,standingLens);
  assert.ok(before.equals(rig.camera.matrixWorld));
  reduceMotion.matches=false;
  const cues=glideCues(sample);
  rig.update(cues);
  const after=rig.camera.matrixWorld.clone();
  assert.ok(!after.equals(before));
  rig.update(cues);
  assert.ok(after.equals(rig.camera.matrixWorld));
  assert.equal(eye.position.y,1);
  reduceMotion.matches=true;
  rig.update(cues);
  assert.ok(before.equals(rig.camera.matrixWorld));
  reduceMotion.matches=false;
  landed=true;
  rig.startLandingCamera(false,{contactSide:-6,track:.14});
  rig.update(null,null,null,.2);
  assert.ok(rig.camera.position.x<0 && rig.camera.position.y>1);
  const firstLens=rig.camera.fov;
  rig.update(null,null,null,.65);
  assert.ok(firstLens<rig.camera.fov && rig.camera.fov<38);
  rig.zoom(1.1);
  const zoomed=rig.camera.position.clone();
  rig.update(null,null,null,.86);
  assert.ok(rig.camera.position.distanceTo(zoomed)<.001);
});

test('聯は加速してもペダルの位相や出力だけで視点が揺れない',()=>{
  const cruise={...sample,watts:203,effort:203,reserve:3500};
  const steady=glideCues(cruise);
  for(let i=0;i<24;i++){
    assert.deepEqual(glideCues({...cruise,watts:390,effort:390,crankAngle:i*Math.PI/12}),steady);
  }
});
