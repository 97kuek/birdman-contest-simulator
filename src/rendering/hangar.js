import { draftingBay, flightGallery, wingJig } from './workshop/atelier.js';
import { sightline } from './workshop/clearance.js';
import { phone } from './phone-profile.js';
import { fitStands } from './workshop/supports.js';
import { courtyard, floorLight, birch, lobby } from './workshop/campus.js';
import * as T from 'three';
import { steelFrame } from './workshop/steel-frame.js';
import { workshopEquipment } from './workshop/tools.js';
import concrete from './workshop/concrete-diff.jpg';
import surface from './workshop/concrete-nor_gl.jpg';
import wear from './workshop/concrete-rough.jpg';

// A land-based assembly bay with a continuous roof and glazed clerestory.
// Batch structural members, joinery and shelf contents by wall.
export function createHangar(invalidate) {
  const bay = new T.Group();
  const view=sightline();
  const timber = 0xeab974, frame = 0x34454d, steel = 0x819a9e, siding = 0xe2eae6;
  const sizes = new Map(), block = new T.BoxGeometry();
  const metal = new T.MeshStandardMaterial({ roughness:.68,metalness:.13 });
  const dummy = new T.Object3D();
  function box(parent,paint,x,y,z,w,h,d,roll=0) {
    dummy.position.set(x,y,z);
    dummy.scale.set(w,h,d);
    dummy.rotation.z = roll;
    dummy.updateMatrix();
    if (!sizes.has(parent)) sizes.set(parent,[]);
    sizes.get(parent).push([dummy.matrix.clone(),new T.Color(paint),paint===timber]);
  }
  function canvasMap(width,height,draw) {
    const canvas = document.createElement('canvas');
    canvas.width=width; canvas.height=height;
    draw(canvas.getContext('2d'));
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = phone ? 4 : 8;
    return texture;
  }
  const floorMap = canvasMap(phone ? 1024 : 2048,phone ? 768 : 1536,c => {
    c.scale(c.canvas.width/38,c.canvas.height/28);
    let seed=8;
    const random=()=> (seed=(seed*16807)%2147483647)/2147483647;
    c.fillStyle='#abcdd1'; c.fillRect(0,0,38,28);
    // Slightly different pours of concrete. A polished strip follows the
    // access route from the door to the workbenches.
    for(let y=0;y<28;y+=4) for(let x=-3;x<38;x+=4){
      c.fillStyle=random()<.5?'#fff8dd23':'#3157671e';
      c.fillRect(x,y,4,4);
    }
    const stains=phone?108:190;
    for(let i=0;i<stains;i++){
      const x=random()*38,y=random()*28,r=.43+random()*2.8;
      const stain=c.createRadialGradient(x,y,0,x,y,r);
      stain.addColorStop(0,i%3?'#385a6a1f':'#ffedc539');
      stain.addColorStop(1,'#bbd4da00');
      c.fillStyle=stain;c.fillRect(x-r,y-r,2*r,2*r);
    }
    // Batch the flecks by colour so mobile browsers rasterise two paths.
    for(const paint of ['#22353319','#fffcf21e']){
      c.fillStyle=paint;
      c.beginPath();
      for(let i=0;i<2400;i++)c.rect(random()*38,random()*28,random()**4*.12+.018,.03+random()**5*.11);
      c.fill();
    }
    c.fillStyle='#273330a6';
    for(let i=0;i<39;i+=4) c.fillRect(i+1,0,.021,28);
    for(let i=0;i<29;i+=4) c.fillRect(0,i,38,.021);
    // Painted safety lanes, broken at the roll-up doors.
    c.fillStyle='#159f9f';
    c.fillRect(0,8.25,38,1.5);
    c.fillRect(0,20.25,38,1.5);
    c.fillStyle='#d6f9ed';
    for(const y of [8.38,9.56,20.38,21.56]) c.fillRect(0,y,38,.052);
    for(const x of [3,4,5,32,33,34]) for(const y of [8.55,20.55]){
      c.beginPath();
      c.moveTo(x,y); c.lineTo(x+.48,y); c.lineTo(x+.9,y+.45);
      c.lineTo(x+.48,y+.9); c.lineTo(x,y+.9); c.lineTo(x+.42,y+.45);
      c.fill();
    }
    c.strokeStyle='#ffca50'; c.lineWidth=.105;
    c.strokeRect(3,10,32,10);
    c.fillStyle='#ecdcb9';
    for (let i=-30;i<=30;i++) {
      c.fillRect(19+i/2,10.2,.024,i%2 ? .12 : .26);
      if (!(i%4)) {
        c.font='bold .30px sans-serif'; c.textAlign='center';
        c.fillText(Math.abs(i/2),19+i/2,10.84);
      }
    }
    for (let i=0;i<65;i++) c.fillRect(18.975,i*.43,.05,.24);
    // Matching strips of low-tack tape mark the last two spar stations.
    for(const side of [-1,1])for(const station of [5.4,10.6]){
      const x=19+side*station;
      for(const z of [13.18,14.8]){
        c.fillStyle=station===5.4?'#ffe571':'#f5ffff';
        c.fillRect(x-.31,z,.62,.083);
        c.fillRect(x-.045,z-.13,.09,.34);
      }
    }
    // Two parallel caster marks turn in towards the inspection cart.
    c.save();
    c.lineCap='round';
    for(const [x,y,angle,len] of [[12.4,11.84,.05,6.4],[23,12.5,-.45,7],[14,17.5,2.82,5.5]]){
      c.save(); c.translate(x,y); c.rotate(angle);
      for(const d of [-.29,.29]){
        for(const [width,colour] of [[.19,'#f4ecce21'],[.052,'#304f5463'],[.022,'#4b565861']]){
          c.lineWidth=width;c.strokeStyle=colour;
          c.beginPath();
          c.moveTo(d,.04);c.bezierCurveTo(d,-2.4,-len*.4+d,-2.85+d,-len,-2.75+d);
          c.stroke();
        }
      }
      c.restore();
    }
    c.restore();
    // Boot scuffs, small pieces of tape and balsa shavings collect around
    // the vice, wing jig, tool case and inspection positions.
    for(const [x,y,n] of [[13.7,12.36,54],[16.2,12.78,26],[23,12.4,19],[12.4,17.9,64],[25.2,18,95]]){
      for(let i=0;i<n;i++){
        c.save();
        c.translate(x+(random()-.5)*2.2,y+(random()-.5)*1.32);
        c.rotate(random()*5);
        if(i%4===0) {
          c.strokeStyle='#20353e35';c.lineWidth=.04;
          c.beginPath();c.arc(0,0,.24,.3,1.1);c.stroke();
        }else{
          c.fillStyle=i%7===0?'#ffe07dc7':y>17?'#f4c173b8':'#21405145';
          c.fillRect(0,0,.04+random()**3*.19,.016+random()*.022);
        }
        c.restore();
      }
    }
    // Soft shadows from the eaves and the airframe.
    const shade=(x,y,w,h,opacity)=>{
      c.save(); c.translate(x,y); c.scale(w,h);
      const g=c.createRadialGradient(0,0,0,0,0,1);
      g.addColorStop(0,'rgba(13,25,32,'+opacity+')'); g.addColorStop(1,'#10203400');
      c.fillStyle=g; c.fillRect(-1,-1,2,2); c.restore();
    };
    shade(19,14,15,1.55,.85); shade(19,14.7,1.3,3.8,.62);
    for(const s of [-1,1]){
      shade(19+s*11.5,26,2,1,.72);
      shade(19+s*16.2,9.8,2,1,.72);
      shade(19+s*16,19.6,2,1,.72);
    }
    shade(19,14.4,.76,1.12,.79);
    shade(14.46,10.72,1.19,.75,.83);
    for(const side of [-1,1])for(const dz of [-.3,.3])shade(14.46+side*.68,10.72+dz,.14,.14,.95);
    shade(13.12,15.48,.55,.42,.88);
    shade(13.75,12.18,.91,.56,.88);
    shade(14.36,12.79,.82,.18,.61);
    for(const x of [13.2,24.8]) {
      shade(x,18.8,2.25,1.04,.68);
      for(const dx of [-1.38,1.38]) for(const dz of [-.39,.39]) shade(x+dx,18.8+dz,.22,.22,.85);
    }
    for(const x of [9,29]) shade(x,22.8,6,1.25,.7);
    for(const x of [2,36]) for (let y=1;y<28;y+=4) shade(x,y,2.7,3,.52);
    for(let i=0;i<38;i+=2) {
      shade(i,1,4,5,.29); shade(i,27,4,5,.26);
    }
    for (const x of [1,37]) for(let i=0;i<28;i+=2) shade(x,i,5,4,.24);
    // Wheel scuffs, drag marks and worn paint vary independently of the tile.
    for(let i=0;i<240;i++){
      c.save(); c.translate(random()*38,random()*28); c.rotate(random()*6.28);
      c.fillStyle='#2637352a'; c.fillRect(0,0,.015+random()**3*.66,.012);
      c.restore();
    }
    for (let i=0;i<8;i++) {
      c.strokeStyle='#151f2517';c.lineWidth=.02+random()*.094;
      c.beginPath();c.arc(random()*38,random()*28,random()*4+.6,i,i+.46);c.stroke();
    }
  });
  const loader = new T.TextureLoader();
  const tile = url => {
    const texture = loader.load(url,invalidate);
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.repeat.set(7.6,5.6);
    texture.anisotropy=8;
    return texture;
  };
  // The floor drawing already contains seams, grain, wheel marks and AO.
  // Sample it directly on phones, retaining the analytic window reflections.
  const finish = new T.MeshStandardMaterial(phone?{map:floorMap,roughness:.48}:{
    map:tile(concrete),normalMap:tile(surface),normalScale:new T.Vector2(.055,.055),
    roughnessMap:tile(wear),roughness:1,metalness:0,
  });
  finish.map.colorSpace=T.SRGBColorSpace;
  finish.onBeforeCompile = shader => {
    if(!phone)shader.uniforms.markings={value:floorMap};
    shader.fragmentShader='uniform sampler2D markings;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      #ifdef USE_ROUGHNESSMAP
      vec2 floorUV=vMapUv / vec2(7.6,5.6);
      vec3 ink=texture2D(markings,floorUV).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.41),.60);
      float grey=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(grey),.82)*ink*1.05;
      #else
      vec2 floorUV=vMapUv;
      vec3 ink=diffuseColor.rgb;
      diffuseColor.rgb*=.38;
      #endif
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      #ifdef USE_ROUGHNESSMAP
      roughnessFactor=.28+.32*roughnessFactor;
      #endif
    `);
    floorLight(shader,glass);
  };
  const floor=new T.Mesh(new T.PlaneGeometry(38,28),finish);
  floor.rotation.x=-Math.PI/2;
  floor.receiveShadow=true;
  bay.add(floor,workshopEquipment());
  function bench(g,x,z) {
    box(g,timber,x,.89,z,3.2,.095,.92);
    for(const dx of [-1.42,1.42]) for(const dz of [-.35,.35]) box(g,frame,x+dx,.44,z+dz,.07,.88,.07);
    box(g,steel,x,.23,z,3,.04,.8);
    for(let i=0;i<4;i++) {
      box(g,i%2?0x355c6e:0xab7450,x+i*.72-1.1,.44,z,.65,.39,.6);
      box(g,0xe9d6a7,x+i*.72-1.1,.45,z-.305,.23,.082,.01);
    }
    box(g,0xe4e2d4,x+.3,.95,z,.94,.02,.64);
    for (let i=0;i<6;i++) {
      box(g,0xb53d1d,x-1,1+i*.103,z,.68,.09,.56);
      box(g,steel,x-1,1.023+i*.103,z-.294,.52,.019,.031);
    }
    box(g,0x363838,x-1,1.62,z,.72,.07,.58);
    for (let i=0;i<4;i++) box(g,i%2?0xedddc3:0x3f6f81,x+.8+i*.155,1.075,z,.12,.28,.12);
  }
  function panel(group,width,height,x,y,z,material) {
    const mesh=new T.Mesh(new T.PlaneGeometry(width,height),material);
    mesh.position.set(x,y,z);
    mesh.rotation.y=Math.PI;
    group.add(mesh);
    return mesh;
  }
  const panes=canvasMap(512,128,c=>{
    const sky=c.createLinearGradient(0,0,0,128);
    sky.addColorStop(0,'#cee2ed'); sky.addColorStop(.55,'#ffffff');sky.addColorStop(1,'#8fa09b');
    c.fillStyle=sky;c.fillRect(0,0,512,128);
    for(let i=0;i<512;i+=4){c.fillStyle=i%8?'#53677722':'#fffbf021';c.fillRect(i,0,1,128);}
  });
  panes.wrapS=T.RepeatWrapping; panes.repeat.x=5;
  const glass=new T.MeshBasicMaterial({map:panes,color:new T.Color(1.76,1.98,2.1)});
  const {windows,park,garden,outdoors,setWeather,breeze}=courtyard(bay,box,glass);
  const light=new T.MeshBasicMaterial({color:new T.Color(3.2,3,2.7)});
  const {steel:structure,deck}=steelFrame(bay,box,glass,light,phone);
  const capacity=canvasMap(512,96,c=>{
    c.fillStyle='#edac36';c.fillRect(0,0,512,96);
    c.fillStyle='#282820'; c.font='bold 65px sans-serif';c.textAlign='center';
    c.fillText('定格荷重  2.8 t',256,72);
  });
  panel(structure,1.85,.35,4,6.39,8.88,new T.MeshStandardMaterial({map:capacity}));
  const walls = new Set();
  const board=canvasMap(512,512,c=>{
    c.fillStyle='#067574';c.fillRect(0,0,512,512);
    c.fillStyle='#ede8d3';c.font='bold 310px Arial';c.textAlign='center';
    c.fillText('01',256,315);c.font='bold 57px sans-serif';
    c.fillText('組　立　棟',256,419);
    c.fillStyle='#fb6749';c.fillRect(0,480,512,32);
  });
  const sign = new T.MeshStandardMaterial({map:board});
  const emblem=loader.load(new URL('../presentation/glide.svg',import.meta.url).href,invalidate);
  emblem.colorSpace=T.SRGBColorSpace;
  const badge=new T.MeshStandardMaterial({map:emblem,alphaTest:.38});
  for(let side=0;side<4;side++) {
    const g=new T.Group(), back=side===0;
    g.rotation.y=side*Math.PI/2;
    bay.add(g);
    walls.add(g);
    const half=side%2?14:19, z=side%2?19:14;
    if(!back) {
      if(side===3)panel(g,1.9,1.9,-6,4.32,z-.35,sign);
      for(const x of [-10,10])box(g,0x098786,x,4.3,z-.21,.31,3.27,.26);
    }
    if (back) {
      for (const x of [-15.5,15.5]) panel(g,7,3.34,x,4.32,z+.04,windows);
    } else panel(g,half*2,3.34,0,4.32,z+.04,windows);
    // Continuous sheet cladding. Only raised seams need individual profiles.
    for(const [left,right] of back?[[-half,-12],[12,half]]:[[-half,half]]){
      const x=(left+right)*.5,width=right-left;
      for(const y of [1.34,7.34]){
        box(g,siding,x,y,z,width,2.68,.1);
        for(let u=left;u<right;u+=phone?1:.5)box(g,steel,u,y,z-.07,.03,2.68,.05);
      }
      box(g,0x147978,x,.52,z-.1,width,1.04,.04);
    }
    for(let x=-half;x<=half;x+=1) {
      if(back && Math.abs(x)<12) continue;
      box(g,frame,x,4.32,z,.055,3.34,.15);
      if(x%5===0) {
        box(g,frame,x,4.3,z-.19,.18,8.6,.29);
        box(g,0xe9a233,x,.63,z-.19,.19,1.26,.31);
      }
    }
    for(const y of [2.65,5.21,6.0,8.4]) {
      if(!back||y>5.8) box(g,frame,0,y,z-.12,half*2,.09,.22);
    }
    if(back) {
      for(let i=39;i<48;i++) {
        const y=.068+i*.127;
        box(g,i%6===0?0x657477:0x8d9999,0,y,z+.08,24,.13,.13);
        box(g,0x53656c,0,y-.063,z,24,.012,.05);
      }
      box(g,frame,0,4.94,z-.02,24,.15,.26);
      box(g,0xffb739,0,4.99,z-.16,24,.076,.04);
      for(const x of [-12,12]) {
        box(g,0x108880,x,2.43,z-.25,.46,4.86,.21);
        box(g,0xeff8f3,x,1.2,z-.37,.46,.093,.03);
      }
      panel(g,1.66,1.66,-13.35,4.48,z-.23,sign);
      box(g,0xf8ffff,15.7,4.48,z-.25,1.66,1.66,.065);
      panel(g,1.42,1.42,15.7,4.48,z-.30,badge);
      for(const x of [-12,12]) box(g,frame,x,3,z,.31,6,.34);
      box(g,frame,0,6.23,z,24,.48,.33);
      panel(g,24,2.18,0,7.53,z+.01,glass);
      for(let x=-12;x<=12;x++) box(g,frame,x,7.53,z-.05,.069,2.2,.14);
      for(const y of [6.46,7.54,8.55]) box(g,frame,0,y,z-.08,24,.087,.15);
      for(const x of [-14.4,14.4]) bench(g,x,z-1.1);
    } else {
      if(side===1)draftingBay(g,box,panel,canvasMap,z);
      if(side===2)flightGallery(g,box,z);
      for(let x=-half+2;x<half-1;x+=4.1) {
        if((side===1 && x<0 && x>-11) || (side===2 && Math.abs(x)<11)) continue;
        if(Math.abs(x)<5) bench(g,x,z-1);
        else {
          for(const dx of [-1.8,1.8]) box(g,frame,x+dx,1.32,z-1,.09,2.64,.09);
          for(let n=0;n<4;n++) {
            const h=.15+n*.64;
            box(g,timber,x,h,z-.72,3.65,.067,.84);
            for(let i=0;i<4;i++) {
              const variant=Math.abs(Math.round(x*13)+i*3+n*7+side);
              if(variant%6===0) continue;
              const w=.51+.08*(variant%4), height=.24+.045*(variant%7);
              const cx=x-1.33+i*.88,cy=h+.034+height/2;
              box(g,[0x885635,0xb9916a,0x434d53,0xa18c74][variant%4],cx,cy,z-.7,w,height,.61);
              box(g,0xe4decb,cx-w*.19,cy,z-1.014,w*.24,.09,.014);
              box(g,variant%4===2?frame:0xbf995d,cx,cy+height/2-.04,z-1.012,.068,.08,.012);
            }
          }
        }
      }
      if(side===3)for(let i=0;i<5;i++) box(g,timber,-3,1.49+i*.19,z-.34,9-i*.65,.055,.19);
    }
  }
  for(const side of [-1,1]) {
    // Timber transport crates, spare carbon tubes and a maintenance ladder.
    const rack = new T.Group();
    bay.add(rack);
    rack.position.set(side*10,0,8.8);
    view.register(rack,new T.Box3(new T.Vector3(-5.7,0,-.64),new T.Vector3(4.8,2.2,.64)).translate(rack.position));
    for (const y of [.18,.85,1.52]) for(const z of [-.57,.57]) box(rack,timber,0,y,z,9.5,.09,.075);
    for (let x=-4.65;x<4.8;x+=1.55) {
      for(const z of [-.57,.57]) box(rack,timber,x,.84,z,.078,1.54,.065);
      for(const y of [.18,.85]) box(rack,timber,x,y,0,.08,.08,1.13);
    }
    const tubing=new T.InstancedMesh(new T.CylinderGeometry(.048,.076,1,10),new T.MeshStandardMaterial({color:0x243943}),5);
    const pose=new T.Object3D();
    pose.rotation.z=Math.PI/2;
    for(let i=0;i<5;i++) {
      pose.scale.y=8.6-i*.4;
      pose.position.set(.1,.968,-.33+i*.17);
      pose.updateMatrix();
      tubing.setMatrixAt(i,pose.matrix);
    }
    rack.add(tubing);
    if(side===1){wingJig(rack,box);continue;}
    for(const s of [-1,1]) for(const z of [-.24,.24]) box(rack,steel,-5+s*.36,1.05,z,.065,2.22,.057,s*.27);
    for(let i=0;i<7;i++) box(rack,steel,-5.6+i*.08,.22+i*.29,0,.14,.035,.57);
    box(rack,0xd99323,-5,2.13,0,.27,.092,.65);
  }
  // Padded wooden trestles.
  // The four contact shadows travel with each support, even when the
  // cockpit cradle moves forward by almost a metre on the QX-25.
  const footprint=canvasMap(160,192,c=>{
    function shade(x,z,s,alpha){
      const ramp=c.createRadialGradient(x,z,0,x,z,s);
      ramp.addColorStop(0,'rgba(17,50,65,'+alpha+')');
      ramp.addColorStop(1,'rgba(17,50,65,0)');
      c.fillStyle=ramp;
      c.fillRect(x-s,z-s,2*s,2*s);
    }
    shade(80,96,80,.31);
    for(const sx of [-1,1])for(const sz of [-1,1]){
      shade(80+29*sx,96+34*sz,25,.55);
      shade(80+29*sx,96+34*sz,10,.92);
    }
  });
  const contact=new T.MeshBasicMaterial({map:footprint,transparent:true,depthWrite:false});
  const stands=[];
  for (const x of [-5.4,5.4,0]) {
    const g=new T.Group();
    bay.add(g); stands.push(g); g.position.set(x,0,x===0?.32:0);
    const patch=new T.Mesh(new T.PlaneGeometry(1.6,1.92),contact);
    patch.rotation.x=-Math.PI/2;
    patch.position.y=.006;
    g.add(patch);
    for(const s of [-1,1]) for(const z of [-.34,.34]) {
      box(g,timber,.18*s,.48,z,.074,1,.075,s*.24);
      box(g,frame,.29*s,.042,z,.094,.084,.095);
    }
    box(g,timber,0,.92,0,.25,.105,1);
    box(g,0x103e54,0,.99,0,.26,.05,.94);
    for(const s of [-1,1]) {
      box(g,timber,.24*s,.25,0,.062,.09,.83);
      box(g,timber,0,.7,.39*s,.45,.085,.032);
      for(const dx of [-.125,.125]) box(g,steel,dx,.705,.41*s,.031,.031,.014);
    }
  }
  lobby(bay,box);
  const wood=birch();
  const exterior=metal.clone();
  exterior.color=outdoors;
  for (const [parent,parts] of sizes) {
    const material=parent===structure?new T.MeshStandardMaterial({roughness:.45,metalness:.51}):
      parent===park || parent===garden ? exterior : metal;
    for (const [surface,items] of [[material,parts.filter(p=>!p[2])],[wood,parts.filter(p=>p[2])]]) {
      if(!items.length)continue;
      const mesh=new T.InstancedMesh(block,surface,items.length);
      items.forEach(([matrix,tint],i)=>{ mesh.setMatrixAt(i,matrix); mesh.setColorAt(i,tint); });
      mesh.receiveShadow=true;
      mesh.castShadow=stands.includes(parent) || parent===structure || parent===deck || walls.has(parent);
      parent.add(mesh);
    }
  }
  return { bay, glass, view, setWeather, breeze, update:fitStands(bay,stands) };
}
