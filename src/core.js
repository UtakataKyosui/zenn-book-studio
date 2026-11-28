import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse } from 'yaml';
import markdownHtml from 'zenn-markdown-html';

const name = '[a-z0-9][a-z0-9._-]*';
const manuscript = new RegExp('^(articles/' + name + '\\.md|books/' + name + '/(' + name + '\\.md|config\\.yaml))$');

export function openLibrary(directory) {
  const root = realpathSync(directory);
  function pathFor(id) {
    if (!manuscript.test(id)) throw Error('原稿のパスが正しくありません');
    let path = root;
    for (const piece of id.split('/')) {
      path = join(path, piece);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('リンクは原稿に指定できません');
    }
    return path;
  }
  function entries(dir) {
    if (!existsSync(dir) || lstatSync(dir).isSymbolicLink()) return [];
    return readdirSync(dir, { withFileTypes: true });
  }
  function files(folder) {
    return entries(join(root, folder)).filter(e => e.isFile())
      .map(e => folder + '/' + e.name).filter(id => manuscript.test(id)).sort();
  }
  return {
    root,
    list() {
      const books = entries(join(root, 'books')).filter(e => e.isDirectory())
        .flatMap(e => files('books/' + e.name));
      return [...files('articles'), ...books];
    },
    read(id) { return readFileSync(pathFor(id), 'utf8'); },
    save(id, source, original) {
      const path = pathFor(id);
      if (typeof source !== 'string') throw Error('本文が必要です');
      if (id.endsWith('/config.yaml')) bookConfig(source);
      if (original === null) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, source, { flag: 'wx' });
      } else {
        if (readFileSync(path, 'utf8') !== original) throw Error('原稿が更新されています。再読込してください');
        const tmp = path + '.' + randomUUID();
        try {
          writeFileSync(tmp, source, { flag: 'wx', mode: lstatSync(path).mode });
          renameSync(tmp, path);
        } finally { rmSync(tmp, { force: true }); }
      }
    },
  };
}

function bookConfig(source) {
  const config = parse(source);
  if (!config || typeof config.title !== 'string' || !Array.isArray(config.chapters) ||
      !config.chapters.every(s => typeof s === 'string' && new RegExp('^' + name + '$').test(s))) {
    throw Error('config.yaml に title と章名の配列 chapters を指定してください');
  }
  return config;
}

export function renderZenn(source) {
  return markdownHtml(source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, ''));
}

export async function renderBookPdf(library, slug, options = {}) {
  const dir = 'books/' + slug;
  const config = bookConfig(library.read(dir + '/config.yaml'));
  const { minitype, mdString, h1, newpage, p, image } = await import('@minitype/minitype');
  const body = [h1(config.title), p(config.summary || '')];
  for (const chapter of config.chapters) {
    const { frontmatter, blocks } = mdString(library.read(dir + '/' + chapter + '.md'), {
      image(src, alt) {
        if (/^(?:[a-z]+:|\/\/)/i.test(src)) return p(alt || src);
        const base = src.startsWith('/') ? library.root : join(library.root, dir);
        const path = realpathSync(resolve(base, src.replace(/^\//, '')));
        if (!path.startsWith(library.root + sep)) throw Error('画像が原稿ディレクトリの外にあります');
        return image(path);
      },
    });
    body.push(newpage(), h1(frontmatter.title || chapter), ...blocks);
  }
  return minitype([{ body }], { size: 'B5', ...options.style }, options.engine).toPdf();
}
