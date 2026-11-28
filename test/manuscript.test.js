import test from 'node:test';
import assert from 'node:assert/strict';
import { splitManuscript, protectMarkdown, restoreMarkdown, printMarkdown } from '../src/manuscript.js';

test('YAMLヘッダーは改行と未知の設定を含めて保持する', () => {
  const metadata = '---\r\ntitle: "章"\r\ncustom: true\r\n---\r\n';
  assert.deepEqual(splitManuscript(metadata + '\n本文'), { metadata, body: '\n本文' });
  assert.deepEqual(splitManuscript('本文'), { metadata: '', body: '本文' });
});

test('Zennブロックを保護して本文の編集後も元の記法を復元する', () => {
  const raw = ':::details 詳細\n:::message alert\n注意\n:::\n```js:demo.js\nconsole.log(1)\n```\n:::\n';
  const { markdown, blocks } = protectMarkdown('導入\n\n' + raw + '\n@[youtube](https://youtu.be/example)\n', 'fixture');
  assert.equal(blocks.length, 2);
  const restored = restoreMarkdown(markdown.replace('導入', '**改稿**'), blocks);
  assert.ok(restored.includes(raw));
  assert.ok(restored.includes('@[youtube](https://youtu.be/example)'));
  assert.ok(restored.includes('**改稿**'));
  assert.throws(() => restoreMarkdown(markdown.replace(blocks[0].id, 'deleted'), blocks), /保護/);
});

test('コード例の中のZenn記法はそのまま扱う', () => {
  const source = '```md\n:::message\nサンプル\n:::\n```\n';
  assert.deepEqual(protectMarkdown(source, 'fixture'), { markdown: source, blocks: [] });
  assert.equal(printMarkdown(source), source);
});

test('紙面ではWeb専用の囲みを本文にし埋め込みをURLにする', () => {
  const source = '---\ntitle: 章\n---\n:::details 補足\n本文\n:::\n@[youtube](https://youtu.be/example)\n```js:example.js\nconst x = 1;\n```';
  const result = printMarkdown(source);
  assert.match(result, /\*\*補足\*\*/);
  assert.match(result, /youtube: https:\/\/youtu.be\/example/);
  assert.match(result, /```js\n/);
  assert.doesNotMatch(result, /:::/);
  assert.equal(splitManuscript(result).metadata, splitManuscript(source).metadata);
});
