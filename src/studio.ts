type VditorClass = (typeof import('vditor'))['default'];
import { splitManuscript, protectMarkdown, restoreMarkdown, type ProtectedBlock } from './manuscript.ts';

const get = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const files = get<HTMLSelectElement>('files'), source = get<HTMLTextAreaElement>('source'), status = get('status'), frame = get<HTMLIFrameElement>('preview');
const metadata = get<HTMLTextAreaElement>('metadata'), printSettings = get<HTMLTextAreaElement>('print-settings');
let active = '', original: string | null = '', zenn = '', busy = false, editor: InstanceType<VditorClass>, ready = false, loading = false;
let mode = 'visual', protectedBlocks: ProtectedBlock[] = [], visualBody = '', visualSource = '', settingsOriginal: string | null = null, settingsBaseline = '', pdfUrl: string | undefined;
const defaultPrint = 'size: B5\ntitle: ""\nauthor: ""\nedition: ""\ncolophon: |\n  発行サークル・連絡先など\n';
const book = () => active.startsWith('books/') ? active.split('/')[1] : '';
async function request(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  if (!response.ok) throw Error(await response.text());
  return response;
}
const write = (id: string, text: string, previous: string | null) => request('/source?id=' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: text, original: previous }) });
const post = (path: string, data: unknown) => request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
async function list() {
  const data = await (await request('/library')).json();
  zenn = data.zenn;
  files.replaceChildren(...data.files.map((id: string) => new Option(id, id)));
  if (active) files.value = active;
}
function syncVisual() {
  if (!ready || loading || mode !== 'visual' || !active || !active.endsWith('.md')) return;
  const value = editor.getValue();
  const initial = splitManuscript(visualSource);
  source.value = metadata.value + (value === visualBody ? initial.body : restoreMarkdown(value, protectedBlocks));
}
function dirty() {
  syncVisual();
  return active && (original === null || source.value !== original || (book() && printSettings.value !== settingsBaseline));
}
function switchable() { return !dirty() || confirm('未保存の変更を破棄しますか？'); }
function controls() {
  const markdown = active.endsWith('.md');
  get<HTMLButtonElement>('print').disabled = get<HTMLButtonElement>('add-chapter').disabled = busy || !book();
  for (const id of ['web', 'save', 'source', 'metadata']) get<HTMLButtonElement>(id).disabled = busy || !active;
  for (const id of ['files', 'add', 'add-book', 'print-settings']) get<HTMLButtonElement>(id).disabled = busy;
  get<HTMLButtonElement>('visual-mode').disabled = busy || !markdown || !ready;
  get<HTMLButtonElement>('source-mode').disabled = busy || !active;
  get<HTMLButtonElement>('insert-image').disabled = busy || !markdown;
  if (ready) { if (busy || !markdown || !active) editor.disabled(); else editor.enable(); }
}
async function run(fn: () => unknown) {
  if (busy) return;
  busy = true; controls();
  try { await fn(); } catch (e) { status.textContent = e instanceof Error ? e.message : String(e); }
  finally { busy = false; controls(); }
}
function clearPreview() {
  frame.src = 'about:blank';
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = undefined; get('download').hidden = true;
}
function showMode(next: string) {
  syncVisual();
  mode = active.endsWith('.md') && ready ? next : 'source';
  get('visual-pane').hidden = mode !== 'visual'; get('source-pane').hidden = mode !== 'source';
  get('visual-mode').setAttribute('aria-pressed', String(mode === 'visual'));
  get('source-mode').setAttribute('aria-pressed', String(mode === 'source'));
  if (mode === 'visual') {
    loading = true;
    try {
      visualSource = source.value;
      const parts = splitManuscript(source.value);
      metadata.value = parts.metadata;
      const protectedDocument = protectMarkdown(parts.body);
      protectedBlocks = protectedDocument.blocks;
      editor.setValue(protectedDocument.markdown, true);
      visualBody = editor.getValue();
    } finally { loading = false; }
  }
}
async function select(id: string) {
  const data = id ? await (await request('/source?id=' + encodeURIComponent(id))).text() : '';
  mode = 'source'; original = source.value = data; active = id;
  get<HTMLBaseElement>('manuscript-base').href = '/manuscripts/' + (book() ? 'books/' + book() + '/' : 'articles/');
  const settingsId = 'books/' + book() + '/print.yaml';
  const exists = Array.from(files.options).some(option => option.value === settingsId);
  settingsOriginal = book() && exists ? await (await request('/source?id=' + encodeURIComponent(settingsId))).text() : null;
  settingsBaseline = printSettings.value = settingsOriginal ?? defaultPrint;
  get('print-options').hidden = !book() || id.endsWith('/print.yaml');
  showMode('visual'); clearPreview(); status.textContent = '';
}
files.onchange = () => run(async () => {
  if (switchable()) await select(files.value); else files.value = active;
});
get('visual-mode').onclick = () => run(() => showMode('visual'));
get('source-mode').onclick = () => run(() => showMode('source'));
get('insert-image').onclick = () => run(() => {
  const path = prompt('画像のパスまたはURL（例: /images/example.png）');
  if (!path) return;
  if (/[<>\r\n]/.test(path) || (/^(?:[a-z]+:|\/\/)/i.test(path) && !/^https?:\/\//i.test(path))) throw Error('画像のパスまたはhttp(s)のURLを指定してください');
  const alt = prompt('画像の説明（代替テキスト）'); if (alt === null) return;
  const markdown = '![' + alt.replace(/[\\[\]]/g, '\\$&') + '](<' + path + '>)\n';
  if (mode === 'visual') editor.insertMD(markdown);
  else source.setRangeText(markdown, source.selectionStart, source.selectionEnd, 'end');
});
get('add-book').onclick = () => run(async () => {
  if (!switchable()) return;
  const slug = prompt('本のID（半角英小文字・数字・ハイフンなど）');
  if (!slug) return;
  const title = prompt('本のタイトル'); if (!title) return;
  await post('/book', { slug, title });
  await list(); await select('books/' + slug + '/config.yaml'); files.value = active;
  status.textContent = '本を作成しました。「章を追加」で執筆を始められます。';
});
get('add-chapter').onclick = () => run(async () => {
  if (!switchable()) return;
  const chapter = prompt('章のID（例: intro）'); if (!chapter) return;
  const title = prompt('章のタイトル'); if (!title) return;
  const result = await (await post('/chapter', { slug: book(), chapter, title })).json();
  await list(); await select(result.id); files.value = active;
  status.textContent = '章を作成し、本の目次に追加しました';
});
get('add').onclick = () => run(async () => {
  const id = prompt('保存先。例: articles/my-first-post.md、books/my-first-book/intro.md');
  if (!id || !switchable()) return;
  if (Array.from(files.options).some(o => o.value === id)) throw Error('同じ名前の原稿があります');
  if (!/^(articles\/[a-z0-9][\w.-]*\.md|books\/[a-z0-9][\w.-]*\/(config\.yaml|[a-z0-9][\w.-]*\.md))$/.test(id)) throw Error('保存先を確認してください');
  mode = 'source'; active = id; original = null; files.selectedIndex = -1;
  source.value = id.endsWith('config.yaml') ? 'title: 新しい本\nsummary: ""\ntopics: []\npublished: false\nprice: 0\nchapters: []\n' : id.startsWith('articles/') ? '---\ntitle: 新しい記事\nemoji: "📘"\ntype: tech\ntopics: []\npublished: false\n---\n\n' : '---\ntitle: 新しい章\n---\n\n';
  settingsOriginal = null; settingsBaseline = printSettings.value = defaultPrint;
  get('print-options').hidden = true;
  get<HTMLBaseElement>('manuscript-base').href = '/manuscripts/' + (book() ? 'books/' + book() + '/' : 'articles/');
  showMode('visual'); clearPreview(); status.textContent = id + '（未保存）';
});
async function save() {
  syncVisual();
  if (original === null || source.value !== original) {
    await write(active, source.value, original);
    original = source.value;
  }
  if (book() && !active.endsWith('/print.yaml') && printSettings.value !== settingsBaseline) {
    await write('books/' + book() + '/print.yaml', printSettings.value, settingsOriginal);
    settingsOriginal = settingsBaseline = printSettings.value;
  }
  await list(); status.textContent = '保存しました';
}
get('save').onclick = () => run(save);
async function preview(pdf: boolean) {
  if (dirty() && !confirm('変更を保存してプレビューしますか？')) return;
  await save();
  const parts = active.split('/');
  if (pdf) {
    status.textContent = '組版中…';
    const blob = await (await request('/book.pdf?book=' + encodeURIComponent(book()))).blob();
    clearPreview(); pdfUrl = URL.createObjectURL(blob); frame.src = pdfUrl;
    get<HTMLAnchorElement>('download').href = pdfUrl; get<HTMLAnchorElement>('download').download = book() + '.pdf'; get('download').hidden = false;
    status.textContent = '技術書典向け 本文PDF';
  } else {
    const path = active.endsWith('.yaml') ? parts.slice(0, 2).join('/') : active.slice(0, -3);
    clearPreview(); frame.src = zenn + '/' + path; status.textContent = 'Zenn公式プレビュー';
  }
}
get('web').onclick = () => run(() => preview(false)); get('print').onclick = () => run(() => preview(true));
window.addEventListener('beforeunload', e => {
  try { if (!dirty()) return; } catch { /* Invalid protected blocks still contain unsaved edits. */ }
  e.preventDefault(); e.returnValue = '';
});
await run(async () => {
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('エディタの読み込みに失敗しました。Markdownモードを使用します。')), 15000);
      editor = new (window as unknown as { Vditor: VditorClass }).Vditor('editor', {
        cdn: '/vendor/vditor', lang: 'ja_JP', mode: 'wysiwyg', height: 550,
        cache: { enable: false }, counter: { enable: true },
        toolbar: ['headings', 'bold', 'italic', 'strike', '|', 'list', 'ordered-list', 'check', 'quote', 'line', '|', 'code', 'inline-code', 'link', 'table', '|', 'undo', 'redo'],
        preview: { markdown: { codeBlockPreview: false, mathBlockPreview: false }, hljs: { enable: false } },
        after() { clearTimeout(timeout); ready = true; resolve(); },
      });
    });
  } catch (error) { status.textContent = error instanceof Error ? error.message : String(error); }
  await list(); await select(files.value || '');
});
