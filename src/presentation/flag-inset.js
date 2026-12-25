// Nose-up inset. Rotate the viewing plane about the wind axis to keep both
// hems visible, even with a headwind that would hide the cloth edge-on.
export function createFlagInset(canvas) {
  const ctx=canvas.getContext('2d');
  const sectors=['正面','右前','右','右後ろ','後ろ','左後ろ','左','左前'];
  const scale=canvas.width/240;
  ctx.setTransform(scale,0,0,scale,120*scale,120*scale);
  const metal=ctx.createLinearGradient(-5,0,5,0);
  ['#344453','#a7b7bf','#fff','#8396a6','#314151'].forEach((c,i)=>metal.addColorStop(i/4,c));
  const edge=ctx.createRadialGradient(0,0,98,0,0,120);
  edge.addColorStop(0,'#06182700'); edge.addColorStop(1,'#04152380');
  const top=[],bottom=[];
  function hem(line) {
    ctx.beginPath();
    for (const p of line) ctx.lineTo(p.x,p.y);
    ctx.stroke();
  }
  function panel(a,b,c,d) {
    ctx.beginPath();
    ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.lineTo(c.x,c.y); ctx.lineTo(d.x,d.y);
    ctx.closePath();
  }
  return function draw(visible,{points,strips,stripColors,poleHeight},wind,heading) {
    if (canvas.hidden !== !visible) canvas.hidden=!visible;
    if (!visible) return;
    const cos=Math.cos(heading), sin=Math.sin(heading), cross=wind.crosswind??0;
    const x=-cross*cos+wind.headwind*sin, y=cross*sin+wind.headwind*cos;
    const speed=Math.hypot(x,y);
    const from=Math.round(Math.atan2(-x,y)*4/Math.PI);
    const calm=speed<.05;
    const label=calm?'風見旗、無風':'風見旗、'+sectors[(from+8)%8]+'からの風。上が機首方向';
    if (canvas.getAttribute('aria-label')!==label) canvas.setAttribute('aria-label',label);
    ctx.clearRect(-120,-120,240,240);
    ctx.fillStyle=edge; ctx.fillRect(-120,-120,240,240);
    ctx.save();
    ctx.strokeStyle='#e5f4ff98'; ctx.lineWidth=2;
    for (let i=1;i<16;i++) {
      ctx.rotate(Math.PI/8);
      ctx.beginPath();ctx.moveTo(0,-114);ctx.lineTo(0,i%4?-110:-103);ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle='#fff';
    ctx.beginPath();ctx.moveTo(0,-115);ctx.lineTo(10,-100);ctx.lineTo(0,-104);ctx.lineTo(-10,-100);ctx.fill();

    const direction=calm?0:Math.atan2(y,x);
    const bearing=Math.atan2(wind.headwind,-cross);
    const alongX=Math.cos(bearing),alongZ=Math.sin(bearing);
    ctx.save();
    ctx.rotate(direction);
    // Leave the centreline of the fabric on the true bearing. Gravity
    // shortens the visible span, but must not read as a crosswind.
    const exposure=speed/Math.hypot(speed,.56);
    ctx.translate(-36*exposure,0);
    // The mast and halyard are seen obliquely from above.
    ctx.fillStyle=metal;ctx.fillRect(-5,-25,10,148);
    ctx.strokeStyle='#e4dfc3bb';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.moveTo(-9,-17);ctx.lineTo(-9,119);ctx.stroke();
    for (const v of [-23,20,60,99]) {
      ctx.fillStyle='#243340';ctx.fillRect(-7,v,14,5);
      ctx.fillStyle='#d6e2e6';ctx.fillRect(-7,v,14,1.5);
    }
    ctx.fillStyle='#e4eef3';ctx.beginPath();ctx.ellipse(0,-25,6,3,0,0,Math.PI*2);ctx.fill();
    for (let i=0;i<=strips;i++) {
      for (const line of [top,bottom]) {
        const j=line===top?i:i+strips+1;
        const along=points.getX(j)*alongX+points.getZ(j)*alongZ;
        const normal=points.getX(j)*alongZ-points.getZ(j)*alongX;
        const drop=poleHeight-points.getY(j);
        const p=line[i]??={};
        const centreDrop=poleHeight-(points.getY(i)+points.getY(i+strips+1))/2;
        p.x=5+along*72;
        p.y=(drop-centreDrop)*56+normal*48+(centreDrop-.36)*(1-exposure)**3*38;
        p.depth=normal*42-drop*31;
      }
    }
    ctx.lineWidth=1.6;
    for (let i=1;i<=strips;i++) {
      const a=top[i-1],b=top[i],c=bottom[i],d=bottom[i-1];
      panel(a,b,c,d);
      ctx.fillStyle=ctx.strokeStyle=stripColors[i];
      ctx.stroke();ctx.fill();
      const light=ctx.createLinearGradient(a.x,a.y,d.x,d.y);
      const shade=(p,q)=> {
        const slope=(q.depth-p.depth)/Math.max(1,q.x-p.x);
        return slope>0?'rgba(255,252,210,'+Math.min(.52,.58*slope)+')':
          'rgba(59,17,5,'+Math.min(.57,-.68*slope)+')';
      };
      light.addColorStop(0,shade(a,b));light.addColorStop(1,shade(d,c));
      ctx.fillStyle=ctx.strokeStyle=light;ctx.stroke();ctx.fill();
    }
    ctx.lineWidth=1.5;
    ctx.strokeStyle='#fff6c9bd';hem(top);
    ctx.strokeStyle='#6125029e';hem(bottom);
    ctx.fillStyle='#fff5cb';ctx.fillRect(4,-20,4,40);
    for (const v of [-17,17]) {
      ctx.fillStyle='#4b392b';ctx.beginPath();ctx.arc(6,v,1.8,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  };
}
