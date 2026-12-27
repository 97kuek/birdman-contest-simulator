import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, MeshBasicMaterial, PerspectiveCamera, ShaderLib, Vector3 } from 'three';
import { terrainLighting } from '../src/rendering/terrain/assets.js';
import { readHeadlessModel } from '../src/rendering/authored-models.js';
import { addHarbour } from '../src/rendering/terrain/harbour.js';
import { groundHeight } from '../src/rendering/terrain/ground-height.js';
import { addLakefrontBuildings, paintLakefrontFacades } from '../src/rendering/terrain/lakeside-architecture.js';

function checkAvenues(group, compact) {
  const trees = group.getObjectByName('Matsubara harbour trees');
  const height = groundHeight(group);
  assert.ok(trees.count > 500 && trees.count < (compact ? 1500 : 2700));
  const m = new Matrix4();
  for (let i=0; i<trees.count; i++) {
    trees.getMatrixAt(i, m);
    const [x, y, z] = m.elements.slice(12);
    assert.ok(height(x,z) < 8 && y < 16, '街路樹を山の斜面や稜線に生やさない');
  }
}

test('松原の岸壁・田畑・建具を実際の地形メッシュ上に配置する', async () => {
  const group = await readHeadlessModel('biwa-scenery.glb.gz');
  addHarbour(group,new MeshBasicMaterial(),false);
  checkAvenues(group,false);
  addLakefrontBuildings(group,false);
  checkClub(group,false);
  for (const name of ['松原浜の低木と救助ボード','Matsubara inhabited windows','Matsubara architectural details',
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

test('松原浜の天幕は一つの描画にまとめ、搬入路には張り出さない',async()=>{
  const scene=await readHeadlessModel('biwa-scenery.glb.gz');
  addHarbour(scene,new MeshBasicMaterial(),true);
  checkAvenues(scene,true);
  addLakefrontBuildings(scene,true);
  checkClub(scene,true);
  const cloth=scene.getObjectByName('松原浜の天幕と日よけ');
  const crowd=scene.getObjectByName('Matsubara teams on the beach');
  const shore=scene.getObjectByName('松原浜の低木と救助ボード');
  assert.ok(shore.userData.omitReflection && crowd.userData.omitReflection);
  const points=shore.geometry.attributes.position;
  assert.ok(points.count>500 && shore.geometry.index.count/3<6000);
  for(let i=0;i<points.count;i++) assert.ok(Math.abs(points.getZ(i)-71)>9);
  const kit=crowd.geometry.attributes.kit;
  assert.equal(kit.count,crowd.geometry.attributes.position.count);
  assert.deepEqual(new Set(Array.from({length:kit.count},(_,i)=>kit.getY(i))),new Set([-1,0,1]));
  const light=terrainLighting(scene,'#617a99');
  const fabric=cloth.material.color, original=fabric.clone();
  light(false,new Vector3(-.97,.124,-.25).normalize());
  assert.ok(fabric.r>fabric.g && fabric.g>fabric.b);
  assert.ok(fabric.equals(crowd.material.color));
  light(false,new Vector3(.85,.18,.32).normalize());
  assert.ok(fabric.b>fabric.r);
  light(false,new Vector3(-.87,.395,-.214).normalize());
  assert.ok(fabric.equals(original));
  assert.ok(cloth.geometry.index.count/3<4500);
  const v=cloth.geometry.attributes.position;
  assert.ok(v.count>1000);
  for(let i=0;i<v.count;i++){
    assert.ok(v.getY(i)>0);
    assert.ok(Math.abs(v.getZ(i)-71)>10);
  }
});


// Compare both profiles on the same surveyed shoreline, before frustum culling.
// The dedicated colour batches handle all public venues. Decks and pillars
// are ordinary instances in the existing quay batch.
function checkClub(scene,compact) {
  const canopy=scene.getObjectByName('松原の翼屋根と湖畔テラス');
  const glass=scene.getObjectByName('艇庫とカフェの灯り');
  const lodges=scene.getObjectByName('ビワフロント_|_客室テラス・切妻の展望ラウンジ');
  assert.ok(glass.material.userData.warmWindows);
  for (const mesh of [canopy,glass]) {
    const {position,color}=mesh.geometry.attributes;
    assert.equal(position.count,color.count);
    assert.ok(color.normalized);
    assert.ok(position.array.every(Number.isFinite));
    for (let i=0;i<position.count;i++) {
      assert.ok(position.getY(i)>0);
      assert.ok(Math.abs(position.getZ(i)-71)>12,'搬入路にかからない');
    }
    assert.ok(mesh.geometry.index.array.every(i=>i<position.count));
  }
  const clubFaces=(canopy.geometry.index.count+glass.geometry.index.count)/3;
  assert.ok(clubFaces<(compact?1500:2200));
  const faces=name=>{
    const mesh=scene.getObjectByName(name);
    return (mesh.geometry.index.count/3)*(mesh.isInstancedMesh?mesh.count:1);
  };
  const frontage=faces('Matsubara architectural details')+faces('Matsubara inhabited windows');
  assert.ok(frontage<(compact?31000:78000));
  const crowd=scene.getObjectByName('Matsubara teams on the beach');
  assert.ok(crowd.count>=90 && faces(crowd.name)<(compact?13000:30000));
  // The same crowd is visible from the platform, culled in the low-res
  // reflection and recovered by a close-up. No copy of the crowd is needed.
  const camera=new PerspectiveCamera(68,1.2,.1,5000);
  camera.position.set(0,10,0);
  camera.lookAt(174,2,71);
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  for (const [height,visible] of [[1440,true],[96,false],[900,true]]) {
    camera.userData.renderHeight=height;
    crowd.parent.update(camera);
    assert.equal(crowd.visible,visible);
  }
  const people={...ShaderLib.basic,uniforms:{}};
  crowd.material.onBeforeCompile(people);
  assert.ok(people.uniforms.cheerPhase);
  assert.match(people.vertexShader,/sin\(cheerPhase/);

  paintLakefrontFacades(scene);
  const hotel={...ShaderLib.standard,uniforms:{}};
  lodges.material.onBeforeCompile(hotel);
  assert.match(hotel.fragmentShader,/litRoom\*lodgeLight/);
  const light=terrainLighting(scene,'#617a99');
  const sun=new Vector3(-.87,.395,-.214).normalize();
  light(true,sun);
  assert.ok(glass.material.color.r>1 && hotel.uniforms.lodgeLight.value>0);
  light(false,sun);
  assert.equal(glass.material.color.r,1);
  assert.equal(hotel.uniforms.lodgeLight.value,0);
}
