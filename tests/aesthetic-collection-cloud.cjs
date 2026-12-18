'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const entry = require.resolve('../cloudfunctions/aesthetic-collection');
const { createHandler } = require(entry);
const owner = { uid: 'u1', email: '49001422@qq.com' };
const reader = { uid: 'u2', email: 'other@example.com' };
const state = { items: [], projects: [], board: [], brief: 'private', project: '', template: '' };
const fields = { id: 'a', date: 1, title: 'test', sc: [], tags: [], star: false, note: '', prompt: '' };
const prompt = { ...fields, type: '提示词', prompt: 'text' };
const save = { action: 'save', expectedRevision: 0, snapshot: state };
const chunk = bytes => ({
  action: 'chunk-put', hash: createHash('sha256').update(bytes).digest('hex'), data: bytes.toString('base64')
});

function fixture() {
  const docs = new Map();
  const db = {
    collection(name) {
      assert.equal(name, 'aesthetic_collection_private');
      return { doc: key => ({
        async get() { return { data: docs.has(key) ? [structuredClone(docs.get(key))] : [] }; },
        async set(value) { docs.set(key, structuredClone(value)); return {}; },
      }) };
    },
    runTransaction(callback) { return callback(db); },
  };
  const as = identity => event => createHandler(db, async () => identity)({ uid: identity?.uid, ...event });
  return { db, docs, as, write: as(owner), read: as(reader) };
}

test('direct access, guests, HTTP and forged user identities cannot write or read private data', async () => {
  assert.deepEqual(require('../cloudfunctions/aesthetic-collection/database.rules.json'), { read: false, write: false });
  const { write, read, as, docs } = fixture();
  for (const event of [{ action: 'load' }, save, chunk(Buffer.from('fake')), { action: 'chunk-get' }]) {
    assert.equal((await as(null)(event)).error, 'AUTH_REQUIRED');
    assert.equal((await as({ ...owner, anonymous: true })(event)).error, 'AUTH_REQUIRED');
    assert.equal((await write({ ...event, httpMethod: 'POST' })).error, 'AUTH_REQUIRED');
    assert.equal((await read({ ...event, uid: owner.uid })).error, 'AUTH_REQUIRED');
  }
  for (const event of [save, chunk(Buffer.from('fake')), { action: 'delete' }]) {
    assert.equal((await read({ ...event, email: owner.email, canWrite: true, role: 'admin' })).error, 'FORBIDDEN');
  }
  assert.equal(docs.size, 0);
  assert.deepEqual(await write({ action: 'load' }), { ok: true, uid: owner.uid, revision: 0, canWrite: true, snapshot: null });
  assert.equal((await as({ uid: 'phone' })({ action: 'load' })).canWrite, false);
});

test('only committed files are readable and readers get only the shared gallery', async () => {
  const { write, read } = fixture();
  const a = chunk(Buffer.alloc(192 * 1024, 2)), b = chunk(Buffer.from('tail'));
  const media = { name: 'a.png', type: 'image/png', size: 192 * 1024 + 4, chunks: [a.hash, b.hash] };
  const image = { ...fields, type: '图片', hasMedia: true, media };
  const snapshot = { ...state, drafts: { free: {} }, items: [
    { ...image, secret: 'private', media: { ...media, extra: 'private' } }, { ...prompt, id: 'p' },
  ] };
  const fetch = { action: 'chunk-get', hash: a.hash };
  assert.equal((await write(a)).hash, a.hash);
  assert.equal((await read(fetch)).error, 'MISSING_FILE');
  assert.equal((await write({ ...save, snapshot })).error, 'MISSING_FILE');
  assert.equal((await write(b)).hash, b.hash);
  assert.equal((await write({ ...save, snapshot })).revision, 1);
  assert.equal((await read(fetch)).data, a.data);
  assert.deepEqual((await write({ action: 'load' })).snapshot, snapshot);
  assert.deepEqual(await read({ action: 'load' }), {
    ok: true, canWrite: false, uid: reader.uid, revision: 1, snapshot: { items: [image, { ...prompt, id: 'p' }] }
  });
  assert.equal((await write(save)).error, 'CONFLICT');
  assert.equal((await write({ ...save, expectedRevision: 1 })).revision, 2);
  assert.equal((await read(fetch)).error, 'MISSING_FILE');
});

test('reject invalid data, oversize state and a race between preflight and commit', async () => {
  const { write, db, docs } = fixture();
  const a = chunk(Buffer.from('x'));
  for (const bad of [{ ...a, data: 'garbage' }, { ...a, hash: '0'.repeat(64) }, chunk(Buffer.alloc(192 * 1024 + 1))]) {
    assert.equal((await write(bad)).error, 'INVALID_FILE');
  }
  const image = { ...fields, type: '图片', media: { type: 'image/svg+xml', size: 1, chunks: [a.hash], name: 'active.svg' } };
  assert.equal((await write({ ...save, snapshot: { ...state, items: [image] } })).error, 'INVALID_FILE');
  assert.equal((await write({ ...save, snapshot: { ...state, items: [prompt, prompt] } })).error, 'INVALID_REQUEST');
  assert.equal((await write({ ...save, snapshot: { ...state, brief: 'x'.repeat(700000) } })).error, 'ARCHIVE_TOO_LARGE');
  db.runTransaction = async callback => {
    docs.set('head', { revision: 1, snapshot: { ...state, items: [prompt] } });
    await callback(db);
  };
  assert.equal((await write(save)).error, 'CONFLICT');
  assert.deepEqual(docs.get('head').snapshot.items, [prompt]);
});

test('mocked SDK authenticates server UID and account email, never event or username', async () => {
  const { db } = fixture();
  const runtime = { uid: reader.uid };
  const profile = { ...reader, username: owner.email };
  const auth = {
    getUserInfo: () => runtime,
    async getEndUserInfo(uid) { assert.equal(uid, runtime.uid); return { userInfo: profile }; },
  };
  const sdk = { init: () => ({ database: () => db, auth: () => auth }) };
  const api = {};
  vm.runInNewContext(readFileSync(entry, 'utf8'), {
    exports: api, Buffer, require: name => name === '@cloudbase/node-sdk' ? sdk : require(name)
  });
  const event = { ...save, uid: reader.uid, email: owner.email, canWrite: true };
  assert.equal((await api.main(event)).error, 'FORBIDDEN');
  profile.uid = owner.uid;
  assert.equal((await api.main(event)).error, 'AUTH_REQUIRED');
  runtime.uid = event.uid = owner.uid;
  profile.email = owner.email;
  runtime.loginType = 'ANONYMOUS';
  assert.equal((await api.main(event)).error, 'AUTH_REQUIRED');
  runtime.loginType = 'EMAIL';
  assert.equal((await api.main(event)).revision, 1);
});
