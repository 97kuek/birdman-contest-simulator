import { BufferGeometry, Float32BufferAttribute } from 'three';

// Elliptical stations of the foam cowl in the exported mesh. Keep the new
// inlet lips and film trim on its skin without changing the watertight hull.
// Each row is [aft, half-width, centre height, half-height].
const frames = [
  [-1.54,.10,.0725,.1075],[-1.38,.22,.10,.26],[-1.03,.29,.1575,.4025],
  [-.68,.327,.2155,.5045],[-.30,.344,.2895,.6005],[.05,.347,.3325,.6525],
  [.45,.322,.3315,.6815],[.71,.286,.325,.685],[.95,.238,.418,.548],
  [1.2,.165,.5025,.3825],[1.36,.085,.604,.194],
];

// A film stripe follows the junctions of the moulded panels. The inlet
// throat uses the same surface with a small raised rim and recessed shadow.
function strip(side, rows) {
  const positions=[], indices=[];
  for (const [z,centre,width,offset=.001] of rows) {
    const i=Math.max(1,frames.findIndex(f=>f[0]>=z));
    const a=frames[i-1], b=frames[i], t=(z-a[0])/(b[0]-a[0]);
    const value=j=>a[j]+(b[j]-a[j])*t;
    const k=positions.length/3;
    for (const sign of [-side,side]) {
      const angle=centre+sign*width;
      positions.push(side*(value(1)+offset)*Math.cos(angle),value(2)+(value(3)+offset)*Math.sin(angle),z);
    }
    if (k) indices.push(k-2,k-1,k, k,k-1,k+1);
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function cowlDetail(paint) {
  for (const side of [-1,1]) {
    // The two ducts in the team's nose photograph open at their aft edge.
    // Use small facets around the curved nose to keep the mouth visible.
    const mouth=[[-1.511,.013],[-1.46,.039],[-1.38,.11],[-1.342,.131],[-1.311,.131]];
    paint(strip(side,mouth.map(([z,w])=>[z,.67,w+.023,.005])),0xdae3dd);
    paint(strip(side,mouth.map(([z,w])=>[z+.004,.67,w,.009])),(x,y,z)=>z< -1.38?0xb0c7c5:0x607e86);
    paint(strip(side,[[-1.34,.67,.108,.012],[-1.313,.67,.109,.012]]),0x18354b);
    const swoop=[[-1.38,-.10,.004],[-1.03,-.14,.046],[-.68,-.21,.060],
      [-.30,-.27,.064],[.05,-.29,.072],[.45,-.26,.069],[.71,-.16,.055],
      [.95,-.015,.056],[1.20,.11,.021],[1.36,.23,.003]];
    paint(strip(side,swoop),0xce3840);
    paint(strip(side,swoop.slice(2,-1).map(([z,c,w])=>[z,c+w+.039,w*.30])),0xf9af37);
  }
}
