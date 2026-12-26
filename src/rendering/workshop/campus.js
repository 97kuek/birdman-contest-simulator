import * as T from 'three';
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
  const trees=new T.InstancedMesh(new T.IcosahedronGeometry(1,2),new T.MeshStandardMaterial({roughness:.9}),480);
  const o=new T.Object3D();
  let used=0;
  function crown(x,y,z,width,height,depth,hue,light){
    o.position.set(x,y,z);
    o.rotation.set(.06*Math.sin(used),used*.79,.11*Math.cos(used));
    o.scale.set(width,height,depth);
    o.updateMatrix();
    trees.setMatrixAt(used,o.matrix);
    trees.setColorAt(used++,new T.Color().setHSL(hue,.57,light));
  }
  for(let i=0;i<120;i++){
    const island=i<48;
    const a=island?Math.PI*i/24:Math.PI*i/36;
    const r=island?115+10*Math.sin(i*2):32+3*Math.sin(i*7);
    const x=r*Math.sin(a),z=r*Math.cos(a);
    const open=!island && z>0 && Math.abs(x)<11;
    const h=2+.67*Math.sin(4*i);
    if(island){
      // Receding, overlapping ridges instead of a row of identical domes.
      const height=6+2.4*Math.sin(a*4)+1.6*Math.cos(a*7)+Math.sin(i*3);
      crown(x,-2,z,24,height,21,.53,.39);
      crown(x*.78,-2,z*.78,15,3+height*.33,14,.49,.31);
    }else{
      if(open)continue;
      box(park,0x499e7f,x,-.24,z,5,.55,6);
      box(park,0x795b46,x,1.4,z,.19,2.9,.21);
      for(const s of [-1,1])box(park,0x795b46,x+.38*s,2.1,z,.13,1.38,.13,-s*.71);
      const hue=.28+.044*Math.sin(i);
      for(let j=0;j<5;j++){
        const b=2.51*j+i;
        const y=2.36+h*j*.17;
        crown(x+Math.sin(b)*.91,y,z+.91*Math.cos(b),1.35,.74+.11*j,1.17,hue,.16+.028*j);
      }
      crown(x,2.6+h*.79,z,1.39,1.02,1.28,hue-.03,.33);
    }
  }
  trees.count=used;
  bay.add(trees);
  for(const side of [-1,1]){
    const x=side*41;
    box(park,0xebece3,x,3,2,11,7,63);
    for (const y of [1.7,5.1]){
      box(park,0x1f7488,x-side*5.54,y,2,.21,2.08,61);
      box(park,0xf4eee1,x-side*5.81,y+1.19,2,1.55,.27,63);
      for(let i=-27;i<=32;i+=3)box(park,0xacc9c6,x-side*5.71,y,i,.16,2.21,.15);
    }
    for (let i=0;i<5;i++){
      const tx=side*(6+i*3.7);
      const cloth=i%3===0?0xf56443:0x008d91;
      // A weighted base, crossbar, two chevrons and a contrasting hem.
      box(park,0x1b5367,tx,.18,24,.44,.36,.44);
      box(park,0x346679,tx,2.39,24,.11,4.78,.11);
      box(park,0x346679,tx+.46,4.64,24,1.16,.065,.09);
      box(park,cloth,tx+.51,3.34,24,.91,2.52,.045);
      for(const s of [-1,1]){
        box(park,0xfffdf0,tx+.51+s*.21,3.66,23.96,.47,.12,.033,s*.39);
        box(park,0xffd841,tx+.51+s*.14,3.47,23.96,.32,.074,.033,s*.39);
      }
      box(park,0xfffdf0,tx+.51,2.42,23.96,.91,.12,.031);
      box(park,0xffd841,tx+.51,2.25,23.96,.91,.08,.031);
    }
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
  for(let x=-25;x<=25;x+=2.5){
    box(garden,0xbccbc9,x,.56,24,.054,1.14,.054);
    box(garden,0xc1c5bc,x,-.023,19,.021,.005,10);
  }
  for(const y of [.31,.94,1.13])box(garden,0xd0dad8,0,y,24,50,.041,.047);
  for(const z of [15,17.5,20])box(garden,0xc1c5bc,0,-.023,z,50,.005,.021);
  const leaves=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),
    new T.MeshStandardMaterial({roughness:.88,flatShading:false}),144);
  const shape=new T.Object3D();
  let index=0;
  for(const s of [-1,1]){
    box(garden,0x75964c,s*15,.03,23,24,.12,5);
    box(garden,0xbbc3b7,s*15,.08,20.5,24,.2,.19);
    for(let n=0;n<72;n++){
      const x=3.6+n*.29,y=.35+.13*Math.cos(n*3.1),z=21.4+.33*Math.sin(n*4);
      shape.position.set(s*x,y,z);
      shape.rotation.y=n*1.67;
      shape.scale.set(.45+.2*Math.sin(n),y+.09,.68);
      shape.updateMatrix();
      leaves.setMatrixAt(index,shape.matrix);
      leaves.setColorAt(index++,new T.Color().setHSL(.22+.045*Math.sin(n),.53,.18+.076*Math.cos(n*4)));
    }
  }
  leaves.castShadow=leaves.receiveShadow=true;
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
  const outdoors=new T.Color();
  function setWeather(night,rain,period) {
    fleet.visible=!night && !rain;
    lights.visible=night||period==='sunset';
    outdoors.setHex(night?0x456798:rain?0xb6d4df:period==='sunset'?0xffc19c:period==='dawn'?0xccecff:0xffffff);
    trees.material.color.copy(outdoors);
    leaves.material.color.copy(outdoors);
    lake.material.color.copy(waterColour).multiply(outdoors);
    walk.material.color.copy(pathColour).multiply(outdoors);
  }
  return {windows,park,garden,outdoors,setWeather};
}

// Soft, view-dependent image of the openings in the polished floor. Intersect
// the reflected line of sight with the four walls, avoiding a second scene pass.
export function floorLight(shader,glass) {
  shader.uniforms.daylight={value:glass.color};
  shader.fragmentShader='uniform vec3 daylight;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec2 floorP=(vMapUv/vec2(7.6,5.6)-.5)*vec2(38.,-28.);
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
