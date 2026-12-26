import { paintedParts } from './painted-parts.js';
import { launchHull } from './marine-gear.js';
import { BoxGeometry, PlaneGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three';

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
  const parts=paintedParts(), {line,box,oval,paint,finish}=parts;
  const deck=0xfff9db, stripe=0xff6134, navy=0x063a5b;
  launchHull(parts,stripe);
  // Open-sided rescue canopy and a steering console with a raked windscreen.
  box(deck,.54,1.025,0,.47,.73,1.48,.058);
  box(navy,.49,1.395,0,.62,.075,1.58,.035);
  paint(new BoxGeometry(.041,.53,1.57).rotateZ(.34),0x6096a9,.67,1.63,0);
  for(const s of [-1,1]){
    const side=s*.81,z=s*.41;
    line(navy,.043,[[-1.93,.68,side],[-1.78,2.47,side]],2);
    line(navy,.043,[[1.08,.74,side],[.50,2.47,side]],2);
    line(deck,.029,[[.8,1.39,side],[.58,1.91,side]],2);
    box(navy,-.43,.95,z,.54,.61,.55,.05);
    oval(navy,-.39,1.22,z,.31,.19,.26);
    const skin=s>0?0xe69a62:0xffc293;
    oval(stripe,-.38,1.56,z,.235,.393,.27,10);
    oval(skin,-.32,2.036,z,.193,.223,.2,10);
    oval(navy,-.38,2.085,z,.17,.21,.217,10);
    oval(deck,-.32,2.183,z,.215,.128,.222,10);
    oval(navy,-.16,2.153,z,.19,.027,.21);
    for(const k of [-1,1]) {
      oval(navy,-.15,2.067,z+k*.087,.03,.04,.05);
      line(deck,.092,[[-.39,1.76,z+k*.21],[-.18,1.49,z+k*.235]],3);
      line(skin,.067,[[-.18,1.49,z+k*.235],[.149,1.446,z+k*.144]],3);
      oval(skin,.166,1.45,z+k*.144,.098,.083,.071);
    }
    // Taper each wake crest from the chine, leaving clear water in between.
    for(let i=0;i<3;i++) {
      const x=-1.8-i*3.5, w=1+i*1.06;
      const g=new PlaneGeometry(1,1,8,1), p=g.attributes.position;
      for(let j=0;j<p.count;j++){
        const t=p.getX(j)+.5;
        const width=(.11+i*.059)*Math.sin(Math.PI*t);
        p.setXYZ(j,x-4.18*t,.069+.032*Math.sin(t*13+i),s*(w+1.32*t+width*p.getY(j)*2));
      }
      g.computeVertexNormals();
      paint(g,i===0?0xf2ffff:0x8ae3dc);
    }
  }
  box(navy,-.63,2.45,0,3.35,.124,2.08,.058);
  box(deck,-.63,2.536,0,3.47,.16,2.15,.075);
  line(navy,.036,[[-1,2.6,0],[-1,4,0]],3);
  oval(stripe,-1,4,0,.092,.083,.092);
  const flag=new PlaneGeometry(1,1,12,2), p=flag.attributes.position;
  for(let i=0;i<p.count;i++){
    const t=p.getX(i)+.5;
    p.setXYZ(i,-1-1.38*t,3.582+.58*p.getY(i)*(1-.45*t)-.12*t,.14*t*Math.sin(t*7));
  }
  flag.computeVertexNormals();
  paint(flag,stripe);
  const mesh=new Mesh(finish(),new MeshLambertMaterial({vertexColors:true,side:DoubleSide,emissive:0x142835}));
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
