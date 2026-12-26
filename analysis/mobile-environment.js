import { FloatType } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

// Prefilter in linear light before encoding a single phone-sized RGBE mip.
// Emit literal Radiance scanlines so the same loader can handle both files.
export function mobileEnvironment(source) {
  const hdr=new HDRLoader().setDataType(FloatType).parse(
    source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength));
  const width=256, height=128, k=hdr.width/width;
  if (!Number.isInteger(k)||hdr.height!==height*k) throw Error('Unexpected workshop HDR size');
  const header=Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y '+height+' +X '+width+'\n');
  const bytes=Buffer.alloc(height*(4+4*(width+2)));
  let cursor=0;
  const row=Buffer.alloc(4*width);
  for(let y=0;y<height;y++) {
    for(let x=0;x<width;x++) {
      let r=0,g=0,b=0;
      for(let j=0;j<k;j++) for(let i=0;i<k;i++) {
        const p=4*((k*y+j)*hdr.width+k*x+i);
        r+=hdr.data[p];g+=hdr.data[p+1];b+=hdr.data[p+2];
      }
      const peak=Math.max(r,g,b)/(k*k);
      const exponent=peak>0?Math.ceil(Math.log2(peak)):-128;
      const scale=255/(k*k*2**exponent);
      row[x]=Math.round(r*scale);
      row[width+x]=Math.round(g*scale);
      row[2*width+x]=Math.round(b*scale);
      row[3*width+x]=128+exponent;
    }
    bytes.writeUInt32BE(0x02020100,cursor);cursor+=4;
    for(let i=0;i<row.length;i+=128){
      bytes[cursor++]=128;
      cursor+=row.copy(bytes,cursor,i,i+128);
    }
  }
  return Buffer.concat([header,bytes]);
}
