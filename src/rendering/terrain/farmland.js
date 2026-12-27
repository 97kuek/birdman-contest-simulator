import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';

// Local coordinates traced from the farm lanes and irrigation ditches on
// shore.webp. Crop varieties and the July growth stage are illustrative.
export function addFarmland(group, height, frame, grove, phone) {
  const positions=[], colors=[], indices=[];
  const tint=new Color();
  let seed=73;
  const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  function strip(a,b,width,profile) {
    const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
    const n=Math.ceil(length/(phone?8:5));
    const cols=profile.length;
    for(let i=0;i<=n;i++) {
      const x=a[0]+dx*i/n, z=a[1]+dz*i/n;
      const shade=.85+.24*random();
      for(let j=0;j<cols;j++) {
        const [offset,h,color]=profile[j];
        const u=x-dz/length*width*offset,v=z+dx/length*width*offset;
        const at=positions.length/3;
        positions.push(u,height(u,v)+h,v);
        tint.setHex(color).multiplyScalar(shade);
        colors.push(tint.r,tint.g,tint.b);
        if(i && j) indices.push(at-cols-1,at-1,at,at-cols-1,at,at-cols);
      }
    }
  }
  const bank=[[-.5,-.12,0x4c592f],[-.33,.67,0x788040],[.28,.74,0xaaa850],[.5,.05,0x43582b]];
  const ditch=[[-.5,.51,0x70863d],[-.28,.29,0x575d45],[.28,.31,0x586e71],[.5,.52,0x9b9a61]];
  const fieldColors=[0x8c9e42,0x8f9639,0x869645,0x668544,0x818c40,0x9ea454,0x67884e];
  function parcels(a,b,c,d,n) {
    const point=(p,q,t)=>[p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])];
    for(let i=0;i<n;i++) {
      const u=point(a,b,(i+.5)/n),v=point(d,c,(i+.5)/n);
      const width=Math.hypot(b[0]-a[0],b[1]-a[1])/n;
      const color=fieldColors[Math.floor(random()*fieldColors.length)];
      const h=.36+random()*.27;
      if(random()>.15) {
        const blades=[[-.5,-.1,0x425328]];
        for(let j=0;j<=6;j++) blades.push([.47*(j/3-1),h+random()*.09,color]);
        blades.push([.5,-.1,0x344526]);
        strip(u,v,width-2.2,blades);
      }
      strip(point(a,b,i/n),point(d,c,i/n),1.9,i%4?bank:ditch);
    }
    strip(a,b,2.6,ditch);
    strip(c,d,2.5,bank);
  }
  parcels([267,-28],[555,82],[517,170],[230,60],11);
  parcels([220,71],[512,183],[462,282],[175,168],12);
  parcels([165,182],[439,295],[397,400],[119,289],12);
  parcels([108,306],[388,415],[343,523],[58,414],12);
  parcels([54,428],[332,540],[282,654],[3,542],11);
  parcels([5,560],[257,663],[206,770],[-50,662],10);
  parcels([592,183],[808,315],[757,420],[532,289],8);
  parcels([505,322],[696,449],[641,541],[451,413],7);
  parcels([416,454],[623,561],[565,655],[363,558],8);
  // Polytunnels with crests, darker translucent skirts and end frames.
  for(const [x,z,count,length] of [[300,311,4,84],[205,368,5,64],[129,509,6,90],[438,361,3,54],[298,548,4,76]]) {
    for(let j=0;j<count;j++) {
      const u=x-j*3.5,v=z+j*8.4;
      strip([u,v],[u+length*.923,v+length*.384],7,[
        [-.5,0,0x53695a],[-.48,1.68,0x849a8b],[-.32,2.69,0xbac8b4],
        [0,3.06,0xd7decb],[.32,2.69,0xb1c4ba],[.48,1.68,0x92a89c],[.5,0,0x566c65]]);
      const put=frame(u,v,.395), y=height(u,v);
      put(0,y+.79,0,.2,1.92,6.9,0x849992);
      put(0,y+1.96,0,.2,1.2,4.73,0xa0aea9);
      put(-.14,y+1,0,.15,2.3,1.36,0x3b514a);
      for(let k=1;k<length;k+=6) put(k,y+3,0,.11,.2,2.34,0x82918c);
    }
  }
  // Roadside utility lines. Wire sag is relative to the two insulators.
  function avenue(x,z,xx,zz,spacing,poles) {
    const angle=Math.atan2(zz-z,xx-x);
    const n=Math.ceil(Math.hypot(xx-x,zz-z)/spacing);
    let last;
    for(let i=0;i<=n;i++) {
      const u=x+(xx-x)*i/n,v=z+(zz-z)*i/n;
      const y=height(u,v);
      if(!poles) {
        if(random()>.24) {
          const h=3+random()*7;
          grove(u+random()*8-4,v+random()*9-4,angle,i,h);
          if(random()>.38) grove(u+random()*5,v-random()*6,angle,i,h*.59);
        }
        continue;
      }
      const put=frame(u,v,angle);
      put(0,y+4.86,0,.28,10.36,.28,0x676963);
      put(0,y+9.48,0,.18,.19,3.2,0x434542);
      if(i%3===0) put(0,y+7.66,.47,.6,1.18,.72,0x707574);
      if(last && !phone) {
        const [px,py,pz]=last;
        for(let k=0;k<=6;k++) {
          const t=k/6,at=positions.length/3;
          const h=py+(y-py)*t+9.6-3.8*t*(1-t);
          for(const dy of [0,.065]) {
            positions.push(px+(u-px)*t,h+dy,pz+(v-pz)*t);
            colors.push(.07,.08,.09);
          }
          if(k) indices.push(at-2,at-1,at,at-1,at+1,at);
        }
      }
      last=[u,y,v];
    }
  }
  for(const row of [[259,0,559,114],[559,114,793,274],[539,161,273,786],[138,271,449,399],[58,421,366,547],[247,-39,-48,636]]) avenue(...row,38,true);
  for(const row of [[307,-39,655,76],[363,-75,655,29],[738,51,881,6],[891,51,789,778],
    [861,288,807,581],[916,312,842,783],[824,268,977,307],[974,284,1078,358],
    [971,139,906,288],[936,93,969,227],[962,295,1136,349],[998,589,976,820],
    [839,931,1004,1100],[859,1018,966,1092],[898,910,1014,1055],[503,788,1059,929],[264,671,503,778],[93,798,673,1002],[724,484,580,758],
    [617,142,568,249],[320,180,273,279],[413,438,389,498],[309,601,287,657],
    [435,345,509,374],[208,366,163,462],[71,473,139,502],[521,133,598,180],
    [596,354,671,408],[34,574,158,629],[554,77,752,155]]) avenue(...row,phone?11:7,false);

  // Continue the wooded slopes down the eastern ridge, around the roofs
  // where the higher resolution forest mesh ends.
  const stride=phone?17:12;
  for(let x=790;x<1280;x+=stride) for(let z=790;z<1300;z+=stride) {
    const u=x+random()*stride,v=z+random()*stride;
    if(height(u,v)<8 || (u>965 && u<995 && v>1131 && v<1158)) continue;
    grove(u,v,0,0,5+random()*7);
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  const surface=new MeshBasicMaterial({vertexColors:true,side:DoubleSide});
  surface.userData.lakeHaze=true;
  const mesh=new Mesh(geometry,surface);
  mesh.name='Matsubara rice fields and tunnels';
  group.add(mesh);
}
