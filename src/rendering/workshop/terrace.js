import * as T from 'three';

const ivory=0xfff9e7, navy=0x163c54, teal=0x046578, gold=0xffb32a, cedar=0xd5914f;

// Continuous, two-sided surfaces for the roof edges, sun shades and distant
// hills. Sharing one vertex-coloured batch keeps their cost independent of
// the number of folds, rafters or sails in the scene.
function surfaces() {
  const positions=[],colours=[],indices=[],tint=new T.Color();
  function patch(colour,a,b,c,d) {
    const offset=positions.length/3;
    tint.setHex(colour);
    for(const [x,y,z,ao=1] of d?[a,b,c,d]:[a,b,c]){
      positions.push(x,y,z);
      colours.push(Math.round(tint.r*ao*255),Math.round(tint.g*ao*255),Math.round(tint.b*ao*255));
    }
    indices.push(offset,offset+1,offset+2);
    if(d)indices.push(offset,offset+2,offset+3);
  }
  function finish(colour) {
    const shape=new T.BufferGeometry();
    shape.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    shape.setAttribute('color',new T.Uint8BufferAttribute(colours,3,true));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    const skin=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true});
    skin.color=colour;
    const mesh=new T.Mesh(shape,skin);
    mesh.name='艇庫の庇と湖畔のテラス';
    return mesh;
  }
  return {patch,finish};
}

// All pavilion dimensions are along the waterline, up, and away from the
// promenade. Rotate the whole section to turn the corner of the courtyard.
function pavilion({patch},block,light,x,z,length,h,angle) {
  const co=Math.cos(angle),si=Math.sin(angle);
  const at=(u,y,v,...shade)=>[x+u*co+v*si,y,z+v*co-u*si,...shade];
  function box(colour,u,y,v,w,b,d) {
    block(colour,...at(u,y,v),Math.abs(co*w+si*d),b,Math.abs(si*w+co*d));
  }
  const roof=(t,v)=>h+.62*Math.cos(t*Math.PI)-v*.12+.12*Math.sin(2*t*Math.PI);
  // Upturned white leading edge, recessed green reveal and warm timber soffit.
  for(let i=0;i<24;i++){
    const p=(j,v,y=0,ao=1)=>at((j/24-.5)*length,roof(j/24,v)+y,v,ao);
    for(const [v,top,bottom,colour] of [[-2.8,.07,-.19,ivory],[-2.62,-.18,-.41,teal],[-2.6,-.4,-.46,0x19ceba]]){
      patch(colour,p(i,v,top),p(i+1,v,top),p(i+1,v,bottom,.76),p(i,v,bottom,.76));
    }
    patch(ivory,p(i,-2.8,.07),p(i,5,.07),p(i+1,5,.07),p(i+1,-2.8,.07));
    patch(i%2?0xedb16c:cedar,p(i,-2.6,-.45),p(i+1,-2.6,-.45),p(i+1,4,-.45,.54),p(i,4,-.45,.54));
    if(i===0||i===23) {
      const end=i===0?0:24;
      patch(ivory,p(end,-2.8,.07),p(end,5,.07),p(end,5,-.46),p(end,-2.8,-.46));
    }
  }
  const bays=Math.round(length/2.8);
  const step=(length-2)/bays;
  for(let i=0;i<bays;i++){
    const a=1-length*.5+i*step,b=a+step;
    const y0=roof(.5+a/length,.5)-.39, y1=roof(.5+b/length,.5)-.39;
    // Cool reflections above the line of shade, with narrow warm clerestories.
    patch(i%3?0x338598:0x35758b,at(a,.15,.5,.27),at(a,y0,.5),at(b,y1,.5),at(b,.15,.5,.27));
    box(navy,a,y0/2,.44,.13,y0,.17);
    box(ivory,(a+b)/2,y0*.61,.39,step,.092,.15);
    if(i%3===1) {
      box(cedar,(a+b)/2,1.2,.28,step,2.4,.22);
      for(let j=0;j<6;j++)box(0x91613d,a+.2+j*step/6,1.2,.15,.063,2.4,.08);
    }
    light(...at((a+b)/2,Math.min(y0,y1)-.78,.36),step*.76,.096,.07,angle);
    if(i%2===0) for(const side of [-1,1]){
      const u=(a+b)/2,top=u+side*1.04,y=roof(.5+top/length,-1.9)-.4;
      const beam=(dx,v)=>at(u+dx,.04,v);
      // Two folded planes per branch give the V supports a shaded side.
      patch(ivory,beam(-.12,-1.97),at(top-.12,y,-1.97),at(top+.12,y,-1.97),beam(.12,-1.97));
      patch(0xa4c4c3,beam(side*.12,-1.97),at(top+side*.12,y,-1.97),at(top+side*.12,y,-1.68),beam(side*.12,-1.68));
      if(side===1)box(teal,u,.25,-1.85,.54,.5,.44);
    }
  }
  box(navy, length/2-1,(roof(1-1/length,.5)-.4)/2,.44,.13,roof(1-1/length,.5)-.4,.17);
  box(0xb17d52,0,.01,1,length,.1,9);
  box(ivory,0,.17,-3.38,length,.26,.28);
}

// Glazed equipment gallery across the courtyard. The staggered levels
// leave a view through the corner trees from the low cockpit camera.
function gallery(block,light) {
  for(const [x,z,h,w] of [[-17,-36,8,19],[1,-33,6,15],[16,-35,9,13]]){
    block(0x2a7285,x,h*.5,z,w,h,8);
    for(let y=2.9;y<h-.2;y+=3) {
      block(ivory,x,y,z+4,w+.65,.26,2.4);
      block(teal,x,y-.19,z+5.22,w+.68,.14,.1);
    }
    for(let i=-w/2;i<=w/2;i+=2)block(0xa2d8d4,x+i,h*.5,z+4.1,.12,h,.21);
    block(ivory,x,h,z+.4,w+1.1,.44,10.7);
    light(x,h-.48,z+4.28,w-.3,.11,.09,0);
    block(cedar,x-w*.21,h*.5,z+5.34,2.2,h,.22);
  }
}

function parasol(patch,box,x,z,colour) {
  const rim=t=>[x+Math.cos(t)*1.52,2.38,z+Math.sin(t)*1.52];
  for(let k=0;k<10;k++){
    const a=rim(k*Math.PI/5),b=rim((k+1)*Math.PI/5),tone=k%2?ivory:colour;
    patch(tone,a,b,[x,2.97,z]);
    patch(tone,a,b,[b[0],2.18,b[2],.71],[a[0],2.18,a[2],.71]);
  }
  box(navy,x,1.49,z,.062,2.98,.062);
  box(cedar,x,.84,z,1.3,.089,.81);
  for(const s of [-1,1]){
    box(teal,x,.49,z+s*.63,1.3,.09,.32);
    for(const d of [-1,1])box(navy,x+d*.46,.24,z+s*.6,.09,.48,.11);
  }
}

function ridges(patch){
  for(const [radius,base,phase,colour] of [[109,7.6,.23,0x76b8c5],[78,3.21,1.4,0x4a9a9d]]){
    const p=(i,bottom)=>{
      const a=i*Math.PI/80;
      const y=base*(1+.24*Math.sin(7*a+phase)+.12*Math.sin(11*a)+.067*Math.cos(18*a-phase));
      const r=radius+(bottom?-6:3*Math.sin(a*8));
      return [r*Math.sin(a),bottom?-1:y,r*Math.cos(a),bottom?.45:1];
    };
    for(let i=0;i<160;i++)patch(colour,p(i,true),p(i,false),p(i+1,false),p(i+1,true));
  }
}

export function waterfront(park,box,outdoors) {
  const geometry=surfaces(),block=(...args)=>box(park,...args);
  const lamps=[];
  function light(x,y,z,w,h,d,a){
    lamps.push(new T.Matrix4().makeRotationY(a).scale(new T.Vector3(w,h,d)).setPosition(x,y,z));
  }
  ridges(geometry.patch);
  pavilion(geometry,block,light,19,24.6,15,5.4,0);
  pavilion(geometry,block,light,31.5,1,27,7.1,Math.PI/2);
  pavilion(geometry,block,light,-31,-5,18,5.3,-Math.PI/2);
  gallery(block,light);
  // Slatted deck and two shaded tables on the left of the open doorway.
  for(let i=0;i<26;i++)block(i%3?0xdca66e:0xd3a36e,-16.2,.015,19.2+i*.24,11,.065,.232);
  for(const [x,z,c] of [[-18.7,20.6,teal],[-13.5,22.4,gold],[-9.6,22.4,0xf47751]])parasol(geometry.patch,block,x,z,c);
  // A slim projecting jetty turns the view down the steps toward the boats.
  block(0x81533c,7.6,-.14,34,4,.24,13);
  for(let i=0;i<26;i++)block(cedar,7.6,.01,27.7+i*.5,4,.06,.48);
  for(const s of [-1,1])for(let j=0;j<4;j++){
    const x=7.6+1.82*s,z=30+j*3.3;
    block(navy,x,.14,z,.23,1.52,.23);
    block(ivory,x,.81,z,.24,.14,.24);
    light(x,.94,z,.22,.12,.22,0);
  }
  const glow=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({color:0xffdda3}),lamps.length);
  lamps.forEach((matrix,i)=>glow.setMatrixAt(i,matrix));
  park.add(geometry.finish(outdoors),glow);
  return glow;
}
