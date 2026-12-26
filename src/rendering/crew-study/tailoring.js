import * as T from 'three';

const smoothstep=(lo,hi,x)=>T.MathUtils.smoothstep(x,lo,hi);
const bell=x=>Math.exp(-x*x);

// Sample an asymmetric dart across the fabric. Pair a deep shade with a
// rolled edge, then let vertex normals carry the highlights as the rig turns.
function fold(distance,width) {
  const q=distance/width;
  return .72*bell(q-1.23)-bell(q);
}

export function jersey(a,y) {
  const x=Math.sin(a), side=x*x, front=Math.max(0,-Math.cos(a));
  const tension=side*(1-smoothstep(.38,.46,y));
  const waist=1-smoothstep(.08,.28,y);
  const ledge=.013*fold(y-.078-.043*x-.03*side,.012)
    +.009*fold(y-.142+.058*x+.035*Math.cos(3*a),.013)
    +.008*fold(y-.208-.069*x-.03*side,.016);
  const underarm=.014*fold(y-.306+.096*side-.035*x,.018)
    +.012*fold(y-.366+.054*side-.015*x,.014);
  const along=.005*Math.sin(9*a+10*y)+.003*Math.sin(15*a-21*y);
  const crease=(ledge*(.31+.63*side+.24*front)+underarm*tension+
    along*(waist+.4*tension))*smoothstep(.025,.065,y);
  return [crease,1+Math.min(0,crease)*26-.23*side*bell((y-.419)/.068)];
}

export function sleeve(a,y) {
  const crease=(.0028*Math.sin(7*a+13*y)+.004*fold(y+.074+.041*Math.cos(a),.009))
    *smoothstep(-.113,-.077,y)*(1-smoothstep(-.044,.032,y));
  return [crease,1+Math.min(0,crease)*36];
}

export function leg(a,y) {
  const crease=(.004*Math.sin(a*7-9*y)+.003*Math.cos(a*12+8*y)
    +.008*fold(y+.135-.044*Math.cos(a),.015))
    *smoothstep(-.245,-.214,y)*(1-smoothstep(-.117,-.01,y));
  return [crease,1+Math.min(0,crease)*38];
}

// Densify only the panels with relief. The end rings stay aligned to their trim.
export function rings(sections,step) {
  const rows=[sections[0]];
  for(let i=1;i<sections.length;i++){
    const row=sections[i], prev=sections[i-1];
    const n=Math.max(1,Math.ceil((row[0]-prev[0])/step));
    for(let j=1;j<=n;j++)rows.push(row.map((v,k)=>prev[k]+(v-prev[k])*j/n));
  }
  return rows;
}

// Section normal follows a curved centreline. Hold the thickness axis
// towards the face, taper the sides towards the combed tip.
export function lock(points,width,depth) {
  const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  const pos=[],index=[],flow=[],n=10;
  for(let j=0;j<=10;j++){
    const t=j/10,p=path.getPoint(t),v=path.getTangent(t);
    const across=new T.Vector3(-v.y,v.x,0).normalize();
    const out=new T.Vector3().crossVectors(v,across);
    const taper=.018+Math.pow(Math.sin(Math.PI*t),.69)*(1.23-.54*t);
    for(let k=0;k<n;k++){
      const a=k*2*Math.PI/n,c=Math.cos(a);
      const pt=p.clone().addScaledVector(across,c*taper*width).addScaledVector(out,Math.sin(a)*depth*taper);
      pos.push(...pt.toArray());
      flow.push(c,t);
      if(j){
        const u=j*n+k,w=j*n+(k+1)%n;
        index.push(u-n,w-n,u,u,w-n,w);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('lockFlow',new T.Float32BufferAttribute(flow,2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
