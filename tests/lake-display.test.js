import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { lakeWaves, PLATFORM_YAW, surfaceAt } from '../src/domain/lake-waves.js';
import { WEATHER, windAt } from '../src/domain/weather.js';
import { lakeClub } from '../src/rendering/lake-club.js';
import { BASE_DESIGN, QX25_DESIGN, createFlight, poseAt } from '../src/domain/flight.js';
import { addLakeAndSky } from '../src/rendering/lake.js';
import { createChaseBoat } from '../src/rendering/chase-boat.js';
import { readModel } from '../analysis/model-fixture.js';

const up = new Vector3(0, 1, 0);
test('湖上の吹き流しは昼夜とも設置地点の風下を向き、静穏時は垂れる',()=>{
  const scene=new Scene(),update=lakeClub(scene);
  const sleeves=scene.getObjectByName('湖上の吹き流し');
  const matrix=new Matrix4(), position=new Vector3(), direction=new Vector3();
  for(const weather of ['day-hard','night-hard','calm']){
    const t=7.55, gustOffset=12;
    update(weather,t,gustOffset,4);
    for(let i=0;i<sleeves.count;i++){
      sleeves.getMatrixAt(i,matrix);
      position.setFromMatrixPosition(matrix);
      direction.setFromMatrixColumn(matrix,0);
      const {headwind,crosswind=0}=windAt(weather,{right:position.x,forward:-position.z,height:position.y,gustOffset},t);
      const flow=new Vector3(-crosswind,0,headwind);
      if(flow.length()){
        direction.y=0;
        assert.ok(direction.normalize().dot(flow.normalize())>.99999);
      } else assert.ok(direction.y<-.9999);
    }
  }
});

for (const compact of [false, true]) {
  test(`湖面の機首・翼端の解像度がカメラに依存しない（${compact ? '軽量' : '通常'}）`, () => {
    const scene = new Scene(), camera = new PerspectiveCamera();
    const lake = addLakeAndSky(scene, compact);
    const water = scene.children.find(o => o.isReflector);
    const { position, waveFootprint } = water.geometry.attributes;
    assert.ok(position.count <= (compact ? 9000 : 12500));
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (let i = 0; i < 12; i++) {
      const heading = .53*i, time = 17.3*i, offset = i+.4;
      const mode = i%2 ? 'day-hard' : 'night-hard';
      const weather = WEATHER[mode], { cross, head } = weather.field;
      const pose = { right: i*4, forward: 450-i, heading };
      const surface = surfaceAt(lakeWaves(mode, offset), pose, time);
      const focus = new Vector3(pose.right, 0, -pose.forward).applyAxisAngle(up, PLATFORM_YAW);
      const world = (x, z) => new Vector3(x, 1, z).applyAxisAngle(up, PLATFORM_YAW-heading).add(focus);
      const frame = { visualTime: 0, waveClock: time, weather, fluctuation: 0, angle: Math.atan2(cross, head),
        offset, age: -1, platformYaw: PLATFORM_YAW, heading };
      camera.position.copy(world(-25, 13));
      lake.update(camera, focus, frame);
      water.updateMatrixWorld();
      const transform = water.matrixWorld.clone();
      const uniforms = water.material.uniforms;
      assert.equal(uniforms.waveClock.value, time);
      assert.equal(uniforms.fieldTime.value, time);
      function level(index) {
        assert.ok(waveFootprint.getX(index) <= .301);
        return surface.at(-position.getY(index), position.getX(index));
      }
      for (const side of [-16.1, -12.55, 0, 12.55, 16.1]) {
        const aft = side ? .65*Math.sin(i) : -1.42;
        ray.ray.origin.copy(world(side, aft));
        const [{ face, barycoord: b }] = ray.intersectObject(water, false);
        const interpolated = b.x*level(face.a) + b.y*level(face.b) + b.z*level(face.c);
        assert.ok(Math.abs(interpolated - surface.at(aft, side)) < .006);
      }
      camera.position.copy(world(0, 0));
      lake.update(camera, focus, frame);
      water.updateMatrixWorld();
      assert.ok(transform.equals(water.matrixWorld));
    }
  });
}

test('追走艇は風と位相に応じて動き、シークで姿勢が再現され、カメラは揺れない', async () => {
  const boat = createChaseBoat(await readModel('chase-boat.glb.gz'));
  const hull = boat.group.getObjectByName('BoatHull');
  function pose(mode, t, offset) {
    boat.update(null, 0, t, null, undefined, mode, offset);
    boat.group.updateMatrixWorld();
    return hull.matrix.clone();
  }
  const calm = pose('calm', 0, 0);
  const eye = boat.eye.matrixWorld.clone();
  const first = pose('day-hard', 11, 2);
  assert.ok(!first.equals(calm));
  assert.ok(!first.equals(pose('day-hard', 12, 2)));
  assert.ok(!first.equals(pose('day-hard', 11, 3)));
  assert.ok(!first.equals(pose('night-hard', 11, 2)));
  assert.ok(first.equals(pose('day-hard', 11, 2)));
  assert.ok(eye.equals(boat.eye.matrixWorld));
  assert.ok(calm.equals(pose('calm', 11, 2)));
});

test('距離飛行でも局所風の筋を出し、翼下の波紋は水面効果・対地速度・横風・バンクと同期する',()=>{
  const scene=new Scene(), camera=new PerspectiveCamera(), focus=new Vector3(1,1,1);
  const lake=addLakeAndSky(scene,true);
  const uniforms=scene.children.find(o=>o.isReflector).material.uniforms;
  const frame={visualTime:15,waveClock:4,weather:WEATHER['day-normal'],fluctuation:0,
    angle:0,offset:3,age:-1,platformYaw:PLATFORM_YAW,heading:.3,semiSpan:12,skim:.78};
  const flight={height:1.5,groundSpeed:10,track:.4,crosswind:1.2,groundFactor:.38,bank:.07};
  function update(flight){
    lake.update(camera,focus,{...frame,flight});
    return uniforms.wingWash.value.clone();
  }
  const wash=update(flight);
  assert.equal(uniforms.courseWind.value,1);
  assert.equal(uniforms.skim.value,.78);
  assert.equal(uniforms.verticalWind.value,frame.weather.field.vertical*.5);
  update({...flight,height:0});
  assert.equal(uniforms.verticalWind.value,0);
  update({...flight,height:9});
  assert.equal(uniforms.verticalWind.value,frame.weather.field.vertical);
  assert.ok(wash.x>.95 && wash.w>0);
  assert.ok(Math.abs(wash.y-10*Math.sin(.1)-1.2)<1e-9);
  assert.equal(wash.z,10);
  const opposite=update({...flight,track:.2,crosswind:-1.2,bank:-.07,groundFactor:.91});
  assert.ok(Math.abs(opposite.y+wash.y)<1e-9);
  assert.equal(opposite.w,-wash.w);
  assert.equal(opposite.x,0);
  assert.deepEqual(update(flight),wash);
  assert.deepEqual(update(null).toArray(),[0,0,0,0]);
  assert.equal(uniforms.courseWind.value,0);
});

test('滑空機の水面効果は飛行計算から取得し、記録点間を補間して巻き戻せる',()=>{
  for(const design of [BASE_DESIGN,QX25_DESIGN]){
    const flight=createFlight(design,[[-1,-.45],[1,-.45],[0,.5]],{weather:'day-normal',gustOffset:4.25});
    flight.advanceTo(120,0,0);
    const run=flight.result;
    const [a,b]=run.samples.slice(-3,-1);
    assert.ok(a.groundFactor>0 && a.groundFactor<run.samples[0].groundFactor);
    const middle=poseAt(run,(a.t+b.t)/2);
    assert.ok(Math.abs(middle.groundFactor-(a.groundFactor+b.groundFactor)/2)<1e-10);
    assert.equal(poseAt(run,0).groundFactor,run.samples[0].groundFactor);
  }
});
