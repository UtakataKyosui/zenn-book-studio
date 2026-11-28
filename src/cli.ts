#!/usr/bin/env node
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { openLibrary, renderBookPdf } from './core.ts';
import { openGithubLibrary } from './github.ts';
import { readAsset } from './assets.ts';

if (process.argv.includes('--help')) {
  console.log('zenn-book-studio [原稿ディレクトリ]\nzenn-book-studio --repo owner/repo [取得先]\nPORT=4310 ZENN_PORT=4311');
  process.exit(0);
}
const args = process.argv.slice(2);
if ((args[0] === '--repo' && (!args[1] || args.length > 3)) ||
    (args[0] !== '--repo' && (args.length > 1 || args[0]?.startsWith('-')))) {
  console.error('引数が正しくありません。--help を参照してください');
  process.exit(1);
}
const library = args[0] === '--repo' ? openGithubLibrary(args[1], args[2]) : openLibrary(args[0] || '.');
const port = Number(process.env.PORT || 4310);
const zennPort = Number(process.env.ZENN_PORT || 4311);
const host = '127.0.0.1';
const origin = 'http://' + host + ':' + port;
const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('zenn-cli/package.json')), 'dist/server/zenn.js');
const html = readFileSync(new URL('studio.html', import.meta.url));
const server = createServer(async (req, res) => {
  function send(type: string, data: string | Uint8Array, status = 200) {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  }
  try {
    if (req.headers.host !== host + ':' + port) return send('text/plain', 'Invalid host', 403);
    const url = new URL(req.url ?? '/', origin);
    const id = url.searchParams.get('id') ?? '';
    if (req.method === 'GET') {
      if (url.pathname === '/') return send('text/html; charset=utf-8', html);
      if (['/studio.js', '/manuscript.js'].includes(url.pathname)) return send('text/javascript', readFileSync(new URL('.' + url.pathname, import.meta.url)));
      const asset = readAsset(decodeURIComponent(url.pathname), library.root);
      if (asset) return send(asset.type, asset.data);
      if (url.pathname === '/library') return send('application/json', JSON.stringify({ files: library.list(), zenn: 'http://' + host + ':' + zennPort }));
      if (url.pathname === '/source') return send('text/plain; charset=utf-8', library.read(id));
      if (url.pathname === '/book.pdf') return send('application/pdf', Buffer.from(await renderBookPdf(library, url.searchParams.get('book') ?? '')));
    }
    if ((req.method === 'PUT' && url.pathname === '/source') || (req.method === 'POST' && ['/book', '/chapter'].includes(url.pathname))) {
      if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return send('text/plain', 'Forbidden', 403);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) return send('text/plain', '原稿が大きすぎます', 413);
        chunks.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString());
      if (url.pathname === '/book') library.createBook(data.slug, data.title);
      else if (url.pathname === '/chapter') return send('application/json', JSON.stringify({ id: library.createChapter(data.slug, data.chapter, data.title) }));
      else library.save(id, data.source, data.original);
      return send('text/plain', '保存しました');
    }
    send('text/plain', 'Not found', 404);
  } catch (error) { send('text/plain; charset=utf-8', error instanceof Error ? error.message : String(error), 400); }
});
server.listen(port, host, () => {
  const zenn = spawn(process.execPath, [cli, 'preview', '--port', String(zennPort), '--host', host], { cwd: library.root, stdio: 'inherit' });
  process.on('exit', () => zenn.kill());
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit());
  zenn.once('exit', code => { console.error('Zennプレビューが終了しました'); process.exit(code || 0); });
  console.log('CMS ' + origin);
});
