import {
  cloudErrorMessage,
  getCloudDb,
  getCloudSession as getProductionCloudSession,
  getRememberedSession as getProductionRememberedSession,
  startPasswordReset as startProductionPasswordReset,
  completePasswordReset as completeProductionPasswordReset,
  signInWithPassword as signInWithProductionPassword,
  signOut as signOutProduction,
  startEmailSignUp as startProductionEmailSignUp
} from './site-auth';
import type { CloudSession } from './site-auth';

export type CloudTodoCategory = 'work' | 'study' | 'life' | 'health' | 'other';
export type CloudTodoPlacement = 'upcoming' | 'ai' | 'ai-investing' | 'ai-life' | 'weekly';

export type CloudTodo = {
  id: string;
  title: string;
  date: string;
  category: CloudTodoCategory;
  placement?: CloudTodoPlacement;
  sortOrder?: number;
  important: boolean;
  completed: boolean;
  note: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  syncVersion?: number;
  templateWeekdays?: number[];
  /** Legacy single-day field retained only while older cloud records are read. */
  templateWeekday?: number;
  templateSourceId?: string;
};

type CloudTodoRecord = CloudTodo & {
  _id?: string;
  ownerId?: string;
};

type CloudResult<T> = {
  data?: T;
  error?: { message?: string } | null;
  code?: string | number;
  message?: string;
  requestId?: string;
  request_id?: string;
  updated?: number;
  deleted?: number;
};

export type CloudTodoLoadResult = {
  todos: CloudTodo[];
  requestId: string | null;
};

export type CloudTodoMutationReceipt = {
  ownerId: string;
  taskId: string;
  createdAt: string;
  updatedAt: string;
  requestId: string | null;
  verificationRequestId: string | null;
  todo: CloudTodo;
};

export type CloudTodoWatcher = {
  pageCount: number;
  capacity: number;
  close: () => Promise<unknown> | unknown;
};

const TODO_COLLECTION = 'officialWebsiteTodos';
const TODO_WATCH_PAGE_SIZE = 100;
const db = getCloudDb();
// A throwaway account and in-memory records for local UI checks. This is never enabled in production builds.
const localTestAccountEnabled = import.meta.env.DEV && new URLSearchParams(window.location.search).get('testAccount') === '1';
const localTestAccountEmail = '11@11.com';
let localTestSession: CloudSession | null = null;
const localTestTodos = new Map<string, CloudTodo>();

const requireLocalTestCredentials = (email: string, password: string) => {
  if (email !== localTestAccountEmail || !password) throw new Error('本地测试账号为 11@11.com，请输入测试密码。');
  return { uid: 'local-test-account', account: localTestAccountEmail } satisfies CloudSession;
};

const validSyncVersion = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1;

const resultDataObject = (result: CloudResult<unknown>) => result.data && typeof result.data === 'object' && !Array.isArray(result.data)
  ? result.data as Record<string, unknown>
  : null;

const resultRequestId = (result: CloudResult<unknown>) => result.requestId
  || result.request_id
  || (typeof resultDataObject(result)?.requestId === 'string' ? resultDataObject(result)?.requestId as string : null)
  || null;

const assertCloudResult = <T>(result: CloudResult<T>, fallback: string) => {
  if (!result) throw new Error(fallback);
  if (result.error) throw new Error(result.error.message || fallback);
  if (result.code) throw new Error(result.message || `${fallback}（${String(result.code)}）`);
  return result;
};

const mutationNumber = (result: CloudResult<unknown>, field: 'updated' | 'deleted') => {
  const direct = result[field];
  if (typeof direct === 'number') return direct;
  const nested = resultDataObject(result)?.[field];
  return typeof nested === 'number' ? nested : null;
};

const todoFromRecord = (record: CloudTodoRecord): CloudTodo => {
  const { _id: ignoredId, ownerId: ignoredOwner, ...todo } = record;
  void ignoredId;
  void ignoredOwner;
  return todo;
};

const recordFromResult = (result: CloudResult<CloudTodoRecord[] | CloudTodoRecord>) => {
  const data = result.data;
  if (Array.isArray(data)) return data[0] || null;
  return data && typeof data === 'object' ? data : null;
};

const assertOwnedRecord = (record: CloudTodoRecord, ownerId: string, todoId: string) => {
  if ((record._id && record._id !== todoId) || record.id !== todoId) {
    throw new Error('云端回读记录 ID 与本次保存不一致。');
  }
  if (record.ownerId !== ownerId) throw new Error('云端回读记录所属账号与当前登录账号不一致。');
  return todoFromRecord(record);
};

const isMissingRecordError = (error: unknown) => /not[ _-]?found|does not exist|不存在/i.test(cloudErrorMessage(error, ''));

const logSync = (event: string, detail: Record<string, unknown>) => {
  console.info('[todo-sync]', { event, ...detail });
};

export const getRememberedSession = () => localTestAccountEnabled ? localTestSession : getProductionRememberedSession();
export const getCloudSession = async () => localTestAccountEnabled ? localTestSession : getProductionCloudSession();
export const signInWithPassword = async (email: string, password: string) => {
  if (!localTestAccountEnabled) return signInWithProductionPassword(email, password);
  localTestSession = requireLocalTestCredentials(email, password);
  return localTestSession;
};
export const startPasswordReset = async (email: string) => {
  if (localTestAccountEnabled) return 'local-test-verification';
  return startProductionPasswordReset(email);
};
export const completePasswordReset = async (email: string, verificationId: string, code: string, newPassword: string) => {
  if (localTestAccountEnabled) {
    if (email !== localTestAccountEmail || verificationId !== 'local-test-verification' || !code || newPassword.length < 8) {
      throw new Error('本地模拟验证码无效；测试账号不支持修改密码。');
    }
    return;
  }
  return completeProductionPasswordReset(email, verificationId, code, newPassword);
};
export const startEmailSignUp = async (email: string, password: string) => {
  if (!localTestAccountEnabled) return startProductionEmailSignUp(email, password);
  const session = requireLocalTestCredentials(email, password);
  return async (_verificationCode: string) => {
    localTestSession = session;
    return session;
  };
};
export const signOut = async () => {
  if (localTestAccountEnabled) {
    localTestSession = null;
    localTestTodos.clear();
    return;
  }
  return signOutProduction();
};
export type { CloudSession };

type TodoDateFilter = { date: string } | { from: string; until: string };

const ownerTodos = (ownerId: string, filter?: TodoDateFilter) => {
  const collection = db.collection(TODO_COLLECTION);
  if (!filter) return collection.where({ ownerId });
  if ('date' in filter) return collection.where({ ownerId, date: filter.date });
  return collection.where({ ownerId, createdAt: { $gte: filter.from, $lt: filter.until } });
};

export const loadCloudTodos = async (ownerId: string, filter?: TodoDateFilter): Promise<CloudTodoLoadResult> => {
  if (localTestAccountEnabled) return {
    todos: ownerId === 'local-test-account' ? [...localTestTodos.values()].filter(todo => {
      if (!filter) return true;
      return 'date' in filter ? todo.date === filter.date : todo.createdAt >= filter.from && todo.createdAt < filter.until;
    }) : [],
    requestId: 'local-test-load'
  };
  const pageSize = filter ? TODO_WATCH_PAGE_SIZE : 1000;
  const records: CloudTodoRecord[] = [];
  let result: CloudResult<CloudTodoRecord[]>;
  do {
    const query = ownerTodos(ownerId, filter);
    result = assertCloudResult(
      await (records.length ? query.skip(records.length) : query).limit(pageSize).get() as CloudResult<CloudTodoRecord[]>,
      '读取云端待办失败。'
    );
    records.push(...(result.data || []));
  } while (filter && result.data?.length === pageSize);
  const todos = records
    .filter((todo) => todo && typeof todo.id === 'string' && todo.ownerId === ownerId)
    .map(todoFromRecord)
    .sort((first, second) => String(first.date || '').localeCompare(String(second.date || '')) || String(first.createdAt || '').localeCompare(String(second.createdAt || '')));
  const requestId = resultRequestId(result);
  logSync('load_completed', {
    user_id: ownerId,
    request_id: requestId,
    task_count: todos.length,
    read_at: new Date().toISOString()
  });
  return { todos, requestId };
};

export const loadCloudTodo = async (ownerId: string, todoId: string) => {
  if (localTestAccountEnabled) {
    const todo = localTestTodos.get(todoId);
    return { todo: todo && ownerId === 'local-test-account' ? todo : null, requestId: 'local-test-read' };
  }
  try {
    const result = assertCloudResult(
      await db.collection(TODO_COLLECTION).doc(todoId).get() as CloudResult<CloudTodoRecord[] | CloudTodoRecord>,
      '回读云端待办失败。'
    );
    const record = recordFromResult(result);
    return {
      todo: record ? assertOwnedRecord(record, ownerId, todoId) : null,
      requestId: resultRequestId(result)
    };
  } catch (error) {
    if (isMissingRecordError(error)) return { todo: null, requestId: null };
    throw error;
  }
};

export const watchCloudTodos = (
  ownerId: string,
  todoCount: number,
  onChange: (todos: CloudTodo[]) => void,
  onError: (error: Error) => void,
  filter?: TodoDateFilter
): CloudTodoWatcher => {
  if (localTestAccountEnabled) return {
    pageCount: 1,
    capacity: TODO_WATCH_PAGE_SIZE,
    close: () => undefined
  };
  const pageCount = Math.max(1, Math.ceil(todoCount / TODO_WATCH_PAGE_SIZE));
  const watchers: CloudTodoWatcher[] = [];
  let closed = false;
  let failed = false;

  const close = async () => {
    if (closed) return;
    closed = true;
    await Promise.all(watchers.map((watcher) => Promise.resolve(watcher.close()).catch(() => undefined)));
  };

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const watcher = ownerTodos(ownerId, filter)
      .skip(pageIndex * TODO_WATCH_PAGE_SIZE)
      .limit(TODO_WATCH_PAGE_SIZE)
      .watch({
        onChange: (snapshot) => {
          if (closed) return;
          const records = Array.isArray(snapshot.docs) ? snapshot.docs as CloudTodoRecord[] : [];
          const todos = records
            .filter((todo) => todo?.ownerId === ownerId && typeof todo.id === 'string')
            .map(todoFromRecord);
          logSync('watch_snapshot', {
            user_id: ownerId,
            page_index: pageIndex,
            page_count: pageCount,
            task_count: todos.length,
            read_at: new Date().toISOString()
          });
          onChange(todos);
        },
        onError: (error: unknown) => {
          if (closed || failed) return;
          failed = true;
          console.warn('[todo-sync]', {
            event: 'watch_failed',
            user_id: ownerId,
            page_index: pageIndex,
            page_count: pageCount,
            error: cloudErrorMessage(error, '云端待办实时同步已中断。')
          });
          void close();
          onError(new Error(cloudErrorMessage(error, '云端待办实时同步已中断。')));
        }
      }) as CloudTodoWatcher;
    watchers.push(watcher);
  }

  return { pageCount, capacity: pageCount * TODO_WATCH_PAGE_SIZE, close };
};

export const upsertCloudTodo = async (
  ownerId: string,
  todo: CloudTodo,
  expectedUpdatedAt?: string,
  onMutationConfirmed?: () => void
): Promise<CloudTodoMutationReceipt> => {
  if (localTestAccountEnabled) {
    const saved = { ...todo, syncVersion: (localTestTodos.get(todo.id)?.syncVersion ?? 0) + 1 };
    localTestTodos.set(todo.id, saved);
    onMutationConfirmed?.();
    return {
      ownerId,
      taskId: todo.id,
      createdAt: todo.createdAt,
      updatedAt: todo.updatedAt,
      requestId: 'local-test-save',
      verificationRequestId: 'local-test-verify',
      todo: saved
    };
  }
  let requestId: string | null = null;
  try {
    const current = await loadCloudTodo(ownerId, todo.id);
    let nextSyncVersion = 1;
    if (current.todo) {
      if (expectedUpdatedAt) {
        if (current.todo.updatedAt !== expectedUpdatedAt) {
          throw new Error('云端待办已在其他浏览器更新，请刷新后重试。');
        }
      } else if (current.todo.updatedAt !== todo.updatedAt) {
        throw new Error('云端已存在同 ID 的其他版本，已拒绝覆盖。');
      }
      nextSyncVersion = validSyncVersion(current.todo.syncVersion) ? current.todo.syncVersion + 1 : 1;
    } else if (expectedUpdatedAt) {
      throw new Error('云端待办已在其他浏览器删除，请刷新后重试。');
    }
    const payload = { ...todo, ownerId, syncVersion: nextSyncVersion };
    if (todo.templateWeekdays === undefined) delete payload.templateWeekdays;
    if (todo.templateWeekday === undefined) delete payload.templateWeekday;
    if (todo.templateSourceId === undefined) delete payload.templateSourceId;
    let result: CloudResult<unknown>;
    if (current.todo) {
      const conditions: Record<string, unknown> = {
        ownerId,
        id: todo.id,
        updatedAt: current.todo.updatedAt
      };
      if (validSyncVersion(current.todo.syncVersion)) conditions.syncVersion = current.todo.syncVersion;
      result = assertCloudResult(
        await db.collection(TODO_COLLECTION).where(conditions).update({
          ...payload,
          deletedAt: todo.deletedAt ?? db.command.remove(),
          templateWeekdays: todo.templateWeekdays ?? db.command.remove(),
          templateWeekday: todo.templateWeekday ?? db.command.remove(),
          templateSourceId: todo.templateSourceId ?? db.command.remove()
        }) as CloudResult<unknown>,
        '保存云端待办失败。'
      );
      if (mutationNumber(result, 'updated') !== 1) {
        throw new Error('云端待办已在其他浏览器更新，请刷新后重试。');
      }
    } else {
      result = assertCloudResult(
        await db.collection(TODO_COLLECTION).doc(todo.id).set(payload) as CloudResult<unknown>,
        '保存云端待办失败。'
      );
    }
    requestId = resultRequestId(result);
    onMutationConfirmed?.();

    const verification = await loadCloudTodo(ownerId, todo.id);
    if (!verification.todo) throw new Error('云端保存后未能回读该记录。');
    if (verification.todo.updatedAt !== todo.updatedAt) throw new Error('云端回读的更新时间与本次保存不一致。');
    if (verification.todo.deletedAt !== todo.deletedAt) throw new Error('云端回读的删除标记与本次保存不一致。');
    if (JSON.stringify(verification.todo.templateWeekdays) !== JSON.stringify(todo.templateWeekdays)) throw new Error('云端回读的模板日期与本次保存不一致。');
    if (verification.todo.templateWeekday !== todo.templateWeekday) throw new Error('云端回读的模板日期与本次保存不一致。');
    if (verification.todo.templateSourceId !== todo.templateSourceId) throw new Error('云端回读的模板来源与本次保存不一致。');
    if (verification.todo.syncVersion !== nextSyncVersion) throw new Error('云端回读的同步版本与本次保存不一致。');

    logSync('save_verified', {
      user_id: ownerId,
      task_id: todo.id,
      request_id: requestId,
      verification_request_id: verification.requestId,
      created_at: todo.createdAt,
      updated_at: todo.updatedAt,
      sync_version: nextSyncVersion
    });
    return {
      ownerId,
      taskId: todo.id,
      createdAt: todo.createdAt,
      updatedAt: todo.updatedAt,
      requestId,
      verificationRequestId: verification.requestId,
      todo: verification.todo
    };
  } catch (error) {
    console.warn('[todo-sync]', {
      event: 'save_failed',
      user_id: ownerId,
      task_id: todo.id,
      request_id: requestId,
      created_at: todo.createdAt,
      updated_at: todo.updatedAt,
      error: cloudErrorMessage(error, '保存云端待办失败。')
    });
    throw new Error(cloudErrorMessage(error, '保存云端待办失败。'));
  }
};

export async function setCloudTodoCompleted(ownerId: string, todo: CloudTodo, completed: boolean) {
  if (!ownerId || (await getCloudSession())?.uid !== ownerId) throw new Error('请重新同步账号待办。');
  const { todo: current } = await loadCloudTodo(ownerId, todo.id);
  if (!current || current.deletedAt) throw new Error('待办已删除。');
  if (current.completed === completed) return current;
  if (current.completed !== todo.completed || current.createdAt !== todo.createdAt) {
    throw new Error('待办已更新，请刷新后重试。');
  }
  const updatedAt = new Date().toISOString();
  if (localTestAccountEnabled) {
    return (await upsertCloudTodo(ownerId, { ...current, completed, updatedAt }, current.updatedAt)).todo;
  }
  const conditions: Record<string, unknown> = { ownerId, id: current.id };
  if (current.updatedAt) conditions.updatedAt = current.updatedAt;
  if (validSyncVersion(current.syncVersion)) conditions.syncVersion = current.syncVersion;
  if (!current.updatedAt && !validSyncVersion(current.syncVersion)) conditions.completed = current.completed;
  const syncVersion = validSyncVersion(current.syncVersion) ? current.syncVersion + 1 : 1;
  const result = await db.collection(TODO_COLLECTION).where(conditions).update({
    completed, updatedAt, syncVersion
  });
  assertCloudResult(result, '更新待办状态失败。');
  const { todo: saved } = await loadCloudTodo(ownerId, todo.id);
  if (!saved || saved.deletedAt || saved.completed !== completed) throw new Error('待办状态未同步。');
  return saved;
}

export const removeCloudTodo = async (ownerId: string, todoId: string, expectedUpdatedAt: string) => {
  if (localTestAccountEnabled) {
    localTestTodos.delete(todoId);
    return { ownerId, taskId: todoId, requestId: 'local-test-delete', verificationRequestId: 'local-test-verify' };
  }
  let requestId: string | null = null;
  try {
    const current = await loadCloudTodo(ownerId, todoId);
    if (!current.todo) throw new Error('云端待办已不存在。');
    if (current.todo.updatedAt !== expectedUpdatedAt) {
      throw new Error('云端待办已在其他浏览器更新，已拒绝彻底删除。');
    }
    const conditions: Record<string, unknown> = { ownerId, id: todoId, updatedAt: expectedUpdatedAt };
    if (validSyncVersion(current.todo.syncVersion)) conditions.syncVersion = current.todo.syncVersion;
    const result = assertCloudResult(
      await db.collection(TODO_COLLECTION).where(conditions).remove() as CloudResult<unknown>,
      '删除云端待办失败。'
    );
    requestId = resultRequestId(result);
    if (!requestId) throw new Error('云端删除未返回 requestId，无法确认本次操作。');
    if (mutationNumber(result, 'deleted') !== 1) throw new Error('云端删除未确认影响记录。');

    const verification = await loadCloudTodo(ownerId, todoId);
    if (verification.todo) throw new Error('云端删除后记录仍然存在。');
    logSync('delete_verified', {
      user_id: ownerId,
      task_id: todoId,
      request_id: requestId,
      verification_request_id: verification.requestId,
      deleted_at: new Date().toISOString()
    });
    return { ownerId, taskId: todoId, requestId, verificationRequestId: verification.requestId };
  } catch (error) {
    console.warn('[todo-sync]', {
      event: 'delete_failed',
      user_id: ownerId,
      task_id: todoId,
      request_id: requestId,
      error: cloudErrorMessage(error, '删除云端待办失败。')
    });
    throw new Error(cloudErrorMessage(error, '删除云端待办失败。'));
  }
};

export const upgradeCloudTodoVersions = async (ownerId: string, todos: CloudTodo[]) => {
  if (localTestAccountEnabled) return 0;
  const outdatedTodos = todos.filter((todo) => !validSyncVersion(todo.syncVersion));
  for (const todo of outdatedTodos) {
    await upsertCloudTodo(ownerId, todo, todo.updatedAt);
  }
  return outdatedTodos.length;
};
