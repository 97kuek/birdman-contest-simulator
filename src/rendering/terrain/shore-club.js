import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, Uint8BufferAttribute } from 'three';

// Imagined lakeside venues in metres. The wing-shaped eaves, birch decking
// and teal fascias carry the assembly hall out onto the waterfront.
// Rails, piers and tie beams share the existing harbour instance batch.
const sail=0xfff9e7, ocean=0x046578, mint=0x19ceba, amber=0xffb32a;
const wood=0xd5914f, oak=0x875638, blue=0x163c54, chalk=0xfbf6ed;

function panels() {
  const xyz=[],rgb=[],faces=[],color=new Color();
  function face(transform, paint, value, ...points) {
    const first=xyz.length/3;
    color.setHex(paint).multiplyScalar(value);
    for (const [u,y,v] of points) {
      const [x,z]=transform(u,v);
      xyz.push(x,y,z);
      rgb.push(Math.round(255*color.r),Math.round(255*color.g),Math.round(255*color.b));
    }
    faces.push(first,first+1,first+2);
    if(points.length===4) faces.push(first,first+2,first+3);
  }
  function finish(group,name,lights) {
    const geometry=new BufferGeometry();
    geometry.setAttribute('position',new Float32BufferAttribute(xyz,3));
    geometry.setAttribute('color',new Uint8BufferAttribute(rgb,3,true));
    geometry.setIndex(faces);
    const material=new MeshBasicMaterial({vertexColors:true,side:DoubleSide});
    material.name=name;
    material.userData.lakeHaze=true;
    material.userData.warmWindows=lights;
    const mesh=new Mesh(geometry,material);
    mesh.name=name;
    group.add(mesh);
  }
  return {face,finish};
}

export function shoreClub(group,frame,shade,phone,angle,spectator) {
  const shell=panels(), glass=panels();
  function site(x,z,a,deck,width,depth) {
    const put=frame(x,z,a);
    const c=Math.cos(a),s=Math.sin(a);
    const point=(u,v)=>[x+u*c-v*s,z+u*s+v*c];
    const sheet=(...args)=>shell.face(point,...args);
    const light=(...args)=>glass.face(point,...args);
    const front=depth/2;
    const hw=width/2;
    // Footings run below the lowest sand contour, not through the flight lane.
    put(0,deck-.44,0,width-.65,.68,depth-.65,oak);
    put(0,deck-.12,0,width,.24,depth,wood);
    for(const side of [-1,1]) {
      for(let i=-3;i<=3;i++)put(hw*i*.31,deck*.5-.39,side*(front-.5),.38,deck+.41,.39,blue);
    }
    shade.push([x,z,hw,front,a]);
    function rail(u,v,y,w) {
      put(u,y+.98,v,w,.13,.14,sail);
      put(u,y+.32,v,w,.1,.11,mint);
      const bays=Math.ceil(w/2.6);
      for(let i=0;i<=bays;i++)put(u+(i/bays-.5)*w,y+.51,v,.1,1.03,.106,sail);
    }
    // A continuous sail, lofted along the leading edge. The top lifts at
    // the tips while each rib rolls down into a thinner trailing edge.
    function wing(height,rise,pitch) {
      const count=phone?12:20;
      const rib=(t,v,h=0)=>[
        t*(hw+.63-.53*v),
        height+rise*t*t + pitch*t-.84*v+.38*Math.sin(v*Math.PI)+h,
        front+.85-v*(depth+1.2)-1.12*t*t
      ];
      for(let i=0;i<count;i++) {
        const l=i/count*2-1, r=(i+1)/count*2-1;
        const lit=.91-.07*l;
        for(let j=0;j<3;j++){
          const v=j/3,w=(j+1)/3;
          sheet(sail,lit-.06*j,rib(l,v),rib(r,v),rib(r,w),rib(l,w));
          sheet(wood,.58+.04*(i%2),rib(l,v,-.54),rib(r,v,-.54),rib(r,w,-.54),rib(l,w,-.54));
          if(!i || i===count-1){
            const side=i?r:l;
            sheet(ocean,.74,rib(side,v),rib(side,v,-.54),rib(side,w,-.54),rib(side,w));
          }
        }
        for(const [hi,lo,tint] of [[0,-.23,sail],[-.23,-.44,ocean],[-.44,-.54,mint]]) {
          sheet(tint,lit,rib(l,0,hi),rib(r,0,hi),rib(r,0,lo),rib(l,0,lo));
        }
        sheet(ocean,.48,rib(l,1),rib(r,1),rib(r,1,-.54),rib(l,1,-.54));
      }
      for (const t of [-.89,-.44,0,.44,.89]) {
        for(const v of [.15,.91]){
          const [u,h,d]=rib(t,v,-.42);
          // Splayed supports, with a painted shoe and a collar under the eave.
          const base=u*.88;
          sheet(ocean,.89,[base-.18,deck,d],[base+.18,deck,d],[u+.16,h,d],[u-.16,h,d]);
          sheet(blue,.76,[base-.18,deck,d],[base-.18,deck,d-.38],[u-.16,h,d-.38],[u-.16,h,d]);
          put(base,deck+.45,d-.14,.55,.91,.55,amber);
          put(u,h-.17,d-.04,.54,.3,.62,sail);
        }
      }
    }
    // Glass alternates with solid fins. Only occupied rooms and under-eave
    // lights turn warm at night, in the same pass as the harbour windows.
    function windows(u,v,y,w,h,n) {
      const bay=w/n;
      for(let i=0;i<n;i++) {
        const l=u-w/2+i*bay,r=l+bay;
        const pane=i%4===0?sheet:light;
        pane(i%3===0?0x40738a:0x285c72,.96,[l,y,v],[r,y,v],[r,y+h,v],[l,y+h,v]);
        sheet(0x649aa9,.84,[l,y+h*.78,v+.034],[r,y+h*.64,v+.034],[r,y+h,v+.034],[l,y+h,v+.034]);
        put(l,y+h/2,v+.06,.114,h,.17,sail);
      }
      put(u+w/2,y+h/2,v+.06,.114,h,.17,sail);
      put(u,y+h+.12,v,w,.27,.44,blue);
    }
    // Amber sun over two feathered wings, painted on the fascia.
    function crest(u,y,v,size) {
      const p=(i,r)=>[u+size*r*Math.cos(i*Math.PI/8),y+size*(.31+r*Math.sin(i*Math.PI/8)),v];
      for(let i=0;i<16;i++)sheet(amber,1,p(0,0),p(i,.31),p(i+1,.31));
      for(const k of [-1,1]) {
        sheet(chalk,1,[u,y-.44*size,v],[u+k*size,y+.12*size,v],[u,y-.17*size,v]);
      }
    }
    return {put,rail,wing,windows,crest,point,sheet,light};
  }

  // Leave the centre of the sand spit open for the transfer gangway.
  const beach=(z,deck,w,d)=>site(215-.61*z-7,z,angle,deck,w,d);
  {
    const y=2.07;
    const {put,rail,wing,crest,point,light}=beach(36,y,34,11);
    wing(8.18,3.6,-1.2);
    // Bleachers follow the dune. Interrupt seating at the two stair aisles.
    for(let row=0;row<4;row++){
      const v=2.66-row*1.61,h=y+row*.6;
      if(row)put(0,h-.09,v,31,.18,1.61,wood);
      if(row)put(0,h-.3,v+.78,31,.61,.12,oak);
      for(const mid of [-11.4,0,11.4]) {
        const w=mid?7.5:12.7;
        put(mid,h+.26,v,w,.52,.54,row%2?ocean:blue);
        put(mid,h+.55,v,w,.12,.6,mint);
        for(let i=0;i<(phone?3:5);i++){
          const u=mid+w*((i+.5)/(phone?3:5)-.5);
          const [px,pz]=point(u,v-.55);
          spectator(px,h,pz,(i+row)%3===0?amber:row%2?sail:mint);
        }
      }
    }
    rail(0,5.43,y,32);
    put(0,y+1.39,5.49,8,1.42,.18,ocean);
    crest(0,y+1.38,5.6,1.05);
    light(0xb6d7dc,1,[-15,y-.16,5.52],[15,y-.16,5.52],[15,y-.04,5.52],[-15,y-.04,5.52]);
  }
  {
    const y=2.09;
    const {put,rail,wing,windows,crest,light,point}=beach(108,y,29,11.3);
    wing(10.72,2.5,.94);
    // The upper café is set back behind a shaded terrace.
    put(0,y+1.55,-1,25,3.1,7.7,ocean);
    windows(-2,2.91,y+.35,17,2.36,7);
    put(0,y+3.34,.18,27,.5,10.46,sail);
    put(0,y+3.53,5.45,27,.24,.18,mint);
    put(-1,y+5.11,-1.17,20,3.14,6.42,wood);
    windows(-1,2.1,y+3.75,19,2.58,8);
    rail(0,5.3,y+3.59,26);
    put(9.7,y+1.62,2.92,5.6,2.87,.22,blue);
    crest(9.7,y+1.58,3.06,2.06);
    for(const u of [-11.1,-5,4.7,11.1]){
      const v=4.26;
      put(u,y+4.45,v,.11,2.29,.11,blue);
      put(u,y+5.6,v,3.61,.19,2.63,amber,.19);
      put(u,y+5.26,v+1.26,3.61,.29,.1,sail);
      put(u,y+4.26,v,1.6,.13,.84,oak);
      put(u,y+3.93,v,.21,.67,.29,blue);
      const [px,pz]=point(u+.83,3.55);
      spectator(px,y+3.59,pz,u<0?mint:sail);
    }
    light(0xe0af48,1,[-12,y+3.14,5.44],[12,y+3.14,5.44],[12,y+3.26,5.44],[-12,y+3.26,5.44]);
  }
  // A rescue lookout on piles. The stepped boardwalk follows the slope
  // from dry sand to the launch float; it ends well away from the race.
  {
    const {put,rail,crest,windows,light}=beach(-55,1.86,10,6);
    const orange=0xfa683b;
    put(0,5.62,0,8.2,.51,5.8,sail);
    for(const side of [-1,1]){
      for(const v of [-2.12,1.84])put(2.88*side,3.65,v,.36,3.64,.36,ocean,side*.088);
      put(3.17*side,7.04,-.68,.21,2.49,3.52,sail);
    }
    // Access ladder under the deck and a cantilevered shade over the radio hut.
    for(const u of [-1.48,-.5])put(u,3.68,.34,.14,4.38,.16,sail,-.45);
    for(let i=0;i<9;i++)put(-.99,2.12+i*.4,1.1-i*.194,1,.086,.14,amber);
    put(0,7.15,-.74,6.2,2.6,3.49,orange);
    windows(0,1.046,6.85,5.66,1.16,3);
    put(0,8.61,-.31,7.8,.34,5.75,orange,-.11);
    put(0,8.86,2.57,7.84,.24,.15,sail);
    rail(0,2.86,5.87,8);
    put(0,5.61,2.95,4.75,1.33,.14,ocean);
    crest(0,5.58,3.04,1.1);
    put(-2.72,10.39,-1.94,.17,4.71,.17,blue);
    put(-1.34,11.72,-1.94,2.88,1.61,.09,orange);
    put(-1.34,11.73,-1.88,2.92,.45,.08,amber);
    light(0xfebb56,1,[-3.7,8.6,2.55],[3.7,8.6,2.55],[3.7,8.73,2.55],[-3.7,8.73,2.55]);
    put(0,1.25,12,3.3,.32,18.28,wood,.05);
    put(0,.7,23,10,.42,4.46,oak);
    put(0,.92,23,10.1,.14,4.52,wood);
    for(const side of [-1,1]){
      for(let i=0;i<7;i++){
        const v=3.2+i*3.39,h=2.8-v*.046;
        put(side*1.58,h/2-.16,v,.24,h+.32,.24,ocean);
        put(side*1.58,h,v,.27,.22,.27,sail);
      }
      put(side*1.58,2.11,12.15,.12,.14,18.62,sail,.046);
      for(const v of [21.2,24.84]){
        put(side*4.81,.51,v,.3,1.82,.3,blue);
        put(side*4.81,1.41,v,.32,.24,.32,sail);
      }
    }
  }
  // Twin boat sheds flank the two existing berths. Mooring poles and masts
  // give the harbour its own rhythm when flying back towards the beach.
  const quay=Math.atan2(74,179), cos=Math.cos(quay), sin=Math.sin(quay);
  for(const offset of [99,127]) {
    const {put,wing,windows,crest,sheet}=site(92+cos*offset+sin*8,-202+sin*offset-cos*8,quay,1.67,26,14);
    wing(10.86,-1.35,.38);
    put(0,4.87,-1,22.7,6.5,10.9,offset===99?ocean:wood);
    windows(0,4.52,6.19,20.6,1.56,7);
    for(const side of [-1,1]){
      put(side*5.62,3.87,4.53,8.6,4.37,.14,blue);
      for(let i=0;i<4;i++)put(side*5.62,2.22+i*.64,4.64,8.43,.53,.16,i===3?amber:0x468697);
      put(side*9.83,6.47,7.27,.21,9.61,.21,chalk);
      sheet(mint,1,[side*9.83,11.1,7.27],[side*9.83,9.28,7.27],[side*7.52,10.44,7.27]);
    }
    crest(0,4.39,4.66,1.2);
  }
  shell.finish(group,'松原の翼屋根と湖畔テラス',false);
  glass.finish(group,'艇庫とカフェの灯り',true);
}
