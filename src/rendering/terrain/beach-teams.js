import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { beachDetail } from './beach-detail.js';
import { beachCanvas } from './beach-canvas.js';
import { groundHeight } from './ground-height.js';
import { addTerrainHaze } from './assets.js';

// Temporary team shelters, parallel to the sand spit. Positions are illustrative.
// Leave a clear gap on both sides of the gangway (near z = 71 m).
const sites=[
  [225,-20],[216,-3],[206,15],[199,26],[191,40],
  [153,100],[146,111],[134,131],[124,147],[114,162],[104,177],
];
const shirts=[0x009e99,0xffb833,0x327edd,0x12bad2,0xff6248];

// At the platform each spectator is only a few pixels high. Build a small
// faceted silhouette once, with the lightest value on the team shirt.
function crowdShape() {
  const vertices=[],colors=[],indices=[],kit=[];
  const tint=new Color();
  function rings(rows,color,arm=0) {
    for (const [i,[x,y,z,width,depth]] of rows.entries()) {
      const at=vertices.length/3;
      for (let j=0;j<6;j++) {
        const a=j*Math.PI/3;
        vertices.push(x+width*Math.cos(a),y,z+depth*Math.sin(a));
        tint.setHex(color).multiplyScalar(.73+.23*Math.sin(a));
        colors.push(tint.r,tint.g,tint.b);
        kit.push(color===0xffffff?1:0,arm);
        if (i) {
          const b=at+j,c=at+(j+1)%6;
          indices.push(b-6,b,c,c,c-6,b-6);
        }
      }
    }
  }
  for (const side of [-1,1]) {
    rings([[side*.125,-.08,side*.08+.04,.09,.155],[side*.125,.09,side*.08+.04,.082,.135]],0xf6f4dc);
    rings([[side*.125,.06,side*.08,.054,.064],[side*.12,.46,.03,.078,.085]],0xd99473);
    rings([[side*.12,.4,.03,.102,.102],[side*.083,.89,0,.114,.122]],0x263e5d);
  }
  // One arm up, the other bent at the elbow, with separate sleeves.
  for(const side of [-1,1]) {
    const lift=side>0;
    rings([[side*.185,1.34,.04,.09,.092],[side*.28,lift?1.49:1.15,.09,.074,.073]],0xffffff,side);
    rings([[side*.28,lift?1.49:1.15,.09,.061,.061],[side*.37,lift?1.69:1.08,.17,.052,.049],
      [side*.39,lift?1.94:1.34,.22,.062,.056],[side*.39,lift?1.99:1.39,.22,0,0]],0xf1b388,side);
  }
  rings([[0,.78,0,.18,.149],[0,1.32,.04,.23,.143],[0,1.43,.045,.083,.071]],0xffffff);
  rings([[0,1.4,.06,.08,.06],[0,1.49,.066,.119,.131],[0,1.61,.064,.139,.146]],0xf5b587);
  rings([[0,1.48,.001,.117,.098],[0,1.64,.024,.149,.135],[0,1.7,.02,0,0]],0x372f2c);
  for(const side of [-1,1]) rings([[side*.05,1.53,.191,.014,.012],[side*.05,1.565,.192,.015,.012]],0x232236);
  rings([[0,1.61,.093,.134,.184],[0,1.65,.064,.131,.143],[0,1.724,.05,0,0]],0xffffff);
  const shape=new BufferGeometry();
  shape.setAttribute('position',new Float32BufferAttribute(vertices,3));
  shape.setAttribute('color',new Float32BufferAttribute(colors,3));
  shape.setAttribute('kit',new Float32BufferAttribute(kit,2));
  shape.setIndex(indices);
  return shape;
}

// Keep skin and hair independent of team tint. Pivot the raised arm at
// the shoulder, then mirror some poses without creating extra crowd draws.
function crowdMaterial() {
  const surface=new MeshBasicMaterial({vertexColors:true,side:DoubleSide});
  addTerrainHaze('lake',surface);
  const haze=surface.onBeforeCompile;
  surface.customProgramCacheKey=()=>'haze-lake-crowd';
  surface.onBeforeCompile=shader=>{
    haze(shader);
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 kit;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        if(kit.x<.5) vColor.rgb=color.rgb;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if(kit.y>.5){
          float a=float(gl_InstanceID%5)*.29-.74;
          vec2 joint=vec2(.185,1.34);
          transformed.xy=joint+mat2(cos(a),sin(a),-sin(a),cos(a))*(position.xy-joint);
        }
        if(gl_InstanceID%2==1) transformed.x=-transformed.x;`);
  };
  return surface;
}

export function addBeachTeams(group,frame,shade,phone) {
  const ground=groundHeight(group,['松原浜_|_汀線から松林までの砂礫浜']);
  const people=[];
  const cloth=beachCanvas(group), angle=cloth.angle;
  const c=Math.cos(angle),s=Math.sin(angle);
  const canvas=0xfaf7e8,alloy=0xa6afb4;
  let seed=453;
  const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  for (const [i,[x,z]] of sites.entries()) {
    const y=ground(x,z);
    if (y<.6) continue;
    const put=frame(x,z,angle);
    const trim=shirts[(2*i)%shirts.length];
    cloth.at(x,y,z).shelter(trim,i%3);
    for(const u of [-3.16,3.16])for(const v of [-2.16,2.16]){
      const base=ground(x+u*c-v*s,z+u*s+v*c)-.1;
      put(u,(base+y+2.66)/2,v,.09,y+2.66-base,.09,alloy);
    }
    put(0,y+2.18,0,.08,4.77,.08,alloy);
    put(3.62,y+3,1.65,.094,7.35,.094,0x245969);
    cloth.at(x+3.62*c-1.65*s,y,z+3.62*s+1.65*c).banner(trim);
    put(0,y+.86,-.6,5.1,.12,.79,canvas);
    for (const u of [-2,2]) put(u,y+.39,-.6,.11,.92,.6,alloy);
    put(-1.75,y+.39,1,1.21,.87,.69,trim);
    put(-1.75,y+.85,1,1.24,.09,.72,canvas);
    // Paper cups beside the team's water dispenser and a rolled mat.
    put(1.85,y+1.23,-.61,.53,.65,.51,trim);
    put(1.85,y+1.59,-.61,.56,.085,.54,canvas);
    for(const u of [.84,1.09,1.34]) put(u,y+1.04,-.39,.13,.25,.13,canvas);
    put(1.61,y+.19,1.17,1.58,.38,.39,0x23556e);
    shade.push([x,z,3.6,2.7,angle]);
    // Removable fabric barriers face the lake and stop short of the gangway.
    const frontY=ground(x-6.9*s,z+6.9*c);
    if(frontY>.22){
      put(0,frontY+.52,6.9,7.4,.62,.09,trim);
      for(const side of [-1,1]) {
        put(side*3.37,frontY+.52,6.96,.26,.61,.018,canvas);
        put(side*2.98,frontY+.52,6.96,.09,.61,.018,canvas);
      }
      shade.push([x-6.9*s,z+6.9*c,3.7,.21,angle]);
      put(0,frontY+.86,6.9,7.47,.083,.12,canvas);
      for(const u of [-3.7,0,3.7])put(u,frontY+.36,6.9,.082,1.12,.15,alloy);
    }
    for (let j=0;j<(phone?8:18);j++) {
      const u=(j%7-3)*.96+random()*.33;
      const v=2.84+random()*.88+Math.floor(j/7)*1.25;
      const px=x+u*c-v*s,pz=z+u*s+v*c,base=ground(px,pz);
      if (base<.31) continue;
      const k=.79+.33*random();
      const m=new Matrix4().makeRotationY(-angle+(random()-.5)*1.5);
      m.scale({x:k,y:k,z:k}).setPosition(px,base,pz);
      people.push([m,random()<.62?trim:canvas]);
      shade.push([px,pz,.34*k,.61*k]);
    }
  }
  for (const [i,z] of [-11,6,33,49,56,86,93,120,139,154,170].entries()) {
    const x=215-.61*z+(i%2?-.8:-3.4);
    const y=ground(x,z);
    if(y<.48)continue;
    const put=frame(x,z,angle), accent=shirts[(i+1)%shirts.length];
    cloth.at(x,y,z).parasol(accent);
    put(0,y+1.29,0,.084,3.25,.084,canvas);
    for(const u of [-.77,.77]){
      const base=ground(x+u*c,z+u*s);
      shade.push([x+u*c,z+u*s,.48,.78]);
      put(u,base+.39,.16,.6,.084,1.07,canvas);
      put(u,base+.71,-.41,.6,.88,.094,accent,-.25);
      for(const side of [-1,1]){
        put(u+side*.29,base+.71,-.41,.044,.94,.11,canvas,-.25);
        for(const slope of [-.73,.73])put(u+side*.26,base+.16,.15,.055,.77,.059,alloy,slope);
      }
    }
    shade.push([x,z,1.52,1.76]);
  }
  cloth.finish();
  beachDetail(group,ground,angle,shade,phone);
  if (!people.length) return;
  const crowd=new InstancedMesh(crowdShape(),crowdMaterial(),people.length);
  crowd.name='Matsubara teams on the beach';
  crowd.userData.omitReflection=true;
  const color=new Color(),white=new Color(0xffffff);
  people.forEach(([matrix,tint],i)=>{
    crowd.setMatrixAt(i,matrix);
    crowd.setColorAt(i,color.setHex(tint).lerp(white,.08));
  });
  group.add(crowd);
}
