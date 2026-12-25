import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute } from 'three';
import { windAt } from '../domain/weather.js';

// Resample the authored flag into narrow panels so the fly can twist away
// from the hoist. The inset projects these same deformed hems.
export function createPlatformFlag(platform) {
  let group, cloth;
  platform.traverse(part => {
    if (part.userData.platformRole === 'flag') group = part;
    if (part.userData.platformRole === 'cloth') cloth = part;
  });
  const original = cloth.geometry;
  original.computeBoundingBox();
  const { min, max } = original.boundingBox;
  const length = max.x-min.x, height = max.y-min.y, poleHeight = max.y;
  const stations = new Map();
  const position = original.attributes.position;
  for (let i=0; i<position.count; i++) {
    const x=position.getX(i);
    if (!stations.has(x)) stations.set(x,new Color().fromBufferAttribute(original.attributes.color,i));
  }
  const palette = [...stations].sort(([a],[b])=>a-b);
  const strips = (palette.length-1)*4, stride = strips+1;
  const points = new Float32BufferAttribute(new Float32Array(stride*2*3),3).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry(), indices=[], colors=[], stripColors=[];
  for (let i=0; i<=strips; i++) {
    const color = palette[Math.round(i/4)][1];
    stripColors.push('#'+color.getHexString());
    colors.push(...color.toArray());
    points.setXYZ(i,min.x+length*i/strips,poleHeight,0);
    points.setXYZ(i+stride,points.getX(i),min.y,0);
    if (i) indices.push(i-1,i,i+stride,i-1,i+stride,i+stride-1);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position',points);
  geometry.setAttribute('color',new Float32BufferAttribute([...colors,...colors],3));
  // Keep valid lighting even before the first wind sample on the gangway.
  geometry.computeVertexNormals();
  cloth.geometry = geometry;
  cloth.material = cloth.material.clone();
  cloth.material.side = DoubleSide;
  cloth.frustumCulled = false;

  function update(weather, gustOffset, windTime, fabricTime) {
    const wind = windAt(weather, {right:group.position.x, forward:-group.position.z,
      height:group.position.y+poleHeight, gustOffset},windTime);
    const x=-(wind.crosswind??0), z=wind.headwind;
    const speed=Math.hypot(x,z), stretch=speed/Math.hypot(speed,.56);
    const dx=speed?x/speed:0, dz=speed?z/speed:1;
    const phase=fabricTime*(3.6+Math.min(speed,4)*1.85);
    let reach=0, drop=0, sway=0;
    for (let i=0;i<=strips;i++) {
      const u=i/strips;
      // Integrate a unit tangent along the upper hem. A fold must take up
      // some length rather than stretching the fabric as it flutters.
      const ripple=12*u-phase+.36*Math.sin(5*u-phase*.47);
      const fold=stretch*(.16+.46*u)*Math.sin(ripple)+stretch*u*.17*Math.sin(2.3*ripple);
      const sag=Math.min(1.53,Math.acos(stretch)*(.70+.56*u)+stretch*u*.14*Math.cos(ripple*.79));
      const ds=i ? length/strips : 0;
      const horizontal=ds*Math.cos(sag);
      reach+=horizontal*Math.cos(fold);
      sway+=horizontal*Math.sin(fold);
      drop+=ds*Math.sin(sag);
      const twist=u*stretch*(.39*Math.cos(ripple-.68)+.13*Math.sin(2.5*ripple));
      const right=min.x+dx*reach+dz*sway, aft=dz*reach-dx*sway;
      const curl=height*Math.sin(twist);
      points.setXYZ(i,right,poleHeight-drop,aft);
      points.setXYZ(i+stride,right+dz*curl,poleHeight-drop-height*Math.cos(twist),aft-dx*curl);
    }
    points.needsUpdate=true;
    geometry.computeVertexNormals();
    return wind;
  }
  return {group,points,strips,stripColors,poleHeight,update};
}
