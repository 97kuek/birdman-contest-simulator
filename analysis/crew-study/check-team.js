import assert from 'node:assert/strict';
import * as T from 'three';
import {createTransport} from '../../src/rendering/transport.js';
import {createLaunchCrew} from '../../src/rendering/crew.js';
import {createAircraft} from '../../src/rendering/aircraft.js';
import {createQx25Aircraft} from '../../src/rendering/aircraft/qx25.js';
import {readHeadlessModel} from '../../src/rendering/authored-models.js';
import {trainerModel} from '../../src/rendering/trainer-model.js';
import {aircraftProfile} from '../../src/domain/aircraft-profiles.js';
import {dressTeam,dressPilot,dressHelmsman} from '../../src/rendering/crew-study/team.js';
import {finishPilot,rigHelmsman} from '../../src/rendering/people.js';
const boat=await readHeadlessModel('chase-boat.glb.gz');
const look=rigHelmsman(boat);
dressHelmsman(boat);look(1,.1);
assert.ok(boat.getObjectByName('sport-head'));
const facility=new T.Group(), crew=await readHeadlessModel('ground-crew.glb');
const move=createTransport(facility,crew,dressTeam);
const point=new T.Vector3(),ray=new T.Raycaster(),up=new T.Vector3(0,1,0);
for(const [aircraftId,model] of [['ryukai',createAircraft()],['qx25',createQx25Aircraft()],['custom',trainerModel()(aircraftProfile('custom',{}))]]){
  const launch=createLaunchCrew(crew,aircraftId==='custom'?'ryukai':aircraftId,members=>dressTeam(members,aircraftId));
  facility.add(model);
  finishPilot(model);
  dressPilot(model,aircraftId);
  const helmet=model.getObjectByName('sport-head');
  assert.ok(helmet);
  const eye=model.getObjectByName('pilot-eye');
  assert.ok(new T.Box3().setFromObject(helmet).min.z>eye.getWorldPosition(point).z);
  const wing=model.getObjectByName('main-wing');
  let min=Array(10).fill(Infinity),gap=0,arms=Infinity;
  const centre=new T.Vector3(),line=new T.Line3(),nearest=new T.Vector3();
  let lowest=Infinity,highest=-Infinity;
  for(let i=0;i<=60;i+=process.argv.includes("--quick")?5:1)move({model,session:{aircraftId,onDeck:{}}},i*.1,1,()=>{
    const runners=model.parent.children.filter(p=>p.userData.crewSlot!=null);
    assert.equal(new Set(runners.map(m=>m.getObjectByName('Head').geometry)).size,10);
    for(const runner of launch.group.children)assert.equal(runner.getObjectByName('Head').geometry,
      runners[runner.userData.crewSlot].getObjectByName('Head').geometry);
    for(const [slot,runner] of runners.entries()){
      const head=runner.getObjectByName('Head'), pos=head.geometry.attributes.position;
      // Sample the crown and its front and side edges.
      const crown=new Map();
      for(let j=0;j<pos.count;j++){
        if(pos.getY(j)<.045)continue;
        point.fromBufferAttribute(pos,j).applyMatrix4(head.matrixWorld);
        const sector=Math.round(point.x*10)+':'+Math.round(point.z*10);
        if(!crown.has(sector)||point.y>crown.get(sector).y)crown.set(sector,point.clone());
      }
      for(const point of crown.values()){
        point.y-=.5;
        ray.set(point,up);
        const hit=ray.intersectObject(wing,true)[0];
        if(hit)min[slot]=Math.min(min[slot],hit.distance-.5);
      }
      head.getWorldPosition(centre);
      for(const side of ['L','R']){
        for(const [a,b] of [['Upper','Lower'],['Lower','End']]){
          runner.getObjectByName(side+'_Arm'+a).getWorldPosition(line.start);
          runner.getObjectByName(side+'_Arm'+b).getWorldPosition(line.end);
          line.closestPointToPoint(centre,true,nearest);
          arms=Math.min(arms,nearest.distanceTo(centre));
        }
        if(slot<2)continue;
        const hand=runner.getObjectByName(side+'_ArmEnd');
        ray.set(hand.getWorldPosition(point),up);
        const hit=ray.intersectObject(wing,true)[0];
        assert.ok(hit);
        gap=Math.max(gap,hit.distance);
        // Sample actual skin at the highest contact point. A tangent plane
        // projected from an edge or rib can cut straight through the palm.
        const fingers=hand.geometry.attributes.position;
        let top=-Infinity;
        for(let k=0;k<fingers.count;k++){
          point.fromBufferAttribute(fingers,k).applyMatrix4(hand.matrixWorld);
          if(point.y>top){top=point.y;nearest.copy(point);}
        }
        nearest.y-=.15;
        ray.set(nearest,up);
        const skin=ray.intersectObject(wing,true)[0];
        assert.ok(skin);
        const clearance=skin.distance-.15;
        lowest=Math.min(lowest,clearance);
        highest=Math.max(highest,clearance);
      }
    }
  });
  console.log(aircraftId,'head clearance mm',min.map(n=>Math.round(n*1000)),'wrist gap',gap);
  console.log('min head/arm axis distance mm',Math.round(arms*1000),'palm clearance mm',Math.round(1000*lowest),Math.round(1000*highest));
  if(Math.min(...min)<0||gap>.14||arms<.20||lowest<-.02||highest>.03)process.exitCode=1;
}
