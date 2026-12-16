import { cloudErrorMessage, getCloudDb, getCloudSession, getRememberedSession, signInWithPassword, signOut, startEmailSignUp } from './site-auth';
import type { CloudSession } from './site-auth';
import { accountStorageKey, resolveAccountSnapshot } from './bible-reader-account-state';
import { createBibleReaderCloudStore } from './bible-reader-cloud-store';
import { loadVerseCommentary, renderCommentary } from './bible-commentary';
import { recordedBibleChapters } from '../data/bible-audio/chapters';

type BibleBook = {
  slug: string;
  title: string;
  shortName: string;
  chapters: number;
  author?: { name: string; status: string; label: string };
  testament: '旧约' | '新约';
};

type ChapterSample = {
  book: string;
  chapter: number;
  title: string;
  verses: string[];
};

type SpeechVoice = 'guoliang' | 'shuxian';
type RecordedSpeech = { recording: { url: string; startTime: number } };
type SpeechSource = { segments: string[] }
  | { book: string; chapter: number; startVerse: number; voice: SpeechVoice }
  | RecordedSpeech;
type SpeechAudio = { audio: Blob; count?: number };

type FeaturePage = {
  id: string;
  title: string;
  eyebrow: string;
  intro: string;
  summary: string;
  action: string;
  href: string;
  status: string;
  image: string;
};

type DailyPrayer = {
  theme: string;
  title: string;
  reference: string;
  prayer: string;
};

type BibleData = {
  books: BibleBook[];
  samples: Record<string, ChapterSample>;
  features: FeaturePage[];
  prayers: DailyPrayer[];
  fullTextUrl?: string;
  versionLabel?: string;
};

type BibleTextPayload = {
  version?: {
    label?: string;
    license?: string;
    source?: string;
  };
  chapterCount?: number;
  verseCount?: number;
  chapters: Record<string, string[]>;
};

type LastRead = {
  book: string;
  chapter: number;
  verse?: number;
  updatedAt: string;
};

type Bookmark = {
  id: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
  createdAt: string;
  updatedAt: string;
};

type Note = {
  id: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
  createdAt: string;
  updatedAt: string;
};

type ReaderState = {
  lastRead: LastRead;
  bookmarks: Bookmark[];
  notes: Note[];
  readVerses?: string[];
  bookStatuses?: Record<string, BookReadingStatus>;
  updatedAt: string;
};

type ReadingProgressSummary = {
  read: number;
  total: number;
};

type RenderOptions = {
  updateLastRead?: boolean;
  preserveReaderPosition?: boolean;
};

type TranslationPayload = {
  id: string;
  reference: string;
  content: string;
  version: string;
  bibleId: string;
  source?: string;
};

type BookReadingStatus = 'reading' | 'read' | 'none';
type ReadingTheme = 'light' | 'dark' | 'warm';

const STORAGE_KEY = 'mywebsite.bible-reader.v1';
const DAILY_PRAYER_KEY = 'mywebsite.bible-daily-prayer.v1';
const READING_THEME_KEY = 'mywebsite.bible-reading-theme.v1';
const SPEECH_RATE_KEY = 'mywebsite.bible-speech-rate.v1';
const SPEECH_VOICE_KEY = 'mywebsite.bible-speech-voice.v1';
const SPEECH_RATES = [1, 1.2, 1.5, 2, 3];
const COLLECTION = 'officialWebsiteBibleReaderState';

const nowIso = () => new Date().toISOString();
const chapterKey = (book: string, chapter: number) => `${book}-${chapter}`;
const verseKey = (book: string, chapter: number, verse: number) => `${book}-${chapter}-${verse}`;
const createId = () => typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `bible-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const escapeHtml = (value: string) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');


const writeLocalState = (state: ReaderState, storageKey = STORAGE_KEY) => {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
};


const readReadingTheme = (): ReadingTheme => {
  try {
    const savedTheme = window.localStorage.getItem(READING_THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'warm') return savedTheme;
  } catch {
    // Use the default theme if browser storage is unavailable.
  }
  return 'dark';
};

const writeReadingTheme = (theme: ReadingTheme) => {
  try {
    window.localStorage.setItem(READING_THEME_KEY, theme);
    return true;
  } catch {
    return false;
  }
};

const readSpeechRate = () => {
  try {
    const savedRate = Number(window.localStorage.getItem(SPEECH_RATE_KEY));
    return SPEECH_RATES.includes(savedRate) ? savedRate : 1;
  } catch {
    return 1;
  }
};

const writeSpeechRate = (rate: number) => {
  try {
    window.localStorage.setItem(SPEECH_RATE_KEY, String(rate));
    return true;
  } catch {
    return false;
  }
};

const readSpeechVoice = (): SpeechVoice => {
  try {
    if (window.localStorage.getItem(SPEECH_VOICE_KEY) === 'shuxian') return 'shuxian';
  } catch {
    // The selection still works for this visit when storage is unavailable.
  }
  return 'guoliang';
};

export function mountBibleReader(root: HTMLElement, data: BibleData) {
  const get = <T extends Element>(selector: string) => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`圣经页面缺少必要节点：${selector}`);
    return element;
  };
  const cloudStore = createBibleReaderCloudStore<ReaderState>({
    getDocumentRef: (ownerId) => {
      const reference = getCloudDb().collection(COLLECTION).doc(ownerId);
      return {
        get: () => reference.get(),
        update: (payload) => reference.update(payload),
        updateIfUnchanged: (payload, updatedAt) => getCloudDb().collection(COLLECTION).where({ _id: ownerId, updatedAt }).update(payload),
        set: (payload) => reference.set(payload)
      };
    },
    getOwnedDocuments: (ownerId) => getCloudDb().collection(COLLECTION).where({ _openid: ownerId }).limit(1000).get()
  });

  const featureNav = [...root.querySelectorAll<HTMLButtonElement>('[data-feature-target]')];
  const featureStage = get<HTMLElement>('[data-bible-home]');
  const featureBook = get<HTMLElement>('[data-feature-book]');
  const featurePaper = get<HTMLElement>('[data-feature-paper]');
  const featureArt = get<HTMLElement>('[data-feature-art]');
  const featureCount = get<HTMLElement>('[data-feature-count]');
  const featurePrev = get<HTMLButtonElement>('[data-feature-prev]');
  const featureNext = get<HTMLButtonElement>('[data-feature-next]');
  const singlePage = matchMedia('(max-width: 700px)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const bookList = get<HTMLElement>('[data-book-list]');
  const chapterList = get<HTMLElement>('[data-chapter-list]');
  const verseList = get<HTMLElement>('[data-verse-list]');
  const searchInput = get<HTMLInputElement>('[data-bible-search]');
  const searchStatus = get<HTMLElement>('[data-bible-search-status]');
  const searchResults = get<HTMLElement>('[data-search-results]');
  const mobileSearchResults = root.querySelector<HTMLElement>('[data-mobile-search-results]');
  const currentTitle = get<HTMLElement>('[data-current-title]');
  const currentAuthor = get<HTMLElement>('[data-current-author]');
  const authorStatus = get<HTMLElement>('[data-author-status]');
  const lastRead = get<HTMLElement>('[data-last-read]');
  const bookmarkList = get<HTMLElement>('[data-bookmark-list]');
  const bookmarkSectionList = root.querySelector<HTMLElement>('[data-bookmark-section-list]');
  const readerBookmarkToggle = root.querySelector<HTMLButtonElement>('[data-action="toggle-reader-bookmarks"]');
  const bookmarkTotal = get<HTMLElement>('[data-bookmark-total]');
  const librarySearchInput = get<HTMLInputElement>('[data-library-search]');
  const librarySearchStatus = get<HTMLElement>('[data-library-search-status]');
  const noteSectionList = get<HTMLElement>('[data-note-section-list]');
  const readerNoteToggle = get<HTMLButtonElement>('[data-action="toggle-reader-notes"]');
  const noteTotal = get<HTMLElement>('[data-note-total]');
  const noteModal = get<HTMLDialogElement>('[data-note-modal]');
  const noteForm = get<HTMLFormElement>('[data-note-form]');
  const noteReference = get<HTMLElement>('[data-note-ref]');
  const noteVerse = get<HTMLElement>('[data-note-verse]');
  const noteText = get<HTMLTextAreaElement>('[data-note-text]');
  const noteStatus = get<HTMLElement>('[data-note-status]');
  const deleteNoteButton = get<HTMLButtonElement>('[data-action="delete-note"]');
  const bookStatusModal = get<HTMLDialogElement>('[data-book-status-modal]');
  const bookStatusTitle = get<HTMLElement>('[data-book-status-title]');
  const bookStatusOptions = [...root.querySelectorAll<HTMLButtonElement>('[data-book-reading-status]')];
  const directory = get<HTMLElement>('[data-bible-directory]');
  const loginModal = get<HTMLDialogElement>('[data-login-modal]');
  const loginForm = get<HTMLFormElement>('[data-login-form]');
  const loginSubmit = get<HTMLButtonElement>('[data-login-submit]');
  const verifyField = get<HTMLElement>('[data-verify-field]');
  const loginStatus = get<HTMLElement>('[data-login-status]');
  const cloudLoginButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-action="cloud-login"]')];
  const cloudLogoutButton = root.querySelector<HTMLButtonElement>('[data-action="cloud-logout"]');
  const readChapterButton = get<HTMLButtonElement>('[data-action="read-chapter"]');
  const pauseReadingButton = get<HTMLButtonElement>('[data-action="toggle-speech-pause"]');
  const speechRateSelect = get<HTMLSelectElement>('[data-speech-rate]');
  const speechVoiceSelect = get<HTMLSelectElement>('[data-speech-voice]');
  const loginAccount = root.querySelector<HTMLElement>('[data-login-account]');
  const readingSyncStatus = root.querySelector<HTMLElement>('[data-reading-sync-status]');
  const toast = get<HTMLElement>('[data-bible-toast]');
  const groupGuide = root.querySelector<HTMLElement>('[data-group-guide]');
  const prayerDate = get<HTMLElement>('[data-prayer-date]');
  const prayerTheme = get<HTMLElement>('[data-prayer-theme]');
  const prayerTitle = get<HTMLElement>('[data-prayer-title]');
  const prayerText = get<HTMLElement>('[data-prayer-text]');
  const prayerReference = get<HTMLElement>('[data-prayer-reference]');
  const prayerCount = get<HTMLElement>('[data-prayer-count]');
  const readingProgress = root.querySelector<HTMLElement>('[data-reading-progress]');
  const readingThemeSelect = get<HTMLSelectElement>('[data-reading-theme-select]');
  const translationPopover = get<HTMLElement>('[data-bible-translation-popover]');
  const translationReference = get<HTMLElement>('[data-bible-translation-reference]');
  const translationText = get<HTMLElement>('[data-bible-translation-text]');
  const translationSource = get<HTMLElement>('[data-bible-translation-source]');
  const translationBody = get<HTMLElement>('[data-bible-translation-body]');
  const commentaryContent = get<HTMLElement>('[data-bible-commentary-content]');
  const commentarySource = get<HTMLAnchorElement>('[data-bible-commentary-source]');
  const translationClose = get<HTMLButtonElement>('[data-bible-translation-close]');

  const params = new URLSearchParams(window.location.search);
  root.classList.toggle('is-direct-reader', params.has('book'));
  const requestedBook = params.get('book') || 'gen';
  const requestedChapter = Number(params.get('chapter') || '1');
  const fallbackBook = data.books.some((book) => book.slug === requestedBook) ? requestedBook : 'gen';
  const fallbackChapter = Number.isFinite(requestedChapter) && requestedChapter > 0 ? requestedChapter : 1;
  const fallbackState: ReaderState = {
    lastRead: { book: fallbackBook, chapter: fallbackChapter, verse: Number(params.get('verse') || '') || undefined, updatedAt: nowIso() },
    bookmarks: [],
    notes: [],
    updatedAt: nowIso()
  };

  let currentFeature = 0;
  let selectedTestament: '旧约' | '新约' = data.books.find((book) => book.slug === fallbackBook)?.testament ?? '旧约';
  let viewMode: 'grid' | 'list' = 'grid';
  let currentBook = fallbackBook;
  let currentChapter = fallbackChapter;
  let state = fallbackState;
  let readVerses = new Set<string>();
  let bookStatuses: Record<string, BookReadingStatus> = {};
  let stateStorageKey = STORAGE_KEY;
  let speechRate = readSpeechRate();
  let speechVoice = readSpeechVoice();
  let heyGenSpeechAvailable = false;
  speechRateSelect.value = String(speechRate);
  speechVoiceSelect.value = speechVoice;
  const expandedBookmarkBooks = new Set<string>();
  const expandedBookmarkGroups = new Set<string>();
  const expandedNoteBooks = new Set<string>();
  const expandedNoteGroups = new Set<string>();
  const setReadingSyncStatus = (message: string, status = 'idle') => {
    if (!readingSyncStatus) return;
    readingSyncStatus.textContent = message;
    readingSyncStatus.title = message;
    readingSyncStatus.dataset.status = status;
  };
  let session: CloudSession | null = null;
  let automaticCloudSyncEnabled = false;
  let loadedCloudOwner: string | null = null;
  const pendingDraftId = createId();
  const pendingDraftKey = (uid: string) => accountStorageKey(`${STORAGE_KEY}.pending.${pendingDraftId}`, uid);
  let cloudEditRevision = 0;
  let savedCloudEditRevision = 0;
  let readerAccountRevision = 0;
  let refreshingCloudSession = false;
  let verifySignUp: ((verificationCode: string) => Promise<CloudSession>) | null = null;
  let toastTimer: number | undefined;
  let syncTimer: number | undefined;
  let cloudWriteQueue: Promise<void> = Promise.resolve();
  let cloudWritesInFlight = 0;
  let cloudSessionSyncPromise: Promise<boolean> | null = null;
  let cloudSessionSyncUid: string | null = null;
  let fullTextStatus: 'loading' | 'ready' | 'failed' = data.fullTextUrl ? 'loading' : 'ready';
  let activeNoteTarget: { book: string; chapter: number; verse: number; verseText: string } | null = null;
  let activeAudio: HTMLAudioElement | null = null;
  let activeAudioUrl: string | null = null;
  let activeNativeUtterance: SpeechSynthesisUtterance | null = null;
  let pendingNativeSpeech: (() => void) | null = null;
  let activeSpeechController: AbortController | null = null;
  let activeReading: { sample: ChapterSample; startIndex: number } | null = null;
  let speechRequestToken = 0;
  let speechState: 'idle' | 'playing' | 'paused' = 'idle';
  const isSpeechPaused = () => speechState === 'paused';
  let activeBookStatusSlug: string | null = null;
  let pendingBookSlug: string | null = null;
  let bookClickTimer: number | undefined;
  let chapterClickTimer: number | undefined;
  let pendingChapterKey: string | null = null;
  let translationHoverTimer: number | undefined;
  let activeTranslationVerse: HTMLElement | null = null;
  let translationRequestToken = 0;
  let currentPrayerIndex = 0;
  const translationCache = new Map<string, TranslationPayload>();
  const speechAudioCache = new Map<string, SpeechAudio>();

  const renderLoginState = (nextSession: CloudSession | null) => {
    loginStatus.textContent = nextSession ? `已登录：${nextSession.account}` : '登录后从云端读取并保存阅读记录。';
    cloudLoginButtons.forEach((button) => { button.textContent = nextSession ? '同步账号' : '账号登录'; });
    if (cloudLogoutButton) cloudLogoutButton.hidden = !nextSession;
    if (loginAccount) {
      loginAccount.hidden = !nextSession;
      loginAccount.textContent = nextSession?.account ?? '';
      loginAccount.title = nextSession?.account ?? '';
    }
  };

  let reauthenticationRequired = false;
  const markCloudSyncUnavailable = (error?: unknown) => {
    reauthenticationRequired = (error as { code?: string })?.code === 'SITE_AUTH_REQUIRED';
    automaticCloudSyncEnabled = false;
    const detail = cloudErrorMessage(error, '云端同步失败。');
    setReadingSyncStatus(reauthenticationRequired ? detail : `${detail} 请重试。`, 'error');
    if (!session) {
      renderLoginState(getRememberedSession());
      if (reauthenticationRequired) cloudLoginButtons.forEach((button) => { button.textContent = '重新登录'; });
      return;
    }
    loginStatus.textContent = `已登录：${session.account}；${detail}`;
    cloudLoginButtons.forEach((button) => { button.textContent = reauthenticationRequired ? '重新登录' : '重试同步'; });
  };

  const resetReaderForSignedOutSession = () => {
    readerAccountRevision += 1;
    session = null;
    loadedCloudOwner = null;
    automaticCloudSyncEnabled = false;
    renderLoginState(null);
    cloudEditRevision = savedCloudEditRevision = 0;
    stateStorageKey = STORAGE_KEY;
    state = fallbackState;
    readVerses = new Set<string>();
    bookStatuses = {};
    currentBook = state.lastRead.book;
    currentChapter = state.lastRead.chapter;
    selectedTestament = currentBookInfo().testament;
    renderAll(state.lastRead.verse, { updateLastRead: false });
  };

  if (!params.get('book') && state.lastRead.book) {
    currentBook = state.lastRead.book;
    currentChapter = state.lastRead.chapter;
    selectedTestament = data.books.find((book) => book.slug === currentBook)?.testament ?? selectedTestament;
  }

  const bookBySlug = (slug: string) => data.books.find((book) => book.slug === slug);
  const currentBookInfo = () => bookBySlug(currentBook) ?? data.books[0];
  const currentSample = () => data.samples[chapterKey(currentBook, currentChapter)];
  const countTextChars = (text: string) => Array.from(text.replace(/\s+/g, '')).length;
  let verseCharCounts = new Map<string, number>();

  const indexReadingProgress = () => {
    verseCharCounts = new Map();
    Object.values(data.samples).forEach((sample) => {
      sample.verses.forEach((text, index) => {
        verseCharCounts.set(verseKey(sample.book, sample.chapter, index + 1), countTextChars(text));
      });
    });
  };

  const sampleFromFullText = (key: string, verses: string[]): ChapterSample | null => {
    const [book, chapterText] = key.split('-');
    const chapter = Number(chapterText);
    const bookInfo = bookBySlug(book);
    if (!bookInfo || !Number.isFinite(chapter) || chapter < 1 || !Array.isArray(verses)) return null;
    return {
      book,
      chapter,
      title: `${bookInfo.title} ${chapter}`,
      verses: verses.filter((text): text is string => typeof text === 'string' && Boolean(text.trim()))
    };
  };

  const loadFullBibleText = async () => {
    if (!data.fullTextUrl) return;
    try {
      const response = await fetch(data.fullTextUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json() as BibleTextPayload;
      const samples = Object.entries(payload.chapters ?? {}).reduce<Record<string, ChapterSample>>((nextSamples, [key, verses]) => {
        const sample = sampleFromFullText(key, verses);
        if (sample) nextSamples[key] = sample;
        return nextSamples;
      }, {});
      if (!Object.keys(samples).length) throw new Error('empty bible text payload');

      data.samples = { ...data.samples, ...samples };
      fullTextStatus = 'ready';
      const label = payload.version?.label ?? data.versionLabel ?? '和合本';
      data.versionLabel = label;
      indexReadingProgress();
      searchStatus.textContent = `已载入${label}全文：${Object.keys(samples).length}章。`;
      renderAll(Number(new URLSearchParams(window.location.search).get('verse') || '') || undefined, { updateLastRead: false });
    } catch {
      fullTextStatus = 'failed';
      searchStatus.textContent = '全文数据加载失败，当前只显示已内置示例章节。';
      renderAll(Number(new URLSearchParams(window.location.search).get('verse') || '') || undefined, { updateLastRead: false });
    }
  };

  const notify = (message: string) => {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 2600);
  };

  const cacheSyncedState = () => {
    // Existing browser records are recovery evidence, never replace them on cloud load.
    setReadingSyncStatus('云端阅读记录已核实。', 'saved');
    return true;
  };

  const persist = (message?: string) => {
    if (!session || loadedCloudOwner !== session.uid) return;
    state.updatedAt = nowIso();
    writeLocalState({ ...state, readVerses: [...readVerses], bookStatuses: { ...bookStatuses } }, pendingDraftKey(session.uid));
    cloudEditRevision += 1;
    if (!automaticCloudSyncEnabled) {
      setReadingSyncStatus('云端同步不可用，请重试后再保存。', 'error');
      return;
    }
    setReadingSyncStatus('正在保存到云端…', 'saving');
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      syncTimer = undefined;
      syncCloudState()
        .then((saved) => {
          if (!saved) return;
          try { if (session) localStorage.removeItem(pendingDraftKey(session.uid)); } catch { /* Keep the recovery draft if storage is unavailable. */ }
          setReadingSyncStatus('已保存并回读云端。', 'saved');
          if (message) notify(message);
        })
        .catch(markCloudSyncUnavailable);
    }, 450);
  };

  let requestedFeature = 0;
  let turnLayer: HTMLElement | null = null;
  let turnFrame = 0;
  const pageNumber = (value: number) => String(value).padStart(2, '0');

  const renderFeaturePaper = (paper: HTMLElement, index: number) => {
    const page = data.features[index];
    paper.querySelector<HTMLElement>('[data-feature-title]')!.textContent = page.title;
    paper.querySelector<HTMLElement>('[data-feature-eyebrow]')!.textContent = page.eyebrow;
    paper.querySelector<HTMLElement>('[data-feature-intro]')!.textContent = page.intro;
    paper.querySelector<HTMLElement>('[data-feature-summary]')!.textContent = page.summary;
    paper.querySelector<HTMLElement>('[data-feature-label]')!.textContent = page.action;
    paper.querySelector<HTMLAnchorElement>('[data-feature-action]')!.href = page.href;
    paper.querySelector<HTMLImageElement>('[data-feature-thumb]')!.src = page.image;
    paper.querySelector<HTMLElement>('[data-feature-page-number]')!.textContent = pageNumber(index + 1);
  };

  const renderFeatureArt = (art: HTMLElement, index: number) => {
    const page = data.features[index];
    art.querySelector<HTMLImageElement>('[data-feature-image]')!.src = page.image;
    art.querySelector<HTMLElement>('[data-feature-status]')!.textContent = page.status;
  };

  const renderFeature = (index: number) => {
    currentFeature = index;
    renderFeaturePaper(featurePaper, index);
    renderFeatureArt(featureArt, index);
    featureCount.textContent = `${pageNumber(index + 1)} / ${pageNumber(data.features.length)}`;
  };

  const updateFeatureNav = () => {
    featureNav.forEach((button) => {
      const selected = Number(button.dataset.featureTarget) === requestedFeature;
      button.setAttribute('aria-pressed', String(selected));
      if (selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    featurePrev.disabled = requestedFeature === 0;
    featureNext.disabled = requestedFeature === data.features.length - 1;
    if (!singlePage.matches || featureStage.hidden) return;
    const selected = featureNav[requestedFeature];
    const directory = selected.parentElement!;
    const offset = selected.getBoundingClientRect().left - directory.getBoundingClientRect().left;
    directory.scrollLeft += offset - (directory.clientWidth - selected.offsetWidth) / 2;
  };

  const clearTurn = () => {
    cancelAnimationFrame(turnFrame);
    turnLayer?.remove();
    turnLayer = null;
    featureBook.classList.remove('is-turning');
    featurePaper.inert = false;
  };

  const makeTurnFace = (side: string, content: HTMLElement, width: number, offset: number) => {
    const face = document.createElement('div');
    face.className = `side ${side}`;
    const clip = document.createElement('div');
    clip.className = 'clip';
    clip.style.width = `${width}px`;
    clip.style.left = `${-offset}px`;
    const copy = content.cloneNode(true) as HTMLElement;
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const name of element.getAttributeNames()) {
        if (name.startsWith('data-feature-')) element.removeAttribute(name);
      }
    }
    clip.append(copy);
    face.append(clip);
    return face;
  };

  const turnToRequestedFeature = () => {
    if (turnLayer || currentFeature === requestedFeature) return;
    const destination = requestedFeature;
    const width = featurePaper.offsetWidth;
    if (reducedMotion.matches || !width) {
      renderFeature(destination);
      return;
    }

    const forward = destination > currentFeature;
    const mobile = singlePage.matches;
    const oldPaper = featurePaper.cloneNode(true) as HTMLElement;
    const newPaper = featurePaper.cloneNode(true) as HTMLElement;
    renderFeaturePaper(newPaper, destination);
    const front = (mobile ? (forward ? oldPaper : newPaper) : featureArt.cloneNode(true)) as HTMLElement;
    if (!mobile && !forward) renderFeatureArt(front, destination);
    const back = mobile ? document.createElement('div') : (forward ? newPaper : oldPaper);
    if (mobile) back.className = 'surface paper';
    if (mobile ? forward : !forward) renderFeaturePaper(featurePaper, destination);
    if (forward) renderFeatureArt(featureArt, destination);

    const layer = document.createElement('div');
    layer.className = 'turn';
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    featurePaper.inert = true;
    featureBook.classList.add('is-turning');
    turnLayer = layer;

    // Each strip is a slice of the same printed sheet, with artwork on the front and paper on the back.
    const stripCount = 14;
    const step = width / stripCount;
    const strips = Array.from({ length: stripCount }, (_, index) => {
      const strip = document.createElement('div');
      strip.className = 'strip';
      const stripWidth = step + (index < stripCount - 1 ? 0.65 : 0);
      strip.style.width = `${stripWidth}px`;
      strip.style.left = mobile ? '0' : `${width}px`;
      strip.append(
        makeTurnFace('front', front, width, index * step),
        makeTurnFace('back', back, width, width - index * step - stripWidth)
      );
      return strip;
    });
    layer.append(...strips);
    featureBook.append(layer);

    const start = performance.now();
    const duration = mobile ? 720 : 960;
    const draw = (now: number) => {
      const time = Math.min(1, (now - start) / duration);
      const eased = time * time * (3 - 2 * time);
      const progress = forward ? eased : 1 - eased;
      const bend = Math.sin(Math.PI * progress);
      let x = 0;
      let z = 0;
      strips.forEach((strip, index) => {
        const angle = Math.PI * progress + bend * 0.74 * ((index + 0.5) / stripCount - 0.42);
        strip.style.transform = `translate3d(${x}px, 0, ${z}px) rotateY(${-angle}rad)`;
        strip.style.setProperty('--shade', String(Math.abs(Math.sin(angle)) * 0.24));
        x += Math.cos(angle) * step;
        z += Math.sin(angle) * step;
      });
      if (time < 1) {
        turnFrame = requestAnimationFrame(draw);
        return;
      }
      clearTurn();
      renderFeature(destination);
      turnToRequestedFeature();
    };
    draw(start);
  };

  const setFeature = (index: number) => {
    requestedFeature = Math.max(0, Math.min(data.features.length - 1, index));
    updateFeatureNav();
    turnToRequestedFeature();
  };

  const settleFeature = () => {
    if (turnLayer) {
      clearTurn();
      renderFeature(requestedFeature);
    }
    updateFeatureNav();
  };
  singlePage.addEventListener('change', settleFeature);
  reducedMotion.addEventListener('change', settleFeature);
  let bookWidth = featureBook.offsetWidth;
  new ResizeObserver(() => {
    const width = featureBook.offsetWidth;
    if (width === bookWidth) return;
    bookWidth = width;
    settleFeature();
  }).observe(featureBook);

  let pagePress: { x: number; y: number; id: number } | null = null;
  featureBook.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest('a'))) return;
    pagePress = { x: event.clientX, y: event.clientY, id: event.pointerId };
    featureBook.setPointerCapture(event.pointerId);
  });
  featureBook.addEventListener('pointercancel', () => { pagePress = null; });
  featureBook.addEventListener('pointerup', (event) => {
    if (!pagePress || pagePress.id !== event.pointerId) return;
    const dx = event.clientX - pagePress.x;
    const dy = event.clientY - pagePress.y;
    pagePress = null;
    if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      setFeature(requestedFeature + (dx < 0 ? 1 : -1));
      return;
    }
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8 || singlePage.matches) return;
    const bounds = featureBook.getBoundingClientRect();
    const position = (event.clientX - bounds.left) / bounds.width;
    if (position > 0.5) setFeature(requestedFeature + 1);
    else if (position < 0.09) setFeature(requestedFeature - 1);
  });

  const featureBack = get<HTMLAnchorElement>('[data-feature-back]');
  const featureSections = [...root.querySelectorAll<HTMLElement>(':scope > section[id]')];

  const syncFeatureView = () => {
    const section = featureSections.find((item) => `#${item.id}` === location.hash);
    featureSections.forEach((item) => { item.hidden = item !== section; });
    featureStage.hidden = Boolean(section);
    featureBack.hidden = !section;
    root.dataset.bibleView = section?.id.replace('bible-', '') ?? 'home';
    clearTurn();
    if (!section) {
      requestedFeature = 0;
      renderFeature(0);
      updateFeatureNav();
    }
    if (section?.id !== 'bible-reader') stopSpeech();
    hideTranslationPopover();
  };

  const renderReadingTheme = (theme: ReadingTheme) => {
    root.dataset.readingTheme = theme;
    root.classList.toggle('is-dark-reader', theme !== 'light');
    readingThemeSelect.value = theme;
  };

  const renderBooks = () => {
    const books = data.books.filter((book) => book.testament === selectedTestament);
    bookList.classList.toggle('is-grid', viewMode === 'grid');
    bookList.classList.toggle('is-list', viewMode === 'list');
    bookList.innerHTML = books.map((book) => {
      const savedStatus = bookStatuses[book.slug];
      const status = savedStatus === 'none' ? undefined : savedStatus;
      const progress = getProgressSummary(book.slug);
      const completed = fullTextStatus === 'ready' && progress.total > 0 && progress.read >= progress.total;
      const effectiveStatus = completed ? 'read' : status;
      const classes = [book.slug === currentBook ? 'is-active' : '', effectiveStatus ? `is-status-${effectiveStatus}` : ''].filter(Boolean).join(' ');
      const statusText = effectiveStatus === 'reading' ? '在读' : effectiveStatus === 'read' ? '已读' : '未设置状态';
      const statusMarker = effectiveStatus === 'reading'
        ? '<span class="bible-book-status-marker bible-book-status-marker-reading" title="在读" aria-label="在读"><img src="/officialwebsite/images/bible-reading-status-icon.png?v=20260714" alt="" aria-hidden="true"></span>'
        : effectiveStatus === 'read'
          ? '<span class="bible-book-status-marker bible-book-status-marker-read" title="已读完" aria-label="已读完">✓</span>'
          : '';
      return `
      <button type="button" class="${classes}" data-book="${book.slug}" title="双击设置阅读状态" aria-label="${escapeHtml(book.title)}，${statusText}，双击设置阅读状态">
        ${statusMarker}
        <strong>${escapeHtml(book.shortName)}</strong>
        <span>${escapeHtml(book.title)}</span>
      </button>
    `;
    }).join('');
  };

  const openBookStatusModal = (bookSlug: string) => {
    const book = bookBySlug(bookSlug);
    if (!book) return;
    activeBookStatusSlug = book.slug;
    bookStatusTitle.textContent = `${book.title}阅读状态`;
    const currentStatus = bookStatuses[book.slug];
    bookStatusOptions.forEach((button) => {
      const selected = button.dataset.bookReadingStatus === currentStatus;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    bookStatusModal.showModal();
  };

  const setBookReadingStatus = (status: BookReadingStatus) => {
    if (!activeBookStatusSlug) return;
    const book = bookBySlug(activeBookStatusSlug);
    if (!book) return;
    if (!session) {
      setReadingSyncStatus('请先登录，经卷状态才会保存到账号。', 'error');
      notify('请先登录后再设置经卷阅读状态。');
      return;
    }
    if (!automaticCloudSyncEnabled) {
      setReadingSyncStatus('云端同步不可用，请先重试同步。', 'error');
      notify('云端同步不可用，经卷状态未保存。');
      return;
    }
    bookStatuses = { ...bookStatuses, [book.slug]: status };
    state.bookStatuses = { ...bookStatuses };
    renderBooks();
    bookStatusModal.close();
    const message = status === 'none'
      ? `${book.title}已取消阅读标记。`
      : `${book.title}已标记为${status === 'reading' ? '在读' : '已读'}。`;
    persist(message);
  };

  const selectBook = (bookSlug: string) => {
    const nextBook = bookBySlug(bookSlug);
    if (!nextBook) return;
    const lastPosition = state.lastRead.book === nextBook.slug ? state.lastRead : null;
    stopSpeech();
    currentBook = nextBook.slug;
    currentChapter = Math.min(Math.max(lastPosition?.chapter ?? 1, 1), nextBook.chapters);
    selectedTestament = nextBook.testament;
    directory.classList.remove('is-open');
    renderAll(lastPosition?.verse ?? 1);
  };

  const handleBookCardClick = (bookSlug: string) => {
    if (bookClickTimer && pendingBookSlug === bookSlug) {
      window.clearTimeout(bookClickTimer);
      bookClickTimer = undefined;
      pendingBookSlug = null;
      openBookStatusModal(bookSlug);
      return;
    }

    window.clearTimeout(bookClickTimer);
    pendingBookSlug = bookSlug;
    bookClickTimer = window.setTimeout(() => {
      bookClickTimer = undefined;
      pendingBookSlug = null;
      selectBook(bookSlug);
    }, 320);
  };

  const renderChapters = () => {
    const book = currentBookInfo();
    chapterList.innerHTML = Array.from({ length: book.chapters }, (_, index) => {
      const chapter = index + 1;
      const progress = getProgressSummary(book.slug, chapter);
      const complete = progress.total > 0 && progress.read >= progress.total;
      const classes = [chapter === currentChapter ? 'is-active' : '', complete ? 'is-complete' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${classes}" data-chapter="${chapter}" title="单击切换章节，双击标记整章已读" aria-label="${escapeHtml(book.title)} ${chapter}章${complete ? '，已读完' : ''}">${chapter}</button>`;
    }).join('');
    window.setTimeout(() => {
      const activeChapter = chapterList.querySelector<HTMLButtonElement>('.is-active');
      if (!activeChapter) return;
      const maxScrollLeft = chapterList.scrollWidth - chapterList.clientWidth;
      const chapterLeft = activeChapter.getBoundingClientRect().left - chapterList.getBoundingClientRect().left + chapterList.scrollLeft;
      const centeredLeft = chapterLeft - (chapterList.clientWidth - activeChapter.offsetWidth) / 2;
      chapterList.scrollTo({
        left: Math.min(maxScrollLeft, Math.max(0, centeredLeft)),
        behavior: 'smooth'
      });
    }, 0);
  };

  const updateUrl = (verse?: number) => {
    const next = new URL(window.location.href);
    next.searchParams.set('book', currentBook);
    next.searchParams.set('chapter', String(currentChapter));
    root.classList.add('is-direct-reader');
    if (verse) next.searchParams.set('verse', String(verse));
    else next.searchParams.delete('verse');
    window.history.replaceState({}, '', next);
  };

  const renderLastRead = () => {
    const savedBook = bookBySlug(state.lastRead.book);
    lastRead.textContent = `${savedBook?.title ?? state.lastRead.book} ${state.lastRead.chapter}章${state.lastRead.verse ? ` ${state.lastRead.verse}节` : ''}`;
  };

  const setLastRead = (verse?: number) => {
    if (!session || loadedCloudOwner !== session.uid || !automaticCloudSyncEnabled) return;
    state.lastRead = { book: currentBook, chapter: currentChapter, verse, updatedAt: nowIso() };
    renderLastRead();
    persist();
  };

  const isBookmarked = (book: string, chapter: number, verse: number) =>
    state.bookmarks.some((item) => item.book === book && item.chapter === chapter && item.verse === verse);

  const isReadVerse = (book: string, chapter: number, verse: number) =>
    readVerses.has(verseKey(book, chapter, verse));

  const getProgressSummary = (book?: string, chapter?: number): ReadingProgressSummary => {
    return Object.values(data.samples).reduce<ReadingProgressSummary>((summary, sample) => {
      if (book && sample.book !== book) return summary;
      if (chapter && sample.chapter !== chapter) return summary;

      sample.verses.forEach((text, index) => {
        const verse = index + 1;
        const key = verseKey(sample.book, sample.chapter, verse);
        const chars = verseCharCounts.get(key) ?? countTextChars(text);
        summary.total += chars;
        if (readVerses.has(key)) summary.read += chars;
      });
      return summary;
    }, { read: 0, total: 0 });
  };

  const formatPercent = ({ read, total }: ReadingProgressSummary) => {
    if (!session || loadedCloudOwner !== session.uid) return session ? '同步中' : '未登录';
    if (fullTextStatus !== 'ready') return '待加载';
    if (!total) return '0%';
    const value = (read / total) * 100;
    const digits = value > 0 && value < 1 ? 2 : 1;
    return `${value.toFixed(digits)}%`;
  };

  const progressWidth = ({ read, total }: ReadingProgressSummary) =>
    fullTextStatus === 'ready' && loadedCloudOwner === session?.uid && total ? Math.min(100, Math.max(0, (read / total) * 100)).toFixed(2) : '0';

  const formatCharCount = (count: number) => count.toLocaleString('zh-CN');

  const renderProgressItem = (label: string, summary: ReadingProgressSummary) => {
    const detail = fullTextStatus !== 'ready' ? '等待完整经文后统计' : summary.total
      ? `已读 ${formatCharCount(summary.read)} / ${formatCharCount(summary.total)} 字`
      : '正文尚未载入';
    return `
      <div class="bible-reading-progress-item">
        <dt><span>${escapeHtml(label)}</span><strong>${formatPercent(summary)}</strong></dt>
        <dd>
          <span class="bible-reading-progress-bar" aria-hidden="true"><span style="width: ${progressWidth(summary)}%"></span></span>
          <small>${detail}</small>
        </dd>
      </div>
    `;
  };

  const renderReadingProgress = () => {
    if (!readingProgress) return;
    const book = currentBookInfo();
    const note = fullTextStatus === 'loading'
      ? '全文载入中，完成后显示完整阅读进度。'
      : fullTextStatus === 'failed'
        ? '全文载入失败，暂不显示百分比，请重新加载页面。'
        : `按${data.versionLabel ?? '当前经文'}字数统计。`;

    readingProgress.innerHTML = `
      <dl class="bible-reading-progress-list">
        ${renderProgressItem('总进度', getProgressSummary())}
        ${renderProgressItem(`${book.title}进度`, getProgressSummary(currentBook))}
        ${renderProgressItem(`${currentChapter}章进度`, getProgressSummary(currentBook, currentChapter))}
      </dl>
      <p class="bible-reading-progress-note">${escapeHtml(note)}</p>
    `;
  };

  const updateReadingProgress = () => {
    if (!readingProgress) return;
    const summaries = [
      getProgressSummary(),
      getProgressSummary(currentBook),
      getProgressSummary(currentBook, currentChapter)
    ];
    const items = [...readingProgress.querySelectorAll<HTMLElement>('.bible-reading-progress-item')];
    if (items.length !== summaries.length) {
      renderReadingProgress();
      return;
    }
    items.forEach((item, index) => {
      const summary = summaries[index];
      const percent = item.querySelector<HTMLElement>('dt strong');
      const bar = item.querySelector<HTMLElement>('.bible-reading-progress-bar > span');
      const detail = item.querySelector<HTMLElement>('dd small');
      if (percent) percent.textContent = formatPercent(summary);
      if (bar) bar.style.width = `${progressWidth(summary)}%`;
      if (detail) detail.textContent = fullTextStatus !== 'ready' ? '等待完整经文后统计' : summary.total
        ? `已读 ${formatCharCount(summary.read)} / ${formatCharCount(summary.total)} 字`
        : '正文尚未载入';
    });
  };

  const noteForVerse = (book: string, chapter: number, verse: number) =>
    state.notes.find((item) => item.book === book && item.chapter === chapter && item.verse === verse);

  const normalizeLibrarySearch = (value: string) =>
    value.trim().toLocaleLowerCase().replace(/\s+/g, '').replace(/[－—–]/g, '-');

  const compactLibrarySearch = (value: string) => normalizeLibrarySearch(value).replace(/[-_./:：,，章节目]/g, '');

  const getLibrarySearchKeyword = () => librarySearchInput.value.trim();

  const libraryItemMatchesSearch = (item: Bookmark | Note, keyword: string) => {
    const book = bookBySlug(item.book);
    const normalized = normalizeLibrarySearch(keyword);
    const compact = compactLibrarySearch(keyword);
    if (!normalized) return true;

    const verseText = data.samples[chapterKey(item.book, item.chapter)]?.verses[item.verse - 1] ?? '';
    const candidates = [
      item.text,
      verseText,
      item.book,
      `${item.book}-${item.chapter}-${item.verse}`,
      `${item.book}${item.chapter}:${item.verse}`,
      `${item.chapter}:${item.verse}`,
      `${item.chapter}章${item.verse}节`,
      book?.title ?? '',
      book?.shortName ?? '',
      `${book?.title ?? item.book}-${item.chapter}-${item.verse}`,
      `${book?.shortName ?? item.book}-${item.chapter}-${item.verse}`,
      `${book?.title ?? item.book}${item.chapter}:${item.verse}`,
      `${book?.shortName ?? item.book}${item.chapter}:${item.verse}`
    ];
    const haystack = candidates.map(normalizeLibrarySearch).join(' ');
    const compactHaystack = candidates.map(compactLibrarySearch).join(' ');
    return haystack.includes(normalized) || compactHaystack.includes(compact);
  };

  const updateLibrarySearchStatus = () => {
    const keyword = getLibrarySearchKeyword();
    if (!keyword) {
      librarySearchStatus.textContent = '可按卷名、章节、节号、经文或笔记搜索。';
      return;
    }
    const bookmarkMatches = state.bookmarks.filter((item) => libraryItemMatchesSearch(item, keyword)).length;
    const noteMatches = state.notes.filter((item) => libraryItemMatchesSearch(item, keyword)).length;
    librarySearchStatus.textContent = `找到 ${bookmarkMatches} 条收藏、${noteMatches} 条笔记。`;
  };

  const sortedBookmarks = () => state.bookmarks
    .slice()
    .sort((first, second) => {
      const firstBook = data.books.findIndex((book) => book.slug === first.book);
      const secondBook = data.books.findIndex((book) => book.slug === second.book);
      return firstBook - secondBook || first.chapter - second.chapter || first.verse - second.verse;
    });

  const scrollToTargetVerse = (targetVerse: number) => {
    window.setTimeout(() => {
      const target = root.querySelector<HTMLElement>(`#${CSS.escape(verseKey(currentBook, currentChapter, targetVerse))}`);
      if (!target) return;
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      if (window.matchMedia('(max-width: 760px)').matches) {
        const readerBounds = verseList.getBoundingClientRect();
        if (readerBounds.top >= window.innerHeight || readerBounds.bottom <= 0) return;
        target.scrollIntoView({ block: 'center', behavior });
        return;
      }

      const verseBounds = verseList.getBoundingClientRect();
      const targetBounds = target.getBoundingClientRect();
      const visibleTop = Math.max(0, verseBounds.top);
      const visibleBottom = Math.min(window.innerHeight, verseBounds.bottom);
      const visibleCenter = visibleBottom > visibleTop
        ? (visibleTop + visibleBottom) / 2
        : verseBounds.top + Math.min(verseList.clientHeight, window.innerHeight) / 2;
      const targetCenter = (targetBounds.top + targetBounds.bottom) / 2;
      const maxScrollTop = verseList.scrollHeight - verseList.clientHeight;
      const centeredTop = verseList.scrollTop + targetCenter - visibleCenter;
      verseList.scrollTo({
        top: Math.min(maxScrollTop, Math.max(0, centeredTop)),
        behavior
      });
    }, 80);
  };

  const hideTranslationPopover = () => {
    window.clearTimeout(translationHoverTimer);
    translationHoverTimer = undefined;
    translationRequestToken += 1;
    activeTranslationVerse?.querySelector('[data-action="show-translation"]')?.setAttribute('aria-expanded', 'false');
    activeTranslationVerse?.classList.remove('is-translation-active');
    activeTranslationVerse = null;
    translationPopover.hidden = true;
  };

  const positionTranslationPopover = (verseElement: HTMLElement) => {
    if (translationPopover.hidden) return;
    const viewportPadding = 12;
    const width = Math.min(520, window.innerWidth - viewportPadding * 2);
    translationPopover.style.width = `${width}px`;
    const verseBounds = verseElement.getBoundingClientRect();
    const left = Math.min(
      window.innerWidth - width - viewportPadding,
      Math.max(viewportPadding, verseBounds.left + Math.min(42, Math.max(0, verseBounds.width - width)))
    );
    const below = verseBounds.bottom + 8;
    const top = below;
    translationPopover.style.maxHeight = `min(38rem, ${Math.max(120, window.innerHeight - top - viewportPadding)}px)`;
    translationPopover.style.left = `${left}px`;
    translationPopover.style.top = `${top}px`;
  };

  const translationEndpoint = (book: string, chapter: number, verse: number) => {
    const query = new URLSearchParams({ book: book.toUpperCase(), chapter: String(chapter), verse: String(verse) });
    return `https://www.magicj.cn/api/bible-translation-genesis-test?${query.toString()}`;
  };

  const showTranslationPopover = async (verseElement: HTMLElement) => {
    const verse = Number(verseElement.dataset.verse || '');
    const sample = currentSample();
    if (!verse || !sample) return;

    const book = sample.book;
    const chapter = sample.chapter;
    const key = verseKey(book, chapter, verse);
    const requestToken = ++translationRequestToken;
    activeTranslationVerse?.classList.remove('is-translation-active');
    activeTranslationVerse?.querySelector('[data-action="show-translation"]')?.setAttribute('aria-expanded', 'false');
    activeTranslationVerse = verseElement;
    activeTranslationVerse.classList.add('is-translation-active');
    activeTranslationVerse.querySelector('[data-action="show-translation"]')?.setAttribute('aria-expanded', 'true');
    translationReference.textContent = `${sample.title}:${verse}`;
    translationText.textContent = '正在载入译文…';
    translationSource.textContent = 'CCB · Biblica';
    commentaryContent.textContent = '正在载入经文注解…';
    commentarySource.hidden = true;
    translationPopover.hidden = false;
    translationBody.scrollTop = 0;
    positionTranslationPopover(verseElement);

    // Independent loading: translation outages must not suppress locally stored commentary.
    void loadVerseCommentary(book, chapter, verse).then(({ sections, sourceUrl }) => {
      if (requestToken !== translationRequestToken || activeTranslationVerse !== verseElement) return;
      renderCommentary(commentaryContent, sections, chapter);
      const source = new URL(sourceUrl);
      if (source.origin === 'https://baibaoshu.net') {
        commentarySource.href = source.href;
        commentarySource.hidden = false;
      }
      positionTranslationPopover(verseElement);
    }).catch(() => {
      if (requestToken !== translationRequestToken || activeTranslationVerse !== verseElement) return;
      commentaryContent.textContent = '暂时无法载入注解，请关闭后重新点击“译”重试。';
      positionTranslationPopover(verseElement);
    });

    const cached = translationCache.get(key);
    if (cached) {
      translationReference.textContent = cached.reference || `${sample.title}:${verse}`;
      translationText.textContent = cached.content;
      translationSource.textContent = `${cached.version || 'CCB'} · ${cached.source || 'Biblica'}`;
      positionTranslationPopover(verseElement);
      return;
    }

    try {
      const response = await fetch(translationEndpoint(book, chapter, verse), { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json() as TranslationPayload;
      if (!payload?.content?.trim()) throw new Error('empty translation');
      translationCache.set(key, payload);
      if (requestToken !== translationRequestToken || activeTranslationVerse !== verseElement) return;
      translationReference.textContent = payload.reference || `${sample.title}:${verse}`;
      translationText.textContent = payload.content.trim();
      translationSource.textContent = `${payload.version || 'CCB'} · ${payload.source || 'Biblica'}`;
      positionTranslationPopover(verseElement);
    } catch {
      if (requestToken !== translationRequestToken || activeTranslationVerse !== verseElement) return;
      translationText.textContent = '暂时无法载入译文，请稍后重试。';
      translationSource.textContent = 'CCB · Biblica';
      positionTranslationPopover(verseElement);
    }
  };

  const renderVerses = (targetVerse?: number, options: RenderOptions = {}) => {
    const sample = currentSample();
    const verseElements = [...verseList.querySelectorAll<HTMLElement>('.bible-verse[data-verse]')];
    if (options.preserveReaderPosition && sample && verseElements.length === sample.verses.length) {
      verseElements.forEach((element) => {
        const verse = Number(element.dataset.verse);
        const read = isReadVerse(sample.book, sample.chapter, verse);
        const bookmarked = isBookmarked(sample.book, sample.chapter, verse);
        element.classList.toggle('is-read', read);
        element.classList.toggle('has-note', Boolean(noteForVerse(sample.book, sample.chapter, verse)));
        element.querySelector('[data-action="toggle-read-verse"]')?.setAttribute('aria-pressed', String(read));
        const bookmarkButton = element.querySelector<HTMLButtonElement>('[data-action="toggle-bookmark"]');
        if (bookmarkButton) {
          const label = bookmarked ? '取消收藏' : '收藏';
          bookmarkButton.textContent = bookmarked ? '★' : '☆';
          bookmarkButton.title = label;
          bookmarkButton.setAttribute('aria-label', label);
        }
      });
      renderLastRead();
      return;
    }
    hideTranslationPopover();
    const updateLastRead = options.updateLastRead ?? true;
    const book = currentBookInfo();
    currentTitle.textContent = `${book.title} ${currentChapter}`;
    const { author } = book;
    currentAuthor.textContent = author && author.status !== 'unknown' ? `作者 · ${author.name}` : '';
    authorStatus.dataset.authorStatus = author?.status ?? 'unknown';
    authorStatus.textContent = author?.label ?? '作者未明';
    if (loadedCloudOwner === session?.uid || params.has('book')) updateUrl(targetVerse);

    if (!sample) {
      const message = fullTextStatus === 'loading'
        ? '正在载入和合本全文，稍后会自动显示本章。'
        : '本章全文暂未可用；请检查经文数据文件是否加载成功。';
      verseList.innerHTML = `
        <div class="bible-placeholder">
          <div>
            <strong>${escapeHtml(book.title)} ${currentChapter}章</strong>
            <p>${message}</p>
          </div>
        </div>
      `;
      if (updateLastRead) setLastRead(targetVerse);
      else renderLastRead();
      return;
    }

    verseList.innerHTML = sample.verses.map((text, index) => {
      const verse = index + 1;
      const key = verseKey(sample.book, sample.chapter, verse);
      const active = targetVerse === verse ? ' is-target' : '';
      const read = isReadVerse(sample.book, sample.chapter, verse);
      const noted = Boolean(noteForVerse(sample.book, sample.chapter, verse));
      return `
        <section class="bible-verse${active}${read ? ' is-read' : ''}${noted ? ' has-note' : ''}" id="${key}" data-verse="${verse}">
          <div class="bible-verse-main">
            <span class="bible-verse-number">${verse}</span>
            <p class="bible-verse-text">${escapeHtml(text)}</p>
          </div>
          <div class="bible-verse-actions" data-verse-actions="${verse}">
            <button type="button" data-action="toggle-bookmark" data-verse="${verse}" title="${isBookmarked(sample.book, sample.chapter, verse) ? '取消收藏' : '收藏'}" aria-label="${isBookmarked(sample.book, sample.chapter, verse) ? '取消收藏' : '收藏'}">${isBookmarked(sample.book, sample.chapter, verse) ? '★' : '☆'}</button>
            <button class="bible-verse-read-action" type="button" data-action="toggle-read-verse" data-verse="${verse}" title="标记阅读" aria-label="切换本节阅读状态" aria-pressed="${read}">✓</button>
            <button class="bible-verse-translation-link" type="button" data-action="show-translation" data-verse="${verse}" aria-label="查看译文与经文注解" aria-controls="bible-translation-popover" aria-expanded="false">译</button>
          </div>
        </section>
      `;
    }).join('');

    if (targetVerse) {
      scrollToTargetVerse(targetVerse);
    }
    if (updateLastRead) setLastRead(targetVerse);
    else renderLastRead();
  };

  const renderBookmarks = () => {
    const keyword = getLibrarySearchKeyword();
    bookmarkTotal.textContent = `${state.bookmarks.length} 条`;
    let html = '<p>还没有收藏经文。</p>';
    if (!state.bookmarks.length) {
      bookmarkList.innerHTML = html;
      if (bookmarkSectionList) bookmarkSectionList.innerHTML = '<p>还没有收藏经文。进入微读圣经后点击经文右侧星标。</p>';
      updateLibrarySearchStatus();
      return;
    }
    const visibleBookmarks = sortedBookmarks().filter((item) => libraryItemMatchesSearch(item, keyword));
    if (!visibleBookmarks.length) {
      html = '<p>没有找到匹配的收藏经文。</p>';
      bookmarkList.innerHTML = html;
      if (bookmarkSectionList) bookmarkSectionList.innerHTML = html;
      updateLibrarySearchStatus();
      return;
    }

    const grouped = new Map<string, Map<number, Bookmark[]>>();
    visibleBookmarks.forEach((item) => {
      const chapters = grouped.get(item.book) ?? new Map<number, Bookmark[]>();
      chapters.set(item.chapter, [...(chapters.get(item.chapter) ?? []), item]);
      grouped.set(item.book, chapters);
    });

    const bookGrid = [...grouped.entries()].map(([bookSlug, chapters]) => {
      const book = bookBySlug(bookSlug);
      const expanded = Boolean(keyword) || expandedBookmarkBooks.has(bookSlug);
      const total = [...chapters.values()].reduce((sum, items) => sum + items.length, 0);
      return `
        <button class="bible-library-card" type="button" data-action="toggle-bookmark-book" data-book-key="${escapeHtml(bookSlug)}" aria-expanded="${expanded}">
          <strong>${escapeHtml(book?.title ?? bookSlug)}</strong>
          <small>${total} 条</small>
        </button>
      `;
    }).join('');

    const branches = [...grouped.entries()].map(([bookSlug, chapters]) => {
      const book = bookBySlug(bookSlug);
      const bookExpanded = Boolean(keyword) || expandedBookmarkBooks.has(bookSlug);
      if (!bookExpanded) return '';
      const chapterGrid = [...chapters.entries()].map(([chapter, items]) => {
        const key = `${bookSlug}-${chapter}`;
        const expanded = Boolean(keyword) || expandedBookmarkGroups.has(key);
        return `
          <button class="bible-library-card" type="button" data-action="toggle-bookmark-group" data-group-key="${escapeHtml(key)}" aria-expanded="${expanded}">
            <strong>${chapter}章</strong>
            <small>${items.length} 条</small>
          </button>
        `;
      }).join('');
      const chapterEntries = [...chapters.entries()].map(([chapter, items]) => {
        const key = `${bookSlug}-${chapter}`;
        const expanded = Boolean(keyword) || expandedBookmarkGroups.has(key);
        if (!expanded) return '';
        const itemsHtml = items.map((item) => `
          <button type="button" data-goto-book="${item.book}" data-goto-chapter="${item.chapter}" data-goto-verse="${item.verse}">
            <strong>${escapeHtml(book?.title ?? item.book)} ${item.chapter}:${item.verse}</strong><br>
            ${escapeHtml(item.text)}
          </button>
        `).join('');
        return `<div class="bible-collapsible-group-content" data-bookmark-group-content="${escapeHtml(key)}">${itemsHtml}</div>`;
      }).join('');
      return `
        <section class="bible-library-branch" data-bookmark-book="${escapeHtml(bookSlug)}">
          <h4>${escapeHtml(book?.title ?? bookSlug)}</h4>
          <div class="bible-library-grid">${chapterGrid}</div>
          ${chapterEntries}
        </section>
      `;
    }).join('');

    html = `<div class="bible-library-grid">${bookGrid}</div>${branches}`;

    bookmarkList.innerHTML = html;
    if (bookmarkSectionList) bookmarkSectionList.innerHTML = html;
    updateLibrarySearchStatus();
  };

  const sortedNotes = () => state.notes
    .slice()
    .sort((first, second) => {
      const firstBook = data.books.findIndex((book) => book.slug === first.book);
      const secondBook = data.books.findIndex((book) => book.slug === second.book);
      return firstBook - secondBook || first.chapter - second.chapter || first.verse - second.verse;
    });

  const formatExportDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
  };

  const downloadExcel = (filename: string, title: string, headers: string[], rows: string[][]) => {
    const tableRows = [headers, ...rows].map((row, rowIndex) => `
      <tr>${row.map((cell) => `<${rowIndex === 0 ? 'th' : 'td'}>${escapeHtml(cell)}</${rowIndex === 0 ? 'th' : 'td'}>`).join('')}</tr>
    `).join('');
    const workbook = `<!doctype html><html><head><meta charset="utf-8"><style>
      body{font-family:Arial,"Microsoft YaHei",sans-serif;color:#222}h2{color:#8b6518}table{border-collapse:collapse}th,td{border:1px solid #cfc6b7;padding:6px 10px;vertical-align:top}th{background:#f2dfad;color:#38250d}td{mso-number-format:"\\@"}
    </style></head><body><h2>${escapeHtml(title)}</h2><table>${tableRows}</table></body></html>`;
    const blob = new Blob([`\ufeff${workbook}`], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const exportBookmarks = async () => {
    try {
    await cloudWriteQueue;
    if (cloudWritesInFlight || cloudEditRevision > savedCloudEditRevision) throw new Error('请先完成云端保存再导出');
    const owner = await getCloudSession();
    if (!owner) throw new Error('请先登录');
    const snapshot = await loadCloudState(owner.uid);
    if ((await getCloudSession())?.uid !== owner.uid) throw new Error('账号改变，已停止导出');
    if (!snapshot) throw new Error('云端没有可导出的阅读记录');
    if (!snapshot.bookmarks.length) {
      notify('还没有可导出的经文收藏。');
      return;
    }
    const rows = snapshot.bookmarks.map((item, index) => {
      const book = bookBySlug(item.book);
      return [
        String(index + 1),
        book?.title ?? item.book,
        String(item.chapter),
        String(item.verse),
        item.text,
        formatExportDate(item.createdAt),
        formatExportDate(item.updatedAt)
      ];
    });
    downloadExcel(
      `经文收藏-${new Date().toISOString().slice(0, 10)}.xls`,
      '经文收藏',
      ['序号', '卷名', '章', '节', '经文', '收藏时间', '更新时间'],
      rows
    );
    notify(`已导出 ${rows.length} 条经文收藏。`);
    } catch (error) { notify(error instanceof Error ? error.message : '云端导出失败'); }
  };

  const exportNotes = async () => {
    try {
    await cloudWriteQueue;
    if (cloudWritesInFlight || cloudEditRevision > savedCloudEditRevision) throw new Error('请先完成云端保存再导出');
    const owner = await getCloudSession();
    if (!owner) throw new Error('请先登录');
    const snapshot = await loadCloudState(owner.uid);
    if ((await getCloudSession())?.uid !== owner.uid) throw new Error('账号改变，已停止导出');
    if (!snapshot) throw new Error('云端没有可导出的阅读记录');
    if (!snapshot.notes.length) {
      notify('还没有可导出的笔记。');
      return;
    }
    const rows = snapshot.notes.map((item, index) => {
      const book = bookBySlug(item.book);
      const sample = data.samples[chapterKey(item.book, item.chapter)];
      return [
        String(index + 1),
        book?.title ?? item.book,
        String(item.chapter),
        String(item.verse),
        sample?.verses[item.verse - 1] ?? '',
        item.text,
        formatExportDate(item.createdAt),
        formatExportDate(item.updatedAt)
      ];
    });
    downloadExcel(
      `我的笔记-${new Date().toISOString().slice(0, 10)}.xls`,
      '我的笔记',
      ['序号', '卷名', '章', '节', '经文', '笔记', '创建时间', '更新时间'],
      rows
    );
    notify(`已导出 ${rows.length} 条笔记。`);
    } catch (error) { notify(error instanceof Error ? error.message : '云端导出失败'); }
  };

  const renderNotes = () => {
    const keyword = getLibrarySearchKeyword();
    noteTotal.textContent = `${state.notes.length} 条`;
    if (!state.notes.length) {
      noteSectionList.innerHTML = '<p>还没有笔记。</p>';
      updateLibrarySearchStatus();
      return;
    }

    const visibleNotes = sortedNotes().filter((item) => libraryItemMatchesSearch(item, keyword));
    if (!visibleNotes.length) {
      noteSectionList.innerHTML = '<p>没有找到匹配的笔记。</p>';
      updateLibrarySearchStatus();
      return;
    }

    const grouped = new Map<string, Map<number, Note[]>>();
    visibleNotes.forEach((item) => {
      const chapters = grouped.get(item.book) ?? new Map<number, Note[]>();
      chapters.set(item.chapter, [...(chapters.get(item.chapter) ?? []), item]);
      grouped.set(item.book, chapters);
    });

    const bookGrid = [...grouped.entries()].map(([bookSlug, chapters]) => {
      const book = bookBySlug(bookSlug);
      const expanded = Boolean(keyword) || expandedNoteBooks.has(bookSlug);
      const total = [...chapters.values()].reduce((sum, items) => sum + items.length, 0);
      return `
        <button class="bible-library-card" type="button" data-action="toggle-note-book" data-book-key="${escapeHtml(bookSlug)}" aria-expanded="${expanded}">
          <strong>${escapeHtml(book?.title ?? bookSlug)}</strong>
          <small>${total} 条</small>
        </button>
      `;
    }).join('');

    const branches = [...grouped.entries()].map(([bookSlug, chapters]) => {
      const book = bookBySlug(bookSlug);
      const bookExpanded = Boolean(keyword) || expandedNoteBooks.has(bookSlug);
      if (!bookExpanded) return '';
      const chapterGrid = [...chapters.entries()].map(([chapter, items]) => {
        const key = `${bookSlug}-${chapter}`;
        const expanded = Boolean(keyword) || expandedNoteGroups.has(key);
        return `
          <button class="bible-library-card" type="button" data-action="toggle-note-group" data-group-key="${escapeHtml(key)}" aria-expanded="${expanded}">
            <strong>${chapter}章</strong>
            <small>${items.length} 条</small>
          </button>
        `;
      }).join('');
      const chapterEntries = [...chapters.entries()].map(([chapter, items]) => {
        const key = `${bookSlug}-${chapter}`;
        const expanded = Boolean(keyword) || expandedNoteGroups.has(key);
        if (!expanded) return '';
        const itemsHtml = items.map((item) => `
          <button type="button" data-action="open-note" data-note-book="${item.book}" data-note-chapter="${item.chapter}" data-note-verse="${item.verse}">
            <strong>${escapeHtml(book?.title ?? item.book)} ${item.chapter}:${item.verse}</strong>
            <span>${escapeHtml(item.text)}</span>
          </button>
        `).join('');
        return `<div class="bible-collapsible-group-content" data-note-group-content="${escapeHtml(key)}">${itemsHtml}</div>`;
      }).join('');
      return `
        <section class="bible-library-branch" data-note-book="${escapeHtml(bookSlug)}">
          <h4>${escapeHtml(book?.title ?? bookSlug)}</h4>
          <div class="bible-library-grid">${chapterGrid}</div>
          ${chapterEntries}
        </section>
      `;
    }).join('');

    noteSectionList.innerHTML = `<div class="bible-library-grid">${bookGrid}</div>${branches}`;
    updateLibrarySearchStatus();
  };

  const toggleReaderBookmarks = () => {
    if (!readerBookmarkToggle) return;
    const expanded = readerBookmarkToggle.getAttribute('aria-expanded') === 'true';
    if (!expanded) renderBookmarks();
    readerBookmarkToggle.setAttribute('aria-expanded', String(!expanded));
    bookmarkList.hidden = expanded;
  };

  const toggleReaderNotes = () => {
    const expanded = readerNoteToggle.getAttribute('aria-expanded') === 'true';
    readerNoteToggle.setAttribute('aria-expanded', String(!expanded));
    noteSectionList.hidden = expanded;
  };

  const prayerDateKey = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const prayerIndexForDate = () => {
    const today = new Date();
    const seed = today.getFullYear() * 372 + (today.getMonth() + 1) * 31 + today.getDate();
    return data.prayers.length ? seed % data.prayers.length : 0;
  };

  const readPrayerIndex = () => {
    const date = prayerDateKey();
    try {
      const saved = JSON.parse(window.localStorage.getItem(DAILY_PRAYER_KEY) || '{}') as { date?: string; index?: number };
      if (saved.date === date && Number.isInteger(saved.index) && Number(saved.index) >= 0 && Number(saved.index) < data.prayers.length) {
        return Number(saved.index);
      }
    } catch {
      // Use the date-based prayer when local storage is unavailable or invalid.
    }
    return prayerIndexForDate();
  };

  const writePrayerIndex = (index: number) => {
    try {
      window.localStorage.setItem(DAILY_PRAYER_KEY, JSON.stringify({ date: prayerDateKey(), index }));
    } catch {
      notify('今日祷告暂时无法保存到浏览器。');
    }
  };

  const renderPrayer = (index: number, persist = false) => {
    if (!data.prayers.length) return;
    currentPrayerIndex = (index + data.prayers.length) % data.prayers.length;
    const prayer = data.prayers[currentPrayerIndex];
    prayerDate.textContent = new Intl.DateTimeFormat('zh-CN', {
      month: 'long',
      day: 'numeric',
      weekday: 'long'
    }).format(new Date());
    prayerTheme.textContent = prayer.theme;
    prayerTitle.textContent = prayer.title;
    prayerText.textContent = prayer.prayer;
    prayerReference.textContent = prayer.reference;
    prayerCount.textContent = `${currentPrayerIndex + 1} / ${data.prayers.length}`;
    if (persist) writePrayerIndex(currentPrayerIndex);
  };

  const refreshPrayer = () => {
    if (data.prayers.length < 2) return;
    const offset = 1 + Math.floor(Math.random() * (data.prayers.length - 1));
    renderPrayer(currentPrayerIndex + offset, true);
    notify('已换一篇祷告。');
  };

  const renderSpeechVoices = () => {
    const recordings = recordedBibleChapters[chapterKey(currentBook, currentChapter)];
    const [male, female] = speechVoiceSelect.options;
    male.textContent = heyGenSpeechAvailable || recordings?.guoliang ? '男声 Guoliang' : '男声（云扬）';
    female.disabled = !heyGenSpeechAvailable && !recordings?.shuxian;
    female.hidden = female.disabled;
    speechVoiceSelect.value = female.disabled ? 'guoliang' : speechVoice;
  };

  const renderAll = (targetVerse?: number, options: RenderOptions = {}) => {
    renderSpeechVoices();
    selectedTestament = currentBookInfo().testament;
    renderBooks();
    renderChapters();
    renderVerses(targetVerse, options);
    renderReadingProgress();
    renderBookmarks();
    renderNotes();
  };

  const gotoReference = (book: string, chapter: number, verse?: number) => {
    const nextBook = bookBySlug(book);
    if (!nextBook) return;
    stopSpeech();
    currentBook = book;
    currentChapter = Math.min(Math.max(chapter, 1), nextBook.chapters);
    selectedTestament = nextBook.testament;
    searchResults.hidden = true;
    if (mobileSearchResults) mobileSearchResults.hidden = true;
    directory.classList.remove('is-open');
    renderAll(verse);
  };

  const resumeSelectedBook = () => {
    if (fullTextStatus === 'loading') {
      notify('圣经全文正在载入，请稍后继续阅读。');
      return;
    }
    if (fullTextStatus === 'failed') {
      notify('圣经全文载入失败，暂时无法恢复阅读位置。');
      return;
    }

    const book = currentBookInfo();
    let nextUnread: { chapter: number; verse: number } | null = null;
    for (let chapter = 1; chapter <= book.chapters; chapter += 1) {
      const sample = data.samples[chapterKey(currentBook, chapter)];
      if (!sample) continue;
      const verseIndex = sample.verses.findIndex((_, index) => !isReadVerse(currentBook, chapter, index + 1));
      if (verseIndex < 0) continue;
      nextUnread = { chapter, verse: verseIndex + 1 };
      break;
    }

    if (!nextUnread) {
      notify(`${book.title}已经全部读完。`);
      return;
    }

    gotoReference(currentBook, nextUnread.chapter, nextUnread.verse);
  };

  const aliases = data.books
    .flatMap((book) => [
      { alias: book.title, priority: 1 },
      { alias: book.shortName, priority: 2 },
      { alias: book.slug, priority: 3 },
      { alias: book.title.slice(0, 2), priority: 4 },
      { alias: book.title.slice(0, 1), priority: 5 }
    ].map((item) => ({ alias: item.alias.toLocaleLowerCase(), book: book.slug, priority: item.priority })))
    .filter((item, index, list) => item.alias && list.findIndex((next) => next.alias === item.alias && next.book === item.book) === index)
    .sort((first, second) => second.alias.length - first.alias.length || first.priority - second.priority);

  const parseReference = (raw: string) => {
    const value = raw.trim().toLocaleLowerCase().replace(/\s+/g, '').replace(/[－—–]/g, '-').replace(/^第/, '');
    if (!value) return null;
    for (const item of aliases) {
      if (!value.startsWith(item.alias)) continue;
      const rest = value.slice(item.alias.length).replace(/^[-_./:：,，]+/, '').replace(/^第/, '');
      const match = rest.match(/^(\d+)(?:章)?(?:[-_./:：,，]+|第)?(\d+)?(?:节)?/);
      if (!match) continue;
      return { book: item.book, chapter: Number(match[1]), verse: match[2] ? Number(match[2]) : undefined };
    }
    return null;
  };

  const runSearch = () => {
    const keyword = searchInput.value.trim();
    searchResults.innerHTML = '';
    if (mobileSearchResults) mobileSearchResults.innerHTML = '';
    if (!keyword) {
      searchResults.hidden = true;
      if (mobileSearchResults) mobileSearchResults.hidden = true;
      searchStatus.textContent = '可搜关键词，也可输入创-1-2、创世-1-2、约3:16。';
      return;
    }

    const reference = parseReference(keyword);
    if (reference) {
      const hasChapter = Boolean(data.samples[chapterKey(reference.book, reference.chapter)]);
      searchStatus.textContent = hasChapter ? '已定位经文引用。' : '引用已识别，但该章正文暂未导入。';
      gotoReference(reference.book, reference.chapter, reference.verse);
      return;
    }

    const normalized = keyword.toLocaleLowerCase();
    const matches = Object.values(data.samples).flatMap((sample) => sample.verses
      .map((text, index) => ({ sample, text, verse: index + 1 }))
      .filter((item) => item.text.toLocaleLowerCase().includes(normalized)));

    searchStatus.textContent = `找到 ${matches.length} 条经文结果。`;
    searchResults.hidden = false;
    const resultMarkup = matches.length ? matches.map((item) => {
      const book = bookBySlug(item.sample.book);
      return `
        <button type="button" data-goto-book="${item.sample.book}" data-goto-chapter="${item.sample.chapter}" data-goto-verse="${item.verse}">
          <strong>${escapeHtml(book?.title ?? item.sample.book)} ${item.sample.chapter}:${item.verse}</strong>
          <span>${escapeHtml(item.text)}</span>
        </button>
      `;
    }).join('') : '<p>当前收录经文中没有找到匹配内容。</p>';
    searchResults.innerHTML = resultMarkup;
    if (mobileSearchResults) {
      mobileSearchResults.hidden = false;
      mobileSearchResults.innerHTML = resultMarkup;
    }
  };

  const renderSpeechControls = () => {
    const isActive = speechState !== 'idle';
    const isPaused = speechState === 'paused';
    const pauseActionLabel = isPaused ? '继续朗读' : '暂停朗读';
    const readActionLabel = isActive ? '重新从未读处朗读本章' : '从未读处朗读本章';
    readChapterButton.setAttribute('aria-label', readActionLabel);
    readChapterButton.setAttribute('title', readActionLabel);
    readChapterButton.setAttribute('aria-pressed', String(isActive));
    pauseReadingButton.dataset.speechState = isPaused ? 'paused' : 'playing';
    pauseReadingButton.setAttribute('aria-label', pauseActionLabel);
    pauseReadingButton.setAttribute('title', pauseActionLabel);
    pauseReadingButton.setAttribute('aria-pressed', String(isPaused));
    pauseReadingButton.disabled = !isActive;
  };

  const setSpeechState = (nextState: typeof speechState) => {
    speechState = nextState;
    renderSpeechControls();
  };

  const releaseActiveAudio = () => {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.removeAttribute('src');
      activeAudio.load();
      activeAudio = null;
    }
    if (activeAudioUrl) {
      URL.revokeObjectURL(activeAudioUrl);
      activeAudioUrl = null;
    }
  };

  const stopSpeech = () => {
    speechRequestToken += 1;
    activeSpeechController?.abort();
    activeSpeechController = null;
    activeReading = null;
    releaseActiveAudio();
    if (activeNativeUtterance || pendingNativeSpeech) {
      if (activeNativeUtterance) {
        activeNativeUtterance.onend = null;
        activeNativeUtterance.onerror = null;
      }
      activeNativeUtterance = null;
      pendingNativeSpeech = null;
      window.speechSynthesis.cancel();
    }
    setSpeechState('idle');
  };

  const toggleSpeechPause = async () => {
    if (speechState === 'playing') {
      setSpeechState('paused');
      if (activeNativeUtterance) window.speechSynthesis.pause();
      else activeAudio?.pause();
      notify('已暂停朗读。');
      return;
    }
    if (speechState !== 'paused') return;

    setSpeechState('playing');
    if (pendingNativeSpeech) {
      const start = pendingNativeSpeech;
      pendingNativeSpeech = null;
      start();
      notify('已继续朗读。');
      return;
    }
    if (activeNativeUtterance) {
      window.speechSynthesis.resume();
      notify('已继续朗读。');
      return;
    }
    if (!activeAudio) {
      notify('已继续朗读，音频准备完成后将播放。');
      return;
    }
    const requestToken = speechRequestToken;
    try {
      await activeAudio.play();
      if (requestToken === speechRequestToken) notify('已继续朗读。');
    } catch {
      if (requestToken !== speechRequestToken || isSpeechPaused()) return;
      stopSpeech();
      notify('浏览器未能继续播放，请重新朗读。');
    }
  };

  const localSpeechEndpoint = 'http://127.0.0.1:9000/api/bible-tts';
  const hostedSpeechEndpoint = 'https://www.magicj.cn/api/bible-translation';
  const isLocalPreview = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  let speechEndpoint = isLocalPreview ? localSpeechEndpoint : '/api/bible-translation';

  const fetchSpeech = async (path: string, options: RequestInit) => {
    const endpoint = speechEndpoint;
    try {
      return await fetch(endpoint + path, options);
    } catch (error) {
      if (endpoint !== localSpeechEndpoint || options.signal?.aborted) throw error;
      speechEndpoint = hostedSpeechEndpoint;
      return fetch(speechEndpoint + path, options);
    }
  };

  const splitSpeechText = (text: string, maxLength = 42) => {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized) return [];
    const sentences = normalized.match(/[^。！？；!?;]+[。！？；!?;]?/g) || [normalized];
    const parts: string[] = [];

    sentences.forEach((sentence) => {
      let remaining = sentence.trim();
      while (remaining.length > maxLength) {
        const candidate = remaining.slice(0, maxLength + 1);
        const punctuationIndex = Math.max(
          candidate.lastIndexOf('，'),
          candidate.lastIndexOf('、'),
          candidate.lastIndexOf('：'),
          candidate.lastIndexOf(','),
          candidate.lastIndexOf(':')
        );
        const splitAt = punctuationIndex >= Math.floor(maxLength * 0.55) ? punctuationIndex + 1 : maxLength;
        parts.push(remaining.slice(0, splitAt));
        remaining = remaining.slice(splitAt).trim();
      }
      if (remaining) parts.push(remaining);
    });

    const segments: string[] = [];
    let current = '';
    parts.forEach((part) => {
      if (current && current.length + part.length > maxLength) {
        segments.push(current);
        current = part;
      } else {
        current += part;
      }
    });
    if (current) segments.push(current);
    return segments;
  };

  const rememberSpeechAudio = (key: string, result: SpeechAudio) => {
    speechAudioCache.delete(key);
    speechAudioCache.set(key, result);
    while (speechAudioCache.size > 64) {
      const oldest = speechAudioCache.keys().next().value;
      if (!oldest) break;
      speechAudioCache.delete(oldest);
    }
  };

  const loadSpeechAudio = async (source: SpeechSource, index: number): Promise<SpeechAudio | (RecordedSpeech & { count: number }) | { error: Error }> => {
    if ('recording' in source) return { recording: source.recording, count: 1 };
    const legacy = 'segments' in source;
    const body = JSON.stringify(legacy ? { text: source.segments[index] } : { ...source, part: index });
    try {
      const cached = speechAudioCache.get(body);
      if (cached) return cached;
      const controller = new AbortController();
      activeSpeechController = controller;
      try {
        const response = await fetchSpeech('', {
          method: 'POST',
          headers: { Accept: 'audio/mpeg', 'Content-Type': 'application/json' },
          body,
          signal: controller.signal
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const count = legacy ? undefined : Number(response.headers.get('X-TTS-Parts'));
        const audio = await response.blob();
        if (!audio.size || !audio.type.startsWith('audio/') ||
            (count !== undefined && (!Number.isInteger(count) || count <= index))) {
          throw new Error('invalid audio');
        }
        const result = { audio, count };
        rememberSpeechAudio(body, result);
        return result;
      } finally {
        if (activeSpeechController === controller) activeSpeechController = null;
      }
    } catch (error) {
      return { error: error as Error };
    }
  };

  const playNativeSpeechSegment = (segments: string[], index: number, requestToken: number) => {
    if (requestToken !== speechRequestToken || index >= segments.length) return;
    const voice = window.speechSynthesis.getVoices().find((candidate) =>
      candidate.lang.toLowerCase().startsWith('zh')
      && !/female|女/i.test(candidate.name)
      && /yunyang|kangkang|云扬|康康|\bmale\b|男声|男性/i.test(candidate.name));
    if (!voice) {
      stopSpeech();
      notify('云端男声暂不可用，设备也没有可用的中文男声，请稍后重试。');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(segments[index]);
    utterance.lang = 'zh-CN';
    utterance.rate = speechRate;
    utterance.voice = voice;
    notify('正在使用设备中文男声朗读。');
    activeNativeUtterance = utterance;
    utterance.onend = () => {
      if (activeNativeUtterance !== utterance || requestToken !== speechRequestToken) return;
      activeNativeUtterance = null;
      if (index + 1 < segments.length) playNativeSpeechSegment(segments, index + 1, requestToken);
      else setSpeechState('idle');
    };
    utterance.onerror = () => {
      if (activeNativeUtterance !== utterance || requestToken !== speechRequestToken) return;
      stopSpeech();
      notify('设备朗读失败，请检查浏览器的语音设置后重试。');
    };
    const start = () => {
      if (requestToken === speechRequestToken) window.speechSynthesis.speak(utterance);
    };
    if (speechState === 'paused') pendingNativeSpeech = start;
    else start();
  };

  const playSpeechSegment = async (
    source: SpeechSource,
    index: number,
    requestToken: number,
    prepared?: ReturnType<typeof loadSpeechAudio>
  ) => {
    if (requestToken !== speechRequestToken) return;
    let result = await (prepared || loadSpeechAudio(source, index));
    if (requestToken !== speechRequestToken) return;
    const legacy = 'segments' in source;
    if (legacy && 'error' in result && result.error.name !== 'AbortError') {
      result = await loadSpeechAudio(source, index);
    }
    if (requestToken !== speechRequestToken) return;
    if ('error' in result) {
      if (result.error.name === 'AbortError') return;
      if (legacy && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
        playNativeSpeechSegment(source.segments, index, requestToken);
      } else {
        stopSpeech();
        notify(legacy ? '云端男声生成失败，且当前浏览器不支持设备朗读。' : 'HeyGen 朗读暂不可用，请稍后重试。');
      }
      return;
    }

    const count = legacy ? source.segments.length : result.count ?? 0;
    const nextAudio = index + 1 < count ? loadSpeechAudio(source, index + 1) : undefined;
    const recording = 'recording' in result ? result.recording : undefined;
    const audioUrl = 'audio' in result ? URL.createObjectURL(result.audio) : result.recording.url;
    const audio = new Audio(audioUrl);
    if (recording?.startTime) audio.currentTime = recording.startTime;
    audio.playbackRate = speechRate;
    audio.preservesPitch = true;
    activeAudio = audio;
    activeAudioUrl = recording ? null : audioUrl;
    audio.onplay = () => {
      if (activeAudio === audio && requestToken === speechRequestToken) setSpeechState('playing');
    };
    audio.onpause = () => {
      if (activeAudio === audio && requestToken === speechRequestToken && !audio.ended && speechState !== 'idle') {
        setSpeechState('paused');
      }
    };
    audio.onended = () => {
      if (activeAudio !== audio || requestToken !== speechRequestToken) return;
      releaseActiveAudio();
      if (nextAudio) {
        void playSpeechSegment(source, index + 1, requestToken, nextAudio);
      } else {
        stopSpeech();
      }
    };
    audio.onerror = () => {
      if (activeAudio !== audio || requestToken !== speechRequestToken) return;
      stopSpeech();
      notify('朗读音频播放失败，请重新播放。');
    };
    if (speechState === 'paused') return;
    try {
      await audio.play();
    } catch {
      if (requestToken !== speechRequestToken || isSpeechPaused()) return;
      stopSpeech();
      notify('浏览器未能开始播放，请再次点击朗读。');
    }
  };

  const speak = (sample: ChapterSample, startIndex: number, initialState: 'playing' | 'paused' = 'playing') => {
    stopSpeech();
    const requestToken = speechRequestToken;
    const { book, chapter, verses } = sample;
    if (!verses.length) {
      notify('该章没有可朗读的正文。');
      return;
    }
    let source: SpeechSource;
    const voice = speechVoiceSelect.value === 'shuxian' ? 'shuxian' : 'guoliang';
    const recording = recordedBibleChapters[chapterKey(book, chapter)]?.[voice];
    if (recording && recording.verseStarts[startIndex] !== undefined) {
      source = { recording: { url: recording.url, startTime: recording.verseStarts[startIndex] } };
    } else if (heyGenSpeechAvailable) {
      source = { book, chapter, startVerse: startIndex + 1, voice };
    } else {
      const title = bookBySlug(book)?.title ?? sample.title;
      const startCue = startIndex > 0 ? `从第${startIndex + 1}节开始。` : '';
      source = { segments: splitSpeechText(`${title}，第${chapter}章。${startCue}${verses.slice(startIndex).join('')}`) };
    }
    activeReading = { sample, startIndex };
    setSpeechState(initialState);
    void playSpeechSegment(source, 0, requestToken);
  };

  const canEditCloud = () => {
    if (session && loadedCloudOwner === session.uid && automaticCloudSyncEnabled) return true;
    notify(session ? '云端阅读记录尚未就绪，请等待或重试同步。' : '请先登录，记录会保存到账号云端。');
    return false;
  };

  const toggleBookmark = (verse: number) => {
    if (!canEditCloud()) return;
    const sample = currentSample();
    if (!sample) return;
    const existing = state.bookmarks.find((item) => item.book === sample.book && item.chapter === sample.chapter && item.verse === verse);
    if (existing) {
      state.bookmarks = state.bookmarks.filter((item) => item.id !== existing.id);
      persist('已取消收藏。');
    } else {
      const time = nowIso();
      state.bookmarks = [{
        id: createId(),
        book: sample.book,
        chapter: sample.chapter,
        verse,
        text: sample.verses[verse - 1],
        createdAt: time,
        updatedAt: time
      }, ...state.bookmarks];
      persist('经文已收藏。');
    }
    const bookmarked = isBookmarked(sample.book, sample.chapter, verse);
    const bookmarkButton = root.querySelector<HTMLButtonElement>(
      `#${CSS.escape(verseKey(sample.book, sample.chapter, verse))} [data-action="toggle-bookmark"]`
    );
    if (bookmarkButton) {
      const label = bookmarked ? '取消收藏' : '收藏';
      bookmarkButton.textContent = bookmarked ? '★' : '☆';
      bookmarkButton.title = label;
      bookmarkButton.setAttribute('aria-label', label);
    }
    bookmarkTotal.textContent = `${state.bookmarks.length} 条`;
    updateLibrarySearchStatus();
    if (!bookmarkList.hidden || (bookmarkSectionList && bookmarkSectionList.offsetParent !== null)) {
      renderBookmarks();
    }
  };

  const toggleReadVerse = (verse: number, trigger: HTMLElement) => {
    if (!session) {
      setReadingSyncStatus('请先登录，阅读进度才会保存到云端。', 'error');
      notify('请先登录后再保存阅读进度。');
      return;
    }
    if (!automaticCloudSyncEnabled) {
      setReadingSyncStatus('云端同步不可用，请先重试同步。', 'error');
      notify('云端同步不可用，阅读进度未保存。');
      return;
    }

    const key = verseKey(currentBook, currentChapter, verse);
    const nextReadVerses = new Set(readVerses);
    const nextRead = !nextReadVerses.has(key);

    if (nextRead) nextReadVerses.add(key);
    else nextReadVerses.delete(key);

    readVerses = nextReadVerses;
    state.readVerses = [...readVerses];
    const verseElement = root.querySelector<HTMLElement>(`#${CSS.escape(key)}`);
    verseElement?.classList.toggle('is-read', nextRead);
    trigger.setAttribute('aria-pressed', String(nextRead));
    updateReadingProgress();
    const chapterButton = chapterList.querySelector<HTMLButtonElement>(`[data-chapter="${currentChapter}"]`);
    const chapterProgress = getProgressSummary(currentBook, currentChapter);
    const chapterComplete = chapterProgress.total > 0 && chapterProgress.read >= chapterProgress.total;
    chapterButton?.classList.toggle('is-complete', chapterComplete);
    chapterButton?.setAttribute('aria-label', `${currentBookInfo().title} ${currentChapter}章${chapterComplete ? '，已读完' : ''}`);
    persist();
  };

  const handleChapterClick = (chapter: number) => {
    const book = currentBook;
    const key = chapterKey(book, chapter);
    if (chapterClickTimer && pendingChapterKey === key) {
      window.clearTimeout(chapterClickTimer);
      chapterClickTimer = undefined;
      pendingChapterKey = null;
      if (!session || !automaticCloudSyncEnabled) {
        notify(session ? '云端同步不可用，请先重试同步。' : '请先登录后再保存阅读进度。');
        return;
      }
      const sample = data.samples[key];
      if (fullTextStatus !== 'ready' || !sample?.verses.length) {
        notify('该章完整经文尚未载入，请稍后重试。');
        return;
      }
      stopSpeech();
      currentChapter = chapter;
      sample.verses.forEach((_, index) => readVerses.add(verseKey(book, chapter, index + 1)));
      state.readVerses = [...readVerses];
      renderAll(undefined, { updateLastRead: false, preserveReaderPosition: true });
      persist('整章已标记为已读。');
      return;
    }
    window.clearTimeout(chapterClickTimer);
    pendingChapterKey = key;
    chapterClickTimer = window.setTimeout(() => {
      chapterClickTimer = undefined;
      pendingChapterKey = null;
      if (currentBook !== book) return;
      stopSpeech();
      currentChapter = chapter;
      renderAll(1);
    }, 320);
  };

  const openNoteEditor = (book: string, chapter: number, verse: number) => {
    const bookInfo = bookBySlug(book);
    const sample = data.samples[chapterKey(book, chapter)];
    const verseText = sample?.verses[verse - 1] ?? '';
    if (!bookInfo || !verseText) {
      notify('本节经文尚未载入，暂时不能添加笔记。');
      return;
    }

    const existing = noteForVerse(book, chapter, verse);
    activeNoteTarget = { book, chapter, verse, verseText };
    noteReference.textContent = `${bookInfo.title} ${chapter}:${verse}`;
    noteVerse.textContent = verseText;
    noteText.value = existing?.text ?? '';
    noteStatus.textContent = existing ? '正在编辑已保存的笔记。' : '保存后将回读云端确认。';
    deleteNoteButton.hidden = !existing;
    noteModal.showModal();
    window.setTimeout(() => noteText.focus(), 60);
  };

  const saveActiveNote = () => {
    if (!canEditCloud()) return;
    if (!activeNoteTarget) return;
    const text = noteText.value.trim();
    if (!text) {
      noteStatus.textContent = '请输入笔记内容。';
      return;
    }

    const existing = noteForVerse(activeNoteTarget.book, activeNoteTarget.chapter, activeNoteTarget.verse);
    const time = nowIso();
    if (existing) {
      state.notes = state.notes.map((item) => item.id === existing.id ? { ...item, text, updatedAt: time } : item);
    } else {
      state.notes = [{
        id: createId(),
        book: activeNoteTarget.book,
        chapter: activeNoteTarget.chapter,
        verse: activeNoteTarget.verse,
        text,
        createdAt: time,
        updatedAt: time
      }, ...state.notes];
    }

    persist('笔记已保存。');
    noteModal.close();
    renderAll(activeNoteTarget.verse);
  };

  const deleteActiveNote = () => {
    if (!canEditCloud()) return;
    if (!activeNoteTarget) return;
    const existing = noteForVerse(activeNoteTarget.book, activeNoteTarget.chapter, activeNoteTarget.verse);
    if (!existing) {
      noteModal.close();
      return;
    }

    state.notes = state.notes.filter((item) => item.id !== existing.id);
    persist('笔记已删除。');
    noteModal.close();
    renderAll(activeNoteTarget.verse);
  };

  const loadCloudState = async (ownerId: string): Promise<ReaderState | null> => {
    const item = await cloudStore.load(ownerId);
    if (!item?.lastRead) return null;
    return {
      lastRead: item.lastRead,
      bookmarks: Array.isArray(item.bookmarks) ? item.bookmarks : [],
      notes: Array.isArray(item.notes) ? item.notes : [],
      readVerses: Array.isArray(item.readVerses) ? item.readVerses.filter((verse: unknown): verse is string => typeof verse === 'string') : [],
      bookStatuses: item.bookStatuses && typeof item.bookStatuses === 'object' && !Array.isArray(item.bookStatuses)
        ? Object.fromEntries(Object.entries(item.bookStatuses).filter((entry): entry is [string, BookReadingStatus] => entry[1] === 'reading' || entry[1] === 'read' || entry[1] === 'none'))
        : undefined,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : nowIso()
    };
  };

  const syncCloudState = async (nextReadVerses = readVerses) => {
    const activeSession = session;
    if (!activeSession || loadedCloudOwner !== activeSession.uid) throw new Error('云端记录尚未读取完成，已阻止保存。');
    const payload: ReaderState = {
      ...state,
      lastRead: { ...state.lastRead },
      bookmarks: state.bookmarks.map((item) => ({ ...item })),
      notes: state.notes.map((item) => ({ ...item })),
      readVerses: [...nextReadVerses],
      bookStatuses: { ...bookStatuses }
    };
    const editRevision = cloudEditRevision;
    const accountRevision = readerAccountRevision;
      const write = async () => {
        const actualSession = await getCloudSession();
        if (!actualSession || actualSession.uid !== activeSession.uid || session?.uid !== activeSession.uid || accountRevision !== readerAccountRevision) throw new Error('登录账号已改变，请重新同步。');
        await cloudStore.save(activeSession.uid, activeSession.account, payload);
        if (session?.uid === activeSession.uid && accountRevision === readerAccountRevision) savedCloudEditRevision = editRevision;
    };
    const pending = cloudWriteQueue.then(write, write);
    cloudWriteQueue = pending.catch(() => undefined);
    cloudWritesInFlight += 1;
    try {
      await pending;
      return session?.uid === activeSession.uid && accountRevision === readerAccountRevision && editRevision === cloudEditRevision;
    } finally {
      cloudWritesInFlight -= 1;
    }
  };

  const performCloudSessionSync = async (nextSession: CloudSession, silent = false) => {
    reauthenticationRequired = false;
    if (session?.uid !== nextSession.uid) {
      loadedCloudOwner = null;
      cloudEditRevision = savedCloudEditRevision = 0;
      readerAccountRevision += 1;
    }
    const accountRevision = readerAccountRevision;
    session = nextSession;
    automaticCloudSyncEnabled = false;
    renderLoginState(session);
    if (!silent) setReadingSyncStatus('正在读取云端阅读进度…', 'saving');

    const accountStateKey = accountStorageKey(STORAGE_KEY, session.uid);
    // Preserve unsaved edits when recovering from a failed write, including manual retries.
    if (cloudEditRevision > savedCloudEditRevision && stateStorageKey === accountStateKey) await syncCloudState();
    const editRevision = cloudEditRevision;
    const cloudState = await loadCloudState(nextSession.uid);
    if (accountRevision !== readerAccountRevision || session?.uid !== nextSession.uid || editRevision !== cloudEditRevision) return false;
    loadedCloudOwner = nextSession.uid;
    automaticCloudSyncEnabled = true;
    const preserveReaderPosition = stateStorageKey === accountStateKey || params.has('book');
    const fallbackSnapshot: ReaderState = {
      ...fallbackState,
      readVerses: [],
      bookStatuses: {}
    };
    const resolved = resolveAccountSnapshot({
      uid: session.uid,
      cloud: cloudState,
      accountCache: null,
      legacy: null,
      legacyOwner: null,
      fallback: fallbackSnapshot
    });

    state = resolved.snapshot as ReaderState;
    readVerses = new Set(state.readVerses ?? []);
    bookStatuses = { ...(state.bookStatuses ?? {}) };
    stateStorageKey = accountStateKey;
    if (!preserveReaderPosition) {
      currentBook = state.lastRead.book;
      currentChapter = state.lastRead.chapter;
      selectedTestament = currentBookInfo().testament;
    }

    if (resolved.shouldWriteCloud) {
      state.updatedAt = nowIso();
      if (!silent) setReadingSyncStatus('正在建立账号阅读档案…', 'saving');
      await syncCloudState();
    }
    if (accountRevision !== readerAccountRevision || session?.uid !== nextSession.uid) return false;
    const cached = cacheSyncedState();
    const targetVerse = preserveReaderPosition
      ? Number(new URLSearchParams(window.location.search).get('verse') || '') || undefined
      : state.lastRead.verse;
    renderAll(targetVerse, { updateLastRead: false, preserveReaderPosition });
    if (!silent) {
      setReadingSyncStatus('已从云端读取阅读记录。', 'saved');
    }
    return cached;
  };

  const synchronizeCloudSession = async (
    nextSession: CloudSession,
    options: { notifySuccess?: boolean; closeLogin?: boolean; silent?: boolean } = {}
  ) => {
    let cached: boolean;
    if (cloudSessionSyncPromise && cloudSessionSyncUid === nextSession.uid) {
      cached = await cloudSessionSyncPromise;
    } else {
      if (cloudSessionSyncPromise) await cloudSessionSyncPromise.catch(() => false);
      cloudSessionSyncUid = nextSession.uid;
      const pending = performCloudSessionSync(nextSession, Boolean(options.silent));
      cloudSessionSyncPromise = pending;
      try {
        cached = await pending;
      } finally {
        if (cloudSessionSyncPromise === pending) {
          cloudSessionSyncPromise = null;
          cloudSessionSyncUid = null;
        }
      }
    }
    if (options.notifySuccess) notify(cached ? '已登录并同步阅读数据。' : '云端已保存，但本地缓存更新失败。');
    if (options.closeLogin && loginModal.open) loginModal.close();
  };

  const refreshActiveCloudSession = () => {
    const activeSession = session ?? getRememberedSession();
    if (!activeSession || refreshingCloudSession || document.visibilityState === 'hidden' || syncTimer || cloudWritesInFlight > 0 || cloudSessionSyncPromise) return;
    const accountRevision = readerAccountRevision;
    refreshingCloudSession = true;
    void getCloudSession().then(async (verifiedSession) => {
      if (!verifiedSession || verifiedSession.uid !== activeSession.uid || accountRevision !== readerAccountRevision
        || (session && session.uid !== activeSession.uid)) return;
      await synchronizeCloudSession(verifiedSession, { silent: true });
    }).catch(markCloudSyncUnavailable).finally(() => { refreshingCloudSession = false; });
  };

  window.addEventListener('site-auth-change', (event) => {
    const nextSession = event instanceof CustomEvent ? event.detail as CloudSession | null : null;
    if (!nextSession) {
      resetReaderForSignedOutSession();
      return;
    }
    if (session?.uid !== nextSession.uid) readerAccountRevision += 1;
    void synchronizeCloudSession(nextSession, { silent: true }).catch(markCloudSyncUnavailable);
  });
  window.addEventListener('focus', refreshActiveCloudSession);
  window.addEventListener('beforeunload', event => {
    if (cloudEditRevision > savedCloudEditRevision || cloudWritesInFlight) event.preventDefault();
  });
  window.addEventListener('online', refreshActiveCloudSession);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshActiveCloudSession();
  });
  window.setInterval(refreshActiveCloudSession, 15_000);

  const finishLogin = async (nextSession: CloudSession) => {
    if (loginModal.open) loginModal.close();
    try {
      await synchronizeCloudSession(nextSession, { notifySuccess: true });
    } catch (error) {
      markCloudSyncUnavailable(error);
      loginStatus.textContent = '已登录，但云端同步失败，请点击“重试同步”。';
    }
  };

  const startSignUp = async () => {
    const form = new FormData(loginForm);
    const email = String(form.get('email') || '').trim();
    const password = String(form.get('password') || '');
    if (!email || !password) {
      loginStatus.textContent = '请先填写邮箱和密码。';
      return;
    }
    try {
      verifySignUp = await startEmailSignUp(email, password);
      verifyField.hidden = false;
      loginStatus.textContent = '验证码已发送，请输入验证码后点击登录。';
    } catch (error) {
      loginStatus.textContent = error instanceof Error ? error.message : '注册失败，请稍后重试。';
    }
  };

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (loginSubmit.disabled) return;
    loginSubmit.disabled = true;
    loginStatus.textContent = '正在登录…';
    const form = new FormData(loginForm);
    const email = String(form.get('email') || '').trim();
    const password = String(form.get('password') || '');
    const verificationCode = String(form.get('verificationCode') || '').trim();
    try {
      if (verifySignUp) {
        if (!verificationCode) {
          loginStatus.textContent = '请输入邮箱验证码。';
          return;
        }
        await finishLogin(await verifySignUp(verificationCode));
        verifySignUp = null;
        return;
      }
      await finishLogin(await signInWithPassword(email, password));
    } catch (error) {
      loginStatus.textContent = error instanceof Error ? error.message : '登录失败，请检查邮箱和密码。';
    } finally {
      loginSubmit.disabled = false;
    }
  });

  noteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveActiveNote();
  });

  verseList.addEventListener('dblclick', (event) => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.bible-verse-actions')) return;
    const verseElement = target.closest<HTMLElement>('.bible-verse[data-verse]');
    const verse = Number(verseElement?.dataset.verse || '');
    if (verse) openNoteEditor(currentBook, currentChapter, verse);
  });

  verseList.addEventListener('pointerover', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const trigger = target.closest<HTMLElement>('[data-action="show-translation"]');
    if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    const verseElement = trigger.closest<HTMLElement>('.bible-verse[data-verse]');
    if (!verseElement) return;
    window.clearTimeout(translationHoverTimer);
    translationHoverTimer = window.setTimeout(() => {
      translationHoverTimer = undefined;
      void showTranslationPopover(verseElement);
    }, 2000);
  });

  verseList.addEventListener('pointerout', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const trigger = target.closest<HTMLElement>('[data-action="show-translation"]');
    if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    window.clearTimeout(translationHoverTimer);
    translationHoverTimer = undefined;
  });

  translationClose.addEventListener('click', () => {
    const trigger = activeTranslationVerse?.querySelector<HTMLButtonElement>('[data-action="show-translation"]');
    hideTranslationPopover();
    trigger?.focus({ preventScroll: true });
  });
  document.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('[data-bible-translation-popover], [data-action="show-translation"]')) return;
    hideTranslationPopover();
  });

  verseList.addEventListener('scroll', () => {
    if (activeTranslationVerse) positionTranslationPopover(activeTranslationVerse);
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (activeTranslationVerse) positionTranslationPopover(activeTranslationVerse);
  });
  window.addEventListener('scroll', () => {
    if (activeTranslationVerse) positionTranslationPopover(activeTranslationVerse);
  }, { passive: true });

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const trigger = target.closest<HTMLElement>('[data-feature-target], [data-feature-prev], [data-feature-next], [data-book], [data-chapter], [data-testament], [data-view-mode], [data-action], [data-goto-book]');
    if (!trigger) return;

    if (trigger.dataset.featureTarget) setFeature(Number(trigger.dataset.featureTarget));
    if (trigger.hasAttribute('data-feature-prev')) setFeature(requestedFeature - 1);
    if (trigger.hasAttribute('data-feature-next')) setFeature(requestedFeature + 1);
    if (trigger.dataset.testament === '旧约' || trigger.dataset.testament === '新约') {
      selectedTestament = trigger.dataset.testament;
      root.querySelectorAll('[data-testament]').forEach((button) => button.classList.toggle('is-active', button === trigger));
      renderBooks();
    }
    if (trigger.dataset.viewMode === 'grid' || trigger.dataset.viewMode === 'list') {
      viewMode = trigger.dataset.viewMode;
      root.querySelectorAll('[data-view-mode]').forEach((button) => button.classList.toggle('is-active', button === trigger));
      renderBooks();
    }
    if (trigger.dataset.book) handleBookCardClick(trigger.dataset.book);
    if (trigger.dataset.chapter) {
      handleChapterClick(Number(trigger.dataset.chapter));
    }
    if (trigger.dataset.gotoBook && trigger.dataset.gotoChapter) {
      gotoReference(trigger.dataset.gotoBook, Number(trigger.dataset.gotoChapter), Number(trigger.dataset.gotoVerse || '') || undefined);
    }
    if (trigger.dataset.action === 'open-note' && trigger.dataset.noteBook && trigger.dataset.noteChapter && trigger.dataset.noteVerse) {
      const noteBook = trigger.dataset.noteBook;
      const noteChapter = Number(trigger.dataset.noteChapter);
      const noteVerseNumber = Number(trigger.dataset.noteVerse);
      gotoReference(noteBook, noteChapter, noteVerseNumber);
      window.setTimeout(() => openNoteEditor(noteBook, noteChapter, noteVerseNumber), 120);
    }
    if (trigger.dataset.action === 'toggle-directory') directory.classList.toggle('is-open');
    if (trigger.dataset.action === 'toggle-reader-bookmarks') toggleReaderBookmarks();
    if (trigger.dataset.action === 'toggle-reader-notes') toggleReaderNotes();
    if (trigger.dataset.action === 'export-bookmarks') exportBookmarks();
    if (trigger.dataset.action === 'export-notes') exportNotes();
    if (trigger.dataset.action === 'refresh-prayer') refreshPrayer();
    if (trigger.dataset.action === 'toggle-bookmark-book' && trigger.dataset.bookKey) {
      const key = trigger.dataset.bookKey;
      if (expandedBookmarkBooks.has(key)) expandedBookmarkBooks.delete(key);
      else expandedBookmarkBooks.add(key);
      renderBookmarks();
    }
    if (trigger.dataset.action === 'toggle-bookmark-group' && trigger.dataset.groupKey) {
      const key = trigger.dataset.groupKey;
      if (expandedBookmarkGroups.has(key)) expandedBookmarkGroups.delete(key);
      else expandedBookmarkGroups.add(key);
      renderBookmarks();
    }
    if (trigger.dataset.action === 'toggle-note-book' && trigger.dataset.bookKey) {
      const key = trigger.dataset.bookKey;
      if (expandedNoteBooks.has(key)) expandedNoteBooks.delete(key);
      else expandedNoteBooks.add(key);
      renderNotes();
    }
    if (trigger.dataset.action === 'toggle-note-group' && trigger.dataset.groupKey) {
      const key = trigger.dataset.groupKey;
      if (expandedNoteGroups.has(key)) expandedNoteGroups.delete(key);
      else expandedNoteGroups.add(key);
      renderNotes();
    }
    if (trigger.dataset.action === 'cloud-logout' && cloudLogoutButton) {
      cloudLogoutButton.disabled = true;
      cloudLoginButtons.forEach((button) => { button.disabled = true; });
      void signOut().then(() => {
        if (loginModal.open) loginModal.close();
        setReadingSyncStatus('已退出账号。');
        notify('已退出账号。');
      }).catch((error) => {
        setReadingSyncStatus(cloudErrorMessage(error, '退出账号失败，请重试。'), 'error');
      }).finally(() => {
        cloudLogoutButton.disabled = false;
        cloudLoginButtons.forEach((button) => { button.disabled = false; });
      });
      return;
    }
    if (trigger.dataset.action === 'cloud-login') {
      const activeSession = session ?? getRememberedSession();
      if (activeSession && !reauthenticationRequired) {
        setReadingSyncStatus('正在重试云端同步…', 'saving');
        getCloudSession()
          .then((verifiedSession) => {
            if (!verifiedSession) {
              setReadingSyncStatus('登录已失效，请重新登录后同步。', 'error');
              loginModal.showModal();
              return;
            }
            return synchronizeCloudSession(verifiedSession, { notifySuccess: true });
          })
          .catch(markCloudSyncUnavailable);
      } else {
        loginModal.showModal();
      }
    }
    if (trigger.dataset.action === 'close-login') loginModal.close();
    if (trigger.dataset.action === 'close-note') noteModal.close();
    if (trigger.dataset.action === 'close-book-status') bookStatusModal.close();
    if (trigger.dataset.action === 'set-book-status') {
      const status = trigger.dataset.bookReadingStatus;
      if (status === 'reading' || status === 'read' || status === 'none') setBookReadingStatus(status);
    }
    if (trigger.dataset.action === 'delete-note') deleteActiveNote();
    if (trigger.dataset.action === 'start-signup') startSignUp();
    if (trigger.dataset.action === 'copy-group-guide') {
      const guideText = groupGuide?.innerText.trim();
      if (!guideText || !navigator.clipboard) notify('当前浏览器暂不支持复制。');
      else navigator.clipboard.writeText(guideText).then(() => notify('小组提纲已复制。')).catch(() => notify('复制失败，请手动选择文字。'));
    }
    if (trigger.dataset.action === 'read-chapter') {
      const sample = currentSample();
      if (sample) {
        const firstUnreadIndex = sample.verses.findIndex((_, index) => !isReadVerse(sample.book, sample.chapter, index + 1));
        speak(sample, Math.max(0, firstUnreadIndex));
      }
      else notify('该章正文暂未导入，无法朗读。');
    }
    if (trigger.dataset.action === 'toggle-speech-pause') void toggleSpeechPause();
    if (trigger.dataset.action === 'resume-reading') resumeSelectedBook();
    const verse = Number(trigger.dataset.verse || '');
    if (verse && trigger.dataset.action === 'toggle-bookmark') toggleBookmark(verse);
    if (verse && trigger.dataset.action === 'toggle-read-verse') void toggleReadVerse(verse, trigger);
    if (verse && trigger.dataset.action === 'show-translation') {
      const verseElement = trigger.closest<HTMLElement>('.bible-verse[data-verse]');
      if (!verseElement) return;
      if (activeTranslationVerse === verseElement && !translationPopover.hidden) hideTranslationPopover();
      else void showTranslationPopover(verseElement);
    }
  });

  searchInput.addEventListener('input', runSearch);
  readingThemeSelect.addEventListener('change', () => {
    const theme = readingThemeSelect.value;
    if (theme !== 'light' && theme !== 'dark' && theme !== 'warm') return;
    renderReadingTheme(theme);
    if (!writeReadingTheme(theme)) notify('阅读主题已切换，但当前浏览器无法长期保存。');
  });
  speechVoiceSelect.addEventListener('change', () => {
    const nextVoice = speechVoiceSelect.value === 'shuxian' ? 'shuxian' : 'guoliang';
    if (nextVoice === speechVoice) return;
    speechVoice = nextVoice;
    try {
      window.localStorage.setItem(SPEECH_VOICE_KEY, speechVoice);
    } catch {
      // The selection is still applied for this visit.
    }
    if (activeReading) speak(activeReading.sample, activeReading.startIndex, isSpeechPaused() ? 'paused' : 'playing');
  });
  speechRateSelect.addEventListener('change', () => {
    const nextRate = Number(speechRateSelect.value);
    if (!SPEECH_RATES.includes(nextRate)) {
      speechRateSelect.value = String(speechRate);
      return;
    }
    speechRate = nextRate;
    const saved = writeSpeechRate(speechRate);
    if (activeAudio) activeAudio.playbackRate = speechRate;
    notify(saved ? `朗读倍速已切换至 ${speechRate} 倍。` : `朗读倍速已切换至 ${speechRate} 倍，但当前浏览器无法长期保存。`);
  });
  librarySearchInput.addEventListener('input', () => {
    renderBookmarks();
    renderNotes();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !translationPopover.hidden) {
      translationClose.click();
      return;
    }
    if (featureStage.hidden || !(event.target instanceof Element)
      || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setFeature(requestedFeature + (event.key === 'ArrowRight' ? 1 : -1));
  });

  getCloudSession()
    .then(async (nextSession) => {
      if (!nextSession) {
        renderLoginState(session);
        return;
      }
      await synchronizeCloudSession(nextSession);
    })
    .catch(markCloudSyncUnavailable);

  syncFeatureView();
  window.addEventListener('hashchange', () => {
    syncFeatureView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });

  indexReadingProgress();
  renderReadingTheme(readReadingTheme());
  renderPrayer(readPrayerIndex());
  renderAll(Number(params.get('verse') || '') || undefined, { updateLastRead: false });
  void loadFullBibleText();
  void fetchSpeech('/health?tts=1', { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) return;
      const health = await response.json();
      heyGenSpeechAvailable = health.heyGenTtsAvailable === true;
      renderSpeechVoices();
    })
    .catch(() => {
      // The existing reading service remains available when the check fails.
    });
  const registerAccount = () => window.MagicJAccount?.register({
    beforeLeave: async () => {
      await cloudWriteQueue;
      if (cloudWritesInFlight || cloudEditRevision > savedCloudEditRevision) throw new Error('阅读记录尚未保存到云端，请先同步');
    },
    sync: async () => {
      const next = await getCloudSession();
      if (!next) throw new Error('请先登录');
      await synchronizeCloudSession(next);
      if (cloudEditRevision > savedCloudEditRevision) throw new Error('阅读记录尚未保存到云端');
    },
    backup: async () => {
      await cloudWriteQueue;
      if (cloudWritesInFlight || cloudEditRevision > savedCloudEditRevision) throw new Error('有未保存的阅读记录，请先同步后导出');
      const { readCloudBackup } = await import('./cloud-backup');
      return readCloudBackup('bible');
    }
  });
  window.addEventListener('magicj-account-ready', registerAccount);
  registerAccount();
}
