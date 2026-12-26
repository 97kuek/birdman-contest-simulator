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
