import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse, parseDocument, stringify } from 'yaml';
import markdownHtml from 'zenn-markdown-html';
import { printMarkdown } from './manuscript.js';

const name = '[a-z0-9][a-z0-9._-]*';
const manuscript = new RegExp('^(articles/' + name + '\\.md|books/' + name + '/(' + name + '\\.md|(?:config|print)\\.yaml))$');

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
  const library = {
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
      if (id.endsWith('/print.yaml')) printConfig(source);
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
    createBook(slug, title) {
      if (typeof slug !== 'string' || !new RegExp('^' + name + '$').test(slug)) throw Error('本のIDが正しくありません');
      if (typeof title !== 'string' || !title.trim()) throw Error('書名が必要です');
      library.save('books/' + slug + '/config.yaml', stringify({ title, summary: '', topics: [], published: false, price: 0, chapters: [] }), null);
    },
    createChapter(slug, chapter, title) {
      if ([slug, chapter].some(value => typeof value !== 'string' || !new RegExp('^' + name + '$').test(value))) throw Error('本または章のIDが正しくありません');
      if (typeof title !== 'string' || !title.trim()) throw Error('章のタイトルが必要です');
      const configId = 'books/' + slug + '/config.yaml';
      const original = library.read(configId);
      const config = bookConfig(original);
      if (config.chapters.includes(chapter)) throw Error('同じ章が目次に登録されています');
      const id = 'books/' + slug + '/' + chapter + '.md';
      const source = '---\n' + stringify({ title }) + '---\n\n';
      library.save(id, source, null);
      const document = parseDocument(original);
      document.set('chapters', [...config.chapters, chapter]);
      try { library.save(configId, document.toString(), original); }
      catch (error) {
        // Remove only the new, unchanged file if the config could not be saved.
        if (library.read(id) === source) rmSync(pathFor(id));
        throw error;
      }
      return id;
    },
  };
  return library;
}

function bookConfig(source) {
  const config = parse(source);
  if (!config || typeof config.title !== 'string' || !Array.isArray(config.chapters) ||
      !config.chapters.every(s => typeof s === 'string' && new RegExp('^' + name + '$').test(s))) {
    throw Error('config.yaml に title と章名の配列 chapters を指定してください');
  }
  return config;
}

function printConfig(source) {
  const config = parse(source);
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      (config.size !== undefined && !['B5', 'A5'].includes(config.size)) ||
      ['title', 'author', 'edition', 'colophon'].some(key => config[key] !== undefined && typeof config[key] !== 'string')) {
    throw Error('print.yaml はsize（B5 / A5）とtitle・author・edition・colophon（文字列）で指定してください');
  }
  return config;
}

export function renderZenn(source) {
  return markdownHtml(source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, ''));
}

export async function renderBookPdf(library, slug, options = {}) {
  const dir = 'books/' + slug;
  const config = bookConfig(library.read(dir + '/config.yaml'));
  const settings = library.list().includes(dir + '/print.yaml') ? printConfig(library.read(dir + '/print.yaml')) : {};
  const { minitype, mdString, h1, newpage, p, image, toc } = await import('@minitype/minitype');
  const body = [p(settings.title || config.title, { size: 24, align: 'center' }), p(settings.author || '', { align: 'center' }), p(config.summary || ''), newpage(), p('目次', { size: 18 }), toc()];
  for (const chapter of config.chapters) {
    const { frontmatter, blocks } = mdString(printMarkdown(library.read(dir + '/' + chapter + '.md')), {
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
  if (settings.author || settings.edition || settings.colophon) {
    body.push(newpage(), p('奥付', { size: 18 }), p(settings.title || config.title), p(settings.author || ''), p(settings.edition || ''), ...String(settings.colophon || '').split('\n').map(line => p(line)));
  }
  return minitype([{ body }], { size: settings.size || 'B5', ...options.style }, options.engine).toPdf();
}
