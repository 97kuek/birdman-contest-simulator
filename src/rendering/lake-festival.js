import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The different colour bands are part of the envelope, including its
// scalloped seams. All the balloons and baskets share a single draw call.
export function lakeFestival(scale=1) {
  const parts=[];
  for (const [x,y,z,r,base] of [
    [-564,148,-1300,14,0xff7043]
  ]) {
    const envelope=new T.LatheGeometry([
      [.09,-1.45],[.18,-1.24],[.43,-.94],[.78,-.56],[.98,-.14],
      [1,.14],[.93,.45],[.76,.71],[.51,.89],[.27,.98],[0,1.01]
    ].map(p=>new T.Vector2(...p)),64);
    const v=envelope.attributes.position;
    for(let i=0;i<v.count;i++){
      const a=1-.026*Math.cos(Math.floor(i/11)*Math.PI/2);
      v.setXYZ(i,v.getX(i)*a,v.getY(i),v.getZ(i)*a);
    }
    const shape=envelope.toNonIndexed();
    const colours=[];
    for(let i=0;i<shape.attributes.position.count;i+=6){
      const row=i/6%10, gore=Math.floor(i/240);
      const stripe=row===4 || (gore%2===0 && (row===3 || row===7));
      const c=new T.Color(stripe?0xfff8e3:base).multiplyScalar(gore%2?.88:1);
      for(let j=0;j<6;j++)colours.push(c.r,c.g,c.b);
    }
    shape.setAttribute('color',new T.Float32BufferAttribute(colours,3));
    const basket=new T.BoxGeometry(.24,.22,.24).toNonIndexed();
    basket.translate(0,-1.64,0);
    basket.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(108).fill(.12),3));
    for(const part of [shape,basket])parts.push(part.scale(r,r,r).translate(x,y,z));
  }
  const fleet=new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({vertexColors:true,roughness:.84,emissive:0x151107}));
  fleet.material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight+=diffuseColor.rgb*.32;
      #include <opaque_fragment>`);
  };
  fleet.scale.setScalar(scale);
  fleet.name='Lake festival';
  fleet.layers.enable(1);
  return fleet;
}
