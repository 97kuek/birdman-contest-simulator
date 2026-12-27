import {BufferGeometry,Color,DoubleSide,Float32BufferAttribute,Mesh,MeshBasicMaterial} from 'three';

// Fabric panels share one batch. Bake sun and scallop shading into the seams
// so even the small silhouettes in the launch view have a readable profile.
export function beachCanvas(group) {
  const xyz=[],rgb=[],faces=[],paint=new Color();
  const white=0xfffae8, angle=Math.atan2(1,-.61), c=Math.cos(angle), s=Math.sin(angle);
  function at(x,y,z) {
    function panel(color,brightness,...points) {
      const start=xyz.length/3;
      paint.setHex(color).multiplyScalar(brightness);
      for(const [u,h,v] of points) {
        xyz.push(x+u*c-v*s,y+h,z+u*s+v*c);
        rgb.push(paint.r,paint.g,paint.b);
      }
      faces.push(start,start+1,start+2);
      if(points.length===4)faces.push(start,start+2,start+3);
    }
    function shelter(accent,style) {
      // Curved tension seams from a central peak to each of four corners.
      const corners=[[-3.31,-2.32],[3.31,-2.32],[3.31,2.32],[-3.31,2.32]];
      for(let k=0;k<4;k++){
        const [u,v]=corners[k],[a,b]=corners[(k+1)%4];
        const edge=(t,r,drop=0)=>[(u+(a-u)*t)*r,2.71+(style===1?1.08:style===2?1.47:1.86)*(1-r)**(style===2?1.22:2)-.13*Math.sin(t*Math.PI)*r-drop,(v+(b-v)*t)*r];
        const light=[.65,.81,1,.92][k];
        for(let i=0;i<6;i++){
          const l=i/6,h=(i+1)/6;
          const color=(style===1 ? i%2 : style===2 ? i===2||i===3 : i===0||i===5)?accent:white;
          panel(color,light,edge(l,0),edge(l,.28),edge(h,.28));
          for(const [r,end] of [[.28,.6],[.6,1]])panel(color,light,edge(l,r),edge(l,end),edge(h,end),edge(h,r));
          panel(accent,.87*light,edge(l,1),edge(h,1),edge(h,1,.38),edge(l,1,.38));
          panel(white,light,edge(l,1,.29),edge(h,1,.29),edge(h,1,.34),edge(l,1,.34));
        }
      }
      // Light aluminium scissor trusses underneath the canopy.
      for(let i=-3;i<3;i++)for(const d of [-1,1]){
        const y=2.22+d*.19;
        panel(0xb5c1c4,.77,[i,y,2],[i+1,y-d*.38,2],[i+1,y-d*.38+.056,2],[i,y+.056,2]);
      }
      // Alternating fan-shaped stripes on the cloth at the back of the tent.
      for(let j=0;j<6;j++){
        const left=j-3;
        panel(j%2?accent:0x174e6a,.62,[left,.36,-2],[left+1,.36,-2],[left+1,2.58,-2],[left,2.58,-2]);
      }
    }
    function parasol(accent) {
      const polar=(i,r,h)=>[Math.cos(i*Math.PI/6)*r,h,Math.sin(i*Math.PI/6)*r];
      for(let i=0;i<12;i++){
        const tint=i%2?accent:white, light=.87+.14*Math.sin(i*Math.PI/6);
        const a=polar(i,1.72,2.11),b=polar(i+1,1.72,2.11);
        panel(tint,light,[0,2.91,0],polar(i,.8,2.68),polar(i+1,.8,2.68));
        panel(tint,light,polar(i,.8,2.68),a,b,polar(i+1,.8,2.68));
        panel(tint,light*.76,a,b,polar(i+.5,1.67,1.88));
      }
    }
    function banner(accent) {
      const pt=(i,j)=>[i*.27,1.1+5.6*j-.056*i*i*j,Math.sin(i*.93)*.12];
      for(let i=0;i<6;i++)for(const [lo,hi,tint] of [[0,.14,accent],[.14,.20,white],[.20,.31,accent],[.31,.37,white],[.37,1,accent]])
        panel(tint,.92+.08*Math.cos(i),pt(i,lo),pt(i+1,lo),pt(i+1,hi),pt(i,hi));
    }
    return {shelter,parasol,banner};
  }
  function finish(){
    if(!faces.length)return;
    const shape=new BufferGeometry();
    shape.setAttribute('position',new Float32BufferAttribute(xyz,3));
    shape.setAttribute('color',new Float32BufferAttribute(rgb,3));
    shape.setIndex(faces);
    const fabric=new Mesh(shape,new MeshBasicMaterial({side:DoubleSide,vertexColors:true}));
    fabric.name='松原浜の天幕と日よけ';
    fabric.material.userData.lakeHaze=true;
    group.add(fabric);
  }
  return {at,finish,angle};
}
