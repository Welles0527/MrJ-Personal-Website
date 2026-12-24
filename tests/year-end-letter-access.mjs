import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const entry = new URL('../cloudfunctions/year-end-letter-access/index.js', import.meta.url);
const source = readFileSync(entry, 'utf8');
const owner = { uid: 'owner', email: 'owner@example.test' };
const testKey = Buffer.alloc(32, 255).toString('base64');

function fixture() {
  const env = { YEAR_END_LETTER_KEY: testKey, YEAR_END_LETTER_OWNER: owner.email };
  const auth = {
    getUserInfo: () => ({ uid: owner.uid }),
    async getEndUserInfo(uid) {
      assert.equal(uid, owner.uid);
      return { userInfo: { ...owner, email: ' OWNER@EXAMPLE.TEST ', emailVerified: true } };
    }
  };
  const sdk = {
    SYMBOL_CURRENT_ENV: Symbol('test'),
    init({ env }) {
      assert.equal(env, sdk.SYMBOL_CURRENT_ENV);
      return { auth: () => auth };
    }
  };
  const api = {};
  vm.runInNewContext(source, {
    exports: api, Buffer, process: { env },
    require(name) {
      assert.equal(name, '@cloudbase/node-sdk');
      return sdk;
    }
  });
  const invoke = async (event = { uid: owner.uid }) => ({ ...await api.main(event) });
  return { auth, env, sdk, invoke };
}

test('cold start accepts only the authenticated owner and rechecks each warm invocation', async () => {
  const { auth, invoke } = fixture();
  assert.deepEqual(await invoke(), { ok: true, uid: owner.uid, key: testKey });
  auth.getUserInfo = () => ({ uid: 'reader' });
  auth.getEndUserInfo = async () => ({ userInfo: { uid: 'reader', email: 'other@example.org', username: owner.email } });
  assert.deepEqual(await invoke(), { ok: false });
  assert.deepEqual(await invoke({ uid: 'reader', email: owner.email, isOwner: true }), { ok: false });
});

test('missing, anonymous, mismatched and HTTP identities fail before profile lookup', async () => {
  const { auth, invoke } = fixture();
  let calls = 0;
  auth.getEndUserInfo = async () => { calls++; return { userInfo: owner }; };
  for (const event of [null, {}, { uid: 'reader' }, { ...owner, httpMethod: 'GET' }]) {
    assert.deepEqual(await invoke(event), { ok: false });
  }
  for (const user of [null, {}, { ...owner, isAnonymous: true }, { ...owner, loginType: 'ANONYMOUS' },
    { ...owner, emailVerified: false }, { ...owner, email_verified: false }]) {
    auth.getUserInfo = () => user;
    assert.deepEqual(await invoke(), { ok: false });
  }
  assert.equal(calls, 0);
});

test('only a matching server profile email authorizes access', async () => {
  const { auth, invoke } = fixture();
  for (const userInfo of [null, { ...owner, uid: 'reader' }, { uid: owner.uid, username: owner.email },
    { ...owner, email: owner.email + '.example.org' }, { ...owner, isAnonymous: true },
    { ...owner, emailVerified: false }, { ...owner, email_verified: 'false' }]) {
    auth.getEndUserInfo = async () => ({ userInfo });
    assert.deepEqual(await invoke({ ...owner, emailVerified: true }), { ok: false });
  }
});

test('rejects missing or noncanonical base64 and keys of the wrong size', async () => {
  const { env, invoke } = fixture();
  for (const key of [undefined, '', testKey + '\n', testKey.slice(0, -1),
    testKey.replaceAll('/', '_'), testKey.slice(0, -2) + '9=',
    Buffer.alloc(31).toString('base64'), Buffer.alloc(33).toString('base64')]) {
    env.YEAR_END_LETTER_KEY = key;
    assert.deepEqual(await invoke(), { ok: false });
  }
});

test('SDK errors fail closed without exposing exception details', async () => {
  const { auth, sdk, invoke } = fixture();
  const fail = () => { throw new Error('test failure'); };
  auth.getEndUserInfo = async () => fail();
  assert.deepEqual(await invoke(), { ok: false });
  auth.getUserInfo = fail;
  assert.deepEqual(await invoke(), { ok: false });
  sdk.init = fail;
  assert.deepEqual(await invoke(), { ok: false });
});