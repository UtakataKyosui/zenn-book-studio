import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { openLibrary, renderBookPdf } from '../src/core.ts';
import { readAsset } from '../src/assets.ts';

test('本と章を作成し、Zennの章順に登録する。重複時には既存原稿を維持する', t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-books-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook('demo', '書名: 引用符も使える');
  assert.throws(() => library.createBook('../bad', '本'), /ID/);
  const id = library.createChapter('demo', 'intro', '章: はじめに');
  library.createChapter('demo', 'next', '続き');
  assert.deepEqual(parse(library.read('books/demo/config.yaml')).chapters, ['intro', 'next']);
  assert.match(library.read(id), /章: はじめに/);
  assert.throws(() => library.createChapter('demo', 'intro', '上書き'), /同じ章/);
  assert.match(library.read(id), /章: はじめに/);
});

test('紙の本の設定を検証し、Zenn原稿からA5と奥付を含むPDFを生成する', async t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-print-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook('demo', '共通の本');
  const id = library.createChapter('demo', 'intro', 'はじめに');
  const original = library.read(id);
  library.save(id, original + ':::message\n同じ原稿です。\n:::\n', original);
  library.save('books/demo/print.yaml', 'size: A5\nauthor: 著者\nedition: 初版\ncolophon: 発行元\n', null);
  assert.throws(() => library.save('books/demo/print.yaml', 'size: INVALID', null), /B5/);
  assert.throws(() => library.save('books/demo/print.yaml', 'author: [invalid]', null), /文字列/);
  const pdf = Buffer.from(await renderBookPdf(library, 'demo'));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(library.read(id), /:::message/);
});

test('エディタの配信ファイルと原稿画像だけを配信し、外部へのリンクを拒否する', t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-assets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'images'));
  writeFileSync(join(root, 'images', 'demo.png'), 'fixture');
  assert.equal(readAsset('/images/demo.png', root)?.type, 'image/png');
  assert.equal(readAsset('/vendor/vditor/dist/js/lute/lute.min.js', root)?.type, 'text/javascript');
  assert.throws(() => readAsset('/manuscripts/.git/config', root), /配信/);
  symlinkSync(join(root, '..'), join(root, 'images', 'outside'));
  assert.throws(() => readAsset('/images/outside/secret.png', root));
});
