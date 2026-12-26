import * as T from 'three';
import { paintedParts } from './painted-parts.js';

const cream=0xfff7df, rubber=0x11314a, rope=0xffdaa4, trim=0x047b8c;

// The camera sees this tube at arm's length from the rescued pilot.
// Separate grab lines, welded patches, soft end caps and the rub rail
// retain a clear silhouette in the sun and in the mirrored water.
export function rescueHull(){
  const {paint,line,box,oval,finish}=paintedParts();
  const orange=0xff561e;
  const ring=[[-1.24,.14,-.53],[-.95,.118,-.59],[.58,.122,-.59],[1.17,.18,-.43],[1.41,.22,0],
    [1.17,.18,.43],[.58,.122,.59],[-.95,.118,.59],[-1.24,.14,.53],[-1.29,.14,0]];
  line((x,y)=>y<.018?rubber:Math.abs(x+.70)<.066||Math.abs(x-.46)<.062?cream:orange,.202,ring,120,true,18);
  line(rubber,.025,ring.map(([x,y,z])=>[x*1.135,y-.048,z*1.335]),100,true,6);
  box(0x284758,0,.061,0,2.38,.12,1.06,.05);
  for(let j=0;j<9;j++) box(0x365a65,-.97+.23*j,.129,0,.218,.015,.85);
  box(cream,-.47,.289,0,.32,.071,1.01,.032);
  box(trim,-.47,.324,0,.24,.024,.87,.012);
  for (const side of [-1,1]){
    const z=side*.71;
    const anchors=[-1.02,-.42,.18,.76];
    for (const [j,x] of anchors.entries()){
      oval(0xcd3917,x,.268,z,.098,.023,.063,12);
      oval(rubber,x,.293,z,.066,.031,.048);
      if(!j)continue;
      const prev=anchors[j-1];
      line(rope,.012,[[prev,.309,z],[(x+prev)/2,.205,side*.797],[x,.309,z]],9);
    }
    for(const x of [-.77,.54]){
      paint(new T.TorusGeometry(.202,.007,5,22).rotateY(Math.PI/2),0xdb451e,x,.12,side*.59);
    }
    line(rubber,.019,[[.86,.32,.54*side],[.92,.383,.52*side],[1.1,.41,.45*side],[1.14,.351,.42*side]]);
    oval(rubber,-.9,.316,.565*side,.058,.012,.054);
    oval(0x8393a1,-.9,.33,.565*side,.033,.009,.033);
  }
  box(rubber,-1.55,.008,0,.18,.75,.19,.06);
  box(0x284d63,-1.55,.39,0,.4,.41,.35,.093);
  box(cream,-1.55,.512,0,.409,.168,.357,.071);
  box(trim,-1.55,.428,0,.411,.032,.36,.012);
  for(const side of [-1,1])for(let i=0;i<4;i++) box(rubber,-1.63+.044*i,.351,.175*side,.023,.065,.01);
  line(rubber,.028,[[-1.46,.32,0],[-1.39,.465,.025],[-1.23,.471,.12],[-1.04,.45,.17]]);
  const hull=new T.Mesh(finish(),new T.MeshStandardMaterial({vertexColors:true,roughness:.48}));
  hull.name='救助艇・防舷材と救命索';
  return hull;
}
