import * as T from 'three';

// Render the boat pilot once, from the same mesh and palette used on the lake.
export function coachPortrait(renderer,head,canvas) {
  if(!head || !canvas)return;
  const scene=new T.Scene();
  scene.background=new T.Color(0x8ae9de);
  const light=new T.DirectionalLight(0xfff4e2,1.9);
  light.position.set(3,4,-5);
  const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const shirt=new T.Mesh(new T.SphereGeometry(1,16,8),new T.MeshLambertMaterial({color:0x027f99}));
  shirt.scale.set(.24,.14,.15);
  shirt.position.y=-.282;
  scene.add(new T.Mesh(head.geometry,material),shirt,new T.HemisphereLight(0xffffff,0xffefe8,2),light);
  const camera=new T.OrthographicCamera(-.258,.258,.258,-.258,.1,3);
  camera.position.set(.17,.025,-1);
  camera.lookAt(0,0,0);
  const n=canvas.width;
  const target=new T.WebGLRenderTarget(n,n,{colorSpace:T.SRGBColorSpace,samples:4});
  const previous=renderer.getRenderTarget();
  try {
    const data=new Uint8Array(n*n*4);
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.readRenderTargetPixels(target,0,0,n,n,data);
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(n,n);
    for(let y=0;y<n;y++)image.data.set(data.subarray(y*n*4,(y+1)*n*4),(n-y-1)*n*4);
    ctx.putImageData(image,0,0);
    canvas.dataset.ready='true';
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
    material.dispose();
    shirt.material.dispose();
    shirt.geometry.dispose();
  }
}
