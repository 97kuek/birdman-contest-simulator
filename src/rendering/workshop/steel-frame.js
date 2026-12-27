import * as T from 'three';

// Each bent spans the entire assembly floor. Web, flanges and connection
// plates are separate so the light can catch the edge of the rolled sections.
export function steelFrame(bay,box,glass,light,compact) {
  const steel=new T.Group(), deck=new T.Group(), ridge=11.55;
  bay.add(steel,deck);
  const web=0x38494e, edge=0x57686a, plate=0x44555a, black=0x19252c, zinc=0x879594;
  const height=x=>ridge-Math.abs(x)*.15;
  const frames=[-13.5,-8.1,-2.7,2.7,8.1,13.5];
  function beam(x,y,X,Y,z,h=.35,w=.22) {
    const a=Math.atan2(Y-y,X-x), length=Math.hypot(X-x,Y-y);
    const mx=(x+X)/2,my=(y+Y)/2;
    box(steel,web,mx,my,z,length,h,.036,a);
    for (const s of [-1,1]) {
      box(steel,edge,mx-s*h*.5*Math.sin(a),my+s*h*.5*Math.cos(a),z,length,.034,w,a);
    }
  }
  const bolts=[];
  function joint(x,y,z,w,h) {
    for (const face of [-1,1]) {
      box(steel,plate,x,y,z+face*.17,w,h,.034);
      if(compact)continue;
      for (const i of [-1,1]) for (const j of [-1,1]) {
        bolts.push([x+i*(w/2-.064),y+j*(h/2-.072),z+face*.2]);
      }
    }
  }
  // Batch the lit strips and the skylights separately.
  const lamps=new T.InstancedMesh(new T.PlaneGeometry(2.54,.064),light,frames.length*8);
  const lightPose=new T.Matrix4().makeRotationX(Math.PI/2);
  let bulbs=0;
  steel.add(lamps);
  for (const z of frames) {
    beam(-18.6,7.05,18.6,7.05,z,.37,.32);
    for (const s of [-1,1]) {
      const x=s*18.6;
      beam(x,0,x,8.55,z,.56,.36);
      beam(x,8.42,0,11.21,z,.4,.32);
      beam(x,5.32,s*15.3,7.05,z,.27,.22);
      box(steel,0x77766d,x,.23,z,.94,.46,.92);
      box(steel,black,x,.48,z,.85,.05,.72);
      for (let k=0;k<5;k++) box(steel,k%2?black:0xdf9931,x-s*.31,.65+k*.21,z,.04,.21,.39);
      joint(x,7.05,z,.77,.86);
      for (let i=0;i<6;i++) {
        const u=i*3.1*s, v=u+3.1*s;
        if (i || s>0) beam(u,7.05,u,height(u)-.34,z,.14,.16);
        beam(u,7.05,v,height(v)-.34,z,.17,.17);
        if (i || s>0) joint(u,7.05,z,.48,.52);
        joint(v,height(v)-.34,z,.49,.55);
      }
    }
    // Linear fixtures suspended from the bottom chord.
    for (const x of [-15,-5,5,15]) {
      for(const d of [-1,1]) box(steel,black,x+d,6.66,z,.017,.48,.017);
      box(steel,zinc,x,6.425,z,2.63,.095,.31);
      for (const dz of [-.08,.08]) {
        lamps.setMatrixAt(bulbs++,lightPose.setPosition(x,6.37,z+dz));
      }
    }
  }
  if(bolts.length){
    const boltsMesh=new T.InstancedMesh(new T.CylinderGeometry(.032,.032,.033,6),
      new T.MeshStandardMaterial({color:0x9aabae,metalness:.62,roughness:.37}),bolts.length);
    const transform=new T.Matrix4().makeRotationX(Math.PI/2);
    bolts.forEach((p,i)=>boltsMesh.setMatrixAt(i,transform.setPosition(...p)));
    steel.add(boltsMesh);
  }
  const skylights=new T.InstancedMesh(new T.PlaneGeometry(1.02,28),glass,9);
  const skyPose=new T.Matrix4(),flat=new T.Matrix4().makeRotationX(Math.PI/2);
  let panes=0;
  deck.add(skylights);
  for (let i=-19;i<19;i++) {
    const x=i+.5, angle=-Math.sign(x)*Math.atan(.15);
    const sky=(x>-12&&x<-6)||(x>2&&x<5);
    if(sky) {
      skyPose.makeRotationZ(angle).multiply(flat).setPosition(x,height(x),0);
      skylights.setMatrixAt(panes++,skyPose);
      for(let z=-13.5;z<=13.5;z+=2.7) box(steel,web,x,height(x)-.07,z,1.03,.1,.08,angle);
    } else {
      box(deck,0x97a5a4,x,height(x),0,1.02,.09,28,angle);
      for(const offset of [-.33,0,.33]) box(deck,0x727e80,x+offset,height(x+offset)-.064,0,.042,.055,28);
    }
    box(steel,web,i,height(i)-.13,0,.08,.2,28);
    box(steel,edge,i,height(i)-.22,0,.15,.032,28);
  }
  // Close the gables above the eaves, with weathered corrugated sheets.
  for (const z of [-14,14]) {
    for (let i=-38;i<38;i++) {
      const x=.5*i+.25,h=height(x)-8.57;
      box(deck,0x889699,x,8.6+h/2,z,.502,h,.12);
      box(deck,0x636f71,x-.23,8.6+h/2,z,.035,h,.19);
    }
    box(steel,edge,0,8.65,z*.985,38,.19,.26);
  }
  // Runway rails and a parked overhead travelling hoist in the rear bay.
  for(const side of [-1,1]) {
    const x=side*17.9;
    box(steel,web,x,5.86,0,.032,.5,28);
    for (const y of [5.61,6.11]) box(steel,edge,x,y,0,.29,.039,28);
  }
  // Stiffeners and end carriages transmit the bridge load to the columns.
  for (const side of [-1,1]) {
    const x=side*17.9;
    for(const z of frames) {
      box(steel,edge,side*18.13,5.54,z,.77,.11,.38);
      beam(side*18.36,4.91,x,5.51,z,.13,.14);
    }
    box(steel,black,x,6.24,9.38,.44,.22,2.26);
    for(const z of [8.35,10.41]) box(steel,plate,x,6.42,z,.47,.41,.23);
  }
  const ochre=0xc78220;
  for (const z of [8.97,9.8]) {
    box(steel,ochre,0,6.39,z,36,.46,.15);
    for (const y of [6.14,6.64]) box(steel,0xefab34,0,y,z,36,.052,.33);
    for (let x=-17;x<=17;x+=2) box(steel,0xa96b1a,x,6.39,z,.035,.46,.27);
  }
  box(steel,black,9.4,6.08,9.35,1.36,.35,1.46);
  box(steel,ochre,9.4,5.8,9.35,1.07,.28,.77);
  for(const x of [9.32,9.48]) box(steel,black,x,5,9.35,.019,1.74,.019);
  box(steel,ochre,9.4,4.15,9.35,.34,.32,.23);
  const hook = new T.Mesh(new T.TorusGeometry(.14,.035,7,18,Math.PI*1.55),
    new T.MeshStandardMaterial({color:0x242c31,metalness:.45,roughness:.55}));
  hook.position.set(9.4,3.86,9.35);
  hook.rotation.z=Math.PI*.5;
  steel.add(hook);
  return {steel,deck};
}
