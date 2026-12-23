import { mountAccountToolbar } from './account-toolbar';
import { createBibleReaderCloudStore } from './bible-reader-cloud-store';
import { getCloudDb, getCloudSession } from './site-auth';
import { escapeHtml } from './escape-html';

const BIBLE_URL = '/officialwebsite/data/bible/chi-cuv-simp.json';
const collection = () => getCloudDb().collection('officialWebsiteBibleReaderState');
const readerStore = createBibleReaderCloudStore({
  getDocumentRef: (uid) => collection().doc(uid),
  getOwnedDocuments: (uid) => collection().where({ _openid: uid }).limit(1000).get()
});

const books = new Map([...document.querySelectorAll('[data-books] a[data-code]')].map(link => [
  link.dataset.code, {
    name: link.textContent,
    author: link.dataset.author,
    status: link.dataset.status,
    testament: link.dataset.testament,
    href: link.href
  }
]));
const elements = {
  tabs: [...document.querySelectorAll('[data-type]')],
  testaments: [...document.querySelectorAll('[data-testament-filter]')],
  search: document.querySelector('[data-search]'),
  book: document.querySelector('[data-book]'),
  chapter: document.querySelector('[data-chapter]'),
  verse: document.querySelector('[data-verse]'),
  reset: document.querySelector('[data-reset]'),
  export: document.querySelector('[data-export]'),
  library: document.querySelector('[data-library]'),
  summary: document.querySelector('[data-summary]'),
  list: document.querySelector('[data-record-list]'),
  count: document.querySelector('[data-result-count]'),
  source: document.querySelector('[data-source]'),
  shelves: document.querySelector('[data-shelves]'),
  detail: document.querySelector('[data-detail]'),
  chooser: document.querySelector('[data-books]'),
  toast: document.querySelector('[data-toast]')
};

const initialFilter = { type: 'all', testament: '', query: '', book: 'first', chapter: 'all', verse: 'all' };
const filter = { ...initialFilter };
let records = [];
let visibleRecords = [];
let bibleChapters = {};
let toastTimer;

let loadRevision = 0;
let ownerId = null;
let loadingText;

const normalize = (value = '') => String(value).toLowerCase().replace(/[\s，。、“”‘’：:；！!？?]/g, '');
const bookName = (code) => books.get(code).name;
const reference = (item) => `${bookName(item.book)} ${item.chapter}:${item.verse}`;
const verseText = (item) => bibleChapters[`${item.book}-${item.chapter}`]?.[item.verse - 1] || item.verseText || '经文暂未载入';
const timestamp = (value) => Date.parse(value) || 0;

function mergeRecords(snapshot) {
  const merged = new Map();
  for (const kind of ['bookmarks', 'notes']) {
    for (const item of snapshot?.[kind] ?? []) {
      const chapter = Number(item?.chapter);
      const verse = Number(item?.verse);
      if (!books.has(item?.book) || !Number.isSafeInteger(chapter) || chapter < 1 ||
          !Number.isSafeInteger(verse) || verse < 1) continue;
      const key = `${item.book}-${chapter}-${verse}`;
      const record = merged.get(key) ?? {
        book: item.book, chapter, verse, bookmark: false, verseText: '', note: '', updatedAt: ''
      };
      const date = item.updatedAt || item.createdAt || '';
      const text = typeof item.text === 'string' ? item.text : '';
      if (kind === 'bookmarks') {
        record.bookmark = true;
        if (text) record.verseText = text;
      } else if (text.trim()) {
        record.note = record.note ? record.note + '\n\n' + text : text;
      }
      if (timestamp(date) > timestamp(record.updatedAt)) record.updatedAt = date;
      if (record.bookmark || record.note) merged.set(key, record);
    }
  }
  return [...merged.values()].sort((a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt));
}

function formatDate(value) {
  if (!value || Number.isNaN(Date.parse(value))) return '未记录日期';
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimer = setTimeout(() => { elements.toast.hidden = true; }, 2600);
}

function matchesLibraryContext(item) {
  if (filter.type === 'bookmark' && !item.bookmark) return false;
  if (filter.type === 'note' && !item.note) return false;
  if (!filter.query) return true;
  return normalize(`${reference(item)} ${verseText(item)} ${item.note}`).includes(normalize(filter.query));
}

function updateOptions(field, label, options) {
  const control = elements[field];
  if (!options.has(filter[field])) filter[field] = 'all';
  control.replaceChildren(new Option(label, 'all'));
  for (const [value, text] of options) control.add(new Option(text, value));
  control.value = filter[field];
}

function renderSummary(codes) {
  const totals = new Map(codes.map(code => [code, { bookmarks: 0, notes: 0 }]));
  for (const record of records) {
    const count = totals.get(record.book);
    if (!count) continue;
    if (record.bookmark) count.bookmarks++;
    if (record.note) count.notes++;
  }
  elements.summary.innerHTML = codes.map(code => {
    const name = bookName(code);
    const { bookmarks, notes } = totals.get(code);
    return `<button type="button" class="plate volume" data-volume="${code}"
      aria-label="${name}，${bookmarks} 条收藏，${notes} 篇笔记"
      aria-pressed="${filter.book === code}" aria-controls="book-pages">
      <span class="${name.length > 5 ? 'long-title' : ''}">${name}</span>
      <small>${bookmarks}⭐️ ${notes}📒</small>
    </button>`;
  }).join('');
}

function filterRecords() {
  let matches = records.filter(matchesLibraryContext);
  const counts = new Map();
  for (const item of matches) counts.set(item.book, (counts.get(item.book) || 0) + 1);
  const groups = { '旧约': [], '新约': [] };
  for (const [code, book] of books) {
    if (counts.has(code)) groups[book.testament].push(code);
  }
  if (!filter.testament && matches.length) {
    filter.testament = groups['旧约'].length ? '旧约' : '新约';
    filter.book = 'first';
  }
  for (const button of elements.testaments) {
    const name = button.dataset.testamentFilter;
    button.setAttribute('aria-pressed', String(filter.testament === name));
    button.querySelector('small').textContent = `${groups[name].length} 卷`;
  }
  const codes = groups[filter.testament] || [];
  if (filter.book !== 'all' && !codes.includes(filter.book)) {
    filter.book = codes[0] || 'all';
    filter.chapter = filter.verse = 'all';
  }
  updateOptions('book', '全部经卷', new Map(codes.map(code => [code, `${bookName(code)} (${counts.get(code)})`])));
  renderSummary(codes);
  matches = matches.filter(item => books.get(item.book).testament === filter.testament &&
    (filter.book === 'all' || item.book === filter.book));
  for (const [key, unit] of [['chapter', '章'], ['verse', '节']]) {
    const numbers = [...new Set(matches.map(item => item[key]))].sort((a, b) => a - b);
    updateOptions(key, `全部${unit}`, new Map(numbers.map(n => [String(n), `第 ${n} ${unit}`])));
    if (filter[key] !== 'all') matches = matches.filter(item => item[key] === Number(filter[key]));
  }
  return matches;
}

function renderRecord(item, index) {
  const noteIcon = item.bookmark && item.note ? `<svg class="note-icon" viewBox="0 0 24 24" role="img" aria-label="查看笔记">
    <rect x="4" y="2" width="18" height="20" rx="3" />
    <path d="M3 7h4M3 12h4M3 17h4M11 8h7M11 12h5" />
  </svg>` : '';
  return `<button type="button" class="verse-entry" data-record="${index}" aria-haspopup="dialog">
    <span class="verse-number">${item.bookmark ? '<span aria-label="已收藏">★</span> ' : ''}第 ${item.verse} 节</span>
    <span class="verse-text">${escapeHtml(verseText(item))}${noteIcon}</span>
    ${item.note && !item.bookmark ? `<span class="note-text"><b>笔记</b>${escapeHtml(item.note)}</span>` : ''}
  </button>`;
}

function renderPages() {
  const volumes = new Map();
  visibleRecords.forEach((item, index) => {
    if (!volumes.has(item.book)) volumes.set(item.book, []);
    volumes.get(item.book).push({ item, index });
  });
  const pages = [];
  for (const [code, book] of books) {
    const entries = volumes.get(code);
    if (!entries) continue;
    entries.sort((a, b) => a.item.chapter - b.item.chapter || a.item.verse - b.item.verse);
    const chapters = new Map();
    for (const { item, index } of entries) {
      if (!chapters.has(item.chapter)) chapters.set(item.chapter, []);
      chapters.get(item.chapter).push(renderRecord(item, index));
    }
    pages.push(`<article class="folio">
      <h3>${book.name}</h3>
      <p class="byline">${book.author} · ${book.status}</p>
      <p class="folio-count">共 ${chapters.size} 章 · ${entries.length} 段经文</p>
      ${[...chapters].map(([chapter, verses]) => `<section class="chapter">
        <h4>第 ${chapter} 章</h4>
        ${verses.join('')}
      </section>`).join('')}
      <button type="button" class="back-to-summary" data-back-to-summary>↑ 返回经卷目录</button>
    </article>`);
  }
  elements.list.innerHTML = pages.join('');
}

function render() {
  const counts = {
    all: records.length,
    bookmark: records.filter(item => item.bookmark).length,
    note: records.filter(item => item.note).length
  };
  for (const tab of elements.tabs) {
    tab.setAttribute('aria-pressed', String(tab.dataset.type === filter.type));
    tab.querySelector('[data-tab-count]').textContent = ownerId ? counts[tab.dataset.type] : '';
  }
  visibleRecords = filterRecords();
  elements.library.hidden = !records.length;
  elements.shelves.hidden = Boolean(records.length);
  elements.export.disabled = !visibleRecords.length;
  elements.count.textContent = visibleRecords.length ? `当前显示 ${visibleRecords.length} 段经文` : '';
  elements.list.replaceChildren();
  if (!records.length) return;
  if (!visibleRecords.length) {
    elements.list.innerHTML = `<div class="empty-state">${filter.testament}没有符合条件的经文。<button type="button" data-show-all>重置筛选</button></div>`;
    return;
  }
  renderPages();
}

function resetFilters() {
  Object.assign(filter, initialFilter);
  elements.search.value = '';
  elements.summary.scrollTop = 0;
  render();
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

async function exportVisible() {
  const revision = loadRevision;
  if (!ownerId || !visibleRecords.length) return;
  try {
    const session = await getCloudSession();
    if (revision !== loadRevision || session?.uid !== ownerId) return;
  } catch {
    showToast('无法核实账号，请重新登录后再导出。');
    return;
  }
  const rows = [['类型', '经卷', '章节', '节', '经文', '笔记', '更新时间']];
  visibleRecords.forEach((item) => rows.push([
    [item.bookmark ? '收藏' : '', item.note ? '笔记' : ''].filter(Boolean).join(' + '),
    bookName(item.book), item.chapter, item.verse, verseText(item), item.note, formatDate(item.updatedAt)
  ]));
  const csv = '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `微读圣经-收藏与笔记-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  showToast(`已导出 ${visibleRecords.length} 段经文`);
}

for (const tab of elements.tabs) {
  tab.addEventListener('click', () => {
    if (!ownerId) {
      window.MagicJAccount.openLogin();
      return;
    }
    filter.type = tab.dataset.type;
    render();
  });
}

function showSelection(fromVolume = false) {
  if ((fromVolume && window.matchMedia('(max-width: 760px)').matches) || elements.list.getBoundingClientRect().top < 0) {
    elements.list.scrollIntoView({ block: 'start' });
  }
}

for (const button of elements.testaments) {
  button.addEventListener('click', () => {
    filter.testament = button.dataset.testamentFilter;
    filter.book = filter.query ? 'all' : 'first';
    filter.chapter = filter.verse = 'all';
    elements.summary.scrollTop = 0;
    render();
    showSelection();
  });
}

elements.search.addEventListener('input', () => {
  filter.query = elements.search.value.trim();
  filter.book = filter.query ? 'all' : 'first';
  filter.chapter = filter.verse = 'all';
  elements.summary.scrollTop = 0;
  render();
});
for (const field of ['book', 'chapter', 'verse']) {
  elements[field].addEventListener('change', () => {
    filter[field] = elements[field].value;
    if (field === 'book') filter.chapter = 'all';
    if (field !== 'verse') filter.verse = 'all';
    render();
    showSelection();
  });
}
elements.reset.addEventListener('click', resetFilters);
elements.export.addEventListener('click', exportVisible);
elements.shelves.addEventListener('click', event => {
  const name = event.target.closest('[data-group]')?.dataset.group;
  if (!name) return;
  elements.chooser.querySelector('h2').textContent = name;
  for (const group of elements.chooser.querySelectorAll('[data-section]')) {
    group.hidden = group.dataset.section !== name;
  }
  elements.chooser.showModal();
});

elements.summary.addEventListener('click', event => {
  const volume = event.target.closest('[data-volume]');
  if (!volume) return;
  Object.assign(filter, { book: volume.dataset.volume, chapter: 'all', verse: 'all', query: '' });
  elements.search.value = '';
  render();
  elements.summary.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  showSelection(true);
});

elements.list.addEventListener('click', event => {
  if (event.target.closest('[data-back-to-summary]')) {
    const target = elements.summary.querySelector('[aria-pressed="true"]') || elements.summary.querySelector('button');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center' });
    return;
  }
  if (event.target.closest('[data-show-all]')) return resetFilters();
  const item = visibleRecords[event.target.closest('[data-record]')?.dataset.record];
  if (!item) return;
  const dialog = elements.detail;
  dialog.querySelector('h2').textContent = reference(item);
  dialog.querySelector('blockquote').textContent = verseText(item);
  dialog.querySelector('.note').textContent = item.note;
  const url = new URL(books.get(item.book).href);
  url.searchParams.set('chapter', item.chapter);
  url.searchParams.set('verse', item.verse);
  dialog.querySelector('a').href = url.href;
  dialog.showModal();
});

function clearLibrary() {
  ownerId = null;
  records = [];
  elements.detail.close();
  elements.detail.querySelector('blockquote').textContent = '';
  elements.detail.querySelector('h2').textContent = '';
  elements.detail.querySelector('.note').textContent = '';
  elements.detail.querySelector('a').removeAttribute('href');
  elements.toast.hidden = true;
  resetFilters();
}

function showGuest() {
  clearLibrary();
  elements.source.innerHTML = '<button type="button" data-login-library>登录</button>后查看你的经文收藏与笔记';
}

async function loadScripture() {
  const response = await fetch(BIBLE_URL);
  if (!response.ok) throw new Error('读取经文失败');
  const { chapters } = await response.json();
  if (!chapters) throw new Error('经文数据缺失');
  bibleChapters = chapters;
}

async function refreshLibrary() {
  const revision = ++loadRevision;
  try {
    const session = await getCloudSession();
    if (revision !== loadRevision) return;
    if (!session) return showGuest();
    if (session.uid !== ownerId) {
      clearLibrary();
      elements.source.textContent = '正在读取云端收藏与笔记…';
    }
    const snapshot = await readerStore.load(session.uid);
    if (revision !== loadRevision) return;
    const next = mergeRecords(snapshot);
    if (next.some(record => !record.verseText)) {
      loadingText ??= loadScripture();
      try { await loadingText; }
      catch { loadingText = null; }
    }
    const verified = await getCloudSession();
    if (revision !== loadRevision) return;
    if (verified?.uid !== session.uid) return showGuest();
    ownerId = session.uid;
    records = next;
    if (elements.detail.open) elements.detail.close();
    render();
    if (!records.length) {
      elements.source.textContent = '暂无收藏或笔记，读经时点 ☆ 收藏';
    } else if (!loadingText && records.some(record => !record.verseText)) {
      elements.source.innerHTML = '部分经文暂未载入，<button type="button" data-retry>重新读取</button>';
    } else {
      const bookmarks = records.filter(item => item.bookmark).length;
      const notes = records.filter(item => item.note).length;
      elements.source.textContent = `已同步 · ${bookmarks} 条收藏 · ${notes} 篇笔记`;
    }
  } catch (error) {
    if (revision !== loadRevision) return;
    if (error?.code === 'SITE_AUTH_REQUIRED') return showGuest();
    clearLibrary();
    elements.source.innerHTML = '云端读取失败，<button type="button" data-retry>重试</button>';
    throw error;
  }
}

function reload() {
  // The page provides its own retry action. Toolbar-initiated sync also reports failures there.
  void refreshLibrary().catch(() => {});
}

mountAccountToolbar();
document.querySelector('[data-account]').append(document.getElementById('mj-account'));
window.MagicJAccount.register({ sync: refreshLibrary });
elements.source.addEventListener('click', event => {
  if (event.target.closest('[data-login-library]')) window.MagicJAccount.openLogin();
  if (event.target.closest('[data-retry]')) reload();
});
window.addEventListener('site-auth-change', event => {
  ++loadRevision;
  if (!event.detail) return showGuest();
  if (event.detail.uid !== ownerId) clearLibrary();
  reload();
});
window.addEventListener('pagehide', event => {
  if (!event.persisted) return;
  ++loadRevision;
  clearLibrary();
  elements.source.textContent = '正在读取收藏与笔记…';
});
window.addEventListener('pageshow', event => { if (event.persisted) reload(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') reload();
});
window.addEventListener('online', reload);
reload();
