import { gzipSync } from 'node:zlib';

export function venueGlb(doc, chunks, level = 6) {
  const length = doc.buffers[0].byteLength;
  const json = Buffer.from(JSON.stringify(doc));
  const jsonSize = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + jsonSize + length, 8);
  header.writeUInt32LE(jsonSize, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(length);
  binHeader.write('BIN', 4);
  return gzipSync(Buffer.concat([header, json, Buffer.alloc(jsonSize-json.length, 32), binHeader, ...chunks]), { level });
}
