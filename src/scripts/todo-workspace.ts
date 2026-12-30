import type { CloudSession, CloudTodo, CloudTodoCategory, CloudTodoPlacement } from './todo-cloud';

const localTestMode = import.meta.env.DEV && new URLSearchParams(window.location.search).get('testAccount') === '1';
let cloudApi: Promise<typeof import('./todo-cloud')> | null = null;
let cloudApiImportRetry = 0;
const recoverCloudModuleCache = async (error: unknown) => {
  if (!import.meta.env.PROD || !(error instanceof Error)
    || !/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(error.message)) return;
  try {
    const key = 'mywebsite.todo-module-recovery.v1';
    const lastAttempt = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - lastAttempt < 300000) return;
    sessionStorage.setItem(key, String(Date.now()));
    const assetPath = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/_astro/`;
    for (const name of await caches.keys()) {
      if (!name.startsWith('j-space-')) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const url = new URL(request.url);
        if (url.origin === location.origin && url.pathname.startsWith(assetPath) && /\.m?js$/.test(url.pathname)) {
          await cache.delete(request);
        }
      }
    }
    // A fresh document also clears the browser's failed ES-module dependency map.
    location.reload();
  } catch {
    // Storage may be unavailable; keep the login controls usable and show the error.
  }
};
const loadCloudApi = () => {
  if (cloudApiImportRetry === 0) return import('./todo-cloud');
  if (cloudApiImportRetry === 1) return import('./todo-cloud?retry=1');
  return import('./todo-cloud?retry=2');
};
const getCloudApi = () => {
  cloudApi ??= loadCloudApi().catch(async (error) => {
    cloudApi = null;
    cloudApiImportRetry = Math.min(cloudApiImportRetry + 1, 2);
    await recoverCloudModuleCache(error);
    throw error;
  });
  return cloudApi;
};

type TodoCategory = CloudTodoCategory;
type TodoPlacement = CloudTodoPlacement;
type TodoFilter = 'all' | TodoCategory;
type Todo = Omit<CloudTodo, 'placement' | 'deletedAt'> & { placement: TodoPlacement };
type TrashTodo = Todo & { deletedAt: string };

type TodoState = {
  todos: Todo[];
  trash: TrashTodo[];
  filter: TodoFilter;
  selectedDate: Date;
  viewYear: number;
  viewMonth: number;
  weekIndex: number;
  editingId: string | null;
  pendingDeleteId: string | null;
  editingTemplateId: string | null;
  pendingTemplateDeleteId: string | null;
};

const STORAGE_KEY = 'mywebsite.weekly-todos.v1';
const EXPORT_REMINDER_KEY = 'mywebsite.todo-export-reminder.v1';
const LOCAL_MIGRATION_ORIGIN = 'http://localhost:4321';
const LOCAL_MIGRATION_PATH = '/officialwebsite/topics/space/planning/todo';
const OFFICIAL_WEBSITE_ORIGIN = 'https://www.magicj.cn';
const categories: Array<{ value: TodoCategory; label: string }> = [
  { value: 'work', label: '工作' },
  { value: 'study', label: '投资' },
  { value: 'life', label: '生活' },
  { value: 'health', label: '运动' },
  { value: 'other', label: ['信', '仰'].join('') }
];
const placements: Array<{ value: TodoPlacement; label: string }> = [
  { value: 'upcoming', label: '近期待办' },
  { value: 'ai-life', label: 'AI灵感-生活' },
  { value: 'ai-investing', label: 'AI灵感-投资' },
  { value: 'weekly', label: '每周必做' }
];

const weekdayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const atNoon = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
const createDate = (year: number, month: number, day: number) => new Date(year, month, day, 12);
const addDays = (date: Date, amount: number) => createDate(date.getFullYear(), date.getMonth(), date.getDate() + amount);

const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseDateKey = (value: string) => {
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) return null;
  const date = createDate(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  return toDateKey(date) === value ? date : null;
};

const sameDate = (first: Date, second: Date) => toDateKey(first) === toDateKey(second);

/** Monday is the fixed start of every week, including weeks that cross month or year boundaries. */
const startOfWeek = (date: Date) => addDays(atNoon(date), -((date.getDay() + 6) % 7));
const endOfWeek = (date: Date) => addDays(startOfWeek(date), 6);

const monthWeeks = (year: number, month: number) => {
  const firstVisibleDay = startOfWeek(createDate(year, month, 1));
  const lastVisibleDay = endOfWeek(createDate(year, month + 1, 0));
  const weeks: Date[][] = [];
  for (let cursor = firstVisibleDay; cursor <= lastVisibleDay; cursor = addDays(cursor, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(cursor, index)));
  }
  return weeks;
};

const weekIndexForDate = (date: Date, year: number, month: number) => {
  const dateKey = toDateKey(date);
  return Math.max(0, monthWeeks(year, month).findIndex((week) => week.some((item) => toDateKey(item) === dateKey)));
};

const createId = () => typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `todo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const isCategory = (value: unknown): value is TodoCategory => categories.some((category) => category.value === value);
const isPlacement = (value: unknown): value is TodoPlacement => placements.some((placement) => placement.value === value);
const isTemplateWeekday = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 6;
const isWeeklyTemplate = (todo: Todo) => todo.placement === 'weekly' && !todo.date;
const templateWeekdaysFor = (todo: Todo) => {
  const weekdays = Array.isArray(todo.templateWeekdays)
    ? todo.templateWeekdays.filter(isTemplateWeekday)
    : isTemplateWeekday(todo.templateWeekday) ? [todo.templateWeekday] : [];
  return [...new Set(weekdays)].sort((first, second) => first - second);
};
const copiedCompletionForDate = (todo: Todo) => isWeeklyTemplate(todo) ? false : todo.completed;
const shouldCopyWeeklyTemplate = (todo: Todo | undefined, destination: string | undefined) =>
  Boolean(todo && isWeeklyTemplate(todo) && destination !== 'weekly');
const executeTodoSubmission = async (
  save: (onMutationConfirmed: () => void) => Promise<boolean>,
  onMutationConfirmed: () => void
) => {
  let mutationConfirmed = false;
  try {
    const saved = await save(() => {
      if (mutationConfirmed) return;
      mutationConfirmed = true;
      onMutationConfirmed();
    });
    return { saved, mutationConfirmed, error: null };
  } catch (error) {
    return { saved: false, mutationConfirmed, error };
  }
};

const normalizeTodo = (value: unknown): Todo | null => {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const date = typeof item.date === 'string' ? item.date : '';
  if (date && !parseDateKey(date)) return null;
  if (typeof item.id !== 'string'
    || typeof item.title !== 'string'
    || !isCategory(item.category)
    || typeof item.important !== 'boolean'
    || typeof item.completed !== 'boolean'
    || typeof item.note !== 'string'
    || typeof item.createdAt !== 'string'
    || typeof item.updatedAt !== 'string') {
    return null;
  }

  const templateWeekdays = Array.isArray(item.templateWeekdays)
    ? [...new Set(item.templateWeekdays.filter(isTemplateWeekday))].sort((first, second) => first - second)
    : isTemplateWeekday(item.templateWeekday) ? [item.templateWeekday] : [];

  return {
    id: item.id,
    title: item.title,
    date,
    category: item.category,
    placement: item.placement === 'ai'
      ? 'ai-life'
      : isPlacement(item.placement) ? item.placement : 'upcoming',
    sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : timeValue(item.createdAt),
    important: item.important,
    completed: item.completed,
    note: item.note,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    templateWeekdays: templateWeekdays.length ? templateWeekdays : undefined,
    templateSourceId: typeof item.templateSourceId === 'string' && item.templateSourceId ? item.templateSourceId : undefined,
    syncVersion: typeof item.syncVersion === 'number'
      && Number.isInteger(item.syncVersion)
      && item.syncVersion >= 1
      ? item.syncVersion
      : undefined
  };
};

const normalizeTodoList = (value: unknown) => Array.isArray(value)
  ? value.map(normalizeTodo).filter((todo): todo is Todo => Boolean(todo))
  : null;

const normalizeTrashTodo = (value: unknown): TrashTodo | null => {
  const todo = normalizeTodo(value);
  if (!todo || !value || typeof value !== 'object') return null;
  const deletedAt = (value as Record<string, unknown>).deletedAt;
  return typeof deletedAt === 'string' ? { ...todo, deletedAt } : null;
};

const escapeHtml = (value: string) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const categoryLabel = (category: TodoCategory) => categories.find((item) => item.value === category)?.label ?? '信仰';
const placementLabel = (placement: TodoPlacement) => placements.find((item) => item.value === placement)?.label ?? '近期待办';
const monthDay = (date: Date) => `${date.getMonth() + 1}/${date.getDate()}`;
const longDate = (date: Date) => `${date.getMonth() + 1}月${date.getDate()}日`;
const dateDescription = (date: Date) => `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
const todoDateLabel = (todo: Todo) => todo.date || '未排期';
const timeValue = (value: string) => {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};
const normalizeSearchText = (value: string) => value
  .normalize('NFKC')
  .toLocaleLowerCase('zh-CN')
  .replace(/\s+/g, '');
const fuzzySearchScore = (value: string, query: string) => {
  const candidate = normalizeSearchText(value);
  const normalizedQuery = normalizeSearchText(query);
  if (!candidate || !normalizedQuery) return null;
  const directIndex = candidate.indexOf(normalizedQuery);
  if (directIndex >= 0) return directIndex;

  let queryIndex = 0;
  let firstMatch = -1;
  let lastMatch = -1;
  for (let index = 0; index < candidate.length && queryIndex < normalizedQuery.length; index += 1) {
    if (candidate[index] !== normalizedQuery[queryIndex]) continue;
    if (firstMatch < 0) firstMatch = index;
    lastMatch = index;
    queryIndex += 1;
  }
  if (queryIndex !== normalizedQuery.length) return null;
  return 100 + firstMatch + (lastMatch - firstMatch + 1 - normalizedQuery.length) * 3;
};
const sortOrderValue = (todo: Todo) => typeof todo.sortOrder === 'number' ? todo.sortOrder : timeValue(todo.createdAt);
const compareTodos = (first: Todo, second: Todo) =>
  (first.date || '9999-12-31').localeCompare(second.date || '9999-12-31')
  || sortOrderValue(first) - sortOrderValue(second)
  || first.createdAt.localeCompare(second.createdAt);
const comparePlacementTodos = (first: Todo, second: Todo) =>
  sortOrderValue(first) - sortOrderValue(second)
  || first.createdAt.localeCompare(second.createdAt);

export function mountTodoWorkspace(root: HTMLElement) {
  if (new URLSearchParams(window.location.search).get('calendar-source') === '1' && window.parent !== window) {
    void import('./calendar-todo-source')
      .then(({ mountCalendarTodoSource }) => mountCalendarTodoSource())
      .catch(() => window.parent.postMessage({ type: 'personal-plan-calendar', status: 'error', todos: [] }, location.origin));
    return;
  }
  const migrationParams = new URLSearchParams(window.location.search);
  const calendarWeek = window.parent !== window && migrationParams.get('calendar-week') === '1';
  const calendarCreateDate = calendarWeek ? parseDateKey(migrationParams.get('calendar-create') || '') : null;
  const calendarDate = calendarWeek ? parseDateKey(migrationParams.get('calendar-date') || '') : null;
  let calendarCreateOpened = false;
  const migrationTarget = migrationParams.get('todo-migration-target');

  // The hidden localhost iframe only reads its own origin's data and returns it with postMessage.
  // It exits before normal initialisation so a missing old store is never replaced with examples.
  if (migrationParams.get('todo-migration-source') === '1' && window.parent !== window && migrationTarget) {
    try {
      const target = new URL(migrationTarget);
      if (target.origin === OFFICIAL_WEBSITE_ORIGIN) {
        let raw: string | null = null;
        let error = false;
        try {
          raw = window.localStorage.getItem(STORAGE_KEY);
        } catch {
          error = true;
        }
        window.parent.postMessage({ type: 'todo-localhost-migration', raw, error }, target.origin);
      }
    } catch {
      // Invalid migration parameters are intentionally ignored.
    }
    return;
  }

  const getElement = <T extends Element>(selector: string) => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`待办页面缺少必要节点：${selector}`);
    return element;
  };

  const filterContainer = getElement<HTMLElement>('[data-category-filters]');
  const monthCalendar = getElement<HTMLElement>('[data-month-calendar]');
  const weekOverview = getElement<HTMLElement>('[data-week-overview]');
  const overviewLanes = getElement<HTMLElement>('[data-overview-lanes]');
  const aiInspirationList = getElement<HTMLElement>('[data-ai-inspiration-list]');
  const mobileDays = getElement<HTMLElement>('[data-mobile-days]');
  const board = getElement<HTMLElement>('[data-weekly-board]');
  const stats = getElement<HTMLElement>('[data-weekly-stats]');
  const weekRange = getElement<HTMLElement>('[data-week-range]');
  const yearSelect = getElement<HTMLSelectElement>('[data-control="year"]');
  const monthSelect = getElement<HTMLSelectElement>('[data-control="month"]');
  const weekSelect = getElement<HTMLSelectElement>('[data-control="week"]');
  const todayLabel = getElement<HTMLElement>('[data-today-label]');
  const sidebar = getElement<HTMLElement>('[data-todo-sidebar]');
  const backdrop = getElement<HTMLElement>('[data-sidebar-backdrop]');
  const todoModal = getElement<HTMLDialogElement>('[data-todo-modal]');
  const deleteModal = getElement<HTMLDialogElement>('[data-delete-modal]');
  const searchModal = getElement<HTMLDialogElement>('[data-search-modal]');
  const trashModal = getElement<HTMLDialogElement>('[data-trash-modal]');
  const migrationModal = getElement<HTMLDialogElement>('[data-migration-modal]');
  const exportReminderModal = getElement<HTMLDialogElement>('[data-export-reminder-modal]');
  const templateModal = getElement<HTMLDialogElement>('[data-template-modal]');
  const aiModal = getElement<HTMLDialogElement>('[data-ai-modal]');
  const aiInspirationTrigger = getElement<HTMLButtonElement>('[data-action="open-ai-inspiration"]');
  const loginModal = getElement<HTMLDialogElement>('[data-login-modal]');
  const todoForm = getElement<HTMLFormElement>('[data-todo-form]');
  const templateForm = getElement<HTMLFormElement>('[data-template-form]');
  const loginForm = getElement<HTMLFormElement>('[data-login-form]');
  const formTitle = getElement<HTMLElement>('[data-form-title]');
  const titleError = getElement<HTMLElement>('[data-title-error]');
  const deleteMessage = getElement<HTMLElement>('[data-delete-message]');
  const searchInput = getElement<HTMLInputElement>('[data-search-input]');
  const searchSummary = getElement<HTMLElement>('[data-search-summary]');
  const searchResults = getElement<HTMLElement>('[data-search-results]');
  const trashList = getElement<HTMLElement>('[data-trash-list]');
  const migrationStatus = getElement<HTMLElement>('[data-migration-status]');
  const migrationConfirm = getElement<HTMLButtonElement>('[data-action="confirm-migration"]');
  const templateTitleError = getElement<HTMLElement>('[data-template-title-error]');
  const templateList = getElement<HTMLElement>('[data-template-list]');
  const templateCount = getElement<HTMLElement>('[data-template-count]');
  const templateWeekRange = getElement<HTMLElement>('[data-template-week-range]');
  const templateImportButton = getElement<HTMLButtonElement>('[data-template-import]');
  const templateSubmitButton = getElement<HTMLButtonElement>('[data-template-submit]');
  const templateResetButton = getElement<HTMLButtonElement>('[data-action="reset-template-form"]');
  const signUpButton = getElement<HTMLButtonElement>('[data-action="sign-up"]');
  const forgotPasswordButton = getElement<HTMLButtonElement>('[data-action="forgot-password"]');
  const authStatus = getElement<HTMLElement>('[data-auth-status]');
  const lastSyncStatus = getElement<HTMLElement>('[data-last-sync]');
  const syncRetryButton = getElement<HTMLButtonElement>('[data-sync-retry]');
  const loginButton = getElement<HTMLButtonElement>('[data-login-open]');
  const signOutButton = getElement<HTMLButtonElement>('[data-sign-out]');
  const loginMessage = getElement<HTMLElement>('[data-login-message]');
  if (localTestMode) {
    getElement<HTMLElement>('.todo-login-copy').textContent = '本地模拟账号：11@11.com。密码仅在此电脑本地使用，不会发送到邮箱或云端；此页面内的测试待办刷新后清空。';
  }
  const verificationField = getElement<HTMLElement>('[data-verification-field]');
  const toast = getElement<HTMLElement>('[data-toast]');
  const titleInput = todoForm.elements.namedItem('title') as HTMLInputElement;
  const dateInput = todoForm.elements.namedItem('date') as HTMLInputElement;
  const categoryInput = todoForm.elements.namedItem('category') as HTMLSelectElement;
  const placementInput = todoForm.elements.namedItem('placement') as HTMLSelectElement;
  const importantInput = todoForm.elements.namedItem('important') as HTMLInputElement;
  const noteInput = todoForm.elements.namedItem('note') as HTMLTextAreaElement;
  const todoSubmitButton = todoForm.querySelector<HTMLButtonElement>('button[type="submit"]');
  const templateTitleInput = templateForm.elements.namedItem('templateTitle') as HTMLInputElement;
  const templateEverydayInput = templateForm.elements.namedItem('templateEveryday') as HTMLInputElement;
  const templateWeekdaysContainer = getElement<HTMLElement>('[data-template-weekdays]');
  const templateCategoryInput = templateForm.elements.namedItem('templateCategory') as HTMLSelectElement;
  const templateImportantInput = templateForm.elements.namedItem('templateImportant') as HTMLInputElement;
  const templateNoteInput = templateForm.elements.namedItem('templateNote') as HTMLTextAreaElement;
  const loginEmailInput = loginForm.elements.namedItem('email') as HTMLInputElement;
  const loginPasswordInput = loginForm.elements.namedItem('password') as HTMLInputElement;
  const loginTitle = getElement<HTMLElement>('#todo-login-title');
  const passwordLabel = loginPasswordInput.closest('label')?.querySelector('span');
  const loginSubmitButton = loginForm.querySelector<HTMLButtonElement>('button[type="submit"]');
  const verificationCodeInput = loginForm.elements.namedItem('verificationCode') as HTMLInputElement;
  if (localTestMode) verificationCodeInput.placeholder = '输入任意测试验证码';
  const compactQuery = window.matchMedia('(max-width: 760px)');
  const beijingDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
  const readToday = () => calendarWeek ? parseDateKey(beijingDate.format(new Date())) ?? atNoon(new Date()) : atNoon(new Date());
  let currentDate = readToday();
  const initialDate = calendarCreateDate || calendarDate || currentDate;
  let toastTimer: number | undefined;
  let pendingMigrationTodos: Todo[] | null = null;
  let migrationFrame: HTMLIFrameElement | null = null;
  let migrationTimer: number | undefined;
  let exportReminderTimer: number | undefined;
  let cloudSession: CloudSession | null = null;
  let completeEmailSignUp: ((verificationCode: string) => Promise<CloudSession>) | null = null;
  let passwordResetVerificationId: string | null = null;
  let draggedTodoId: string | null = null;
  let draggedWithCopy = false;
  let cloudWatcher: import('./todo-cloud').CloudTodoWatcher | null = null;
  let cloudRefresh: { uid: string; promise: Promise<void> } | null = null;
  let cloudVersionUpgrade: { uid: string; promise: Promise<void> } | null = null;
  let cloudWatchRetryTimer: number | undefined;
  let cloudWatchRevision = 0;
  const localMigrationOrigin = LOCAL_MIGRATION_ORIGIN;

  const state: TodoState = {
    todos: [],
    trash: [],
    filter: 'all',
    selectedDate: initialDate,
    viewYear: initialDate.getFullYear(),
    viewMonth: initialDate.getMonth(),
    weekIndex: weekIndexForDate(initialDate, initialDate.getFullYear(), initialDate.getMonth()),
    editingId: null,
    pendingDeleteId: null,
    editingTemplateId: null,
    pendingTemplateDeleteId: null
  };

  const getWeeks = () => monthWeeks(state.viewYear, state.viewMonth);
  const getSelectedWeek = () => getWeeks()[Math.min(state.weekIndex, getWeeks().length - 1)];
  const filterTodos = (todos: Todo[]) => state.filter === 'all' ? todos : todos.filter((todo) => todo.category === state.filter);
  const allTodosForDateKey = (dateKey: string) => state.todos.filter((todo) => todo.date === dateKey).sort(compareTodos);
  const todosForDate = (date: Date) => filterTodos(allTodosForDateKey(toDateKey(date)));
  const allTodosForPlacement = (placement: TodoPlacement) =>
    state.todos.filter((todo) => !todo.date && todo.placement === placement).sort(comparePlacementTodos);
  const nextSortOrder = (placement: TodoPlacement) => {
    const orders = allTodosForPlacement(placement).map(sortOrderValue);
    return (orders.length ? Math.max(...orders) : Date.now()) + 1000;
  };
  const nextDateSortOrder = (dateKey: string) => {
    const orders = allTodosForDateKey(dateKey).map(sortOrderValue);
    return (orders.length ? Math.max(...orders) : Date.now()) + 1000;
  };
  const notify = (message: string) => {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 2600);
  };

  const syncTimeLabel = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '时间未知';
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(date);
  };

  const setSyncStatus = (message: string, options: { lastSyncAt?: string; retry?: boolean } = {}) => {
    authStatus.textContent = message;
    authStatus.dataset.status = options.retry ? 'error' : options.lastSyncAt ? 'success' : 'pending';
    if (options.lastSyncAt) authStatus.dataset.syncedAt = options.lastSyncAt;
    if (calendarWeek) {
      window.parent.postMessage({ type: 'calendar-sync-status', message,
        status: options.retry ? 'error' : options.lastSyncAt ? 'success' : 'pending',
        syncedAt: options.lastSyncAt || '' }, location.origin);
    }
    if (options.lastSyncAt) lastSyncStatus.textContent = `最后同步：${syncTimeLabel(options.lastSyncAt)}`;
    syncRetryButton.hidden = !options.retry;
  };

  let lastSuccessfulSyncAt = 0;
  const markSyncSuccess = (session: CloudSession, syncedAt = new Date().toISOString()) => {
    if (localTestMode) {
      setSyncStatus(`本地模拟：${session.account}`, { retry: false });
      lastSyncStatus.textContent = '测试数据只保留在本页面';
      return;
    }
    lastSuccessfulSyncAt = Date.now();
    setSyncStatus(`已同步：${session.account}`, { lastSyncAt: syncedAt, retry: false });
  };

  const syncFailureReason = (error: unknown) => {
    if (!navigator.onLine) return '当前网络已离线，联网后请重试';
    const value = error instanceof Error ? error.message : '';
    if ((error as { code?: string })?.code === 'SITE_AUTH_REQUIRED') return '登录会话已失效，请重新登录';
    if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(value)) return '同步组件加载失败，请刷新页面';
    return value.trim().slice(0, 160) || '云端暂时无法连接，请点击同步重试';
  };
  const markSyncFailure = (_session: CloudSession, message = '同步失败', error?: unknown) => {
    setSyncStatus(`${message}：${syncFailureReason(error)}`, { retry: true });
  };

  const closeSidebar = () => {
    sidebar.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    backdrop.hidden = true;
  };

  const openSidebar = () => {
    sidebar.classList.add('is-open');
    backdrop.hidden = false;
    backdrop.classList.add('is-open');
  };

  const selectDate = (date: Date) => {
    const normalized = atNoon(date);
    state.selectedDate = normalized;
    state.viewYear = normalized.getFullYear();
    state.viewMonth = normalized.getMonth();
    state.weekIndex = weekIndexForDate(normalized, state.viewYear, state.viewMonth);
  };

  const setMonth = (year: number, month: number) => {
    const firstDay = createDate(year, month, 1);
    state.viewYear = year;
    state.viewMonth = month;
    state.selectedDate = firstDay;
    state.weekIndex = weekIndexForDate(firstDay, year, month);
  };

  const renderFilters = () => {
    const all = [{ value: 'all' as TodoFilter, label: '全部' }, ...categories];
    if (document.documentElement.classList.contains('calendar-week-mode')) {
      const colors: Record<string, string> = { all: '#c7b58d', work: '#91bafa', study: '#d8b4fe', life: '#f1a5da', health: '#71d6b4', other: '#f5cd81' };
      const selected = all.find(category => category.value === state.filter)!;
      filterContainer.innerHTML = `<details class="todo-category-menu"><summary aria-label="待办分类"><i style="--category-color:${colors[state.filter]}"></i>${selected.label}</summary><div class="todo-category-options">${all.map(category => `<button class="todo-filter ${state.filter === category.value ? 'is-active' : ''}" type="button" data-action="set-filter" data-category="${category.value}" aria-pressed="${state.filter === category.value}"><i style="--category-color:${colors[category.value]}"></i>${category.label}</button>`).join('')}</div></details>`;
      return;
    }
    filterContainer.innerHTML = all.map((category) => `<button class="todo-filter ${state.filter === category.value ? 'is-active' : ''}" type="button" data-action="set-filter" data-category="${category.value}">${category.label}</button>`).join('');
  };

  const renderSelectors = () => {
    const thisYear = currentDate.getFullYear();
    yearSelect.innerHTML = Array.from({ length: 11 }, (_, index) => thisYear - 5 + index)
      .map((year) => `<option value="${year}">${year}年</option>`).join('');
    monthSelect.innerHTML = Array.from({ length: 12 }, (_, index) => `<option value="${index}">${index + 1}月</option>`).join('');
    const weeks = getWeeks();
    weekSelect.innerHTML = weeks.map((week, index) => `<option value="${index}">第${index + 1}周 ${monthDay(week[0])}-${monthDay(week[6])}</option>`).join('');
    yearSelect.value = String(state.viewYear);
    monthSelect.value = String(state.viewMonth);
    weekSelect.value = String(state.weekIndex);
    if (calendarWeek) {
      window.parent.postMessage({ type: 'calendar-week-date', date: toDateKey(state.selectedDate) }, location.origin);
    }
  };

  const renderMonthCalendar = () => {
    const selectedWeekKeys = new Set(getSelectedWeek().map(toDateKey));
    monthCalendar.innerHTML = getWeeks().flat().map((date) => {
      const dateKey = toDateKey(date);
      const hasImportant = state.todos.some((todo) => todo.date === dateKey && todo.important);
      const classes = [
        'todo-month-day',
        date.getMonth() !== state.viewMonth ? 'is-outside' : '',
        selectedWeekKeys.has(dateKey) ? 'is-in-week' : '',
        sameDate(date, currentDate) ? 'is-today' : '',
        sameDate(date, state.selectedDate) ? 'is-selected' : '',
        hasImportant ? 'has-important' : ''
      ].filter(Boolean).join(' ');
      return `<button class="${classes}" type="button" data-action="select-date" data-date="${dateKey}" data-drop-date="${dateKey}" ${sameDate(date, currentDate) ? 'aria-current="date"' : ''} aria-label="${dateDescription(date)}${hasImportant ? '，有重要待办' : ''}"><span>${date.getDate()}</span>${hasImportant ? '<i class="todo-month-star" aria-hidden="true">★</i>' : ''}</button>`;
    }).join('');
  };

  const renderOverviewActionButtons = (todo: Todo, index: number, total: number) => `
    <button type="button" data-action="move-overview-up" data-todo-id="${todo.id}" aria-label="上移：${escapeHtml(todo.title)}" title="上移" ${index === 0 ? 'disabled' : ''}>↑</button>
    <button type="button" data-action="move-overview-down" data-todo-id="${todo.id}" aria-label="下移：${escapeHtml(todo.title)}" title="下移" ${index === total - 1 ? 'disabled' : ''}>↓</button>
    <button type="button" data-action="edit-todo" data-todo-id="${todo.id}" aria-label="编辑：${escapeHtml(todo.title)}" title="编辑"><span aria-hidden="true">✎</span></button>
    <button type="button" data-action="ask-delete" data-todo-id="${todo.id}" aria-label="删除：${escapeHtml(todo.title)}" title="删除"><span aria-hidden="true">×</span></button>`;

  type OverviewTodoOptions = {
    showMeta?: boolean;
    showCategory?: boolean;
    showCompleted?: boolean;
    inlineCategory?: boolean;
    compactActions?: boolean;
  };

  const renderOverviewMeta = (todo: Todo, options: OverviewTodoOptions) => {
    if (!options.showMeta) return '';
    const tags = [
      options.showCategory === false ? '' : `<span class="todo-tag ${todo.category}">${categoryLabel(todo.category)}</span>`,
      todo.important ? '<span class="todo-tag important"><span class="todo-important-star" aria-hidden="true">★</span>重要</span>' : '',
      options.showCompleted === false || !todo.completed ? '' : '<span class="todo-tag done">已完成</span>'
    ].filter(Boolean).join('');
    return tags ? `<div class="todo-overview-meta">${tags}</div>` : '';
  };

  const renderOverviewTodo = (
    todo: Todo,
    index: number,
    total: number,
    options: OverviewTodoOptions = {}
  ) => `
    <li class="todo-overview-item ${todo.completed ? 'is-completed' : ''} ${options.inlineCategory ? 'is-inline-category' : ''}" data-task-category="${todo.category}" draggable="true" data-todo-id="${todo.id}" data-overview-drop-id="${todo.id}" title="双击编辑">
      <div class="todo-overview-item-main">
        ${options.inlineCategory ? `<div class="todo-overview-title-line">
          <span class="todo-tag ${todo.category}">${categoryLabel(todo.category)}</span>
          <p class="todo-overview-title">${escapeHtml(todo.title)}</p>
        </div>` : `<p class="todo-overview-title">${escapeHtml(todo.title)}</p>`}
        ${todo.note ? `<p class="todo-overview-note">${escapeHtml(todo.note)}</p>` : ''}
        ${renderOverviewMeta(todo, options)}
      </div>
      ${options.compactActions ? `<details class="todo-overview-menu">
        <summary class="todo-overview-menu-summary" aria-label="显示${escapeHtml(todo.title)}的操作" title="更多操作"><span aria-hidden="true">…</span></summary>
        <div class="todo-overview-menu-panel" role="menu">${renderOverviewActionButtons(todo, index, total)}</div>
      </details>` : `<div class="todo-overview-actions">${renderOverviewActionButtons(todo, index, total)}</div>`}
    </li>`;

  const aiPlacements = placements.filter((placement) => placement.value === 'ai-investing' || placement.value === 'ai-life');

  const renderAiInspiration = () => {
    if (document.documentElement.classList.contains('calendar-week-mode')) {
      const aiTodos = aiPlacements.flatMap((placement) => allTodosForPlacement(placement.value));
      aiInspirationList.innerHTML = categories.filter((category) => (state.filter === 'all' || state.filter === category.value) && aiTodos.some((todo) => todo.category === category.value)).map((category) => {
        const todos = aiTodos.filter((todo) => todo.category === category.value);
        const placement = category.value === 'study' ? 'ai-investing' : 'ai-life';
        return `<section class="todo-overview-lane" aria-label="AI灵感 · ${category.label}">
          <header class="todo-overview-lane-header"><div><h3 class="todo-overview-lane-title">${category.label}</h3><span class="todo-overview-lane-count">${todos.length} 项</span></div>
          <button class="todo-lane-add" type="button" data-action="open-create" data-category="${category.value}" data-placement="${placement}" aria-label="新增${category.label}灵感">＋</button></header>
          ${todos.length ? `<ul class="todo-overview-list">${todos.map((todo) => {
            const ordered = allTodosForPlacement(todo.placement);
            return renderOverviewTodo(todo, ordered.findIndex((item) => item.id === todo.id), ordered.length, { compactActions: true });
          }).join('')}</ul>` : '<p class="todo-overview-empty">暂无灵感</p>'}
        </section>`;
      }).join('');
      return;
    }
    aiInspirationList.innerHTML = aiPlacements.map((placement) => {
      const todos = allTodosForPlacement(placement.value);
      return `<section class="todo-overview-lane" aria-label="${placement.label}" data-drop-placement="${placement.value}">
        <header class="todo-overview-lane-header">
          <div>
            <h3 class="todo-overview-lane-title">${placement.label}</h3>
            <span class="todo-overview-lane-count">${todos.length} 项</span>
          </div>
          <button class="todo-lane-add" type="button" data-action="open-create" data-placement="${placement.value}" aria-label="新增${placement.label}待办">＋</button>
        </header>
        ${todos.length ? `<ul class="todo-overview-list">${todos.map((todo, index) => renderOverviewTodo(todo, index, todos.length, { compactActions: true })).join('')}</ul>` : '<p class="todo-overview-empty">暂无待办</p>'}
      </section>`;
    }).join('');
  };

  const closeAiInspiration = () => {
    if (aiModal.open) aiModal.close();
    aiInspirationTrigger.setAttribute('aria-expanded', 'false');
  };

  const openAiInspiration = () => {
    renderAiInspiration();
    if (!aiModal.open) aiModal.showModal();
    aiInspirationTrigger.setAttribute('aria-expanded', 'true');
  };

  const renderOverviewLanes = () => {
    const weeklyTodos = filterTodos(allTodosForPlacement('weekly'));
    const weeklyGroups = categories
      .map((category) => ({
        ...category,
        todos: weeklyTodos.filter((todo) => todo.category === category.value)
      }))
      .filter((group) => group.todos.length);
    overviewLanes.innerHTML = `<section class="todo-overview-lane" aria-label="每周必做" data-drop-placement="weekly">
      <header class="todo-overview-lane-header">
        <div>
          <h3 class="todo-overview-lane-title">每周必做</h3>
          <span class="todo-overview-lane-count">${weeklyTodos.length} 项</span>
        </div>
        <button class="todo-lane-add" type="button" data-action="open-create" data-placement="weekly" aria-label="新增每周必做待办">＋</button>
      </header>
      ${weeklyTodos.length ? `<div class="todo-overview-weekly-columns">${weeklyGroups.map((group) => `
        <section class="todo-overview-weekly-column" aria-label="${group.label}">
          <header class="todo-overview-weekly-column-header">
            <span class="todo-tag ${group.value}">${group.label}</span>
            <span class="todo-overview-category-count">${group.todos.length} 项</span>
          </header>
          <ul class="todo-overview-list todo-overview-weekly-list">${group.todos.map((todo, index) =>
            renderOverviewTodo(todo, index, group.todos.length, {
              showMeta: true,
              showCategory: false,
              showCompleted: false
            })).join('')}</ul>
        </section>`).join('')}</div>` : '<p class="todo-overview-empty">暂无待办</p>'}
    </section>`;
  };

  const renderOverview = () => {
    const week = getSelectedWeek();
    weekRange.textContent = `${monthDay(week[0])} — ${monthDay(week[6])}`;
    weekOverview.innerHTML = week.map((date, index) => {
      const todos = todosForDate(date);
      const isWeekend = index > 4;
      return `<button class="todo-day-overview ${sameDate(date, state.selectedDate) ? 'is-selected' : ''} ${sameDate(date, currentDate) ? 'is-today' : ''} ${isWeekend ? 'is-weekend' : ''}" type="button" data-action="select-date" data-date="${toDateKey(date)}" aria-label="选择${weekdayNames[index]}${dateDescription(date)}">
        <span class="todo-day-name">${weekdayNames[index]}</span>
        <strong class="todo-day-date">${monthDay(date)}</strong>
        <span class="todo-day-count">${todos.length ? `${todos.length} 项待办` : '安排留白'}</span>
        <i class="todo-day-dot" aria-hidden="true"></i>
      </button>`;
    }).join('');
    renderOverviewLanes();
  };

  const renderMobileDays = () => {
    mobileDays.innerHTML = getSelectedWeek().map((date, index) => `<button class="todo-mobile-day ${sameDate(date, state.selectedDate) ? 'is-selected' : ''}" type="button" data-action="select-date" data-date="${toDateKey(date)}">${weekdayNames[index]} ${monthDay(date)}</button>`).join('');
  };

  const renderTodo = (todo: Todo) => {
    return `<li class="todo-item ${todo.completed ? 'is-completed' : ''}" data-task-category="${todo.category}" draggable="true" data-todo-id="${todo.id}" data-overview-drop-id="${todo.id}" title="双击编辑">
      <input class="todo-checkbox" type="checkbox" ${todo.completed ? 'checked' : ''} data-action="toggle-complete" data-todo-id="${todo.id}" aria-label="${todo.completed ? '取消完成' : '完成'}：${escapeHtml(todo.title)}" />
      <div class="todo-item-main">
        <p class="todo-item-title-row">
          ${todo.important ? '<span class="todo-item-star" aria-hidden="true">★</span>' : ''}
          <span class="todo-item-title todo-category-title-${todo.category}">${escapeHtml(todo.title)}</span>
        </p>
      </div>
      <div class="todo-item-actions">
        <button class="todo-delete-button" type="button" data-action="ask-delete" data-todo-id="${todo.id}" aria-label="删除：${escapeHtml(todo.title)}" title="删除"><span aria-hidden="true">×</span></button>
      </div>
    </li>`;
  };

  const renderBoard = () => {
    const selectedWeek = getSelectedWeek();
    const dates = compactQuery.matches ? selectedWeek.filter((date) => sameDate(date, state.selectedDate)) : selectedWeek;
    board.classList.toggle('is-compact', compactQuery.matches);
    board.innerHTML = dates.map((date) => {
      const originalIndex = selectedWeek.findIndex((item) => sameDate(item, date));
      const todos = todosForDate(date);
      const dateKey = toDateKey(date);
      return `<article class="todo-day-column ${sameDate(date, state.selectedDate) ? 'is-selected' : ''} ${sameDate(date, currentDate) ? 'is-today' : ''} ${originalIndex > 4 ? 'is-weekend' : ''}" data-drop-date="${dateKey}">
        <header class="todo-column-header">
          <div>
            <h2 class="todo-column-name">${weekdayNames[originalIndex]}</h2>
            <p class="todo-column-date">${longDate(date)}</p>
          </div>
        </header>
        ${todos.length ? `<ul class="todo-list">${todos.map(renderTodo).join('')}</ul>` : '<p class="todo-empty-day">还没有安排。<br />给今天留出空间。</p>'}
        <div class="todo-add-slots"><button class="todo-add-bottom" type="button" data-action="open-create" data-date="${dateKey}" aria-label="在${longDate(date)}新增待办">＋</button></div>
      </article>`;
    }).join('');
  };

  const renderStats = () => {
    const keys = new Set(getSelectedWeek().map(toDateKey));
    const weeklyTodos = filterTodos(state.todos.filter((todo) => keys.has(todo.date)));
    const completed = weeklyTodos.filter((todo) => todo.completed).length;
    const pending = weeklyTodos.length - completed;
    const rate = weeklyTodos.length ? Math.round((completed / weeklyTodos.length) * 100) : 0;
    const filterText = state.filter === 'all' ? '' : `（${categoryLabel(state.filter)}）`;
    stats.innerHTML = `本周${filterText}共 <strong>${weeklyTodos.length}</strong> 项待办，已完成 <strong class="todo-stat-done">${completed}</strong> 项，未完成 <strong class="todo-stat-pending">${pending}</strong> 项，完成率 <strong>${rate}%</strong>。`;
  };

  const render = () => {
    const todayWeekday = `星期${'一二三四五六日'[(currentDate.getDay() + 6) % 7]}`;
    todayLabel.textContent = `今天：${dateDescription(currentDate)} · ${todayWeekday}`;
    renderFilters();
    renderSelectors();
    renderMonthCalendar();
    renderOverview();
    renderAiInspiration();
    renderMobileDays();
    renderBoard();
    renderStats();
    if (searchModal.open) renderSearchResults();
    if (templateModal.open) renderTemplateList();
    if (aiModal.open) renderAiInspiration();
  };

  const openForm = (date?: Date, todo?: Todo, placement: TodoPlacement = 'upcoming') => {
    closeAiInspiration();
    state.editingId = todo?.id ?? null;
    formTitle.textContent = todo ? '编辑待办' : '新增待办';
    titleInput.value = todo?.title ?? '';
    dateInput.value = todo?.date ?? (date ? toDateKey(date) : '');
    categoryInput.innerHTML = categories.map((category) => `<option value="${category.value}">${category.label}</option>`).join('');
    placementInput.innerHTML = placements.map((item) => `<option value="${item.value}">${item.label}</option>`).join('');
    categoryInput.value = todo?.category ?? 'work';
    placementInput.value = todo?.placement ?? placement;
    importantInput.checked = todo?.important ?? false;
    noteInput.value = todo?.note ?? '';
    titleError.textContent = '';
    if (!todoModal.open) todoModal.showModal();
    titleInput.focus();
  };

  const closeForm = () => {
    if (todoModal.open) todoModal.close();
  };

  const templateTodos = () => allTodosForPlacement('weekly');

  const templateWeekdayInputs = () => Array.from(templateWeekdaysContainer.querySelectorAll<HTMLInputElement>('input[name="templateWeekdays"]'));

  const selectedTemplateWeekdays = () => templateWeekdayInputs()
    .filter((input) => input.checked)
    .map((input) => Number(input.value))
    .filter(isTemplateWeekday);

  const setTemplateWeekdays = (weekdays: number[]) => {
    const selected = new Set(weekdays);
    templateWeekdayInputs().forEach((input) => { input.checked = selected.has(Number(input.value)); });
    templateEverydayInput.checked = selected.size === weekdayNames.length;
  };

  const resetTemplateForm = () => {
    state.editingTemplateId = null;
    templateTitleInput.value = '';
    setTemplateWeekdays([0]);
    templateCategoryInput.value = 'work';
    templateImportantInput.checked = false;
    templateNoteInput.value = '';
    templateTitleError.textContent = '';
    templateSubmitButton.textContent = '添加到模板';
    templateResetButton.hidden = true;
  };

  const renderTemplateList = () => {
    const templates = templateTodos();
    const assignedTemplates = templates.filter((todo) => templateWeekdaysFor(todo).length);
    const weeklyOccurrences = assignedTemplates.reduce((total, todo) => total + templateWeekdaysFor(todo).length, 0);
    const selectedWeek = getSelectedWeek();
    templateCount.textContent = `${templates.length} 项 · 每周 ${weeklyOccurrences} 次${templates.length !== assignedTemplates.length ? ` · ${templates.length - assignedTemplates.length} 项待安排` : ''}`;
    templateWeekRange.textContent = selectedWeek ? `当前周 ${monthDay(selectedWeek[0])}—${monthDay(selectedWeek[6])}` : '';
    templateImportButton.disabled = !assignedTemplates.length;

    if (!templates.length) {
      templateList.innerHTML = '<p class="todo-template-empty">模板还是空的。先添加一项每周固定事项吧。</p>';
      return;
    }

    const sortedTemplates = [...templates].sort((first, second) => {
      const firstDay = templateWeekdaysFor(first)[0] ?? 99;
      const secondDay = templateWeekdaysFor(second)[0] ?? 99;
      return firstDay - secondDay || comparePlacementTodos(first, second);
    });

    templateList.innerHTML = sortedTemplates.map((todo) => {
      const weekdays = templateWeekdaysFor(todo);
      const scheduleLabel = weekdays.length === weekdayNames.length
        ? '每天'
        : weekdays.length ? weekdays.map((weekday) => weekdayNames[weekday]).join('、') : '待安排';
      return `<section class="todo-template-day">
      <div class="todo-template-day-label">${scheduleLabel}</div>
      <div class="todo-template-day-items"><article class="todo-template-item" data-template-id="${escapeHtml(todo.id)}">
        <div class="todo-template-item-main">
          <strong class="todo-template-item-title">${todo.important ? '<span aria-label="重要">★</span> ' : ''}${escapeHtml(todo.title)}</strong>
          <span class="todo-template-item-meta"><span>${escapeHtml(categoryLabel(todo.category))}</span>${todo.note ? '<span>有备注</span>' : ''}</span>
        </div>
        <div class="todo-template-item-actions">
          <button type="button" data-action="edit-template" data-todo-id="${escapeHtml(todo.id)}">编辑</button>
          <button class="${state.pendingTemplateDeleteId === todo.id ? 'is-confirming' : ''}" type="button" data-action="delete-template" data-todo-id="${escapeHtml(todo.id)}">${state.pendingTemplateDeleteId === todo.id ? '确认移除' : '移除'}</button>
        </div>
      </article></div>
    </section>`;
    }).join('');
  };

  const openTemplate = () => {
    templateWeekdaysContainer.innerHTML = weekdayNames.map((label, index) => `<label class="todo-template-weekday-option">
      <input name="templateWeekdays" type="checkbox" value="${index}" />
      <span>${label.replace('周', '')}</span>
    </label>`).join('');
    templateCategoryInput.innerHTML = categories.map((category) => `<option value="${category.value}">${category.label}</option>`).join('');
    resetTemplateForm();
    renderTemplateList();
    if (!templateModal.open) templateModal.showModal();
    templateTitleInput.focus();
  };

  const editTemplate = (todo: Todo) => {
    state.editingTemplateId = todo.id;
    state.pendingTemplateDeleteId = null;
    templateTitleInput.value = todo.title;
    setTemplateWeekdays(templateWeekdaysFor(todo));
    templateCategoryInput.value = todo.category;
    templateImportantInput.checked = todo.important;
    templateNoteInput.value = todo.note;
    templateTitleError.textContent = '';
    templateSubmitButton.textContent = '保存模板事项';
    templateResetButton.hidden = false;
    renderTemplateList();
    templateTitleInput.focus();
  };

  const setTemplatePending = (pending: boolean, mode: 'save' | 'import') => {
    const button = mode === 'save' ? templateSubmitButton : templateImportButton;
    button.disabled = pending;
    button.textContent = pending
      ? mode === 'save' ? '保存中…' : '导入中…'
      : mode === 'save' ? state.editingTemplateId ? '保存模板事项' : '添加到模板' : '导入到当前周';
  };

  const setTodoSavePending = (pending: boolean) => {
    if (!todoSubmitButton) return;
    todoSubmitButton.disabled = pending;
    todoSubmitButton.textContent = pending ? '保存中…' : '保存待办';
  };

  const openDeleteDialog = (todo: Todo) => {
    state.pendingDeleteId = todo.id;
    deleteMessage.textContent = `“${todo.title}” 将移入回收站，可稍后恢复。`;
    if (!deleteModal.open) deleteModal.showModal();
  };

  const trashTimeLabel = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '未知时间';
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${dateDescription(date)} ${hours}:${minutes}`;
  };

  const renderTrashList = () => {
    if (!state.trash.length) {
      trashList.innerHTML = '<p class="todo-trash-empty">回收站为空。</p>';
      return;
    }
    trashList.innerHTML = state.trash.map((todo) => `<section class="todo-trash-item">
      <p class="todo-trash-title">${escapeHtml(todo.title)}</p>
      <p class="todo-trash-meta">${todoDateLabel(todo)} · ${categoryLabel(todo.category)} · 删除于 ${trashTimeLabel(todo.deletedAt)}</p>
      <div class="todo-trash-actions">
        <button class="todo-secondary-button" type="button" data-action="restore-trash" data-todo-id="${todo.id}">恢复</button>
        <button class="todo-danger-button" type="button" data-action="delete-trash" data-todo-id="${todo.id}">彻底删除</button>
      </div>
    </section>`).join('');
  };

  const createdTimeLabel = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '创建时间未知';
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `创建于 ${dateDescription(date)} ${hours}:${minutes}`;
  };

  const renderSearchResults = () => {
    const query = searchInput.value.trim();
    const historyById = new Map<string, { todo: Todo; deleted: boolean }>();
    state.todos.forEach((todo) => historyById.set(todo.id, { todo, deleted: false }));
    state.trash.forEach((todo) => historyById.set(todo.id, { todo, deleted: true }));
    const history = [...historyById.values()];

    if (!query) {
      searchSummary.textContent = `可搜索 ${history.length} 条历史任务`;
      searchResults.innerHTML = '<p class="todo-trash-empty">输入文字开始搜索。</p>';
      return;
    }

    const matches = history.map((item) => {
      const titleScore = fuzzySearchScore(item.todo.title, query);
      const noteScore = item.todo.note ? fuzzySearchScore(item.todo.note, query) : null;
      const score = titleScore === null
        ? noteScore === null ? null : noteScore + 500
        : noteScore === null ? titleScore : Math.min(titleScore, noteScore + 500);
      return { ...item, score };
    }).filter((item): item is typeof item & { score: number } => item.score !== null)
      .sort((first, second) => first.score - second.score
        || second.todo.createdAt.localeCompare(first.todo.createdAt));

    searchSummary.textContent = `${matches.length} 条匹配结果`;
    if (!matches.length) {
      searchResults.innerHTML = '<p class="todo-trash-empty">没有找到匹配的历史任务。</p>';
      return;
    }

    searchResults.innerHTML = matches.map(({ todo, deleted }) => {
      const status = deleted ? '已删除' : todo.completed ? '已完成' : '进行中';
      const locationLabel = todo.date ? `定位到 ${todo.date}` : '任务未设置日期';
      return `<button class="todo-search-item" type="button" data-action="locate-search-result" data-todo-id="${escapeHtml(todo.id)}" data-todo-date="${escapeHtml(todo.date)}" aria-label="${escapeHtml(`${todo.title}，${locationLabel}`)}">
        <span class="todo-search-title-row">
          ${todo.important ? '<span class="todo-item-star" aria-label="重要">★</span>' : ''}
          <span class="todo-search-title">${escapeHtml(todo.title)}</span>
          <span class="todo-search-category">${escapeHtml(categoryLabel(todo.category))}</span>
          <span class="todo-search-status ${deleted ? 'is-deleted' : ''}">${status}</span>
        </span>
        <time class="todo-search-created" datetime="${escapeHtml(todo.createdAt)}">${createdTimeLabel(todo.createdAt)}</time>
        ${todo.note ? `<span class="todo-search-note">${escapeHtml(todo.note)}</span>` : ''}
        <span class="todo-search-meta"><span>${escapeHtml(todoDateLabel(todo))}</span><span>${escapeHtml(placementLabel(todo.placement))}</span></span>
      </button>`;
    }).join('');
  };

  const openSearch = () => {
    searchInput.value = '';
    renderSearchResults();
    if (!searchModal.open) searchModal.showModal();
    searchInput.focus();
  };

  const locateSearchResult = (todoId: string) => {
    const activeTodo = state.todos.find((todo) => todo.id === todoId);
    const todo = activeTodo ?? state.trash.find((item) => item.id === todoId);
    if (!todo) return;
    const date = parseDateKey(todo.date);
    if (!date) {
      notify('该任务未设置日期，无法定位到日历。');
      return;
    }

    if (searchModal.open) searchModal.close();
    selectDate(date);
    render();
    window.requestAnimationFrame(() => {
      const dayColumn = root.querySelector<HTMLElement>(`.todo-day-column[data-drop-date="${todo.date}"]`);
      if (!dayColumn) return;
      dayColumn.classList.remove('is-located');
      void dayColumn.offsetWidth;
      dayColumn.classList.add('is-located');
      dayColumn.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'center',
        inline: 'nearest'
      });
      window.setTimeout(() => dayColumn.classList.remove('is-located'), 1600);
    });
    notify(activeTodo ? `已定位到 ${todo.date}。` : `已定位到 ${todo.date}，该任务当前在回收站。`);
  };

  const openTrash = () => {
    renderTrashList();
    if (!trashModal.open) trashModal.showModal();
  };

  const upsertTodoInState = (todo: Todo) => {
    state.todos = state.todos.some((item) => item.id === todo.id)
      ? state.todos.map((item) => item.id === todo.id ? todo : item)
      : [...state.todos, todo];
  };

  const showLogin = (message = '', options: { open?: boolean } = {}) => {
    loginMessage.textContent = message;
    setSyncStatus('未登录', { retry: false });
    lastSyncStatus.textContent = '登录后校验云端数据';
    loginButton.hidden = false;
    signOutButton.hidden = true;
    if (options.open !== false && !loginModal.open) loginModal.showModal();
  };

  const setAuthenticatedHeader = (session: CloudSession) => {
    cloudSession = session;
    setSyncStatus(`${localTestMode ? '本地模拟' : '已登录'}：${session.account}`, { retry: false });
    loginButton.hidden = true;
    signOutButton.hidden = false;
  };

  const closeCloudWatcher = () => {
    cloudWatchRevision += 1;
    window.clearTimeout(cloudWatchRetryTimer);
    cloudWatchRetryTimer = undefined;
    const watcher = cloudWatcher;
    cloudWatcher = null;
    if (watcher) void Promise.resolve(watcher.close()).catch(() => undefined);
  };

  const applyCloudSnapshot = (session: CloudSession, cloudTodos: CloudTodo[]) => {
    if (cloudSession?.uid !== session.uid) return;
    const activeById = new Map<string, Todo>();
    const trashById = new Map<string, TrashTodo>();

    cloudTodos.forEach((cloudTodo) => {
      const trashTodo = normalizeTrashTodo(cloudTodo);
      if (trashTodo) {
        trashById.set(trashTodo.id, trashTodo);
        return;
      }
      const todo = normalizeTodo(cloudTodo);
      if (todo) activeById.set(todo.id, todo);
    });

    state.todos = [...activeById.values()].sort(compareTodos);
    state.trash = [...trashById.values()].sort((first, second) => second.deletedAt.localeCompare(first.deletedAt));
    render();
    if (trashModal.open) renderTrashList();
  };

  const startCloudVersionUpgrade = (session: CloudSession, cloudTodos: CloudTodo[]) => {
    if (cloudVersionUpgrade?.uid === session.uid) return;
    const request = (async () => {
      const upgradedCount = await (await getCloudApi()).upgradeCloudTodoVersions(session.uid, cloudTodos);
      if (upgradedCount) console.info('[todo-sync]', { event: 'legacy_versions_upgraded', user_id: session.uid, task_count: upgradedCount });
    })();
    cloudVersionUpgrade = { uid: session.uid, promise: request };
    void request.catch((error) => {
      console.warn('[todo-sync]', {
        event: 'legacy_version_upgrade_failed',
        user_id: session.uid,
        error: error instanceof Error ? error.message : String(error)
      });
    }).finally(() => {
      if (cloudVersionUpgrade?.promise === request) cloudVersionUpgrade = null;
    });
  };

  const refreshCloudState = async (session = cloudSession) => {
    if (!session) return;
    if (cloudRefresh?.uid === session.uid) return cloudRefresh.promise;
    const request = (async () => {
      const api = await getCloudApi();
      const actualSession = await api.getCloudSession();
      if (actualSession?.uid !== session.uid || cloudSession?.uid !== session.uid) throw new Error('账号已改变，请重新同步。');
      const result = await api.loadCloudTodos(session.uid);
      applyCloudSnapshot(session, result.todos);
      if (cloudSession?.uid === session.uid) markSyncSuccess(session);
      startCloudVersionUpgrade(session, result.todos);
      if (cloudWatcher && result.todos.length > cloudWatcher.capacity) void startCloudWatcher(session);
    })();
    cloudRefresh = { uid: session.uid, promise: request };
    try {
      await request;
    } finally {
      if (cloudRefresh?.promise === request) cloudRefresh = null;
    }
  };

  const startCloudWatcher = async (session: CloudSession) => {
    closeCloudWatcher();
    const revision = cloudWatchRevision;
    const api = await getCloudApi();
    const todoCount = state.todos.length + state.trash.length;
    cloudWatcher = api.watchCloudTodos(session.uid, todoCount, () => {
      if (revision !== cloudWatchRevision) return;
      void refreshCloudState(session).catch((error) => {
        if (revision !== cloudWatchRevision || cloudSession?.uid !== session.uid) return;
        markSyncFailure(session, '同步失败', error);
        notify(error instanceof Error ? error.message : '刷新云端待办失败。');
      });
    }, (error) => {
      if (revision !== cloudWatchRevision || cloudSession?.uid !== session.uid) return;
      cloudWatcher = null;
      markSyncFailure(session, '实时连接中断', error);
      notify(error.message);
      window.clearTimeout(cloudWatchRetryTimer);
      cloudWatchRetryTimer = window.setTimeout(() => {
        if (cloudSession?.uid !== session.uid) return;
        void refreshCloudState(session)
          .then(() => startCloudWatcher(session))
          .catch(error => { markSyncFailure(session, '同步失败', error); });
      }, 3000);
    });
  };

  const resetEmailSignUp = () => {
    completeEmailSignUp = null;
    verificationField.hidden = true;
    verificationCodeInput.value = '';
    signUpButton.textContent = '创建账号';
  };

  const activateSession = async (session: CloudSession, successMessage?: string) => {
    setAuthenticatedHeader(session);
    state.todos = [];
    state.trash = [];
    render();
    setSyncStatus(`正在同步：${session.account}`, { retry: false });
    await refreshCloudState(session);
    await startCloudWatcher(session);
    if (loginModal.open) loginModal.close();
    if (calendarCreateDate && !calendarCreateOpened) {
      calendarCreateOpened = true;
      openForm(calendarCreateDate);
    }
    notify(localTestMode ? '本地模拟账号已就绪；测试数据只保存在当前页面内存中。' : successMessage || '已连接云端待办，跨浏览器实时同步已开启。');
  };

  const saveCloudTodo = async (
    todo: Todo,
    successMessage: string,
    expectedUpdatedAt?: string,
    onMutationConfirmed?: () => void
  ) => {
    if (!cloudSession) {
      showLogin('请先登录后再保存待办。');
      return false;
    }
    const session = cloudSession;
    setSyncStatus(`正在同步：${session.account}`, { retry: false });
    const receipt = await (await getCloudApi()).upsertCloudTodo(
      session.uid,
      todo,
      expectedUpdatedAt,
      onMutationConfirmed
    );
    if (cloudSession?.uid !== session.uid) return false;
    const verifiedTodo = normalizeTodo(receipt.todo) || todo;
    upsertTodoInState(verifiedTodo);
    render();
    markSyncSuccess(session);
    notify(localTestMode ? '待办已添加到本地模拟数据，离开或刷新页面后清空。' : successMessage);
    void refreshCloudState(session).catch(() => undefined);
    return true;
  };

  const retryCloudSync = async () => {
    if (!cloudSession) {
      if ((await getCloudApi()).getRememberedSession()) {
        await initialiseCloud();
        return;
      }
      showLogin('请先登录后再重试同步。');
      return;
    }
    const session = cloudSession;
    setSyncStatus(`正在重试：${session.account}`, { retry: false });
    try {
      await refreshCloudState(session);
      if (!cloudWatcher) await startCloudWatcher(session);
      markSyncSuccess(session);
      notify('云端数据已重新读取并校验。');
    } catch (error) {
      markSyncFailure(session, '同步失败', error);
      throw error;
    }
  };

  const saveMovedTodo = async (todo: Todo, successMessage: string, expectedUpdatedAt?: string) =>
    saveCloudTodo(todo, successMessage, expectedUpdatedAt);

  const clearDropTargets = () => {
    root.querySelectorAll('.is-drop-target, .is-dragging').forEach((element) => {
      element.classList.remove('is-drop-target', 'is-dragging');
    });
  };

  const moveTodoToDate = async (todoId: string, dateKey: string) => {
    const date = parseDateKey(dateKey);
    const todo = state.todos.find((item) => item.id === todoId);
    if (!date || !todo) return;
    if (todo.date === dateKey) {
      const todos = allTodosForDateKey(dateKey);
      if (todos[todos.length - 1]?.id === todo.id) return;
      await persistReorderedTodos([...todos.filter((item) => item.id !== todo.id), todo]);
      selectDate(date);
      return;
    }
    const nextTodo: Todo = { ...todo, date: dateKey, sortOrder: nextDateSortOrder(dateKey), updatedAt: new Date().toISOString() };
    const saved = await saveMovedTodo(nextTodo, '待办已移动并同步到云端。', todo.updatedAt);
    if (!saved) return;
    selectDate(date);
    render();
  };

  const moveTodoToPlacement = async (todoId: string, placement: TodoPlacement) => {
    const todo = state.todos.find((item) => item.id === todoId);
    if (!todo || (!todo.date && todo.placement === placement)) return;
    const nextTodo: Todo = { ...todo, date: '', placement, sortOrder: nextSortOrder(placement), updatedAt: new Date().toISOString() };
    await saveMovedTodo(nextTodo, '待办已移动并同步到云端。', todo.updatedAt);
  };

  const copyTodoToDate = async (todoId: string, dateKey: string) => {
    const date = parseDateKey(dateKey);
    const todo = state.todos.find((item) => item.id === todoId);
    if (!date || !todo) return;
    const copiedTodo: Todo = {
      ...todo,
      id: createId(),
      date: dateKey,
      completed: copiedCompletionForDate(todo),
      sortOrder: nextDateSortOrder(dateKey),
      updatedAt: new Date().toISOString(),
      templateWeekdays: undefined,
      templateWeekday: undefined,
      templateSourceId: isWeeklyTemplate(todo) ? todo.id : todo.templateSourceId
    };
    const saved = await saveMovedTodo(copiedTodo, '待办已复制并同步到云端。');
    if (!saved) return;
    selectDate(date);
    render();
  };

  const copyTodoToPlacement = async (todoId: string, placement: TodoPlacement) => {
    const todo = state.todos.find((item) => item.id === todoId);
    if (!todo) return;
    const copiedTodo: Todo = {
      ...todo,
      id: createId(),
      date: '',
      placement,
      sortOrder: nextSortOrder(placement),
      updatedAt: new Date().toISOString()
    };
    await saveMovedTodo(copiedTodo, '待办已复制并同步到云端。');
  };

  const persistReorderedTodos = async (orderedTodos: Todo[], message = '待办顺序已更新。') => {
    if (!cloudSession) {
      showLogin('请先登录后再调整待办顺序。');
      return false;
    }
    const now = new Date().toISOString();
    const expectedUpdatedAtById = new Map(orderedTodos.map((todo) => [
      todo.id,
      state.todos.find((current) => current.id === todo.id)?.updatedAt
    ]));
    const reorderedTodos = orderedTodos.map((todo, index) => ({
      ...todo,
      sortOrder: (index + 1) * 1000,
      updatedAt: now
    }));
    const session = cloudSession;
    try {
      const api = await getCloudApi();
      await Promise.all(reorderedTodos.map((todo) =>
        api.upsertCloudTodo(session.uid, todo, expectedUpdatedAtById.get(todo.id))));
    } catch (error) {
      await refreshCloudState(session).catch(() => undefined);
      throw error;
    }
    if (cloudSession?.uid !== session.uid) return false;
    const reorderedById = new Map(reorderedTodos.map((todo) => [todo.id, todo]));
    state.todos = state.todos.map((todo) => reorderedById.get(todo.id) ?? todo);
    render();
    markSyncSuccess(session);
    notify(`${message} 已同步到云端。`);
    return true;
  };

  const moveOverviewTodo = async (todoId: string, direction: -1 | 1) => {
    const todo = state.todos.find((item) => item.id === todoId);
    if (!todo) return;
    const placementTodos = allTodosForPlacement(todo.placement);
    const todos = todo.date
      ? allTodosForDateKey(todo.date)
      : todo.placement === 'weekly'
        ? placementTodos.filter((item) => item.category === todo.category)
        : placementTodos;
    const index = todos.findIndex((item) => item.id === todo.id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= todos.length) return;
    const reorderedTodos = [...todos];
    [reorderedTodos[index], reorderedTodos[nextIndex]] = [reorderedTodos[nextIndex], reorderedTodos[index]];
    await persistReorderedTodos(reorderedTodos);
  };

  const moveTodoNearOverviewTodo = async (todoId: string, targetId: string, insertAfter: boolean) => {
    const sourceTodo = state.todos.find((item) => item.id === todoId);
    const targetTodo = state.todos.find((item) => item.id === targetId);
    if (!sourceTodo || !targetTodo || sourceTodo.id === targetTodo.id) return;
    const todos = (targetTodo.date ? allTodosForDateKey(targetTodo.date) : allTodosForPlacement(targetTodo.placement))
      .filter((todo) => todo.id !== sourceTodo.id);
    const targetIndex = todos.findIndex((todo) => todo.id === targetTodo.id);
    if (targetIndex < 0) return;
    const nextTodo: Todo = targetTodo.date
      ? { ...sourceTodo, date: targetTodo.date }
      : { ...sourceTodo, date: '', placement: targetTodo.placement };
    const insertIndex = targetIndex + (insertAfter ? 1 : 0);
    const reorderedTodos = [
      ...todos.slice(0, insertIndex),
      nextTodo,
      ...todos.slice(insertIndex)
    ];
    await persistReorderedTodos(reorderedTodos);
  };

  const copyTodoNearOverviewTodo = async (todoId: string, targetId: string, insertAfter: boolean) => {
    const sourceTodo = state.todos.find((item) => item.id === todoId);
    const targetTodo = state.todos.find((item) => item.id === targetId);
    if (!sourceTodo || !targetTodo) return;
    const todos = targetTodo.date ? allTodosForDateKey(targetTodo.date) : allTodosForPlacement(targetTodo.placement);
    const targetIndex = todos.findIndex((todo) => todo.id === targetTodo.id);
    if (targetIndex < 0) return;
    const copiedTodo: Todo = targetTodo.date
      ? {
          ...sourceTodo,
          id: createId(),
          date: targetTodo.date,
          completed: copiedCompletionForDate(sourceTodo),
          updatedAt: new Date().toISOString()
        }
      : { ...sourceTodo, id: createId(), date: '', placement: targetTodo.placement, updatedAt: new Date().toISOString() };
    const insertIndex = targetIndex + (insertAfter ? 1 : 0);
    const reorderedTodos = [
      ...todos.slice(0, insertIndex),
      copiedTodo,
      ...todos.slice(insertIndex)
    ];
    await persistReorderedTodos(reorderedTodos, '待办已复制并完成排序。');
  };

  const showCloudError = (error: unknown, fallback: string) => {
    if (cloudSession) markSyncFailure(cloudSession);
    notify(error instanceof Error ? error.message : fallback);
  };

  const clearMigrationProbe = () => {
    window.clearTimeout(migrationTimer);
    migrationFrame?.remove();
    migrationFrame = null;
  };

  const closeMigrationDialog = () => {
    clearMigrationProbe();
    if (migrationModal.open) migrationModal.close();
  };

  const showMigrationResult = (message: string, todos: Todo[] | null = null) => {
    pendingMigrationTodos = todos;
    migrationStatus.textContent = message;
    migrationConfirm.disabled = !todos?.length;
  };

  const startMigration = () => {
    pendingMigrationTodos = null;
    migrationConfirm.disabled = true;
    migrationStatus.textContent = '正在检查 localhost 中保存的待办数据…';
    if (!migrationModal.open) migrationModal.showModal();

    clearMigrationProbe();
    const sourceUrl = new URL(LOCAL_MIGRATION_PATH, LOCAL_MIGRATION_ORIGIN);
    sourceUrl.searchParams.set('todo-migration-source', '1');
    sourceUrl.searchParams.set('todo-migration-target', window.location.origin);

    migrationFrame = document.createElement('iframe');
    migrationFrame.className = 'todo-migration-frame';
    migrationFrame.src = sourceUrl.toString();
    migrationFrame.title = '旧待办数据迁移源';
    migrationFrame.setAttribute('aria-hidden', 'true');
    document.body.append(migrationFrame);
    migrationTimer = window.setTimeout(() => {
      showMigrationResult('无法连接到 localhost 中的旧数据。请确认仍使用同一浏览器配置文件，并重新打开页面后再试。');
      clearMigrationProbe();
    }, 5000);
  };

  const importMigration = async () => {
    if (!pendingMigrationTodos?.length) return;
    if (!cloudSession) {
      showLogin('请先登录后再导入待办。');
      return;
    }
    const session = cloudSession;
    const currentById = new Map(state.todos.map((todo) => [todo.id, todo]));
    const merged = new Map(state.todos.map((todo) => [todo.id, todo]));
    let added = 0;
    let updated = 0;
    let kept = 0;
    pendingMigrationTodos.forEach((incoming) => {
      const current = merged.get(incoming.id);
      if (!current) {
        merged.set(incoming.id, incoming);
        added += 1;
      } else if (Date.parse(incoming.updatedAt) > Date.parse(current.updatedAt)) {
        merged.set(incoming.id, incoming);
        updated += 1;
      } else {
        kept += 1;
      }
    });
    const nextTodos = [...merged.values()].sort(compareTodos);
    for (const todo of nextTodos) {
      await (await getCloudApi()).upsertCloudTodo(session.uid, todo, currentById.get(todo.id)?.updatedAt);
    }
    if (cloudSession?.uid !== session.uid) return;
    state.todos = nextTodos;
    closeMigrationDialog();
    render();
    notify(`旧数据已合并到云端：新增 ${added} 项，更新 ${updated} 项，保留当前 ${kept} 项。`);
  };

  const exportBackup = async () => {
    try {
    if (localTestMode) throw new Error('模拟数据不能导出为云端备份');
    const owner = await (await getCloudApi()).getCloudSession();
    if (!owner) throw new Error('请先登录后导出');
    const { readCloudBackup } = await import('./cloud-backup');
    const archiveData = await readCloudBackup('todo');
    const backupTodos = archiveData.records.filter(todo => !todo.deletedAt) as Todo[];
    const escapeXml = (value: string) => value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');
    const textCell = (column: string, row: number, value: string) =>
      `<c r="${column}${row}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    const headers = ['日期', '模板固定日', '展示栏目', '分类', '待办事项', '重要', '完成状态', '备注', '创建时间', '更新时间'];
    const rowsForTodos = (todos: Todo[]) => [
      headers,
      ...todos.map((todo) => [
        todoDateLabel(todo),
        templateWeekdaysFor(todo).length === weekdayNames.length
          ? '每天'
          : templateWeekdaysFor(todo).map((weekday) => weekdayNames[weekday]).join('、'),
        placementLabel(todo.placement),
        categoryLabel(todo.category),
        todo.title,
        todo.important ? '是' : '否',
        todo.completed ? '已完成' : '未完成',
        todo.note,
        todo.createdAt,
        todo.updatedAt
      ])
    ];
    const worksheetForRows = (rows: string[][]) =>
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((values, index) => `<row r="${index + 1}">${values.map((value, column) => textCell(String.fromCharCode(65 + column), index + 1, value)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const sheets = [
      { name: '个人待办', todos: backupTodos },
      { name: 'AI灵感-生活', todos: backupTodos.filter((todo) => !todo.date && todo.placement === 'ai-life') },
      { name: 'AI灵感-投资', todos: backupTodos.filter((todo) => !todo.date && todo.placement === 'ai-investing') },
      { name: '每周必做', todos: backupTodos.filter((todo) => !todo.date && todo.placement === 'weekly') }
    ];
    const encoder = new TextEncoder();
    const crc32 = (bytes: Uint8Array) => {
      let crc = 0xffffffff;
      for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
      return (crc ^ 0xffffffff) >>> 0;
    };
    const worksheetOverrides = sheets.map((_, index) =>
      `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('');
    const workbookSheets = sheets.map((sheet, index) =>
      `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
    ).join('');
    const workbookRelationships = sheets.map((_, index) =>
      `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
    ).join('');
    const entries = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${worksheetOverrides}</Types>`],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRelationships}</Relationships>`],
      ...sheets.map((sheet, index) => [`xl/worksheets/sheet${index + 1}.xml`, worksheetForRows(rowsForTodos(sheet.todos))])
    ].map(([name, content]) => ({ name: encoder.encode(name), content: encoder.encode(content) }));
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;
    for (const entry of entries) {
      const crc = crc32(entry.content);
      const localHeader = new Uint8Array(30 + entry.name.length);
      const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, entry.content.length, true);
      localView.setUint32(22, entry.content.length, true);
      localView.setUint16(26, entry.name.length, true);
      localHeader.set(entry.name, 30);
      localParts.push(localHeader, entry.content);

      const centralHeader = new Uint8Array(46 + entry.name.length);
      const centralView = new DataView(centralHeader.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, entry.content.length, true);
      centralView.setUint32(24, entry.content.length, true);
      centralView.setUint16(28, entry.name.length, true);
      centralView.setUint32(42, offset, true);
      centralHeader.set(entry.name, 46);
      centralParts.push(centralHeader);
      offset += localHeader.length + entry.content.length;
    }
    const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
    const endOfCentralDirectory = new Uint8Array(22);
    const endView = new DataView(endOfCentralDirectory.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);
    const parts = [...localParts, ...centralParts, endOfCentralDirectory];
    const archive = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let cursor = 0;
    for (const part of parts) {
      archive.set(part, cursor);
      cursor += part.length;
    }
    const file = new Blob([archive], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mywebsite-todos-${toDateKey(currentDate)}.xlsx`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    notify('已重新读取云端，Excel 待办备份已下载。');
    } catch (error) { notify(error instanceof Error ? error.message : '云端导出失败'); }
  };

  const exportReminderTiming = (now: Date) => {
    const friday = addDays(startOfWeek(now), 4);
    friday.setHours(23, 0, 0, 0);
    const reminderEnd = addDays(friday, 3);
    reminderEnd.setHours(0, 0, 0, 0);
    const nextFriday = new Date(friday);
    if (now >= friday) nextFriday.setDate(nextFriday.getDate() + 7);
    return {
      reminderKey: toDateKey(friday),
      reminderDue: now >= friday && now < reminderEnd,
      nextFriday
    };
  };

  const markExportReminderHandled = () => {
    const { reminderKey } = exportReminderTiming(new Date());
    try {
      window.localStorage.setItem(EXPORT_REMINDER_KEY, reminderKey);
    } catch {
      // The reminder still works for the current page session when storage is unavailable.
    }
  };

  const scheduleExportReminder = () => {
    window.clearTimeout(exportReminderTimer);
    // All website pages use the shared Monday reminder and unified cloud workbook.
  };

  const deleteTemplateTodo = async (todo: Todo) => {
    if (!cloudSession) {
      showLogin('请先登录后再修改模板。');
      return;
    }
    const session = cloudSession;
    const deletedAt = new Date().toISOString();
    const deletedTodo = { ...todo, updatedAt: deletedAt, deletedAt };
    try {
      await (await getCloudApi()).upsertCloudTodo(session.uid, deletedTodo, todo.updatedAt);
      if (cloudSession?.uid !== session.uid) return;
      state.todos = state.todos.filter((item) => item.id !== todo.id);
      state.trash = [deletedTodo, ...state.trash.filter((item) => item.id !== todo.id)];
      state.pendingTemplateDeleteId = null;
      if (state.editingTemplateId === todo.id) resetTemplateForm();
      render();
      markSyncSuccess(session);
      notify('模板事项已移入云端回收站。');
    } catch (error) {
      showCloudError(error, '移除模板事项失败。');
    }
  };

  const importWeeklyTemplate = async () => {
    const selectedWeek = getSelectedWeek();
    const templateSlots = templateTodos().flatMap((template) =>
      templateWeekdaysFor(template).map((weekday) => ({ template, weekday })));
    if (!selectedWeek || !templateSlots.length) {
      notify('请先为模板事项设置固定日期。');
      return;
    }
    if (!cloudSession) {
      showLogin('请先登录后再导入每周模板。');
      return;
    }

    const candidates = templateSlots.filter(({ template, weekday }) => {
      const targetDate = toDateKey(selectedWeek[weekday]);
      return !state.todos.some((todo) => todo.date === targetDate && todo.templateSourceId === template.id);
    });
    const skipped = templateSlots.length - candidates.length;
    if (!candidates.length) {
      notify('当前周已导入全部模板事项，无需重复导入。');
      return;
    }

    const appendedByDate = new Map<string, number>();
    const importedTodos = candidates.map(({ template, weekday }, index) => {
      const targetDate = toDateKey(selectedWeek[weekday]);
      const dateOffset = appendedByDate.get(targetDate) ?? 0;
      appendedByDate.set(targetDate, dateOffset + 1);
      const {
        templateWeekdays: ignoredWeekdays,
        templateWeekday: ignoredWeekday,
        templateSourceId: ignoredSource,
        syncVersion: ignoredVersion,
        ...base
      } = template;
      void ignoredWeekdays;
      void ignoredWeekday;
      void ignoredSource;
      void ignoredVersion;
      const now = new Date(Date.now() + index).toISOString();
      return {
        ...base,
        id: createId(),
        date: targetDate,
        completed: false,
        sortOrder: nextDateSortOrder(targetDate) + dateOffset,
        createdAt: now,
        updatedAt: now,
        templateSourceId: template.id
      } satisfies Todo;
    });

    const session = cloudSession;
    setTemplatePending(true, 'import');
    try {
      const api = await getCloudApi();
      const receipts = await Promise.all(importedTodos.map((todo) => api.upsertCloudTodo(session.uid, todo)));
      if (cloudSession?.uid !== session.uid) return;
      receipts.forEach((receipt, index) => upsertTodoInState(normalizeTodo(receipt.todo) || importedTodos[index]));
      render();
      markSyncSuccess(session);
      notify(`已导入 ${importedTodos.length} 项到当前周${skipped ? `，跳过 ${skipped} 项重复事项` : ''}。`);
      void refreshCloudState(session).catch(() => undefined);
    } catch (error) {
      await refreshCloudState(session).catch(() => undefined);
      showCloudError(error, '导入每周模板失败。');
    } finally {
      setTemplatePending(false, 'import');
      renderTemplateList();
    }
  };

  window.addEventListener('message', (event) => {
    if (event.origin !== localMigrationOrigin || !event.data || event.data.type !== 'todo-localhost-migration') return;
    clearMigrationProbe();
    if (event.data.error) {
      showMigrationResult('读取 localhost 旧数据失败。请确认没有使用隐私窗口或被浏览器禁止站点存储。');
      return;
    }
    if (event.data.raw === null) {
      showMigrationResult('localhost 中没有找到待办数据。请确认昨天使用的是同一浏览器配置文件。');
      return;
    }
    try {
      const parsed: unknown = JSON.parse(event.data.raw);
      const todos = normalizeTodoList(parsed);
      if (!todos) {
        showMigrationResult('localhost 中的待办数据格式无法识别，未导入任何内容。');
        return;
      }
      if (!todos.length) {
        showMigrationResult('localhost 中的待办列表为空，没有需要导入的内容。');
        return;
      }
      showMigrationResult(`找到 ${todos.length} 项旧待办。导入会与当前数据合并；同一 ID 时保留更新时间较新的版本。`, todos);
    } catch {
      showMigrationResult('localhost 中的待办数据无法解析，未导入任何内容。');
    }
  });

  root.addEventListener('dragstart', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const todoItem = target.closest<HTMLElement>('[data-todo-id][draggable="true"]');
    if (!todoItem?.dataset.todoId || !event.dataTransfer) return;
    draggedTodoId = todoItem.dataset.todoId;
    draggedWithCopy = event.ctrlKey;
    event.dataTransfer.effectAllowed = draggedWithCopy ? 'copy' : 'move';
    event.dataTransfer.setData('text/plain', draggedTodoId);
    todoItem.classList.add('is-dragging');
  });

  root.addEventListener('dragend', () => {
    draggedTodoId = null;
    draggedWithCopy = false;
    clearDropTargets();
  });

  root.addEventListener('dragover', (event) => {
    if (!draggedTodoId) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const dropTarget = target.closest<HTMLElement>('[data-overview-drop-id], [data-drop-date], [data-drop-placement]');
    if (!dropTarget) return;
    event.preventDefault();
    draggedWithCopy = event.ctrlKey;
    event.dataTransfer!.dropEffect = draggedWithCopy ? 'copy' : 'move';
    root.querySelectorAll('.is-drop-target').forEach((element) => {
      if (element !== dropTarget) element.classList.remove('is-drop-target');
    });
    dropTarget.classList.add('is-drop-target');
  });

  root.addEventListener('dragleave', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const dropTarget = target.closest<HTMLElement>('[data-overview-drop-id], [data-drop-date], [data-drop-placement]');
    if (!dropTarget || (event.relatedTarget instanceof Node && dropTarget.contains(event.relatedTarget))) return;
    dropTarget.classList.remove('is-drop-target');
  });

  root.addEventListener('drop', async (event) => {
    if (!draggedTodoId) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const dropTarget = target.closest<HTMLElement>('[data-overview-drop-id], [data-drop-date], [data-drop-placement]');
    if (!dropTarget) return;
    event.preventDefault();
    const todoId = event.dataTransfer?.getData('text/plain') || draggedTodoId;
    const sourceTodo = state.todos.find((todo) => todo.id === todoId);
    const targetTodo = dropTarget.dataset.overviewDropId
      ? state.todos.find((todo) => todo.id === dropTarget.dataset.overviewDropId)
      : undefined;
    const dropDestination = targetTodo
      ? targetTodo.date ? 'date' : targetTodo.placement
      : dropTarget.dataset.dropDate ? 'date' : dropTarget.dataset.dropPlacement;
    const weeklySourceDroppedElsewhere = shouldCopyWeeklyTemplate(sourceTodo, dropDestination);
    const copyRequested = event.ctrlKey || draggedWithCopy || weeklySourceDroppedElsewhere;
    clearDropTargets();
    draggedTodoId = null;
    draggedWithCopy = false;
    try {
      if (dropTarget.dataset.overviewDropId) {
        const rect = dropTarget.getBoundingClientRect();
        const insertAfter = event.clientY > rect.top + rect.height / 2;
        if (copyRequested) {
          await copyTodoNearOverviewTodo(todoId, dropTarget.dataset.overviewDropId, insertAfter);
        } else {
          await moveTodoNearOverviewTodo(todoId, dropTarget.dataset.overviewDropId, insertAfter);
        }
        return;
      }
      if (dropTarget.dataset.dropDate) {
        if (copyRequested) {
          await copyTodoToDate(todoId, dropTarget.dataset.dropDate);
        } else {
          await moveTodoToDate(todoId, dropTarget.dataset.dropDate);
        }
        return;
      }
      if (isPlacement(dropTarget.dataset.dropPlacement)) {
        if (copyRequested) {
          await copyTodoToPlacement(todoId, dropTarget.dataset.dropPlacement);
        } else {
          await moveTodoToPlacement(todoId, dropTarget.dataset.dropPlacement);
        }
      }
    } catch (error) {
      showCloudError(error, '移动待办失败。');
    }
  });

  root.addEventListener('dblclick', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button, input, select, textarea, a, [data-action]')) return;
    const todoItem = target.closest<HTMLElement>('.todo-item[data-todo-id], .todo-overview-item[data-todo-id], .todo-focus-task[data-todo-id]');
    if (!todoItem?.dataset.todoId) return;
    const todo = state.todos.find((item) => item.id === todoItem.dataset.todoId);
    if (todo) openForm(parseDateKey(todo.date) ?? undefined, todo);
  });

  root.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const clickedMenu = target.closest<HTMLDetailsElement>('.todo-overview-menu');
    const clickedAction = Boolean(target.closest('[data-action]'));
    root.querySelectorAll<HTMLDetailsElement>('.todo-overview-menu[open]').forEach((menu) => {
      if (menu !== clickedMenu || clickedAction) menu.removeAttribute('open');
    });
    const trigger = target.closest<HTMLElement>('[data-action]');
    if (!trigger) return;
    const action = trigger.dataset.action;

    if (action === 'open-sidebar') openSidebar();
    if (action === 'close-sidebar') closeSidebar();
    if (action === 'open-search') {
      openSearch();
      closeSidebar();
    }
    if (action === 'close-search') {
      if (searchModal.open) searchModal.close();
    }
    if (action === 'locate-search-result' && trigger.dataset.todoId) {
      locateSearchResult(trigger.dataset.todoId);
    }
    if (action === 'open-trash') {
      openTrash();
      closeSidebar();
    }
    if (action === 'close-trash') {
      if (trashModal.open) trashModal.close();
    }
    if (action === 'retry-sync') {
      try {
        await retryCloudSync();
      } catch (error) {
        showCloudError(error, '重新读取云端待办失败。');
      }
    }
    if (action === 'restore-trash') {
      const trashTodo = state.trash.find((item) => item.id === trigger.dataset.todoId);
      if (!trashTodo) return;
      if (!cloudSession) {
        showLogin('请先登录后再恢复待办。');
        return;
      }
      const restoredTodo: Todo = {
        id: trashTodo.id,
        title: trashTodo.title,
        date: trashTodo.date,
        category: trashTodo.category,
        placement: trashTodo.placement,
        sortOrder: trashTodo.sortOrder,
        important: trashTodo.important,
        completed: trashTodo.completed,
        note: trashTodo.note,
        createdAt: trashTodo.createdAt,
        updatedAt: new Date().toISOString(),
        templateWeekdays: trashTodo.templateWeekdays,
        templateWeekday: trashTodo.templateWeekday,
        templateSourceId: trashTodo.templateSourceId
      };
      const session = cloudSession;
      try {
        await (await getCloudApi()).upsertCloudTodo(session.uid, restoredTodo, trashTodo.updatedAt);
        if (cloudSession?.uid !== session.uid) return;
        state.trash = state.trash.filter((item) => item.id !== trashTodo.id);
        upsertTodoInState(restoredTodo);
        const restoredDate = parseDateKey(restoredTodo.date);
        if (restoredDate) selectDate(restoredDate);
        render();
        renderTrashList();
        markSyncSuccess(session);
        notify('待办已从云端回收站恢复。');
      } catch (error) {
        showCloudError(error, '恢复云端待办失败。');
      }
    }
    if (action === 'delete-trash') {
      const trashTodo = state.trash.find((item) => item.id === trigger.dataset.todoId);
      if (!trashTodo) return;
      if (!cloudSession) {
        showLogin('请先登录后再彻底删除待办。');
        return;
      }
      const session = cloudSession;
      try {
        await (await getCloudApi()).removeCloudTodo(session.uid, trashTodo.id, trashTodo.updatedAt);
        if (cloudSession?.uid !== session.uid) return;
        state.trash = state.trash.filter((item) => item.id !== trashTodo.id);
        renderTrashList();
        markSyncSuccess(session);
        notify('已从云端回收站彻底删除。');
      } catch (error) {
        showCloudError(error, '彻底删除云端待办失败。');
      }
    }
    if (action === 'set-filter' && (isCategory(trigger.dataset.category) || trigger.dataset.category === 'all')) {
      state.filter = trigger.dataset.category as TodoFilter;
      render();
    }
    if (action === 'select-date') {
      const date = parseDateKey(trigger.dataset.date ?? '');
      if (date) {
        selectDate(date);
        render();
      }
    }
    if (action === 'move-overview-up' || action === 'move-overview-down') {
      const todoId = trigger.dataset.todoId;
      if (todoId) {
        try {
          await moveOverviewTodo(todoId, action === 'move-overview-up' ? -1 : 1);
        } catch (error) {
          showCloudError(error, '调整待办顺序失败。');
        }
      }
    }
    if (action === 'open-create') {
      const date = parseDateKey(trigger.dataset.date ?? '');
      const placement = isPlacement(trigger.dataset.placement) ? trigger.dataset.placement : 'upcoming';
      openForm(date ?? undefined, undefined, placement);
      if (isCategory(trigger.dataset.category)) categoryInput.value = trigger.dataset.category;
    }
    if (action === 'start-migration') startMigration();
    if (action === 'cancel-migration') closeMigrationDialog();
    if (action === 'confirm-migration') {
      try {
        await importMigration();
      } catch (error) {
        showCloudError(error, '导入云端待办失败。');
      }
    }
    if (action === 'export-backup') exportBackup();
    if (action === 'open-template') openTemplate();
    if (action === 'open-ai-inspiration') openAiInspiration();
    if (action === 'close-ai-inspiration') closeAiInspiration();
    if (action === 'close-template') {
      if (templateModal.open) templateModal.close();
    }
    if (action === 'reset-template-form') resetTemplateForm();
    if (action === 'edit-template') {
      const todo = state.todos.find((item) => item.id === trigger.dataset.todoId && isWeeklyTemplate(item));
      if (todo) editTemplate(todo);
    }
    if (action === 'delete-template') {
      const todo = state.todos.find((item) => item.id === trigger.dataset.todoId && isWeeklyTemplate(item));
      if (!todo) return;
      if (state.pendingTemplateDeleteId !== todo.id) {
        state.pendingTemplateDeleteId = todo.id;
        renderTemplateList();
        return;
      }
      await deleteTemplateTodo(todo);
    }
    if (action === 'import-template') await importWeeklyTemplate();
    if (action === 'dismiss-export-reminder') {
      markExportReminderHandled();
      if (exportReminderModal.open) exportReminderModal.close();
    }
    if (action === 'export-reminder-now') {
      markExportReminderHandled();
      if (exportReminderModal.open) exportReminderModal.close();
      exportBackup();
    }
    if (action === 'close-form') closeForm();
    if (action === 'toggle-complete') {
      const todo = state.todos.find((item) => item.id === trigger.dataset.todoId);
      if (todo) {
        const nextTodo = { ...todo, completed: !todo.completed, updatedAt: new Date().toISOString() };
        try {
          await saveCloudTodo(
            nextTodo,
            nextTodo.completed ? '待办已完成并同步到云端。' : '待办已恢复并同步到云端。',
            todo.updatedAt
          );
        } catch (error) {
          render();
          showCloudError(error, '更新云端待办失败。');
        }
      }
    }
    if (action === 'complete-selected-day') {
      const selectedDateKey = toDateKey(state.selectedDate);
      const pendingTodos = filterTodos(state.todos.filter((todo) => todo.date === selectedDateKey && !todo.completed));
      if (!pendingTodos.length) return;
      const now = new Date().toISOString();
      const pendingIds = new Set(pendingTodos.map((todo) => todo.id));
      const expectedUpdatedAtById = new Map(pendingTodos.map((todo) => [todo.id, todo.updatedAt]));
      const completedTodos = pendingTodos.map((todo) => ({ ...todo, completed: true, updatedAt: now }));
      if (!cloudSession) {
        showLogin('请先登录后再完成待办。');
        return;
      }
      const session = cloudSession;
      try {
        const api = await getCloudApi();
        await Promise.all(completedTodos.map((todo) =>
          api.upsertCloudTodo(session.uid, todo, expectedUpdatedAtById.get(todo.id))));
        if (cloudSession?.uid !== session.uid) return;
        state.todos = state.todos.map((todo) => pendingIds.has(todo.id)
          ? { ...todo, completed: true, updatedAt: now }
          : todo);
        render();
        markSyncSuccess(session);
        notify('今天的待办已全部同步完成。');
      } catch (error) {
        await refreshCloudState(session).catch(() => undefined);
        showCloudError(error, '批量完成云端待办失败。');
      }
    }
    if (action === 'edit-todo') {
      const todo = state.todos.find((item) => item.id === trigger.dataset.todoId);
      if (todo) openForm(parseDateKey(todo.date) ?? undefined, todo);
    }
    if (action === 'ask-delete') {
      const todo = state.todos.find((item) => item.id === trigger.dataset.todoId);
      if (todo) openDeleteDialog(todo);
    }
    if (action === 'cancel-delete') {
      state.pendingDeleteId = null;
      if (deleteModal.open) deleteModal.close();
    }
    if (action === 'confirm-delete' && state.pendingDeleteId) {
      if (!cloudSession) {
        showLogin('请先登录后再删除待办。');
        return;
      }
      const deletingId = state.pendingDeleteId;
      const deletingTodo = state.todos.find((todo) => todo.id === deletingId);
      if (!deletingTodo) return;
      const session = cloudSession;
      const deletedAt = new Date().toISOString();
      const deletedTodo = { ...deletingTodo, updatedAt: deletedAt, deletedAt };
      try {
        await (await getCloudApi()).upsertCloudTodo(session.uid, deletedTodo, deletingTodo.updatedAt);
        if (cloudSession?.uid !== session.uid) return;
        state.todos = state.todos.filter((todo) => todo.id !== deletingId);
        state.trash = [deletedTodo, ...state.trash.filter((todo) => todo.id !== deletingId)];
        state.pendingDeleteId = null;
        if (deleteModal.open) deleteModal.close();
        render();
        markSyncSuccess(session);
        notify('待办已移入云端回收站。');
      } catch (error) {
        showCloudError(error, '删除云端待办失败。');
      }
    }
    if (action === 'open-login') {
      showLogin('请输入账号登录后同步待办。');
    }
    if (action === 'sign-out') {
      try {
        closeCloudWatcher();
        await (await getCloudApi()).signOut();
        cloudSession = null;
        state.todos = [];
        state.trash = [];
        render();
        showLogin('已退出登录。');
      } catch (error) {
        showCloudError(error, '退出登录失败。');
      }
    }
  });

  backdrop.addEventListener('click', closeSidebar);
  yearSelect.addEventListener('change', () => setMonth(Number(yearSelect.value), state.viewMonth));
  yearSelect.addEventListener('change', render);
  monthSelect.addEventListener('change', () => setMonth(state.viewYear, Number(monthSelect.value)));
  monthSelect.addEventListener('change', render);
  weekSelect.addEventListener('change', () => {
    const weeks = getWeeks();
    const nextWeek = weeks[Number(weekSelect.value)];
    if (!nextWeek) return;
    state.weekIndex = Number(weekSelect.value);
    if (!nextWeek.some((date) => sameDate(date, state.selectedDate))) {
      state.selectedDate = calendarWeek ? nextWeek.find(date => date.getMonth() === state.viewMonth) || nextWeek[0] : nextWeek[0];
    }
    render();
  });

  titleInput.addEventListener('input', () => { titleError.textContent = ''; });
  searchInput.addEventListener('input', renderSearchResults);
  todoModal.addEventListener('close', () => { state.editingId = null; });
  deleteModal.addEventListener('close', () => { state.pendingDeleteId = null; });
  templateModal.addEventListener('close', () => {
    state.editingTemplateId = null;
    state.pendingTemplateDeleteId = null;
  });
  aiModal.addEventListener('close', () => {
    aiInspirationTrigger.setAttribute('aria-expanded', 'false');
  });
  migrationModal.addEventListener('close', () => {
    pendingMigrationTodos = null;
    migrationConfirm.disabled = true;
    clearMigrationProbe();
  });

  templateForm.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target === templateEverydayInput) {
      setTemplateWeekdays(target.checked ? weekdayNames.map((_, index) => index) : []);
      return;
    }
    if (target.name === 'templateWeekdays') {
      templateEverydayInput.checked = templateWeekdayInputs().every((input) => input.checked);
    }
  });

  templateForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = templateTitleInput.value.trim();
    const weekdays = selectedTemplateWeekdays();
    if (!title) {
      templateTitleError.textContent = '请填写事项名称。';
      templateTitleInput.focus();
      return;
    }
    if (!weekdays.length || !isCategory(templateCategoryInput.value)) {
      templateTitleError.textContent = '请至少选择一个固定日期，并确认分类有效。';
      return;
    }
    if (!cloudSession) {
      showLogin('请先登录后再保存模板。');
      return;
    }

    const existing = state.editingTemplateId
      ? state.todos.find((todo) => todo.id === state.editingTemplateId && isWeeklyTemplate(todo))
      : undefined;
    const now = new Date().toISOString();
    const nextTodo: Todo = {
      id: existing?.id ?? createId(),
      title,
      date: '',
      category: templateCategoryInput.value,
      placement: 'weekly',
      sortOrder: existing?.sortOrder ?? nextSortOrder('weekly'),
      important: templateImportantInput.checked,
      completed: false,
      note: templateNoteInput.value.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      templateWeekdays: weekdays
    };

    setTemplatePending(true, 'save');
    try {
      const saved = await saveCloudTodo(
        nextTodo,
        existing ? '模板事项已更新并同步到云端。' : '模板事项已添加并同步到云端。',
        existing?.updatedAt
      );
      if (saved) {
        resetTemplateForm();
        renderTemplateList();
      }
    } catch (error) {
      showCloudError(error, '保存模板事项失败。');
    } finally {
      setTemplatePending(false, 'save');
    }
  });

  todoForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    const dateValue = dateInput.value.trim();
    const date = dateValue ? parseDateKey(dateValue) : null;
    if (!title) {
      titleError.textContent = '请填写待办标题。';
      titleInput.focus();
      return;
    }
    if ((dateValue && !date) || !isCategory(categoryInput.value) || !isPlacement(placementInput.value)) {
      titleError.textContent = '请填写有效的待办信息。';
      return;
    }

    const now = new Date().toISOString();
    const existing = state.editingId ? state.todos.find((todo) => todo.id === state.editingId) : undefined;
    const nextDate = date ? toDateKey(date) : '';
    const nextPlacement = placementInput.value as TodoPlacement;
    const shouldAppendToPlacement = !nextDate && (!existing || Boolean(existing.date) || existing.placement !== nextPlacement);
    const shouldAppendToDate = Boolean(nextDate) && (!existing || existing.date !== nextDate);
    const nextTodo: Todo = {
      id: existing?.id ?? createId(),
      title,
      date: nextDate,
      category: categoryInput.value,
      placement: nextPlacement,
      sortOrder: shouldAppendToDate
        ? nextDateSortOrder(nextDate)
        : shouldAppendToPlacement ? nextSortOrder(nextPlacement) : existing?.sortOrder ?? Date.now(),
      important: importantInput.checked,
      completed: existing?.completed ?? false,
      note: noteInput.value.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      templateWeekdays: !nextDate && nextPlacement === 'weekly' ? existing?.templateWeekdays : undefined,
      templateWeekday: undefined,
      templateSourceId: nextDate ? existing?.templateSourceId : undefined
    };
    if (!cloudSession) {
      showLogin('请先登录后再保存待办。');
      return;
    }
    setTodoSavePending(true);
    closeForm();
    upsertTodoInState(nextTodo);
    render();
    const result = await executeTodoSubmission(
      (onMutationConfirmed) => saveCloudTodo(
        nextTodo,
        existing ? '待办已更新并同步到云端。' : '待办已添加并同步到云端。',
        existing?.updatedAt,
        onMutationConfirmed
      ),
      () => undefined
    );
    setTodoSavePending(false);
    if (result.error) {
      if (!result.mutationConfirmed) {
        state.todos = existing
          ? state.todos.map((todo) => todo.id === existing.id ? existing : todo)
          : state.todos.filter((todo) => todo.id !== nextTodo.id);
        render();
      }
      showCloudError(result.error, '保存云端待办失败。');
      return;
    }
    if (!result.saved) {
      if (!result.mutationConfirmed) {
        state.todos = existing
          ? state.todos.map((todo) => todo.id === existing.id ? existing : todo)
          : state.todos.filter((todo) => todo.id !== nextTodo.id);
        render();
      }
      return;
    }
    if (date) selectDate(date);
    render();
  });

  const loginCredentials = (requireStrongPassword = false) => {
    const email = loginEmailInput.value.trim();
    const password = loginPasswordInput.value;
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('请输入有效邮箱地址。');
    if (!password) throw new Error('请输入密码。');
    if (requireStrongPassword && password.length < 8) throw new Error('新密码至少需要 8 位。');
    return { email, password };
  };

  const setLoginPending = (pending: boolean) => {
    loginEmailInput.disabled = pending;
    loginPasswordInput.disabled = pending;
    verificationCodeInput.disabled = pending;
    signUpButton.disabled = pending;
    forgotPasswordButton.disabled = pending;
    if (loginSubmitButton) loginSubmitButton.disabled = pending;
  };

  const login = async () => {
    const { email, password } = loginCredentials();
    setLoginPending(true);
    loginMessage.textContent = localTestMode ? '正在登录本地模拟账号…' : '正在登录并读取云端待办…';
    try {
      await activateSession(await (await getCloudApi()).signInWithPassword(email, password), '登录成功，已读取云端待办。');
    } finally {
      setLoginPending(false);
    }
  };

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (passwordResetVerificationId) {
      try {
        const { email, password } = loginCredentials(true);
        const verificationCode = verificationCodeInput.value.trim();
        if (!verificationCode) throw new Error('请输入邮箱收到的验证码。');
        setLoginPending(true);
        loginMessage.textContent = '正在验证邮箱并重置密码…';
        await (await getCloudApi()).completePasswordReset(email, passwordResetVerificationId, verificationCode, password);
        passwordResetVerificationId = null;
        verificationCodeInput.value = '';
        verificationField.hidden = true;
        signUpButton.hidden = false;
        signUpButton.textContent = '创建账号';
        forgotPasswordButton.textContent = '忘记密码？';
        if (loginSubmitButton) loginSubmitButton.textContent = '登录并同步';
        loginTitle.textContent = '登录我的待办';
        if (passwordLabel) passwordLabel.textContent = '密码';
        loginPasswordInput.autocomplete = 'current-password';
        loginPasswordInput.value = '';
        loginMessage.textContent = '密码已重置，请使用新密码登录。';
      } catch (error) {
        loginMessage.textContent = error instanceof Error ? error.message : '重置密码失败，请检查验证码后重试。';
      } finally {
        setLoginPending(false);
      }
      return;
    }
    try {
      await login();
    } catch (error) {
      loginMessage.textContent = error instanceof Error ? error.message : '登录失败，请重试。';
    }
  });

  signUpButton.addEventListener('click', async () => {
    try {
      setLoginPending(true);
      if (completeEmailSignUp) {
        const verificationCode = verificationCodeInput.value.trim();
        if (!verificationCode) throw new Error('请输入邮箱收到的验证码。');
        loginMessage.textContent = '正在验证邮箱并创建账号…';
        await activateSession(await completeEmailSignUp(verificationCode), '账号创建成功，已连接云端待办。');
        resetEmailSignUp();
      } else {
        const { email, password } = loginCredentials(true);
        loginMessage.textContent = localTestMode ? '正在准备本地模拟账号…' : '正在发送邮箱验证码…';
        completeEmailSignUp = await (await getCloudApi()).startEmailSignUp(email, password);
        verificationField.hidden = false;
        signUpButton.textContent = '完成注册';
        loginMessage.textContent = localTestMode ? '本地模拟注册已就绪，请输入任意验证码完成登录。' : '验证码已发送到邮箱，请输入后点击“完成注册”。';
        verificationCodeInput.focus();
      }
    } catch (error) {
      loginMessage.textContent = error instanceof Error ? error.message : '创建账号失败，请重试。';
      if (completeEmailSignUp) resetEmailSignUp();
    } finally {
      setLoginPending(false);
    }
  });

  forgotPasswordButton.addEventListener('click', async () => {
    try {
      const email = loginEmailInput.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('请先输入注册账号使用的邮箱地址。');
      if (localTestMode) {
        loginMessage.textContent = '本地测试账号不连接邮箱；忘记密码流程不会发送邮件。';
        return;
      }
      const wasResetMode = Boolean(passwordResetVerificationId);
      if (completeEmailSignUp) resetEmailSignUp();
      setLoginPending(true);
      loginMessage.textContent = '正在发送密码重置验证码…';
      passwordResetVerificationId = await (await getCloudApi()).startPasswordReset(email);
      verificationField.hidden = false;
      signUpButton.hidden = true;
      forgotPasswordButton.textContent = '重新发送验证码';
      if (loginSubmitButton) loginSubmitButton.textContent = '确认重置密码';
      if (passwordLabel) passwordLabel.textContent = '新密码';
      loginTitle.textContent = '重置密码';
      loginPasswordInput.autocomplete = 'new-password';
      if (!wasResetMode) loginPasswordInput.value = '';
      verificationCodeInput.value = '';
      loginMessage.textContent = '验证码已发送到邮箱；请在上方输入验证码，并在“新密码”中设置至少 8 位的新密码。';
      verificationCodeInput.focus();
    } catch (error) {
      loginMessage.textContent = error instanceof Error ? error.message : '暂时无法发送重置邮件，请稍后重试。';
    } finally {
      setLoginPending(false);
    }
  });

  loginModal.addEventListener('cancel', (event) => event.preventDefault());

  let initialisingCloud = false;
  let reauthenticateAfterInitialisation = false;
  const initialiseCloud = async () => {
    if (initialisingCloud) return;
    initialisingCloud = true;
    let rememberedAccount = '';
    try {
      const api = await getCloudApi();
      const remembered = api.getRememberedSession();
      rememberedAccount = remembered?.account || '';
      if (remembered) {
        setSyncStatus(`正在同步：${remembered.account}`, { retry: false });
        loginButton.hidden = true;
        signOutButton.hidden = false;
      }
      const session = await api.getCloudSession();
      if (session) {
        await activateSession(session);
      } else if (!remembered) {
        showLogin('首次使用请创建账号；之后在手机和电脑登录同一账号即可同步。');
      }
    } catch (error) {
      if (cloudSession) {
        markSyncFailure(cloudSession, '同步失败', error);
        return;
      }
      if (rememberedAccount) {
        setSyncStatus(`暂时无法同步：${syncFailureReason(error)}`, { retry: true });
        lastSyncStatus.textContent = '保留登录状态，联网后自动重试';
        return;
      }
      showLogin(error instanceof Error ? error.message : '无法连接云端服务，请检查网络后重试。');
    } finally {
      initialisingCloud = false;
      if (reauthenticateAfterInitialisation) { reauthenticateAfterInitialisation = false; void initialiseCloud(); }
    }
  };

  const refreshWhenActive = () => {
    if (document.visibilityState === 'hidden' || todoModal.open || templateModal.open || aiModal.open) return;
    // Focusing a freshly verified iframe must not replace the button under the pointer.
    if (syncRetryButton.hidden && Date.now() - lastSuccessfulSyncAt < 1500) return;
    if (!cloudSession) {
      void getCloudApi().then(api => { if (api.getRememberedSession()) void initialiseCloud(); }).catch(() => undefined);
      return;
    }
    const session = cloudSession;
    setSyncStatus(`正在同步：${session.account}`, { retry: false });
    void refreshCloudState(session)
      .then(async () => {
        if (!cloudWatcher) await startCloudWatcher(session);
      })
      .catch((error) => {
        if (cloudSession?.uid !== session.uid) return;
        markSyncFailure(session, '同步失败', error);
        notify(error instanceof Error ? error.message : '刷新云端待办失败。');
      });
  };

  // Refresh the calendar in place so rollover cannot discard an open editor.
  const syncToday = () => {
    const next = readToday();
    if (sameDate(currentDate, next)) return;
    const followToday = sameDate(state.selectedDate, currentDate);
    currentDate = next;
    if (followToday) selectDate(next);
    render();
  };
  let midnightTimer: number | undefined;
  const scheduleMidnight = () => {
    const midnight = Date.parse(beijingDate.format(new Date()) + 'T00:00:00+08:00') + 86_400_000;
    midnightTimer = window.setTimeout(() => { syncToday(); scheduleMidnight(); }, Math.max(1, midnight - Date.now()));
  };
  if (calendarWeek) scheduleMidnight();
  window.addEventListener('pageshow', syncToday);
  compactQuery.addEventListener('change', render);
  window.addEventListener('focus', () => {
    syncToday();
    refreshWhenActive();
    scheduleExportReminder();
  });
  if (calendarWeek) {
    window.addEventListener('message', event => {
      if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'calendar-week-date') return;
      const date = typeof event.data.date === 'string' && parseDateKey(event.data.date);
      if (!date) return;
      selectDate(date);
      render();
    });
  }
  window.addEventListener('calendar-week-refresh', () => {
    if (todoModal.open || templateModal.open || aiModal.open) {
      setSyncStatus('正在编辑，请先保存或取消后再同步；输入已保留', { retry: true });
      return;
    }
    void retryCloudSync().catch(error => notify(syncFailureReason(error)));
  });
  window.addEventListener('online', refreshWhenActive);
  const cloudRefreshTimer = window.setInterval(() => {
    syncToday();
    if (!cloudWatcher || !syncRetryButton.hidden) refreshWhenActive();
  }, 30_000);
  window.addEventListener('site-auth-change', (event) => {
    const nextSession = (event as CustomEvent<CloudSession | null>).detail;
    const reauthenticated = Boolean((nextSession as (CloudSession & { reauthenticated?: boolean }) | null)?.reauthenticated);
    if (nextSession?.uid === cloudSession?.uid) {
      if (reauthenticated && !syncRetryButton.hidden) refreshWhenActive();
      return;
    }
    if (!cloudSession && nextSession && initialisingCloud) {
      if (reauthenticated) reauthenticateAfterInitialisation = true;
      return;
    }
    closeCloudWatcher();
    cloudSession = null;
    state.todos = [];
    state.trash = [];
    render();
    if (nextSession) void initialiseCloud();
    else showLogin('已退出账号。', { open: false });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncToday();
      refreshWhenActive();
      scheduleExportReminder();
    }
  });
  window.addEventListener('beforeunload', () => {
    window.clearInterval(cloudRefreshTimer);
    window.clearTimeout(midnightTimer);
    closeCloudWatcher();
    window.clearTimeout(exportReminderTimer);
  });
  const registerAccount = () => window.MagicJAccount?.register({
    beforeLeave: async () => { if (!syncRetryButton.hidden) throw new Error('有尚未确认保存的待办，请先完成云端同步'); },
    sync: async () => {
      const owner = await (await getCloudApi()).getCloudSession();
      if (!owner) throw new Error('请先登录');
      await refreshCloudState(owner);
    }
  });
  window.addEventListener('magicj-account-ready', registerAccount); registerAccount();
  render();
  scheduleExportReminder();
  void initialiseCloud();
}
