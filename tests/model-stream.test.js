import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { modelBytes } from '../src/rendering/authored-models.js';

const glb = Buffer.from('glTF' + '0123456789'.repeat(10000));
function chunks(bytes) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const part of [new Uint8Array(), bytes.subarray(0, 1), bytes.subarray(1)]) controller.enqueue(part);
      controller.close();
    },
  }));
}

test('配信側のgzip展開の有無、先頭1バイトだけの受信、従来の一括読み込みでGLBが一致する', async () => {
  for (const bytes of [glb, gzipSync(glb)]) {
    assert.deepEqual(Buffer.from(await modelBytes(chunks(bytes))), glb);
    const buffered = { arrayBuffer: () => Uint8Array.from(bytes).buffer };
    assert.deepEqual(Buffer.from(await modelBytes(buffered)), glb);
  }
});

test('空の応答と途切れたgzipはモデルとして渡さない', async () => {
  await assert.rejects(modelBytes(chunks(new Uint8Array())), /Empty GLB/);
  await assert.rejects(modelBytes(chunks(gzipSync(glb).subarray(0, -12))));
});
