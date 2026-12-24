'use strict';

const OWNER = process.env.YEAR_END_LETTER_OWNER?.trim().toLowerCase();

function isAccount(user) {
  return typeof user?.uid === 'string' && user.uid.trim() &&
    !user.isAnonymous && !user.is_anonymous && !user.anonymous &&
    String(user.loginType).toUpperCase() !== 'ANONYMOUS' &&
    [user.emailVerified, user.email_verified].every(flag => flag === undefined || flag === true || flag === 1 || flag === 'true');
}

exports.main = async event => {
  try {
    if (!OWNER || !event || event.httpMethod || !event.uid) return { ok: false };
    const cloudbase = require('@cloudbase/node-sdk');
    const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
    const auth = app.auth();
    const user = auth.getUserInfo();
    if (!isAccount(user) || user.uid !== event.uid) return { ok: false };

    // Only the server-side profile for the authenticated UID can authorize this request.
    const { userInfo } = await auth.getEndUserInfo(user.uid);
    if (!isAccount(userInfo) || userInfo.uid !== user.uid ||
        typeof userInfo.email !== 'string' || userInfo.email.trim().toLowerCase() !== OWNER) {
      return { ok: false };
    }

    const key = process.env.YEAR_END_LETTER_KEY;
    if (!key || key.length !== 44) return { ok: false };
    const bytes = Buffer.from(key, 'base64');
    if (bytes.length !== 32 || bytes.toString('base64') !== key) return { ok: false };
    return { ok: true, uid: user.uid, key };
  } catch {
    return { ok: false };
  }
};
