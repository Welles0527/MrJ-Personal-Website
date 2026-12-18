'use strict';
const { createHash } = require('node:crypto');
const OWNER = '49001422@qq.com';
const CHUNK = 192 * 1024;
const MIME = {
  图片: /^image\/(jpeg|png|gif|webp|avif|bmp|heic|heif)$/,
  视频: /^video\/(mp4|webm|quicktime|x-m4v|ogg|mpeg)$/,
};
const fail = code => { throw new Error(code); };
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const strings = value => Array.isArray(value) && value.every(v => typeof v === 'string');

// Only the gallery is shared. Projects, drafts and any future private fields stay with the owner.
function publicItem({ id, title, type, date, star, sc, tags, note, prompt, media }) {
  const item = { id, title, type, date, star, sc, tags, note, prompt };
  if (media) {
    const { name, type, size, chunks } = media;
    item.media = { name, type, size, chunks };
    item.hasMedia = true;
  }
  return item;
}

function validate(snapshot) {
  if (!Array.isArray(snapshot?.items) || !Array.isArray(snapshot.projects) || !Array.isArray(snapshot.board)) fail('INVALID_REQUEST');
  if (Buffer.byteLength(JSON.stringify(snapshot)) > 700000) fail('ARCHIVE_TOO_LARGE');
  const ids = new Set(), sizes = new Map();
  for (const item of snapshot.items) {
    if (typeof item?.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(item.id) || ids.has(item.id)
      || typeof item.title !== 'string' || !item.title.trim() || !Number.isFinite(item.date)
      || typeof item.star !== 'boolean' || !strings(item.sc) || !strings(item.tags)
      || typeof item.note !== 'string' || typeof item.prompt !== 'string') fail('INVALID_REQUEST');
    ids.add(item.id);
    if (item.type === '提示词') {
      if (!item.prompt.trim() || item.media || item.hasMedia) fail('INVALID_REQUEST');
      continue;
    }
    const file = item.media;
    if (!['图片', '视频'].includes(item.type) || !file || typeof file.type !== 'string' || !MIME[item.type].test(file.type)
      || typeof file.name !== 'string' || !file.name || file.name.length > 500
      || !Number.isSafeInteger(file.size) || file.size <= 0
      || !Array.isArray(file.chunks) || file.chunks.length !== Math.ceil(file.size / CHUNK)) fail('INVALID_FILE');
    file.chunks.forEach((hash, index) => {
      const size = Math.min(CHUNK, file.size - index * CHUNK);
      if (!isHash(hash) || (sizes.has(hash) && sizes.get(hash) !== size)) fail('INVALID_FILE');
      sizes.set(hash, size);
    });
  }
  return sizes;
}

exports.createHandler = (db, getIdentity) => async (event = {}) => {
  try {
    if (!event || event.httpMethod) fail('AUTH_REQUIRED');
    const identity = await getIdentity();
    if (typeof identity?.uid !== 'string' || !identity.uid || identity.anonymous || identity.uid !== event.uid) fail('AUTH_REQUIRED');
    const { uid, email } = identity;
    const canWrite = typeof email === 'string' && email.trim().toLowerCase() === OWNER;
    const doc = (key, store = db) => store.collection('aesthetic_collection_private').doc(key);
    const get = async (key, store) => {
      const result = await doc(key, store).get();
      if (result.code) fail('UNAVAILABLE');
      return Array.isArray(result.data) ? result.data[0] : result.data;
    };
    const set = async (key, data, store) => {
      const result = await doc(key, store).set(data);
      if (result.code) fail('UNAVAILABLE');
    };
    if (event.action === 'load') {
      const head = await get('head');
      const state = head?.snapshot;
      const snapshot = !state ? null : canWrite ? state : { items: state.items.map(publicItem) };
      return { ok: true, uid, canWrite, revision: head?.revision || 0, snapshot };
    }
    if (event.action === 'chunk-get') {
      if (!isHash(event.hash)) fail('INVALID_FILE');
      const head = await get('head');
      if (!head?.snapshot?.items.some(item => item.media?.chunks.includes(event.hash))) fail('MISSING_FILE');
      const chunk = await get('b' + event.hash);
      if (!chunk?.data) fail('MISSING_FILE');
      return { ok: true, uid, data: chunk.data };
    }
    if (!canWrite) fail('FORBIDDEN');
    if (event.action === 'chunk-put') {
      const { data, hash } = event;
      if (!isHash(hash) || typeof data !== 'string' || !data || data.length > CHUNK / 3 * 4) fail('INVALID_FILE');
      const bytes = Buffer.from(data, 'base64');
      if (bytes.toString('base64') !== data || createHash('sha256').update(bytes).digest('hex') !== hash) fail('INVALID_FILE');
      await set('b' + hash, { data, size: bytes.length });
      return { ok: true, uid, hash };
    }
    const { expectedRevision, snapshot } = event;
    if (event.action !== 'save' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) fail('INVALID_REQUEST');
    const sizes = validate(snapshot);
    const head = await get('head');
    if ((head?.revision || 0) !== expectedRevision) fail('CONFLICT');
    // Content-addressed chunks are immutable. Verify only additions before the short transaction.
    if (head?.snapshot) {
      for (const [hash, size] of validate(head.snapshot)) if (sizes.get(hash) === size) sizes.delete(hash);
    }
    const pending = [...sizes];
    for (let i = 0; i < pending.length; i += 10) {
      await Promise.all(pending.slice(i, i + 10).map(async ([hash, size]) => {
        if ((await get('b' + hash))?.size !== size) fail('MISSING_FILE');
      }));
    }
    const revision = expectedRevision + 1;
    await db.runTransaction(async transaction => {
      const current = await get('head', transaction);
      if ((current?.revision || 0) !== expectedRevision) fail('CONFLICT');
      await set('head', { snapshot, revision }, transaction);
    });
    return { ok: true, uid, revision };
  } catch (error) {
    const codes = ['AUTH_REQUIRED', 'FORBIDDEN', 'CONFLICT', 'INVALID_REQUEST', 'INVALID_FILE', 'ARCHIVE_TOO_LARGE', 'MISSING_FILE'];
    return { ok: false, error: codes.includes(error.message) ? error.message : 'UNAVAILABLE' };
  }
};

exports.main = async event => {
  const cloudbase = require('@cloudbase/node-sdk');
  const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
  return exports.createHandler(app.database(), async () => {
    const auth = app.auth();
    const user = auth.getUserInfo();
    if (!user?.uid || user.isAnonymous || user.loginType === 'ANONYMOUS' || user.uid !== event?.uid) fail('AUTH_REQUIRED');
    const { userInfo } = await auth.getEndUserInfo(user.uid);
    if (userInfo?.uid !== user.uid) fail('AUTH_REQUIRED');
    return { uid: user.uid, email: userInfo.email };
  })(event);
};
