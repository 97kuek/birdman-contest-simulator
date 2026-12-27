import {fingers,fingerTargets} from './hands.js';
import {lips,sculptFace} from './articulation.js';
import {faceTargets} from './movement.js';
import {tailor} from './fabric.js';
import {bakeHeadShade} from './occlusion.js';
// Local visual target for the wing carrier. Keep the production rig and contact points.
// Merge each joint once: no extra draw calls for face, piping, shoes or hair.
import * as T from 'three';
import {crewFinish,surface} from './surface.js';
import {jersey,leg,sleeve,rings,lock} from './tailoring.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const white='#fffcf1', shorts='#163656', ink='#251c2c';
const shirts={
  ryukai:['#12aebc','#096984','#ffbd22'], qx25:['#ffa325','#b64a19','#256aa8'],
  nagoya:['#008373','#10554c','#ffcf43'],
  ren:['#ea4944','#952736','#ffd866'], custom:['#ee693e','#ad3826','#005574'],
};
const skinTones=['#edaa7d','#f5bf96','#cb7850','#ae6047','#f2ae85','#d88d5d'];
const styles=['crop','bob','ponytail','band','curls','part','bun','spike','braid','fringe','pilot','driver'];
// The rig defines limb lengths. Only vary the cross sections, not the grips.
export function identity(slot,team='ryukai') {
  const offset={ryukai:0,qx25:4,ren:7,nagoya:9,custom:2}[team];
  const i=slot>=10 ? slot : (slot+offset)%10;
  const n=i+offset*3;
  const face=slot===10 ? {ryukai:10,qx25:2,ren:0,nagoya:3,custom:5}[team] : i;
  const [sea,deep,lemon]=shirts[team];
  const width=[1.15,.93,.9,1,1.08,.95,.86,1.13,.97,1.04,1,.98][i];
  return {sea,deep,lemon,style:styles[i],width,seed:n,
    jaw:[1.07,.95,.91,.98,1.05,.94,.99,1.04,.96,1.02,.96,1.1][face],
    hair:['#272233','#673d32','#322633','#362637','#542e29','#201b28','#643e35','#2b2634','#964b32','#422c34','#2d2332','#303b47'][i],
    skin:skinTones[[5,1,4,0,3,5,1,2,4,0,2,5][face]],
    glasses:[1,5,11].includes(face) && slot!==10,eyes:[.83,1.05,1.13,1,.9,.82,1.1,.86,1.07,.96,1,.87][face]};
}
const vec=(...xyz)=>new T.Vector3(...xyz);
export function sportKit(slot=3,team='ryukai') {
  // Only the outer carriers are confined to the wide transport shot. Keep
  // fingers, grips and joint names identical, drop subpixel stitching.
  const distant=slot===1 || (slot>=4 && slot<=9);
  const {sea,deep,lemon,hair,skin,style,seed,glasses,eyes,width,jaw}=identity(slot,team);
  const cocoa=new T.Color(hair).multiplyScalar(1.48);
  const peach=new T.Color(skin).lerp(new T.Color('#ad452c'),.36);
  const kit=new Map(), lids=[];
  const vertexCount=()=>parts.reduce((sum,g)=>sum+g.attributes.position.count,0);
  let parts=[],clothing=false;
  const iris=['#714431','#684334','#40525b','#834532'][seed%4],pupil='#191422';
  const materialFor=col=>col===skin||col===peach?surface.skin:
    col===hair||col===cocoa?surface.hair:clothing?surface.knit:
    col===iris||col===pupil||col===white?surface.eye:surface.shell;
  function paint(g,col,x=0,y=0,z=0,rx=0,ry=0,rz=0) {
    const kind=materialFor(col), {position,lockFlow,shade}=g.attributes;
    const data=new T.BufferAttribute(new Float32Array(position.count*3),3);
    for(let i=0;i<data.count;i++){
      const y=position.getY(i);
      const arc=position.getX(i)+.35*position.getZ(i)+.29*y;
      data.setXYZ(i,lockFlow?.getX(i)??arc*8,lockFlow?.getY(i)??y*6,kind);
    }
    g.setAttribute('finishData',data);
    g.deleteAttribute('lockFlow').deleteAttribute('shade').deleteAttribute('uv');
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
    const c=new T.Color(col), color=new T.BufferAttribute(new Float32Array(3*g.attributes.position.count),3);
    for(let i=0;i<color.count;i++) {
      const light=shade?.getX(i)??1;
      if(g.attributes.dye)c.fromBufferAttribute(g.attributes.dye,i);
      color.setXYZ(i,c.r*light,c.g*light,c.b*light);
    }
    g.deleteAttribute('dye').setAttribute('color',color);
    parts.push(g);
  }
  function oval(c,x,y,z,w,h,d,rz=0,ry=0,n=12) {
    if(distant) n=Math.min(12,Math.max(8,Math.round(n*.33)*2));
    paint(new T.SphereGeometry(1,n,Math.max(6,n/2)).scale(w,h,d),c,x,y,z,0,ry,rz);
  }
  function stroke(c,r,points) {
    paint(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>vec(...p))),8,r,6),c);
  }
  // Y, half width, half depth, Z centre. Profiles run from sole to crown.
  function form(color,sections,n=16,cut) {
    const pos=[],idx=[],shade=[];
    if(distant)n=Math.max(10,Math.round(n*.57));
    if(cut)sections=rings(sections,distant?.019:.009);
    if(color===skin && !clothing){
      const profile=new T.CatmullRomCurve3(sections.map(([y,w,d])=>vec(y,w,d)));
      const center=new T.CatmullRomCurve3(sections.map(([y,,,z=0])=>vec(y,z,0)));
      const count=distant?18:32;
      sections=profile.getPoints(count).map(({x,y,z},i)=>[x,y,z,center.getPoint(i/count).y]);
    }
    for (const [y,w,d,z=0] of sections) {
      const j=pos.length/3;
      for(let i=0;i<n;i++){
        const a=i*2*Math.PI/n;
        const [offset,light,drop=0]=cut?cut(a,y):[0,1];
        pos.push((w+offset)*Math.sin(a),y+drop,z+(d+offset)*Math.cos(a));
        shade.push(light);
        if(!j)continue;
        const u=j+i,v=j+(i+1)%n;
        idx.push(u-n,v-n,u,u,v-n,v);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    if(cut)g.setAttribute('shade',new T.Float32BufferAttribute(shade,1));
    g.setIndex(idx);
    g.computeVertexNormals();
    if(cut===jersey){
      // Dye and stitch directly on the shaped panels. Piping therefore
      // follows each pleat without floating over the shirt as the rig moves.
      const dye=new T.Color(), c=new T.Color(sea), dark=new T.Color(deep), stripe=new T.Color(white);
      const {position}=g.attributes, cols=[];
      for(let i=0;i<position.count;i++){
        const a=2*Math.PI*(i%n)/n, y=position.getY(i);
        const distance=Math.abs(Math.cos(a));
        const panel=.31+.18*Math.cos(6*y)-.16*Math.sin(11*y);
        const v=dye.copy(c).lerp(dark,1-T.MathUtils.smoothstep(distance-panel,-.05,.05));
        const seam=Math.abs(distance-.704);
        if(y>.31)v.lerp(stripe,.67*(1-T.MathUtils.smoothstep(seam,.008,.051))*T.MathUtils.smoothstep(y,.31,.415));
        if(y<.052)v.lerp(dark,1-T.MathUtils.smoothstep(y,.04,.05));
        cols.push(v.r,v.g,v.b);
      }
      g.setAttribute('dye',new T.Float32BufferAttribute(cols,3));
    }
    paint(g,color);
  }
  function joint(name) {
    const g=mergeGeometries(parts);
    if(name!=='Head' && !name.endsWith('End')){
      const w=name==='Torso' ? 1+(width-1)*.66 : width;
      g.scale(w,1,w);
    }
    // Bake the shadow under the fringe and the fold at the collar once.
    // The rig still receives the wing's moving shadow in the game.
    const {position,color,finishData}=g.attributes;
    for(let j=0;j<position.count;j++){
      const y=position.getY(j),z=position.getZ(j);
      const x=Math.abs(position.getX(j));
      const face=name==='Head' && finishData.getZ(j)===surface.skin && z<-.055;
      if(face){
        const blush=Math.exp(-(((x-.088)/.034)**2+((y+.052)/.023)**2));
        const eyeShade=Math.exp(-(((x-.05)/.033)**2+((y-.013)/.018)**2));
        color.setY(j,color.getY(j)*(1-.11*blush-.19*eyeShade));
        color.setZ(j,color.getZ(j)*(1-.08*blush-.13*eyeShade));
      }
      const underHair=face && y>.005 && y<.065;
      const collar=name==='Torso' && y>.43;
      const occlusion=underHair ? .21*Math.sin((y-.005)*Math.PI/.06) :
        collar ? .26*T.MathUtils.smoothstep(y,.43,.52) : 0;
      const contact=name.endsWith('ArmUpper')?.25*Math.exp(-(((y+.18)/.026)**2)):
        name.endsWith('LegUpper')?.31*Math.exp(-(((y+.264)/.035)**2)):0;
      // Local contact under the chin and inside cuffs is smaller than a
      // texel in the moving sun shadow. Bake it in the joint's own space.
      const chin=name==='Torso'?.49*T.MathUtils.smoothstep(y,.412,.51)*
        (1-T.MathUtils.smoothstep(x,.047,.16))*T.MathUtils.smoothstep(-z,.012,.097):0;
      const v=(1-occlusion-contact)*(1-chin);
      color.setXYZ(j,color.getX(j)*v,color.getY(j)*v,color.getZ(j)*v);
    }
    kit.set(name,g);
    parts=[];
  }
  // Squared-off cheeks and a broad forehead keep expressions readable at a distance.
  form(skin,[[-.139,.001,.001,-.054],[-.134,.044,.053,-.046],[-.114,.087,.091,-.035],
    [-.079,.120,.119,-.02],[-.046,.135,.132,-.008],[.018,.139,.138],
    [.078,.127,.133],[.12,.096,.113],[.148,.002,.002]],48);
  sculptFace(parts[0],seed);
  const mouth=vertexCount(), lip=lips(seed);
  paint(lip.mesh,'#682e32');
  if(glasses)stroke(ink,.004,[[-.02,-.016,-.157],[0,-.012,-.16],[.02,-.016,-.157]]);
  for(const s of [-1,1]) {
    oval(skin,s*.134,-.026,.001,.026,.036,.026);
    oval(peach,s*.144,-.024,-.014,.014,.021,.009);
    const start=vertexCount();
    oval('#fff5dd',s*.052,-.018,-.13,.022,.032*eyes,.008,0,-s*.38,16);
    const pupilStart=vertexCount();
    oval(iris,s*.051,-.016,-.135,.016,.027*eyes,.007,0,-s*.38,20);
    oval(pupil,s*.051,-.013,-.137,.0117,.019*eyes,.007,0,-s*.38,20);
    oval(white,s*.051-.004,-.005,-.144,.0052,.0056,.0026);
    oval(white,s*.051+.004,-.024,-.143,.0021,.0021,.0015);
    const lid=vertexCount();
    stroke(ink,.0026,[[s*.032,-.012+.012*eyes,-.138],[s*.051,-.018+.032*eyes,-.134],[s*.073,-.014+.011*eyes,-.121]]);
    const end=vertexCount();
    const brow=(seed%3-1)*.004;
    stroke(hair,.004+(seed%3)*.0013,[[s*.031,.026+brow,-.138],[s*.054,.033,-.13],[s*.078,.03-brow,-.114]]);
    lids.push([start,pupilStart,lid,end,vertexCount()]);
    if(glasses){
      paint(new T.TorusGeometry(.039,.004,6,24),ink,s*.056,-.018,-.146,0,-s*.32);
      stroke(ink,.004,[[s*.092,-.016,-.132],[s*.122,-.01,-.073],[s*.137,.002,-.003]]);
    }
    if(seed%4===2)for(let j=0;j<3;j++)
      oval(peach,s*(.062+j*.009),-.054+(j%2)*.006,-.124+j*.005,.0022,.0022,.002);
  }
  // Sculpted swept locks above a two-colour woven team band.
  if(style!=='pilot' && style!=='driver')oval(hair,0,.059,.044,.155,.143,.135,0,0,22);
  oval(hair,0,.01,.087,.139,.112,.086);
  for(const s of [-1,1]) {
    oval(hair,s*.13,.045,-.02,.022,.068,.062,s*.13);
    if(style!=='pilot' && style!=='driver')oval(hair,s*.11,.112,0,.05,.086,.116,s*.27);
  }
  if(style==='band') {
    form(lemon,[[.047,.141,.141],[.052,.147,.146],[.083,.149,.151],[.089,.141,.146]],32);
    form(white,[[.056,.148,.147],[.063,.149,.149]],32);
    // The carry camera is behind the crew. Wrap the band around the hair, too.
    form(lemon,[[.04,.144,.151,.023],[.048,.155,.165,.025],[.08,.155,.166,.025],[.088,.149,.155,.023]],32);
    form(white,[[.054,.156,.167,.025],[.061,.156,.167,.025]],32);
    oval(hair,0,.143,-.027,.155,.07,.132,.05,.02,24);
    oval(cocoa,-.032,.158,-.089,.124,.061,.077,.34,-.12,20);
    oval(hair,-.058,.127,-.117,.102,.04,.043,.37,-.17,18);
    oval(cocoa,.087,.128,-.089,.076,.040,.056,-.7,.32,16);
    oval(cocoa,.027,.191,-.036,.072,.037,.068,.28);
  } else if(style==='pilot'){
    // Open-face helmet, different shell and centre stripe for each team.
    oval(deep,0,.053,.044,.175,.17,.165,0,0,24);
    form(sea,[[.044,.165,.168,.012],[.063,.181,.187,.012],[.129,.168,.176,.019],
      [.184,.124,.14,.023],[.209,.077,.09,.029],[.222,0,0,.033]],32);
    form(white,[[.052,.176,.182,.012],[.063,.182,.189,.012]],32);
    for(const s of [-1,1]){
      oval(sea,s*.149,-.013,.016,.035,.083,.076);
      oval(lemon,s*.177,-.013,.016,.013,.048,.045);
      stroke(ink,.01,[[s*.144,-.014,-.04],[s*.107,-.098,-.082],[s*.06,-.134,-.084],[0,-.143,-.079]]);
      stroke(lemon,.009,[[s*.029,.067,-.174],[s*.03,.154,-.139],[s*.031,.211,-.046],[s*.026,.217,.07],[s*.024,.173,.174]]);
      oval(hair,s*.072,.043,-.114,.059,.016,.025,s*.12+(seed%4-1)*.09);
    }
  } else {
    if(style!=='driver')oval(hair,0,.103,-.038,.153,.093,.123,0,0,20);
    const flip=seed%2?1:-1;
    if(style==='driver') {
      oval(deep,0,.113,.014,.173,.105,.185,0,0,32);
      oval(sea,0,.062,-.137,.171,.018,.11,0,0,32);
      oval(lemon,0,.211,.014,.018,.009,.018);
      for(const s of [-1,1])stroke(sea,.0025,[[s*.115,.068,-.102],[s*.089,.154,-.128],[s*.052,.195,-.086],[0,.218,.014]]);
    } else if(style==='curls' && !distant) {
      // Staggered, tapered locks sweep away from the temple. The forehead
      // stays clear of the brows during the spoken launch call.
      for(let j=-5;j<=5;j++){
        const t=j/5,x=.124*t,depth=.080*t*t;
        const top=.203-.051*t*t+.013*Math.cos(8*t);
        const fall=.058+.023*Math.sin(5*t+.57)-.021*t*t;
        paint(lock([[x*.61,top-.044,.028],
          [x*.83-.021,top,-.064+depth*.65],
          [x+.004,top-.043,-.145+depth],
          [x+.02,fall,-.15+depth]],.033+.005*Math.cos(j),.027),j%3?hair:cocoa);
      }
    } else if(style==='curls'||style==='crop'||style==='spike') {
      for(let i=0;i<14;i++){
        const a=i*Math.PI/7;
        const spike=style==='spike',crop=style==='crop';
        oval(i%3===0?cocoa:hair,.118*Math.sin(a),.117+.014*Math.sin(i*7),.112*Math.cos(a),
          crop ? .036 : .047,spike ? .087 : crop ? .051 : .059,.048,spike ? -.58 : .07*Math.sin(a));
      }
    } else {
      const fringe=style==='fringe'||style==='bob';
      if(style==='bob') for(const s of [-1,1])oval(hair,.127*s,-.027,.017,.039,.124,.113,.04*s);
      if(style==='part')oval(hair,.08,.057,-.105,.085,.036,.039,-.57,.25);
      if(style==='braid')oval(lemon,.134,.054,-.083,.013,.048,.017,.54);
      if(style==='bun')form(lemon,[[.045,.15,.143],[.06,.157,.148]],28);
      if(distant)for(let i=-2;i<=2;i++)oval(i===0?cocoa:hair,i*.049,.109-(fringe ? .011 : 0),-.119+.012*i*i,
        .047,.067-.008*Math.cos(2*i),.043,flip*(fringe ? .14 : .84),-.12*i);
      if(style==='bob'||style==='braid'){
        for(const s of [-1,1])oval(hair,s*.12,-.008,.052,.041,.13,.096,.13*s);
      }
      if(style==='ponytail'||style==='bun'||style==='braid'){
        oval(lemon,0,.099,.169,.058,.052,.038);
        if(style==='bun')oval(cocoa,.077,.144,.189,.078,.071,.077);
        if(style==='ponytail')oval(hair,.104,.038,.182,.064,.141,.057,.47);
        if(style==='braid')for(let j=0;j<5;j++)oval(j===4?lemon:hair,.015*Math.sin(j*2),.066-j*.047,.19,.04,.043,.047);
      }
    }
  }
  if(!['pilot','driver','crop','curls'].includes(style)){
    const band=style==='band',sweep=seed%2?1:-1;
    const strands=distant?2:4;
    for(let j=-strands;j<=strands;j++){
      const u=j/strands, edge=u*u, start=.111*u;
      const drop=band?.087+.022*edge:.035+.015*Math.sin(j*2.2+seed)+.012*edge;
      const bend=sweep*(style==='bob'||style==='fringe'?.015:.055)*(1-.39*edge);
      paint(lock([[start-bend,.182-.024*edge,-.057],
        [start-.6*bend,.158-.021*edge,-.136+.055*edge],
        [start+.3*bend,.111-.009*edge,-.151+.049*edge],
        [start+bend,drop,-.146+.045*edge]],.032,.018),j%3?hair:cocoa);
    }
  }
  joint('Head');
  clothing=true;
  // Keep the brow and hair below the supporting palms throughout the stride.
  kit.get('Head').scale(jaw,.93,.98).translate(0,-.034,.008);
  bakeHeadShade(kit.get('Head'),distant?8:20);
  faceTargets(kit.get('Head'),lids,mouth,lip,jaw);
  form(shorts,[[-.119,0,0],[-.107,.123,.085],[-.053,.174,.121],[.015,.164,.116],[.05,0,0]]);
  oval(skin,0,.521,-.008,.072,.105,.073);
  form(sea,[[.012,.14,.108],[.02,.176,.13],[.043,.18,.133],[.107,.158,.114],[.206,.15,.108],[.343,.179,.125],[.426,.209,.124],[.47,.192,.106],[.506,.098,.084],[.512,.078,.076],[.51,0,0]],40,jersey);
  form(deep,[[.01,.165,.122],[.015,.179,.135],[.024,.181,.136]],40);
  // Bias-cut collar with an inset facing, curved down to the sternum.
  function collar(depth){
    return a=>{
      const front=Math.max(0,-Math.cos(a));
      return [front**4*depth,.83+.17*Math.abs(Math.cos(a)),-.034*front**5];
    };
  }
  form(deep,[[.488,.14,.102],[.495,.135,.101],[.509,.095,.092],[.515,.07,.073]],48,collar(.017));
  form(white,[[.499,.126,.101],[.504,.115,.1],[.51,.098,.093]],48,collar(.019));
  form(sea,[[.51,.101,.091],[.517,.082,.081],[.519,.068,.076]],48,collar(.017));
  // Wing pennant on the left chest.
  stroke(white,.006,[[.039,.392,-.125],[.077,.38,-.12],[.119,.401,-.106]]);
  stroke(lemon,.005,[[.064,.366,-.119],[.082,.36,-.113],[.098,.373,-.107]]);
  for(const s of [-1,1]) {
    stroke(white,.008,[[0,.32,.124],[s*.055,.342,.12],[s*.099,.365,.108],[s*.141,.388,.084]]);
    stroke(lemon,.005,[[0,.291,.122],[s*.044,.308,.122],[s*.083,.326,.112]]);
  }
  joint('Torso');
  for (const s of [-1,1]) {
    const prefix=s<0?'L_':'R_';
    form(skin,[[-.361,0,0],[-.354,.027,.027],[-.338,.044,.043],[-.313,.049,.048],[-.277,.047,.049],[-.23,.055,.06],[-.116,.064,.067]]);
    form(sea,[[-.17,.067,.07],[-.16,.082,.085],[-.098,.082,.087],[-.068,.079,.083],[-.045,.077,.082],[-.026,.079,.082],[.006,.075,.081],[.027,.065,.071],[.048,.044,.052],[.058,0,0]],24,sleeve);
    form(deep,[[-.18,.066,.07],[-.176,.083,.088],[-.155,.084,.089]]);
    form(white,[[-.163,.085,.09],[-.151,.085,.09]]);
    // High contrast sleeves make the support arms readable below the wing.
    form(lemon,[[-.15,.085,.09],[-.108,.087,.092]]);
    joint(prefix+'ArmUpper');
    form(skin,[[-.31,.027,.03],[-.285,.036,.037],[-.211,.038,.04],[-.107,.052,.056],[-.066,.054,.056],[-.032,.049,.051],[0,.048,.047],[.021,.043,.041],[.038,.029,.028],[.046,0,0]]);
    form(s<0?lemon:deep,[[-.268,.039,.041],[-.264,.042,.044],[-.216,.043,.046],[-.209,.038,.041]]);
    joint(prefix+'ArmLower');
    // Taper the wrist into the thenar pad. Keep the swept digits last.
    oval(skin,0,0,-.023,.044,.025,.048);
    oval(skin,-s*.018,-.009,-.021,.025,.02,.036,0,s*.32);
    paint(fingers(s),skin);
    joint(prefix+'ArmEnd');
    fingerTargets(kit.get(prefix+'ArmEnd'),s);
    form(skin,[[-.467,0,0],[-.445,.045,.05],[-.414,.061,.064],[-.336,.068,.072],[-.193,.084,.095]]);
    form(shorts,[[-.267,0,0],[-.267,.089,.098],[-.26,.098,.109],[-.158,.104,.114],[-.062,.099,.121],[.028,.083,.097],[.049,0,0]],24,leg);
    stroke(sea,.011,[[s*.095,-.064,0],[s*.104,-.163,0],[s*.096,-.25,0]]);
    form('#294968',[[-.268,.088,.099],[-.261,.101,.112],[-.242,.103,.114]]);
    joint(prefix+'LegUpper');
    form(skin,[[-.305,.042,.046],[-.25,.047,.052,.004],[-.153,.061,.073,.009],[-.081,.064,.069,.006],[.005,.058,.062],[.041,.039,.041],[.046,0,0]]);
    form(white,[[-.421,.044,.043],[-.312,.048,.05],[-.238,.055,.061],[-.229,.05,.055]]);
    form(deep,[[-.268,.055,.06],[-.249,.056,.062]]);
    joint(prefix+'LegLower');
    form(deep,[[-.078,0,0],[-.077,.065,.133,-.046],[-.065,.076,.146,-.047]]);
    form(white,[[-.068,.076,.147,-.047],[-.05,.078,.15,-.046],[-.019,.076,.145,-.045],[.012,.068,.116,-.021],[.042,.061,.084,.004],[.05,.039,.057,.007],[.053,0,0]]);
    oval(sea,s*.065,-.021,-.029,.011,.026,.074,.01,.12*s);
    oval(lemon,0,.007,.078,.055,.032,.021);
    form('#c0d6dd',[[-.066,.077,.147,-.047],[-.053,.079,.151,-.046],[-.047,.079,.148,-.046]],24);
    oval(deep,0,.017,-.097,.042,.014,.064,0,0,20);
    if(!distant)for (const j of [0,1,2]) {
      const y=.039-j*.006,z=-.072-j*.023;
      stroke(white,.0035,[[-.034,y-.012,z],[0,y,z-.007],[.034,y-.012,z]]);
    }
    // Heel counter, outsole and vented mesh overlays.
    if(!distant)for(const side of [-1,1]){
      stroke(deep,.004,[[side*.069,-.038,.015],[side*.073,-.031,-.043],[side*.058,-.012,-.107]]);
      for(let i=0;i<3;i++)oval(deep,side*.073,-.017,-.025-i*.014,.003,.004,.004);
    }
    joint(prefix+'LegEnd');
  }
  tailor(kit);
  return kit;
}

const kits=new Map();
export function outfit(id,team='ryukai') {
  const key=team+id;
  if(!kits.has(key))kits.set(key,sportKit(id,team));
  return kits.get(key);
}
export function dressCarrier(members,team) {
  const kit=outfit(3,team);
  members[3].root.traverse(p=>{if(p.isMesh){p.geometry=kit.get(p.name);p.material=crewFinish;p.updateMorphTargets();}});
}
