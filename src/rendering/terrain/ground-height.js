// Local index used only at load time. Sample the same triangle that will be
// rendered, including the seam between the two survey resolutions.
export function groundHeight(group, surfaces = ['Matsubara_beach_and_estuary_·_clipped_DEM1A','GSI_terrain_·_shore']) {
  const cells = new Map();
  const cell = x => Math.floor(x/24);
  for(const name of surfaces) {
    const mesh = group.getObjectByName(name);
    if(!mesh) continue;
    const {index, attributes:{position:p}} = mesh.geometry;
    for(let i=0;i<index.count;i+=3) {
      const a=index.getX(i), x=p.getX(a), z=p.getZ(a);
      if(x < -120 || x>1430 || z < -570 || z>1350) continue;
      const b=index.getX(i+1), c=index.getX(i+2);
      const u=p.getX(b), v=p.getZ(b), r=p.getX(c), s=p.getZ(c);
      for(let j=cell(Math.min(x,u,r)); j<=cell(Math.max(x,u,r)); j++) {
        for(let k=cell(Math.min(z,v,s)); k<=cell(Math.max(z,v,s)); k++) {
          const id=j*256+k;
          if(!cells.has(id)) cells.set(id,[]);
          cells.get(id).push(p,a,b,c);
        }
      }
    }
  }
  return (x,z) => {
    const list=cells.get(cell(x)*256+cell(z));
    if(!list) return 0;
    for(let i=0;i<list.length;i+=4) {
      const p=list[i], a=list[i+1], b=list[i+2], c=list[i+3];
      const dx=x-p.getX(a), dz=z-p.getZ(a);
      const u=p.getX(b)-p.getX(a), v=p.getZ(b)-p.getZ(a);
      const r=p.getX(c)-p.getX(a), s=p.getZ(c)-p.getZ(a);
      const det=u*s-r*v;
      if(Math.abs(det)<1e-6) continue;
      const m=(dx*s-dz*r)/det,n=(dz*u-dx*v)/det;
      if(m>=-1e-5 && n>=-1e-5 && m+n<=1.00001) return p.getY(a)*(1-m-n)+p.getY(b)*m+p.getY(c)*n;
    }
    return 0;
  };
}
