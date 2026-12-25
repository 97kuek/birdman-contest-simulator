import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Raycaster, Vector3 } from 'three';
import { readModel } from '../analysis/model-fixture.js';
import { aircraftProfile } from '../src/domain/aircraft-profiles.js';
import { createAircraft } from '../src/rendering/aircraft.js';
import { createQx25Aircraft } from '../src/rendering/aircraft/qx25.js';
import { trainerModel } from '../src/rendering/trainer-model.js';
import { createTransport } from '../src/rendering/transport.js';

test('搬入の歩行中、翼持ちの両手が機種ごとの主翼下面に届く', async () => {
  const facility=new Group();
  const transport=createTransport(facility,await readModel('ground-crew.glb'));
  const up=new Vector3(0,1,0);
  const custom=trainerModel()(aircraftProfile('custom',{mount:65,span:22,joint:30,angle:8}));
  for (const [aircraftId,model] of [['ryukai',createAircraft()],['qx25',createQx25Aircraft()],['custom',custom]]) {
    facility.add(model);
    const wing=model.getObjectByName('main-wing');
    const pilot=model.getObjectByName('pilot');
    const visibility=pilot.visible;
    for(let frame=0;frame<=30;frame++) {
      transport({model,session:{aircraftId,onDeck:{}}},frame/10,1,()=>{
        assert.equal(pilot.visible,false);
        if (frame%10) return;
        // The first pair supports the boom. The remaining pairs hold the wing.
        const carriers=model.parent.children.filter(c=>c.getObjectByName('L_ArmEnd')).slice(2);
        assert.equal(carriers.length,8);
        for(const carrier of carriers) for(const side of ['L','R']) {
          const wrist=carrier.getObjectByName(side+'_ArmEnd').getWorldPosition(new Vector3());
          const hit=new Raycaster(wrist,up).intersectObject(wing,true)[0];
          assert.ok(hit && hit.distance<.14,aircraftId+' '+side+' '+hit?.distance);
        }
      });
      assert.equal(model.parent,facility);
      assert.equal(pilot.visible,visibility);
    }
  }
});
