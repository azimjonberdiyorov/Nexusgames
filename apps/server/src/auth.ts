import { createHmac, timingSafeEqual } from 'node:crypto';

const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export interface TgUser { id: number; first_name: string; last_name?: string; username?: string; photo_url?: string; language_code?: string }

/** https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app */
export function validateInitData(initData: string, botToken: string, maxAgeSec = 86_400, now = Date.now()) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f\d]{64}$/i.test(hash) || !botToken) return null;
  if (new Set([...params.keys()]).size !== [...params].length) return null;
  params.delete('hash');
  const check = [...params].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  if (!same(hmac(hmac('WebAppData', botToken), check), Buffer.from(hash, 'hex'))) return null;
  const age = now / 1000 - Number(params.get('auth_date'));
  if (!(age >= -60 && age <= maxAgeSec)) return null;
  try {
    const user = JSON.parse(params.get('user') ?? '') as TgUser;
    return Number.isSafeInteger(user.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}

export function signSession(userId: number, secret: string, ttlSec = 86_400) {
  const body = `${userId}.${Math.floor(Date.now() / 1000) + ttlSec}`;
  return `${body}.${hmac(secret, body).toString('base64url')}`;
}

export function verifySession(token: string, secret: string): number | null {
  const [id, exp, sig] = token.split('.');
  if (!id || !/^[1-9]\d*$/.test(id) || !exp || !/^\d+$/.test(exp) || !sig) return null;
  if (!same(hmac(secret, `${id}.${exp}`), Buffer.from(sig, 'base64url'))) return null;
  const userId = Number(id);
  const expiresAt = Number(exp);
  return Number.isSafeInteger(userId) && Number.isSafeInteger(expiresAt) && expiresAt > Date.now() / 1000 ? userId : null;
}
