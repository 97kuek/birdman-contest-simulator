import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { groundHeight } from './ground-height.js';

// Temporary team shelters, parallel to the sand spit. Positions are illustrative.
// Leave a clear gap on both sides of the gangway (near z = 71 m).
const sites=[
  [225,-20],[216,-3],[206,15],[199,26],[191,40],
  [153,100],[146,111],[134,131],[124,147],[114,162],[104,177],
];
const shirts=[0x009e99,0xffb833,0x327edd,0xf1f7ee,0xff6248];

// At the platform each spectator is only a few pixels high. Build a small
// faceted silhouette once, with the lightest value on the team shirt.
function crowdShape() {
  const vertices=[],colors=[],indices=[];
  const tint=new Color();
  function rings(rows,color) {
    for (const [i,[x,y,z,width,depth]] of rows.entries()) {
      const at=vertices.length/3;
      for (let j=0;j<6;j++) {
        const a=j*Math.PI/3;
        vertices.push(x+width*Math.cos(a),y,z+depth*Math.sin(a));
        tint.setHex(color).multiplyScalar(.73+.23*Math.sin(a));
        colors.push(tint.r,tint.g,tint.b);
        if (i) {
          const b=at+j,c=at+(j+1)%6;
          indices.push(b-6,b,c,c,c-6,b-6);
        }
      }
    }
  }
  for (const side of [-1,1]) {
    rings([[side*.125,-.06,side*.08,.064,.08],[side*.083,.89,0,.108,.115]],0x303746);
  }
  // One arm up, the other bent at the elbow, with separate sleeves.
  for(const side of [-1,1]) {
    const lift=side>0;
    rings([[side*.185,1.34,.04,.09,.092],[side*.28,lift?1.49:1.15,.09,.074,.073]],0xffffff);
    rings([[side*.28,lift?1.49:1.15,.09,.061,.061],[side*.37,lift?1.69:1.08,.17,.052,.049],
      [side*.39,lift?1.94:1.34,.22,.062,.056],[side*.39,lift?1.99:1.39,.22,0,0]],0xf1b388);
  }
  rings([[0,.78,0,.18,.149],[0,1.32,.04,.23,.143],[0,1.43,.045,.083,.071]],0xffffff);
  rings([[0,1.4,.06,.08,.06],[0,1.55,.066,.104,.11]],0xd7a283);
  rings([[0,1.54,.075,.123,.128],[0,1.654,.062,.087,.1],[0,1.69,.062,0,0]],0x372f2c);
  const shape=new BufferGeometry();
  shape.setAttribute('position',new Float32BufferAttribute(vertices,3));
  shape.setAttribute('color',new Float32BufferAttribute(colors,3));
  shape.setIndex(indices);
  return shape;
}

export function addBeachTeams(group,frame,shade,phone) {
  const ground=groundHeight(group,['松原浜_|_汀線から松林までの砂礫浜']);
  const people=[];
  const angle=Math.atan2(1,-.61);
  const c=Math.cos(angle),s=Math.sin(angle);
  const canvas=0xfaf7e8,alloy=0xa6afb4;
  let seed=453;
  const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  for (const [i,[x,z]] of sites.entries()) {
    const y=ground(x,z);
    if (y<.6) continue;
    const put=frame(x,z,angle);
    const trim=shirts[(2*i)%shirts.length];
    // Broad ridge and contrasting valances, equipment crates and a crew bench.
    for (const side of [-1,1]) {
      put(0,y+2.95,side*1.05,6.33,.104,2.26,canvas,side*.36);
      put(0,y+2.44,side*2.09,6.35,.30,.08,trim);
      for (const u of [-3,0,3]) put(u,y+1.06,side*2,.07,3.1,.07,alloy);
    }
    // Matching regatta pennants on the public side of the tent line.
    put(3.38,y+2.46,2.07,.105,4.92,.105,0x245969);
    put(3.94,y+3.55,2.07,1.05,2.49,.07,trim);
    put(3.94,y+2.69,2.07,1.07,.15,.1,canvas);
    put(3.94,y+2.50,2.07,1.07,.09,.1,0xffdb55);
    put(0,y+.86,-.6,5.1,.12,.79,canvas);
    for (const u of [-2,2]) put(u,y+.39,-.6,.11,.92,.6,alloy);
    put(-1.75,y+.39,1,1.21,.87,.69,trim);
    put(-1.75,y+.85,1,1.24,.09,.72,canvas);
    shade.push([x,z,4.5,3.1]);
    for (let j=0;j<(phone?7:15);j++) {
      const u=(j%7-3)*.91+random()*.39;
      const v=3.6+random()*2.3+Math.floor(j/7)*2;
      const px=x+u*c-v*s,pz=z+u*s+v*c,base=ground(px,pz);
      if (base<.31) continue;
      const k=.85+.21*random();
      const m=new Matrix4().makeRotationY(-angle+(random()-.5)*1.5);
      m.scale({x:k,y:k,z:k}).setPosition(px,base,pz);
      people.push([m,random()<.62?trim:canvas]);
    }
  }
  if (!people.length) return;
  const surface=new MeshBasicMaterial({vertexColors:true,side:DoubleSide});
  surface.userData.lakeHaze=true;
  const crowd=new InstancedMesh(crowdShape(),surface,people.length);
  crowd.name='Matsubara teams on the beach';
  const color=new Color(),white=new Color(0xffffff);
  people.forEach(([matrix,tint],i)=>{
    crowd.setMatrixAt(i,matrix);
    crowd.setColorAt(i,color.setHex(tint).lerp(white,.27));
  });
  group.add(crowd);
}
