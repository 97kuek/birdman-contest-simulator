import { headwear } from './headwear.js';
import { profile } from './profiles.js';
import * as T from 'three';
import { surface } from '../surface.js';
import { bakeHeadShade } from '../occlusion.js';
import { batch,grid,ellipsoid,piping,color,mix,step,sin,cos,PI,tau,bell,abs,vec } from './mesh.js';

const ink='#301c2c';
const cheekWidth=y=>.147*(1-.028*step(-y,.04,.13))*Math.sqrt(Math.max(0,1-((y+.016)/.172)**2));
const front=(x,y)=>-.154*Math.sqrt(Math.max(.001,1-((y+.016)/.172)**2-(x/.149)**2))-.003-.016*step(-y,.094,.166)
  +.004*bell((abs(x)-.055)/.044)*bell((y+.044)/.033)
  -.006*bell((abs(x)-.084)/.043)*bell((y+.09)/.029)
  -.003*bell(x/.043)*bell((y+.113)/.024);
const flush=(x,y)=>bell((abs(x)-.091)/.036)*bell((y+.092)/.019);
function skinTint(skin,x,y,z){
  const cheek=flush(x,y)*step(-z,.04,.09);
  return color(skin).lerp(color('#ff7061'),.29*cheek+.11*bell((y+.066)/.014)*bell(x/.018))
    .multiplyScalar(1-.15*step(y,.021,.072)-.11*step(-y,.122,.174));
}

// Follow one curved parting from roots to points, with broad polished
// planes above the forehead and a close taper at the temples.
function haircut(add,person,far) {
  const {style,hair,mint,accent}=person;
  const espresso=color(hair).multiplyScalar(.42),chestnut=color(hair).multiplyScalar(.8);
  const short=['helmet','cap','crop','coils'].includes(style);
  const n=far?18:36;
  const shell=grid(n,far?7:14,(u,v)=>{
    const a=u*tau,f=cos(a);
    const bottom=-.088+.52*f+.042*sin(2*a);
    const t=mix(bottom,PI*.499,v);
    return [-.163*sin(a)*cos(t),.014+(short?.155:.191)*sin(t),-.174*f*cos(t)+.015];
  });
  add(shell,(x,y)=>color(espresso).lerp(color(chestnut),step(y,-.08,.15)),surface.hair);
  function tuft(points,width,depth,tone,axis=[0,0,-1]){
    const path=new T.CatmullRomCurve3(points.map(p=>vec(...p)));
    const guide=vec(...axis);
    let across,out,center,r;
    const g=grid(far?5:9,far?7:13,(u,v,i)=>{
      if(i===0){
        const t=path.getTangent(v);
        across=vec().crossVectors(guide,t).normalize();
        out=vec().crossVectors(t,across);
        center=path.getPoint(v);
        r=.01+Math.pow(Math.max(0,sin(PI*v)),.64)*(1.37-.78*v);
      }
      return center.clone().addScaledVector(across,cos(tau*u)*r*width)
        .addScaledVector(out,sin(tau*u)*r*depth).toArray();
    });
    add(g,(x,y,z,u,v)=>color(tone).multiplyScalar(.76+.28*sin(u*tau)+.13*bell((v-.57)/.09)),surface.hair);
  }
  const layers=[
    [[[.08,.118,.077],[-.006,.191,.033],[-.103,.158,-.037],[-.156,.049,-.016]],.066,.05,'#412536',[0,1,-.46]],
    [[[.101,.12,-.012],[.017,.2,-.053],[-.103,.157,-.095],[-.166,.038,-.052]],.065,.049,'#532f39',[0,.6,-1]],
    [[[.1,.103,-.033],[.052,.183,-.095],[-.072,.148,-.153],[-.162,.078,-.089]],.057,.039,'#603339'],
    [[[.093,.109,-.076],[.067,.142,-.132],[-.039,.118,-.177],[-.136,.055,-.136]],.052,.034,'#62363c'],
    [[[.099,.11,-.083],[.064,.1,-.154],[.016,.083,-.172],[-.06,.031,-.167]],.036,.025,'#472735'],
    [[[.048,.137,.033],[.143,.148,-.012],[.152,.098,-.063],[.154,.001,-.053]],.065,.035,'#3d2536',[1,.5,-.12]],
    [[[.069,.146,-.047],[.129,.131,-.095],[.133,.078,-.116],[.16,.03,-.083]],.042,.03,'#57303c'],
  ];
  const glow=color(hair).multiplyScalar(1.2);
  const puff=(x,y,z,r,h,d,c)=>add(ellipsoid(x,y,z,r,h,d,far?8:14),c,surface.hair);
  if(style==='swept')for(const args of layers)tuft(...args);
  if(style==='coils'||style==='waves'){
    const curled=style==='coils';
    for(let i=0;i<10;i++){
      const a=i*tau/10;
      const size=curled?.061:.05;
      puff(.127*sin(a),.102+.016*cos(3*a),-.135*cos(a),size,.062+.013*sin(2*a),size,i%3?hair:chestnut);
    }
    for(let i=0;i<5;i++)puff(.079*sin(i*1.257),.165+.014*cos(i*2),.078*cos(i*1.257),.077,.066,.078,i%2?chestnut:hair);
    puff(0,.191,0,.093,.049,.095,hair);
    if(!curled)for(const s of [-1,1])tuft([[0,.185,.04],[s*.056,.19,-.067],[s*.084,.129,-.15],[s*.047,.029,-.164]],.052,.034,glow);
  }
  if(style==='crest'||style==='crop'){
    for(let i=-2;i<=2;i++){
      const x=i*.052,r=1-.12*Math.abs(i),h=style==='crest'?.242:.198;
      tuft([[x,.077,-.122*r],[x,.155*r,-.115*r],[x-.014,h*r,-.022],[x-.036,(h+.009)*r,.065]],.044,.053,i%2?chestnut:hair,[0,1,-1]);
    }
  }
  if(['bun','ponytail','part','bob','braids'].includes(style)){
    const split=style==='part'?.064:style==='ponytail'?-.046:.009;
    for(const s of [-1,1]){
      tuft([[split,.154,-.06],[s*.064,.135,-.123],[s*.132,.074,-.095],[s*.144,-.033,-.05]],.063,.033,hair,[s*.31,.32,-1]);
      tuft([[split,.149,-.075],[s*.043,.11,-.153],[s*.1,.061,-.14],[s*.145,.009,-.092]],.039,.019,glow);
    }
  }
  if(style==='bun'||style==='ponytail'){
    puff(0,.145,.14,.084,.055,.054,mint);
    if(style==='bun'){
      puff(0,.198,.153,.099,.085,.093,hair);
      for(let i=-1;i<2;i++)puff(.044*i,.207,.157,.046,.082-.011*Math.abs(i),.087,i?chestnut:glow);
    }else{
      tuft([[0,.143,.141],[0,.168,.226],[-.013,.046,.263],[-.044,-.122,.228],[-.014,-.149,.21]],.068,.076,hair,[1,0,0]);
      tuft([[0,.154,.14],[.045,.146,.213],[.041,.027,.208],[.064,-.079,.22]],.048,.045,chestnut,[1,0,.1]);
    }
  }
  if(style==='bob'){
    for(let j=-4;j<=4;j++){
      const a=j*.43,x=sin(a),z=cos(a);
      tuft([[.091*x,.132,.086*z],[.143*x,.077,.15*z],[.152*x,-.054,.15*z],[.128*x,-.155,.133*z]],.071,.042,j%2?hair:chestnut,[x,.1,z]);
    }
    for(let j=-2;j<=2;j++){
      const x=.047*j;
      tuft([[x,.156,-.042],[x,.122,-.124],[x+.005,.069,-.146],[x+.012,.024,-.149+.008*j*j]],.041,.023,hair);
    }
  }
  if(style==='braids')for(const s of [-1,1]){
    for(let i=0;i<6;i++)puff(s*(.121+.006*(i%2)+.008*i),-.034*i,.11-.003*i,.046-.003*i,.042,.04,i%2?chestnut:hair);
    puff(s*.163,-.185,.095,.032,.016,.032,mint);
    tuft([[s*.163,-.183,.095],[s*.163,-.211,.092],[s*.17,-.246,.116]],.024,.026,hair);
  }
  if(short)for(const s of [-1,1]){
    tuft([[s*.114,.082,-.046],[s*.139,.042,-.055],[s*.143,-.009,-.053],[s*.131,-.045,-.057]],.035,.018,chestnut,[s,0,-.2]);
  }
  if(style==='helmet'||style==='cap'){
    for(let j=-2;j<=2;j++){
      const x=.046*j,d=-.147+.009*j*j;
      const end=(style==='cap'?.024:.049)+.009*sin(j*2+person.jaw*7);
      tuft([[x,.099,d+.046],[x,.088,d+.011],[x-.009,.073,d],[x-.028,end,d-.003]],.035,.022,j%2?chestnut:hair);
    }
  }
  if(!short)for(const s of [-1,1]){
    tuft([[s*.038,.162,-.021],[s*.092,.159,.062],[s*.095,.093,.144],[s*.065,-.026,.17]],.054,.021,'#3a2433',[s,.85,.65]);
    tuft([[s*.057,.162,.006],[s*.134,.11,.046],[s*.137,.04,.094],[s*.103,-.049,.122]],.041,.021,'#3a2433',[s,.48,.62]);
    tuft([[s*.105,.132,.019],[s*.146,.076,-.01],[s*.145,.003,-.04],[s*.135,-.049,-.051]],.047,.016,espresso,[s,0,-.1]);
    tuft([[s*.106,.133,.003],[s*.156,.082,.033],[s*.154,.024,.059],[s*.123,-.06,.103]],.044,.016,chestnut,[s,0,.2]);
  }
  // A narrow woven tie is visible in profile and from behind.
  if(accent==='band')add(grid(n,5,(u,v)=>{
    const a=u*tau;
    return [-.166*sin(a),.023+.035*v+.024*cos(a),-.18*cos(a)+.012];
  }),(x,y,z,u,v)=>color(v<.2?mint:'#fffbeb'));
}

export function portrait(base,person=profile(2),far=false) {
  const {skin,eyes,spacing,lift,brow:thickness,smile:width,accent,iris:irisTone}=person;
  const espresso=color(person.hair).multiplyScalar(.49);
  const columns=far?24:42,rows=far?18:32;
  const line=far?10:20;
  const {add,finish}=batch();
  const ranges=[];
  // Keep the source jaw, cheekbone and back of the skull, rounding the
  // proportions and resurfacing the centre for independent animated lids.
  const skull=grid(columns,rows,(u,v)=>{
    const a=u*tau;
    const [sx,,sz]=base.head[Math.round(v*47)*64+(64-Math.round(64*u))%64];
    const y=mix(-.188,.156,v),f=cos(a),q=sin(a);
    const blend=(1-step(f,.08,.65))*.43*step(v,.06,.29)*(1-step(v,.79,1));
    const x=mix(-q*cheekWidth(y),sx*1.77,blend);
    const nose=bell(x/.014)*(.011*bell((y+.075)/.011)+.005*bell((y+.058)/.032));
    const edge=step(f,-.24,.38);
    const z=mix(-.146*f*Math.sqrt(1-(v*2-1)**2)+.009,front(x,y)-nose,edge);
    // Close the underside on a single point, even when the head nods.
    const underside=-.045-.13*f*Math.sqrt(4*v*(1-v));
    return [x,y,mix(mix(z,sz*1.56,blend*.8),underside,step(-y,.14,.182))];
  });
  for(let i=0;i<columns;i++)skull.attributes.normal.setXYZ(i,0,-1,0);
  const [,faceEnd]=add(skull,(x,y,z)=>skinTint(skin,x,y,z),surface.skin);
  for(const s of [-1,1]){
    add(ellipsoid(s*.14,-.061,-.001,.03,.039,.023,far?8:14),skin,surface.skin);
    add(ellipsoid(s*.15,-.061,-.018,.015,.022,.006,far?6:10),color(skin).lerp(color('#c84422'),.45),surface.skin);
    // Enamel sports stud.
    if(s===-1 && (accent==='stud'||person.slot===2))add(ellipsoid(s*.153,-.082,-.019,.007,.007,.004,12),'#fff5db',surface.shell);
    const anchor=s*spacing,eyeY=-.044+.009*(1-eyes);
    const eyeWidth=.031+.004*(thickness-1),rise=.026*eyes;
    const tilt=lift+.002*(thickness-1);
    const round=[.93,.6,.66,.54,.57,.98,.64,.84,.52,.89,.74,.95][person.slot];
    const contour=t=>Math.pow(Math.max(.0001,1-t*t),round);
    const lash=thickness<.9?.0075:.0055;
    function lens(x,y){return front(x,y)-.0016-.0035*bell((y-eyeY)/.021)*bell((x-anchor)/.023);}
    const eye=grid(line,far?4:7,(u,v)=>{
      const t=2*u-1;
      const x=anchor+t*eyeWidth;
      const y=eyeY+(rise*(2*v-1)+.001)*contour(t)+s*tilt*t;
      return [x,y,lens(x,y)];
    },false,true);
    const [begin]=add(eye,(x,y)=>color('#fff9ed').lerp(color('#b8b4ce'),.62*step(y,eyeY+.01,eyeY+.025)),surface.eye);
    const disk=grid(far?14:24,far?4:6,(u,v)=>{
      const x=anchor-s*.002+.0175*(.4+.6*eyes)*v*cos(tau*u),y=eyeY+.001+.022*eyes*v*sin(tau*u);
      return [x,y,lens(x,y)-.0012-.0018*(1-v*v)];
    },true);
    const [iris]=add(disk,(x,y,z,u,v)=>color('#342031').lerp(color(irisTone),(1-step(y,eyeY-.019,eyeY+.006))*step(v,.37,.64)*(1-step(v,.84,1))),surface.eye);
    for(const [ox,oy,r] of [[-.005,.008,.0044],[.007,-.009,.002]]) {
      const x=anchor-s*.002+ox,y=eyeY+oy;
      add(ellipsoid(x,y,lens(x,y)-.0032,r,r,.0014,far?6:10),'#ffffff',surface.eye);
    }
    const [lid,end]=add(grid(line,2,(u,v)=>{
      const t=u*2-1,x=anchor+t*(eyeWidth+.001);
      const y=eyeY+(rise+.001)*contour(t)+s*tilt*t+lash*(v-.4)*(.93+.28*s*t);
      return [x,y,lens(x,y)-.0013];
    },false,true),ink,surface.hair);
    const [,brow]=add(grid(far?8:16,2,(u,v)=>{
      const x=anchor+(u-.5)*.061;
      const y=.002+(.018-.009*thickness)*sin((u+.04*s)*PI)+s*tilt*2.4*(u-.5)+.011*thickness*(v-.5)*(.36+.76*Math.pow(sin(PI*u),.43));
      return [x,y,front(x,y)-.003];
    },false,true),espresso,surface.hair);
    let rim=brow;
    if(!far){
      // A fine lower rim follows the outer half of the lid.
      [,rim]=add(grid(12,1,(u,v)=>{
        const t=s*(.22+.77*u),x=anchor+t*eyeWidth;
        const y=eyeY+(.001-rise)*contour(t)+s*tilt*t+.002*(v-.45)*sin(PI*u);
        return [x,y,lens(x,y)-.0008];
      },false,s<0),color(skin).multiplyScalar(.45),surface.skin);
    }
    ranges.push({begin,iris,lid,end,brow,rim,eyeY,lens});
    if(!far && (accent==='freckles'||person.slot===2))for(const [a,b,r] of [[.081,-.087,.0018],[.091,-.079,.002],[.095,-.087,.0013]])
      add(ellipsoid(s*a,b,front(a,b)-.001,r,r,.001,10),'#bf674e',surface.skin);
  }
  const lips=[];
  const curl=[.002,.005,.006,.008,.007,.003,.009,.004,.006,.008,.003,.005][person.slot];
  const slant=[-.002,.002,.001,0,.001,0,0,.003,0,-.003,.001,.002][person.slot];
  for(const [k,c] of ['#7c3534','#fffbed','#692335','#ef786a'].entries()){
    const [start,end]=add(grid(line,1,(u,v)=>{
      const t=u*2-1,x=t*.032*width,y=-.112+curl*t*t+slant*t+(.5-v)*.0048*Math.pow(1-t*t,.42);
      const h=k===0?y:-.112+curl*t*t+slant*t;
      return [x,h,front(x,h)-.0025+(k===0?0:.0008)];
    },false),c,surface.eye);
    lips.push({k,start,end});
  }
  const hairStart=lips.at(-1).end;
  haircut(add,person,far);
  headwear(add,person,far);
  const g=finish(),p=g.attributes.position;
  // The closed mouth hides flat rows of teeth and tongue. Give them a
  // normal even at zero area, before the call morph unfolds those rows.
  for(const {start,end,k} of lips)if(k){
    for(let i=start;i<end;i++){
      const x=p.getX(i),y=p.getY(i);
      const n=vec(x/.149,(y+.016)/.172,-.82).normalize();
      g.attributes.normal.setXYZ(i,n.x,n.y,n.z);
    }
  }
  const target=name=>{
    const d=new T.BufferAttribute(new Float32Array(p.count*3),3);d.name=name;
    (g.morphAttributes.position??=[]).push(d);return d;
  };
  g.morphTargetsRelative=true;
  const blink=target('Blink'),look=target('Gaze'),smile=target('Smile'),call=target('Call');
  const sway=target('Sway');
  for(let i=hairStart;i<p.count;i++){
    if(g.attributes.finishData.getZ(i)!==surface.hair)continue;
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const tip=step(-y,.005,.21)*step(z,-.06,.132);
    const fore=step(-z,.12,.163)*(1-step(y,.055,.145));
    const lift=step(y,.135,.242);
    sway.setXYZ(i,.021*tip+.005*fore+.004*lift,.012*tip+.006*fore+.005*lift,.008*tip-.002*fore+.013*x*lift);
  }
  for(const {begin,iris,lid,end,brow,rim,eyeY,lens} of ranges) {
    for(let i=begin;i<lid;i++){
      const x=p.getX(i),y=p.getY(i);
      blink.setXYZ(i,0,eyeY-y,.012);
      // Follow the cornea on each side. A fixed depth offset buries the
      // outer edge of the iris in the sclera when the gaze shifts.
      if(i>=iris){
        const dx=.009;
        look.setXYZ(i,dx,0,.5*(lens(x+dx,y)-lens(x-dx,y)));
      }
      smile.setY(i,.23*Math.max(0,eyeY-.009-y));
    }
    for(let i=lid;i<end;i++){
      const u=(i-lid)%(line+1)*2/line-1;
      // Keep the lash winding front-facing as the eye shuts.
      const row=Math.floor((i-lid)/(line+1));
      const y=eyeY+.005*(1-u*u)+.0028*(row-1);
      blink.setXYZ(i,0,y-p.getY(i),front(p.getX(i),y)-.004-p.getZ(i));
      smile.setY(i,-.0018*(1-u*u));
    }
    for(let i=end;i<brow;i++){
      const x=abs(p.getX(i))-spacing;
      smile.setY(i,.004+.06*x+.002*person.brow);
      call.setY(i,.006-.09*x);
    }
    for(let i=brow;i<rim;i++){
      blink.setZ(i,.014);
      smile.setY(i,.23*Math.max(0,eyeY-.009-p.getY(i)));
    }
  }
  for(let i=0;i<faceEnd;i++){
    const x=p.getX(i),y=p.getY(i);
    smile.setY(i,.005*flush(x,y));
    call.setY(i,-.006*step(-y,.12,.175));
  }
  for(const {start,end,k} of lips)for(let i=start;i<end;i++){
    const x=p.getX(i),y=p.getY(i),u=x/(.032*width),t=u*u;
    const up=.008*t-.002;
    smile.setXYZ(i,.20*x,up,front(x*1.20,y+up)-front(x,y));
    const v=Math.floor((i-start)/(line+1));
    const h=[.011,.008,.001,-.012,-.019][k+v]*Math.max(0,1-t)**.67;
    call.setXYZ(i,-.09*x,h,front(.91*x,y+h)-front(x,y)-.0015);
  }
  // Apply the same jaw and cheek taper to the face and its moving features.
  for(let i=0;i<p.count;i++){
    const scale=1+(person.jaw-1)*(.44+.56*step(-p.getY(i),.041,.127));
    p.setX(i,p.getX(i)*scale);
    for(const d of g.morphAttributes.position)d.setX(i,d.getX(i)*scale);
  }
  bakeHeadShade(g,far?5:16);
  return g;
}
