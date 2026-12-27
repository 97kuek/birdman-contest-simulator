import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Raycaster, Vector3 } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { parkedWing } from '../src/domain/powered-launch.js';
import { loadAircraftTemplate } from '../src/rendering/aircraft/model.js';
import { createRenAircraft } from '../src/rendering/aircraft/ren-model.js';
import { fitNagoya } from '../src/rendering/aircraft/nagoya.js';
import { REN_STRUCTURE, spanRatio } from '../src/domain/ren-wing.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { createTransport } from '../src/rendering/transport.js';

test('搬入中、滑空機は両手が翼に届き、プロペラ機は両手から保持索が翼に届く', async () => {
  const facility=new Group();
  const transport=createTransport(facility,await readModel('ground-crew.glb'));
  const up=new Vector3(0,1,0);
  const custom=trainerModel()(aircraftProfile('custom',{mount:65,span:22,joint:30,angle:8}));
  const template=await loadAircraftTemplate('ren');
  const nagoya=createRenAircraft(template,'nagoya');
  fitNagoya(nagoya);
  for (const [aircraftId,model] of [['ryukai',createAircraft()],['qx25',createQx25Aircraft()],['custom',custom],['ren',createRenAircraft(template)],['nagoya',nagoya]]) {
    facility.add(model);
    const profile=aircraftProfile(aircraftId);
    const onDeck=profile.propulsion?{wing:parkedWing(profile)}:{};
    const wing=model.getObjectByName('main-wing');
    const pilot=model.getObjectByName('pilot');
    const visibility=pilot.visible;
    // Switching aircraft after an immediate skip need not rewind the clock.
    transport({model,session:{aircraftId,onDeck}},0,1,()=>{});
    for(let frame=0;frame<=30;frame++) {
      transport({model,session:{aircraftId,onDeck}},frame/10,1,()=>{
        assert.equal(pilot.visible,false);
        if (frame%10) return;
        // The first pair supports the boom. The remaining pairs hold the wing.
        const carriers=model.parent.children.filter(c=>c.getObjectByName('L_ArmEnd')).slice(2);
        assert.equal(carriers.length,8);
        if(profile.propulsion)assert.equal(carriers.filter(c=>c.getObjectByName('翼の保持索')).length,2);
        for(const carrier of carriers) for(const side of ['L','R']) {
          const wrist=carrier.getObjectByName(side+'_ArmEnd').getWorldPosition(new Vector3());
          if(profile.propulsion) {
            const line=carrier.getObjectByName('翼の保持索');
            if(!line)continue;
            const vertices=line.geometry.attributes.position;
            let nearest=Infinity,highest=new Vector3(0,-Infinity,0);
            for(let j=0;j<vertices.count;j++) {
              const world=line.localToWorld(new Vector3().fromBufferAttribute(vertices,j));
              nearest=Math.min(nearest,wrist.distanceTo(world));
              if(world.y>highest.y)highest.copy(world);
            }
            assert.ok(nearest<.035, 'wrist '+nearest);
            assert.ok(Math.abs(model.worldToLocal(highest.clone()).x)>REN_STRUCTURE.wireStation*spanRatio(profile));
            const origin=highest.clone().addScaledVector(up,-.13);
            const wingHits=new Raycaster(origin,up,0,.26).intersectObject(wing,true);
            assert.ok(wingHits.some(hit=>!hit.object.name.includes('wire')), 'no spar at '+highest.toArray());
            continue;
          }
          const hit=new Raycaster(wrist,up).intersectObject(wing,true)[0];
          assert.ok(hit && hit.distance<.14,aircraftId+' '+side+' '+hit?.distance);
        }
      });
      assert.equal(model.parent,facility);
      assert.equal(pilot.visible,visibility);
    }
    transport({model,session:{aircraftId,onDeck}},0,1,()=>{});
  }
});
