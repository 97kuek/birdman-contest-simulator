import * as T from 'three';
import { park as palette } from '../terrain/park-style.js';
import { waterfront } from './terrace.js';
import { regatta } from '../regatta.js';
import { lakeFestival } from '../lake-festival.js';

// Model the promenade, clubhouse and islands at separate depths so they
// move against one another when orbiting under the wing.
export function courtyard(bay,box,glass) {
  const horizon=new T.CylinderGeometry(155,155,120,96,5,true);
  const sky=new T.MeshBasicMaterial({side:T.BackSide,vertexColors:true,fog:false});
  sky.color=glass.color;
  const colours=[];
  for(let i=0;i<horizon.attributes.position.count;i++){
    const altitude=horizon.attributes.position.getY(i)+56;
    const t=Math.exp(-Math.max(0,altitude)*.058);
    colours.push(.014+.69*t,.31+.62*t,.81+.19*t);
  }
  horizon.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  const skyWall=new T.Mesh(horizon,sky);
  skyWall.position.y=56;
  bay.add(skyWall);
  const lakeLevel=-.5, scale=.062;
  const fleet=lakeFestival(scale);
  fleet.rotation.y=Math.PI;
  // The courtyard uses a miniature lake beyond its promenade.
  const yachts=regatta();
  yachts.position.y=lakeLevel/scale;
  fleet.add(yachts);
  bay.add(fleet);
  const lake=new T.Mesh(new T.CircleGeometry(155,80),new T.MeshStandardMaterial({color:0x1ab7ce,roughness:.33}));
  lake.rotation.x=-Math.PI/2;
  lake.position.y=lakeLevel;
  bay.add(lake);
  const park=new T.Group();
  bay.add(park);
  const outdoors=new T.Color();
  const lightsByWater=waterfront(park,box,outdoors);
  // Repeat small clumps, never whole trees. Flat pine boughs alternate with
  // taller deciduous shade trees, leaving sightlines through to the terraces.
  const foliage=new T.IcosahedronGeometry(1,1);
  const vertices=foliage.attributes.position,gradient=[];
  for(let i=0;i<vertices.count;i++) {
    const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i);
    const edge=1+.13*Math.sin(5*x+7*z)+.04*Math.cos(13*z);
    vertices.setXYZ(i,x*edge,y+.14*Math.sin(6*z),z*edge);
    gradient.push(.71+y*.39,.78+y*.29,.86+y*.19);
  }
  foliage.setAttribute('color',new T.Float32BufferAttribute(gradient,3));
  const crowns=new T.MeshLambertMaterial({vertexColors:true});
  crowns.color=outdoors;
  const sites=[
    [-24,19,4.3],[-23,4,5.7],[-25,-1,3.8],[-24,-11,4.7],[-20,-20,6.2],
    [-13,-22,5],[-7,-19,3.9],[-4,-21,5.8],[7,-24,6.5],[16,-22,5.9],[20,-19,4.6],
    [24,-17,5.5],[24,-6,4.8],[26,-3,3.6],[25,7,6],[23,15,4.1],[9.7,24,3.9],
  ];
  const trees=new T.InstancedMesh(foliage,crowns,sites.length*8);
  const o=new T.Object3D(),tint=new T.Color();
  let used=0;
  for(const [i,[x,z,h]] of sites.entries()){
    const pine=i%3!==0;
    const tones=pine?palette.canopy.pine:palette.canopy.broad;
    box(park,0x92bf5c,x,.03,z,3.1,.12,2);
    box(park,0xb1c1ac,x,.07,z+Math.sign(-z),3.21,.21,.14);
    box(park,0x785b43,x,h*.4,z,.23,h*.8,.23,.045*Math.sin(i));
    for(const s of [-1,1])box(park,0x785b43,x+.46*s,h*.49,z,.128,1.51,.128,-s*.83);
    for(let j=0;j<8;j++){
      const a=2.4*j+i, t=j/7;
      const radius=(1-t)*h*.35;
      o.position.set(x+Math.sin(a)*radius,h*(.56+.44*t),z+Math.cos(a)*radius);
      o.rotation.set(.05*Math.sin(a),a,.1*Math.cos(a));
      const w=h*(pine?.278:.221);
      o.scale.set(w,h*(pine?.119:.23),w*.86);
      o.updateMatrix();
      trees.setMatrixAt(used,o.matrix);
      trees.setColorAt(used++,tint.set(tones[1+Math.floor(t*3)]));
    }
  }
  trees.name='松並木と木陰';
  bay.add(trees);
  for(const tx of [-8.3,-5.6,4.8,10.8]){
    const cloth=tx<0?0x008d91:0xf78737;
    box(park,0x1b5367,tx,.18,24,.44,.36,.44);
    box(park,0x346679,tx,2.39,24,.093,4.78,.093);
    box(park,0x346679,tx+.46,4.64,24,1.16,.065,.09);
    box(park,cloth,tx+.51,3.34,24,.91,2.52,.045);
    for(const s of [-1,1]){
      box(park,0xfffdf0,tx+.51+s*.21,3.66,23.96,.47,.12,.033,s*.39);
      box(park,0xffd841,tx+.51+s*.14,3.47,23.96,.32,.074,.033,s*.39);
    }
    box(park,0xfffdf0,tx+.51,2.42,23.96,.91,.12,.031);
    box(park,0xffd841,tx+.51,2.25,23.96,.91,.08,.031);
  }
  // Timber spectator decks frame the view through the open hangar door.
  for(const side of [-1,1]){
    const x=side*9.4;
    for(const delta of [-1.62,1.62]){
      box(park,0x285065,x+delta,.32,18.5,.11,.64,.59);
      box(park,0x285065,x+delta,.79,18.83,.11,.57,.082);
    }
    for(let j=0;j<4;j++)box(park,0xdba05c,x,.58,18.27+.15*j,3.9,.09,.13);
    for(let j=0;j<2;j++)box(park,0xdba05c,x,.83+j*.17,18.77,3.9,.145,.067);
    box(park,0x1b7072,side*6.3,.28,18.5,1.74,.56,.82);
    box(park,0xfaf7e5,side*6.3,.56,18.5,1.81,.13,.89);
    for(let j=0;j<12;j++){
      const px=side*(5.56+j*.13);
      box(park,0x74b650,px,.77,18.5,.22,.43,.34,.46*Math.sin(j));
      box(park,j%3?0xffb33c:0xfe663d,px,1+.12*Math.sin(j*4),18.51,.17,.16,.22,j*.39);
    }
  }
  const windows=glass.clone();
  windows.color=glass.color;
  windows.transparent=true;
  windows.opacity=.15;
  windows.depthWrite=false;
  const walk=new T.Mesh(new T.PlaneGeometry(62,62),new T.MeshStandardMaterial({color:0xa1c1bf}));
  walk.rotation.x=-Math.PI/2;
  walk.position.y=-.026;
  walk.receiveShadow=true;
  bay.add(walk);
  const garden=new T.Group();
  bay.add(garden);
  // Keep a break in the handrail and planting beds for the jetty.
  for(const [start,end] of [[-25,5.6],[9.6,25]]){
    for(let x=start;x<end;x+=2.5)box(garden,0x628389,x,.56,26,.077,1.14,.077);
    for(const y of [.33,1.08])box(garden,0xb5d5cd,(start+end)/2,y,26,end-start,.078,.068);
  }
  for(let x=-25;x<=25;x+=2.5)box(garden,0xc1c5bc,x,-.023,19,.021,.005,10);
  for(const z of [15,17.5,20])box(garden,0xc1c5bc,0,-.023,z,50,.005,.021);
  const leaves=new T.InstancedMesh(foliage,crowns,40);
  let index=0;
  for(const x of [-5,4,10.7,-21.7]){
    box(garden,0x579d4b,x,.04,21,2.6,.12,1.12);
    for(const side of [-1,1])box(garden,0xebe6dc,x,.08,21+side*.56,2.6,.2,.13);
    for(let n=0;n<10;n++){
      const y=.35+.13*Math.cos(n*3.1);
      o.position.set(x-1.2+n*.26,y,21+.15*Math.sin(n*4));
      o.rotation.set(0,n*1.67,0);
      o.scale.set(.37,y+.09,.45);
      o.updateMatrix();
      leaves.setMatrixAt(index,o.matrix);
      leaves.setColorAt(index++,tint.setHSL(.22+.045*Math.sin(n),.53,.18+.076*Math.cos(n*4)));
    }
  }
  garden.add(leaves);
  // Interior task lighting stays on at night. Keep its warm fill off
  // exterior surfaces and illuminate the path with low bollards instead.
  const lights=new T.InstancedMesh(new T.CylinderGeometry(.085,.085,.16,10),
    new T.MeshBasicMaterial({color:0xffdf99}),12);
  for(let i=0;i<12;i++){
    const x=(i-5.5)*3.5;
    box(garden,0x305563,x,.38,20.28,.14,.76,.14);
    lights.setMatrixAt(i,new T.Matrix4().makeTranslation(x,.84,20.28));
  }
  bay.add(lights);
  const waterColour=lake.material.color.clone(), pathColour=walk.material.color.clone();
  function setWeather(night,rain,period) {
    fleet.visible=!night && !rain;
    lightsByWater.visible=lights.visible=night||period==='sunset';
    outdoors.setHex(night?0x456798:rain?0xb6d4df:period==='sunset'?0xffc19c:period==='dawn'?0xccecff:0xffffff);
    lake.material.color.copy(waterColour).multiply(outdoors);
    walk.material.color.copy(pathColour).multiply(outdoors);
  }
  // Motion piggybacks on inspection frames so an idle bay can sleep.
  function breeze(t) {
    yachts.position.x=69*Math.sin(t*.049);
    fleet.position.x=2.5*Math.sin(t*.031);
    fleet.position.y=.44*Math.sin(t*.29);
    yachts.position.y=(lakeLevel-fleet.position.y)/scale;
  }
  return {windows,park,garden,outdoors,setWeather,breeze};
}

// Soft, view-dependent image of the openings in the polished floor. Intersect
// the reflected line of sight with the four walls, avoiding a second scene pass.
export function floorLight(shader,glass) {
  shader.uniforms.daylight={value:glass.color};
  shader.fragmentShader='uniform vec3 daylight;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec2 floorP=(floorUV-.5)*vec2(38.,-28.);
    vec2 ray=floorP-cameraPosition.xz;
    vec2 boundary=sign(ray)*vec2(19.,14.);
    vec2 hit=abs(boundary-floorP)/max(abs(ray),vec2(.001));
    float t=min(hit.x,hit.y);
    vec2 wall=floorP+t*ray;
    float h=cameraPosition.y*t;
    float across=hit.x<hit.y?wall.y:wall.x;
    float blur=.19+.085*h;
    float door=(1.-smoothstep(11.4,12.4,abs(across)))*step(13.999,wall.y);
    float band=smoothstep(2.65-blur,2.65+blur,h)*(1.-smoothstep(6.-blur,6.+blur,h));
    band*=.65+.22*smoothstep(.01,.31,abs(fract(across+.5)-.5));
    float opening=mix(band,1.-smoothstep(4.35,5.45,h),door);
    float sheen=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),2.);
    outgoingLight+=daylight*opening*(.023+.17*sheen)*(.65+ink.g)*(1.-roughnessFactor);
    #include <opaque_fragment>
  `);
}

// Laminate grain follows the long axis of each cut piece, including
// diagonal braces. Instance colour still supplies the base stain.
export function birch() {
  const wood=new T.MeshStandardMaterial({roughness:.44});
  wood.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 boardUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vec3 p=position*size;
      boardUV=(size.x>max(size.y,size.z)?vec2(p.x,p.y+p.z):size.y>size.z?vec2(p.y,p.x+p.z):vec2(p.z,p.x+p.y));
      boardUV+=instanceMatrix[3].xy;
    `);
    shader.fragmentShader='varying vec2 boardUV;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float ring=boardUV.y*360.+sin(boardUV.x*6.)*1.7+sin(boardUV.y*53.);
      float fiber=sin(ring)+.6*sin(2.7*ring);
      diffuseColor.rgb*=1.+.12*fiber*(1.-smoothstep(.5,3.,fwidth(ring)));
    `);
  };
  return wood;
}

// Greenery by the two workshop doors. Fold each leaf along the centre vein
// to pick up the skylight without a cutout texture or transparent sorting.
export function lobby(bay,box) {
  const positions=[],colours=[];
  for(const side of [-1,1]){
    for(const [cx,cz] of [[side*11.5,12],[side*16.2,-4.2],[side*16,5.6]]){
      box(bay,0xe6eee6,cx,.32,cz,2.6,.6,.86);
      box(bay,0x0c7676,cx,.12,cz,2.62,.14,.88);
      box(bay,0x344643,cx,.63,cz,2.51,.035,.79);
      for(let i=0;i<90;i++){
        const angle=2.4*i,dx=Math.sin(angle),dz=Math.cos(angle);
        const x=cx+Math.floor(i/18)*.5-1,z=cz+.17*Math.sin(i*6.5);
        const height=.42+.38*(1+Math.sin(i*8.7));
        const reach=.72-.39*height;
        const tint=new T.Color([0x51a972,0x1e8461,0x8fc755,0x389a69,0x8ab342][i%5]);
        const start=[x,.64,z],end=[x+dx*reach,.64+height,z+dz*reach];
        const mid=[x+dx*reach*.55,.71+height*.72,z+dz*reach*.55];
        for(const s of [-1,1]){
          const edge=[mid[0]+s*.092*dz,mid[1]-.055,mid[2]-s*.092*dx];
          positions.push(...start,...edge,...mid,...mid,...edge,...end);
          for(const light of [.32,.76,.88,.88,.76,1.12])colours.push(tint.r*light,tint.g*light,tint.b*light);
        }
      }
    }
  }
  const foliage=new T.BufferGeometry();
  foliage.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  foliage.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  foliage.computeVertexNormals();
  const plants=new T.Mesh(foliage,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}));
  plants.receiveShadow=true;
  bay.add(plants);
}
