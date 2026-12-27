import { Box3, Group, Vector3, Ray, MeshStandardMaterial, Mesh, BufferGeometry, Float32BufferAttribute } from 'three';

// The viewer can orbit between the wall and the two tool boards. Use a
// padded sightline to the *current* inspection target, not the aircraft origin.
// Ignore the continuation of that line behind the target.
export function sightline() {
  const ray=new Ray(), hit=new Vector3();
  const obstacles=[];
  return {
    register(object,bounds){
      obstacles.push({object,bounds:bounds.clone().expandByVector(new Vector3(.75,.28,.62))});
    },
    update(eye,target){
      ray.origin.copy(eye);
      const range=ray.direction.subVectors(target,eye).lengthSq();
      ray.direction.normalize();
      let changed=false;
      for(const {object,bounds} of obstacles){
        const blocked=bounds.containsPoint(eye) ||
          (ray.intersectBox(bounds,hit)!==null && hit.distanceToSquared(eye)<range);
        if(object.visible===blocked) {
          object.visible=!blocked;
          changed=true;
        }
      }
      return changed;
    },
  };
}

// The authored GLB batches both workstations together by paint colour.
// Re-batch them by physical station and surface instead. We can now cut
// away only the near bench and its tools, retaining the far one and reducing
// 20 draw calls to 4. Accessors in the venue are all in floor coordinates.
export function bindWorkbenches(fixtures,view,compact=false){
  const parts=['Assembly_benches_and_hand_tools','Bench_drill','Rib_jig_and_carbon_spar']
    .map(name=>fixtures.getObjectByName(name));
  const materials=[
    new MeshStandardMaterial({vertexColors:true,roughness:.66,metalness:.04}),
    new MeshStandardMaterial({vertexColors:true,roughness:.41,metalness:.6}),
  ];
  for(const side of [-1,1]) {
    const bench=new Group();
    bench.name=side<0?'drill-bench':'rib-bench';
    materials.forEach((material,surface)=>{
      const position=[],normal=[],color=[],indices=[];
      for(const part of parts)for(const mesh of part.children){
        if((mesh.material.metalness>.5)!==(surface===1))continue;
        const {index,attributes}=mesh.geometry;
        const p=attributes.position,n=attributes.normal,c=mesh.material.color;
        const vertex=new Int32Array(p.count);
        for(let i=0;i<p.count;i++){
          if(side*p.getX(i)<=0)continue;
          vertex[i]=position.length/3;
          position.push(p.getX(i),p.getY(i),p.getZ(i));
          normal.push(n.getX(i),n.getY(i),n.getZ(i));
          color.push(c.r,c.g,c.b);
        }
        for(let i=0;i<index.count;i+=3){
          const a=index.getX(i);
          if(side*p.getX(a)>0)indices.push(vertex[a],vertex[index.getX(i+1)],vertex[index.getX(i+2)]);
        }
      }
      const geometry=new BufferGeometry();
      for(const [key,values] of Object.entries({position,normal,color}))
        geometry.setAttribute(key,new Float32BufferAttribute(values,3));
      geometry.setIndex(indices);
      const mesh=new Mesh(geometry,material);
      mesh.castShadow=!compact;
      mesh.receiveShadow=true;
      bench.add(mesh);
    });
    fixtures.add(bench);
    view.register(bench,new Box3().setFromObject(bench));
  }
  for(const part of parts)part.removeFromParent();
}
