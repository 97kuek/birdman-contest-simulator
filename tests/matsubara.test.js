import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, MeshBasicMaterial } from 'three';
import { readHeadlessModel } from '../src/rendering/authored-models.js';
import { addHarbour } from '../src/rendering/terrain/harbour.js';
import { addLakefrontBuildings } from '../src/rendering/terrain/lakeside-architecture.js';

test('松原の岸壁・田畑・建具を実際の地形メッシュ上に配置する', async () => {
  const group = await readHeadlessModel('biwa-scenery.glb.gz');
  addHarbour(group,new MeshBasicMaterial(),false);
  addLakefrontBuildings(group,false);
  for (const name of ['Matsubara inhabited windows','Matsubara architectural details',
    'Matsubara rice fields and tunnels','Matsubara regatta quay','Matsubara parked cars and launches',
    'Matsubara harbour trees','Matsubara teams on the beach']) {
    const mesh=group.getObjectByName(name);
    assert.ok(mesh?.isMesh,name);
    if (name==='Matsubara teams on the beach') assert.ok(mesh.count>=60);
    if (mesh.isInstancedMesh) {
      assert.ok(mesh.count>0 && mesh.instanceMatrix.array.every(Number.isFinite),name);
      const matrix=new Matrix4();
      for(let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,matrix);
        assert.ok(matrix.determinant()>0,name);
      }
    }
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite),name);
  }
});
