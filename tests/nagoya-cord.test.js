import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { launchProfile } from '../src/domain/launch.js';
import { poweredLaunch } from '../src/domain/powered-launch.js';
import { handlingStation, spanRatio, sparAt } from '../src/domain/ren-wing.js';
import { rampSample } from '../src/application/flight-session.js';
import { createLaunchCrew } from '../src/rendering/crew.js';
import { createAircraftPose } from '../src/rendering/aircraft-pose.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { fitCords } from '../src/rendering/aircraft/nagoya-cord.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';
import { createTrialGhost } from '../src/rendering/trial-ghost.js';
import { modelHull } from '../src/rendering/collision-hull.js';

const profile = aircraftProfile('nagoya');
const template = await loadAircraftTemplate('ren');
function airframe() {
  const model = createRenAircraft(template, 'nagoya');
  model.getObjectByName('main-wing').scale.x = spanRatio(profile);
  return model;
}

test('名大TTは左右の翼係が手を離した瞬間に、それぞれの翼に遊索が残る', async () => {
  const model = airframe();
  const crew = createLaunchCrew(await readModel('ground-crew.glb'), 'nagoya');
  fitNagoya(model);
  const {pose} = createAircraftPose({ modelBase: new Group(), aircraft:model, crew, view:()=>'', display:{update(){}} });
  const launch = poweredLaunch(profile,launchProfile(1,0,25,profile.deckClearance),'calm',0);
  crew.update(launch, 0);
  const runners = crew.members.filter(m => m.line);
  assert.notEqual(runners[0].handoff.at, runners[1].handoff.at);
  const times = runners.flatMap(m => [m.handoff.at-.001, m.handoff.at+.001]).sort((a,b)=>a-b);
  for (const t of [0, ...times, launch.duration, 0]) {
    crew.update(launch,t);
    const s = rampSample(launch,'calm',t,0,profile);
    pose(s);
    for (const m of runners) {
      const side = m.side < 0 ? 'left' : 'right';
      const cord = model.getObjectByName(side+'-wing-cord');
      assert.equal(cord.visible, t > m.handoff.at);
      assert.notEqual(m.line.mesh.visible, cord.visible);
      if (!cord.visible) continue;
      assert.equal(cord.position.x, m.side*handlingStation*spanRatio(profile));
      assert.equal(cord.position.y, sparAt(handlingStation,s.wing[side+'Tip']));
    }
  }
});

test('遊索は対気速度と横風に追従し、遠景・搬入・ゴースト・接水判定には入らない', () => {
  const model = airframe();
  const ghostSize = () => createTrialGhost(model).mesh.geometry.attributes.position.count;
  const count = ghostSize(), hull = modelHull(model);
  const pose = fitCords(model);
  const cord = model.getObjectByName('left-wing-cord');
  pose({t:1, wing:{leftTip:-.3}});
  assert.equal(cord.visible,false);
  const end = () => new Vector3(0,-1.065,.182).applyEuler(cord.rotation);
  const frame = {t:1, forward:10, speed:7.2};
  pose(frame);
  assert.equal(cord.visible,true);
  assert.ok(end().z > .4 && end().y < -.65);
  assert.ok(Math.abs(end().length()-1.1) < .05);
  const tip = end();
  pose({...frame,crosswind:2});
  assert.ok(end().x < tip.x);
  pose(frame);
  assert.deepEqual(end(),tip);
  const camera = new PerspectiveCamera();
  camera.position.z = 80;
  model.updateMatrixWorld();
  camera.updateMatrixWorld();
  cord.update(camera);
  assert.equal(cord.levels[0].object.visible,false);
  assert.deepEqual(modelHull(model).water,hull.water);
  assert.equal(ghostSize(),count);
  assert.equal(createRenAircraft(template).getObjectByName('left-wing-cord'),undefined);
});
