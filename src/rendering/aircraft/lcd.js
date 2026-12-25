// Seven independent electrodes per digit. Keep the decimal at a fixed location
// so a crossing of 10 m/s never shifts the units column.
const masks = [0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f];
const segments = [[0,0,0],[52,0,1],[52,50,1],[0,100,0],[0,50,1],[0,0,1],[0,50,0]];

export function readout(ctx, value, x, y, scale, ink, inactive) {
  const digits = value.padStart(4,' ');
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(scale,scale);
  ctx.transform(1,0,-.055,1,3,0);
  for (const [i,left] of [[0,-105],[1,-32],[3,56]]) {
    const mask = masks[digits[i]] ?? 0;
    for (const [bit,[dx,dy,vertical]] of segments.entries()) {
      ctx.save();
      ctx.translate(left+dx,dy);
      if (vertical) ctx.rotate(Math.PI/2);
      const end = vertical ? 48 : 50;
      ctx.fillStyle = mask & (1<<bit) ? ink : inactive;
      ctx.beginPath();
      ctx.moveTo(2,0); ctx.lineTo(9,-7); ctx.lineTo(end-7,-7);
      ctx.lineTo(end,0); ctx.lineTo(end-7,7); ctx.lineTo(9,7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.fillStyle=ink;
  ctx.fillRect(33,88,14,14);
  ctx.restore();
}

// The lip of the housing shadows the backplate. Specular light comes from
// the scene's actual environment probe via the material on the glass.
export function recess(ctx, w, h) {
  const shade = ctx.createLinearGradient(0,0,0,h);
  shade.addColorStop(0,'#000b');
  shade.addColorStop(.045,'#17231212');
  shade.addColorStop(.35,'#ffffff08');
  shade.addColorStop(1,'#121e2830');
  ctx.fillStyle = shade;
  ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#0c181d80';
  ctx.lineWidth=5;
  ctx.strokeRect(0,0,w,h);
}
