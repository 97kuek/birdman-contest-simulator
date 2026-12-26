import * as T from 'three';

// Displace the cheek mesh itself. The nose and blush have no separate
// silhouette, hard seam or cast shadow under the wing.
export function sculptFace(g,seed) {
  const {position:p,color:c}=g.attributes;
  const flush=new T.Color('#e65b49');
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), y=p.getY(i);
    if(p.getZ(i)>-.08)continue;
    const bridge=Math.exp(-((x/.016)**2+((y+.029)/.031)**2));
    const tip=Math.exp(-((x/.02)**2+((y+.048)/.012)**2));
    p.setZ(i,p.getZ(i)-.005*bridge-(.007+.001*(seed%3))*tip);
    const warmth=.19*Math.exp(-(((Math.abs(x)-.076)/.035)**2+((y+.055)/.019)**2))+.09*tip;
    c.setXYZ(i,T.MathUtils.lerp(c.getX(i),flush.r,warmth),T.MathUtils.lerp(c.getY(i),flush.g,warmth),T.MathUtils.lerp(c.getZ(i),flush.b,warmth));
  }
  g.computeVertexNormals();
}

// One continuous section across the jaw. Adjacent bands duplicate their
// boundary so the enamel, shadow and tongue keep a sharp edge as they open.
const colours=['#682e32','#fff7da','#52202c','#e87367','#923c38'];
const steps=20;
export function lips(seed) {
  const pos=[],dye=[],indices=[],smile=[],call=[];
  const width=.028+.0015*(seed%4);
  for(const [strip,colour] of colours.entries()){
    const c=new T.Color(colour);
    for(let j=0;j<=steps;j++){
      const u=2*j/steps-1, edge=u*u;
      const arch=Math.pow(1-edge,.72);
      const line=-.081+.0018*edge+.0007*u*(seed%3-1);
      const thickness=.0027*(.32+.68*arch);
      const start=pos.length/3;
      for(let k=strip;k<=strip+1;k++){
        const x=width*u, y=line+thickness*[1,0,-.022,-.044,-.066,-.91][k];
        const z=-.142+4.35*x*x;
        pos.push(x,y,z);
        dye.push(c.r,c.g,c.b);
        smile.push(.27*x,.0125*edge-.001,.0021*edge);
        const drop=arch*[.008,.008,.001,-.014,-.021,-.021][k];
        call.push(-.11*x,drop,Math.max(0,-drop-.003)*.22-.0008*edge);
      }
      if(j)indices.push(start-2,start,start-1,start-1,start,start+1);
    }
  }
  const mesh=new T.BufferGeometry();
  mesh.setIndex(indices);
  mesh.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  mesh.setAttribute('dye',new T.Float32BufferAttribute(dye,3));
  mesh.computeVertexNormals();
  return {mesh,smile,call};
}
