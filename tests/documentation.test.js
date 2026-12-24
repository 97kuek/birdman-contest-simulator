import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const docs = new URL('../docs/', import.meta.url);
const files = readdirSync(docs).filter(name => name.endsWith('.md'));

test('資料一覧から各文書を開ける', () => {
  const index = readFileSync(new URL('README.md', docs), 'utf8');
  for (const file of files) {
    if (file !== 'README.md') assert.ok(index.includes('](' + file + ')'), file);
  }
});

test('READMEと資料の相対リンクは存在するファイルを指す', () => {
  for (const file of ['../README.md', ...files]) {
    const url = new URL(file, docs);
    for (const [, path] of readFileSync(url, 'utf8').matchAll(/\]\(([^\s)]+)\)/g)) {
      const link = new URL(path, url);
      if (link.protocol === 'file:') assert.ok(existsSync(link), file + ' → ' + path);
    }
  }
});
