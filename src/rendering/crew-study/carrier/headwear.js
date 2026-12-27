import {surface} from '../surface.js';
import {grid,ellipsoid,piping,color,mix,sin,cos,PI,tau} from './mesh.js';

export function headwear(add,person,far){
  const {style,mint,sea,navy,accent}=person;
  const n=far?16:36;
  const trim='#fff7e2',amber='#ffb835',shell=surface.shell;
  if(style==='helmet'){
    // Clearance at the brow, wrap down over the occiput.
    const cap=(u,v,extra=0)=>{
      const a=tau*u,f=cos(a),t=mix(.095+.394*f,PI/2,v);
      return [-(.178+extra)*sin(a)*cos(t),.005+(.219+extra)*sin(t),-(.197+extra)*f*cos(t)];
    };
    add(grid(n,far?7:14,(u,v)=>cap(u,v)),sea,shell);
    add(grid(n,3,(u,v)=>{
      const [x,y,z]=cap(u,0);
      return [x*(1-.24*v),y-.012*sin(PI*v),z*(1-.24*v)];
    },true,true),navy,shell);
    for(const [lo,hi,c] of [[0,.07,navy],[.07,.101,trim]])
      add(grid(n,1,(u,v)=>cap(u,mix(lo,hi,v),.001)),c,shell);
    for(const s of [-1,1]){
      add(grid(3,14,(u,v)=>cap((.031+.048*u)*s,v,.002),false,s<0),mint,shell);
      add(ellipsoid(.155*s,-.053,.012,.038,.066,.062,far?8:16),navy,shell);
      add(ellipsoid(.18*s,-.048,.012,.019,.045,.046,far?8:16),sea,shell);
      add(ellipsoid(.196*s,-.048,.012,.006,.023,.024,far?8:12),amber,shell);
      add(piping([[s*.15,-.074,.005],[s*.125,-.131,-.021],[s*.084,-.167,-.04],[0,-.19,-.049]],.008,5),navy);
      if(!far)for(let j=0;j<3;j++){
        const h=.065+.028*j;
        add(grid(3,8,(u,v)=>cap(s*(.156+.015*u),h+.21*v,.002),false,s<0),navy,shell);
      }
    }
  }
  if(style==='cap'){
    add(grid(n,10,(u,v)=>{
      const a=u*tau,t=mix(.11+.14*cos(a),PI/2,v);
      return [-.177*sin(a)*cos(t),.017+.197*sin(t),-.184*cos(a)*cos(t)];
    }),navy);
    function brim(u,v,dy=0){
      const a=(u-.5)*2.49;
      return [-.184*sin(a)*(1-.13*v**4),.073-v*.025-.022*sin(a)**2+dy,-.158*cos(a)-.114*v*cos(a)];
    }
    add(grid(26,5,(u,v)=>brim(u,v),false,true),sea,shell);
    add(grid(26,5,(u,v)=>brim(u,v,-.011),false),navy,shell);
    add(grid(26,1,(u,v)=>brim(u,1,-.011*v),false),mint,shell);
    add(grid(n,2,(u,v)=>{
      const a=u*tau,t=.11+.14*cos(a);
      return [-.177*sin(a)*cos(t)*(1-.28*v),.017+.197*sin(t)-.012*v,-.184*cos(a)*cos(t)*(1-.28*v)];
    },true,true),navy,shell);
    // Short flexible boom, foam windscreen and ear pad on the lake guide.
    add(ellipsoid(-.163,-.048,-.012,.031,.048,.038,12),navy,shell);
    add(piping([[-.17,-.058,-.031],[-.171,-.107,-.083],[-.134,-.128,-.136],[-.077,-.134,-.168]],.006,6),navy,shell);
    add(ellipsoid(-.073,-.134,-.17,.025,.014,.015,10),'#303548',shell);
    add(ellipsoid(0,.128,-.153,.029,.025,.012,12),trim);
  }
  if(accent==='specs'||accent==='shades'){
    const shades=accent==='shades';
    for(const s of [-1,1]){
      const x=s*person.spacing;
      const point=(u,v)=>[x+.043*cos(tau*u)*v,-.045+.037*sin(tau*u)*v,-.174+s*.013*cos(tau*u)*v];
      const ring=Array.from({length:25},(_,i)=>point(i/24,1));
      add(piping(ring,.0038,5),navy,shell);
      if(shades)add(grid(24,3,point),(x,y)=>color('#15418c').lerp(color('#4ea4f6'),Math.min(1,Math.max(0,(-y-.012)*15))),shell);
      add(piping([[s*.099,-.045,-.161],[s*.134,-.039,-.103],[s*.147,-.032,-.014]],.0045,5),navy,shell);
    }
    add(piping([[-.015,-.045,-.187],[0,-.041,-.184],[.015,-.045,-.187]],.004,5),navy,shell);
  }
}
