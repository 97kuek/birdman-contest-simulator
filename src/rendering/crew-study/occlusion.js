import * as T from 'three';

// Bake diffuse visibility into the merged head, including the spaces
// between locks, glasses, brow, ears and helmet. Only the head is rigid.
// A small orthographic depth buffer is reused for each sky direction.
// No render targets, texture lookups or skinning work at playback time.
export function bakeHeadShade(g,directions=20) {
  const {position,normal,color}=g.attributes;
  const count=position.count, indices=g.index.array;
  // Reserve a texel for rounding at either edge, including tied hair.
  let radiusSq=0;
  for(let i=0;i<count;i++){
    radiusSq=Math.max(radiusSq,position.getX(i)**2+position.getY(i)**2+position.getZ(i)**2);
  }
  const size=64,scale=Math.min(size/.68,(size/2-1)/Math.sqrt(radiusSq));
  const depth=new Float32Array(size*size);
  const u=new Float32Array(count), v=new Float32Array(count), z=new Float32Array(count);
  const weight=new Float32Array(count), shadow=new Float32Array(count);
  const ray=new T.Vector3(), right=new T.Vector3(), up=new T.Vector3(), point=new T.Vector3();
  for(let s=0;s<directions;s++){
    const h=(s+.5)*2/directions-1, r=Math.sqrt(1-h*h);
    ray.set(r*Math.cos(s*2.39996),h,r*Math.sin(s*2.39996));
    right.crossVectors(ray,T.Object3D.DEFAULT_UP).normalize();
    up.crossVectors(right,ray);
    depth.fill(-1);
    for(let i=0;i<count;i++){
      point.fromBufferAttribute(position,i);
      u[i]=point.dot(right)*scale+size/2;
      v[i]=point.dot(up)*scale+size/2;
      z[i]=point.dot(ray);
    }
    for(let j=0;j<indices.length;j+=3){
      const a=indices[j],b=indices[j+1],c=indices[j+2];
      const ax=u[a],ay=v[a],bx=u[b]-ax,by=v[b]-ay,cx=u[c]-ax,cy=v[c]-ay;
      const area=bx*cy-by*cx;
      if(Math.abs(area)<.001)continue;
      const left=Math.ceil(Math.min(ax,u[b],u[c])),top=Math.ceil(Math.min(ay,v[b],v[c]));
      const bottom=Math.max(ay,v[b],v[c]),end=Math.max(ax,u[b],u[c]);
      for(let y=top;y<=bottom;y++)for(let x=left;x<=end;x++){
        const f=((x-ax)*cy-(y-ay)*cx)/area, t=((y-ay)*bx-(x-ax)*by)/area;
        if(f<0||t<0||f+t>1)continue;
        const index=y*size+x;
        depth[index]=Math.max(depth[index],z[a]*(1-f-t)+z[b]*f+z[c]*t);
      }
    }
    for(let i=0;i<count;i++){
      const cosine=point.fromBufferAttribute(normal,i).dot(ray);
      if(cosine<=0)continue;
      const delta=depth[Math.round(v[i])*size+Math.round(u[i])]-z[i];
      const w=cosine*(1+.36*h);
      weight[i]+=w;
      shadow[i]+=w*T.MathUtils.smoothstep(delta*cosine,.004,.018);
    }
  }
  // Diffuse the discrete samples along surface edges, never between parts.
  const sum=new Float32Array(count), degree=new Uint16Array(count);
  for(let i=0;i<count;i++)shadow[i]/=weight[i]||1;
  for(let j=0;j<indices.length;j+=3){
    for(let k=0;k<3;k++){
      const a=indices[j+k];
      sum[a]+=shadow[indices[j+(k+1)%3]]+shadow[indices[j+(k+2)%3]];
      degree[a]+=2;
    }
  }
  for(let i=0;i<count;i++){
    const amount=.58*shadow[i]+.42*sum[i]/(degree[i]||1);
    color.setXYZ(i,color.getX(i)*(1-.55*amount),color.getY(i)*(1-.62*amount),color.getZ(i)*(1-.65*amount));
  }
}
