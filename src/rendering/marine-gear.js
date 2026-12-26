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

// Build a continuous shell from transverse sections [station, half-beam,
// sheer]. The deck follows the same curve so the bow never opens at a seam.
export function launchHull({paint,line,box,oval}, accent) {
  const sections=[[-3,.83,.68],[-2.88,.99,.68],[-2.4,1.04,.68],[-1.4,1.08,.69],
    [0,1.07,.72],[1,.99,.77],[1.85,.81,.86],[2.48,.56,.95],[2.93,.3,1.03],[3.32,0,1.12]];
  const rim=(x,b,y,k,h)=>[x,y+h,b*k];
  function strip(tint,low,high,s) {
    const pts=[],indices=[];
    for(const [i,[x,b,y]] of sections.entries()) {
      for(const [k,h] of [low,high]) pts.push(...rim(x,b,y,s*k,h));
      const j=2*i;
      if(i) indices.push(j-2,j,j-1,j-1,j,j+1);
    }
    if(s<0)indices.reverse();
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pts,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    paint(g,tint);
  }
  for (const s of [-1,1]) {
    const rails=[[0,-1.23],[.72,-.92],[.88,-.65],[.96,-.42],[.995,-.25],[1,-.128],[1,0],[.85,0],[0,-.045]];
    const tints=[rubber,0x135072,cream,accent,cream,rubber,cream,0xa0bfbd];
    tints.forEach((tint,i)=>strip(tint,rails[i],rails[i+1],s));
    line(cream,.038,sections.map(([x,b,y])=>[x,y+.025,b*s]),24);
    // Stainless grab rail follows the sheer above the spray strake.
    const rail=sections.slice(4,9).map(([x,b,y])=>[x,y+.28,b*s*.9]);
    line(0xc5dad9,.027,rail,14);
    for(const [x,y,z] of rail.filter((_,i)=>i%2===0))line(0x91b4bb,.03,[[x,y-.29,z],[x,y,z]],2);
    for(const x of [-2.53,-.06]) {
      line(rope,.017,[[x-.09,.68,s*.94],[x,.79,s*1.075],[x,.57,s*1.16]],5);
      oval(cream,x,.425,s*1.165,.102,.282,.102);
      oval(trim,x,.60,s*1.165,.092,.07,.092);
    }
    // Two-colour throw ring, keeper and deck cleat.
    const ring=new T.TorusGeometry(.278,.067,8,32);
    paint(ring,(x,y)=>Math.abs(x+1.34)<.062||Math.abs(y-.592)<.062?cream:0xff5326,-1.34,.592,1.14*s);
    box(rubber,-1.34,.85,s*1.14,.062,.21,.16);
    box(0x9cbec5,-2.21,.732,.91*s,.25,.056,.058);
  }
  line(cream,.038,[[-3,.705,-.83],[-3,.705,.83]],2);
  box(cream,-2.97,.27,0,.094,.83,1.68);
  box(rubber,-3.12,.43,0,.34,.31,.44,.045);
  box(rubber,-3.29,.07,0,.28,1.28,.32,.06);
  box(0x25475e,-3.35,.77,0,.64,.72,.58,.12);
  box(cream,-3.35,1.017,0,.65,.24,.59,.092);
  for(const s of [-1,1])for(let i=0;i<4;i++)box(rubber,-3.56+i*.081,.79,.29*s,.041,.085,.02);
  line(rubber,.036,[[-3.24,.74,0],[-3.13,.88,.25],[-2.95,.84,.24],[-2.86,.66,.16]]);
}
