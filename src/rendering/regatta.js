import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three';

// Beyond the glide course. The gaps between the pairs keep the centre of
// the forward view free, including during the short final approach.
export function regatta() {
  const vertices=[], colours=[], index=[];
  const canvas=0xfffbed, hull=0x165178;
  for(const [x,z,h,yaw,accent] of [
    [-192,-870,23,.27,0xf75233],[-132,-956,16,-.49,0x00b7b4],
    [282,-1070,24,-.12,0xffac15],[346,-1030,19,.66,0x149ac8],
    [537,-1340,16,.46,0xf65f39],[-714,-1180,21,-.53,0xffb329],
    [-779,-1125,14,.34,0x13a7bd],
  ]){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    function patch(colour,points,light=1) {
      const base=vertices.length/3;
      const tint=new Color(colour).multiplyScalar(light);
      for(const [u,v,w] of points){
        vertices.push(x+h*(c*u+s*w),h*v,z+h*(c*w-s*u));
        colours.push(tint.r,tint.g,tint.b);
      }
      index.push(base,base+1,base+2,base,base+2,base+3);
    }
    // Rounded bilge, lifted bow and a continuous pale gunwale.
    function section(t,side,rim) {
      const beam=.125*(1-t*t)*side;
      return [.44*t,.054*t*t+rim,beam*(rim<0?.62:1)];
    }
    for(let i=0;i<8;i++){
      const a=i/4-1,b=a+.25;
      for(const side of [-1,1]){
        for(const [low,high,tint] of [[-.045,.034,hull],[.034,.065,canvas]]){
          patch(tint,[section(a,side,low),section(b,side,low),section(b,side,high),section(a,side,high)]);
        }
      }
      patch(canvas,[section(a,-1,.065),section(a,1,.065),section(b,1,.065),section(b,-1,.065)]);
    }
    patch(hull,[[-.006,.06,0],[.006,.06,0],[.004,1,0],[-.004,1,0]]);
    // The jib and the main are cut differently. The belly is deepest
    // about a third of the way along the chord.
    for(const side of [-1,1]){
      const main=side<0;
      function seam(t,u){
        const chord=(main?.43:.38)*(1-t)*(1+.24*t);
        return [side*(.014+chord*u),.13+(main?.87:.72)*t+.044*u*(1-t),chord*u*(1-u)*(.95-.6*u)];
      }
      for(let i=0;i<8;i++){
        const a=i/8,b=a+.125;
        const tint=main ? (i===1||i>=5 ? accent : canvas) : (i===0 ? accent : canvas);
        for(let j=0;j<4;j++){
          const l=j*.25,r=l+.25;
          patch(tint,[seam(a,l),seam(a,r),seam(b,r),seam(b,l)],1.14-.08*j);
        }
      }
    }
  }
  const shape=new BufferGeometry();
  shape.setAttribute('position',new Float32BufferAttribute(vertices,3));
  shape.setAttribute('color',new Float32BufferAttribute(colours,3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  const fleet=new Mesh(shape,new MeshLambertMaterial({side:DoubleSide,vertexColors:true,emissive:0x131314}));
  // Thin sailcloth transmits sunlight even on the shaded tack.
  fleet.material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight+=diffuseColor.rgb*.64;
      #include <opaque_fragment>`);
  };
  fleet.name='湖上の帆走練習';
  fleet.layers.enable(1);
  return fleet;
}

// One launch outside the competition lane. The bow follows the tangent
// to an oval patrol path so the foam always trails behind the transom.
export function marshalLaunch() {
  const positions=[], colours=[];
  const deck=0xfff9db, stripe=0xff6134, navy=0x063a5b;
  function quad(col,a,b,c,d) {
    const {r,g,b:blue}=new Color(col);
    for (const p of [a,b,c,a,c,d]) {
      positions.push(...p);
      colours.push(r,g,blue);
    }
  }
  function box(col,x,y,z,w,h,l) {
    const ring=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([s,t])=>[x+s*w/2,y,z+t*l/2]);
    const top=ring.map(([a,b,c])=>[a,b+h,c]);
    quad(col,...top);
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      quad(col,ring[i],ring[j],top[j],top[i]);
    }
  }
  const stations=[[-3.2,1.05],[-1,1.2],[1.7,1.06],[3.25,.56],[3.9,0]];
  for(const s of [-1,1]){
    for(let i=1;i<stations.length;i++){
      const point=(j,y)=>[stations[j][0],y+.034*j*j,s*stations[j][1]*(y<0?.65:1)];
      for(const [a,b,c] of [[-.36,.34,navy],[.34,.51,stripe],[.51,.72,deck]])
        quad(c,point(i-1,a),point(i,a),point(i,b),point(i-1,b));
      quad(deck,point(i,.72),point(i-1,.72),[point(i-1,.72)[0],.72,0],[point(i,.72)[0],.72,0]);
    }
    for (const x of [-1.8,.85]) box(navy,x,.68,s*.82,.07,1.78,.07);
    box(stripe,-.2,.79,s*.47,.55,.99,.42);
    box(navy,-.14,1.78,s*.47,.38,.37,.34);
    box(deck,-.08,2.12,s*.47,.45,.08,.36);
    for(let j=0;j<3;j++){
      const x=1.4-j*4.5,z=s*(1+j*1.13);
      quad(j===0?0xf2ffff:0x8ae3dc,[x,.07,z],[x-5,.06,z+1.1*s],[x-4,.05,z+1.6*s],[x,.07,z+.1*s]);
    }
  }
  box(deck,-.5,2.45,0,3.55,.16,2.19);
  box(navy,-3.33,.01,0,.58,1.14,.62);
  box(navy,-1,2.57,0,.064,1.6,.064);
  quad(stripe,[-1,4,0],[-2.47,4,-.2],[-2.34,3.36,-.1],[-1,3.36,0]);
  const shape=new BufferGeometry();
  shape.setAttribute('position',new Float32BufferAttribute(positions,3));
  shape.setAttribute('color',new Float32BufferAttribute(colours,3));
  shape.computeVertexNormals();
  const mesh=new Mesh(shape,new MeshLambertMaterial({vertexColors:true,side:DoubleSide,emissive:0x142835}));
  mesh.name='コース監視艇';
  mesh.layers.enable(1);
  mesh.userData.patrol=t=>{
    const a=t*.057;
    mesh.position.set(-134+52*Math.sin(a),.034*Math.sin(t*2),-254-82*Math.cos(a));
    mesh.rotation.y=Math.atan2(-82*Math.sin(a),52*Math.cos(a));
    mesh.rotation.z=.013*Math.sin(3.15*t);
  };
  return mesh;
}
