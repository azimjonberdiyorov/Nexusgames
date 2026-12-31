import { randomBytes } from 'node:crypto';

export function readEnv(e: NodeJS.ProcessEnv = process.env) {
  const production = e.NODE_ENV === 'production';
  const env = {
    production,
    port: Number(e.PORT || 3000),
    botToken: e.BOT_TOKEN ?? '',
    botUsername: (e.BOT_USERNAME ?? '').replace(/^@/, ''),
    webAppUrl: (e.WEBAPP_URL || e.RENDER_EXTERNAL_URL || '').replace(/\/+$/, ''),
    ownerId: Number(e.OWNER_TELEGRAM_ID || 0),
    databaseUrl: e.DATABASE_URL || undefined,
    databaseCaCert: e.DATABASE_CA_CERT?.replace(/\\n/g, '\n') || undefined,
    /** Tests only: keep the embedded database in memory. */
    memory: false,
    sessionSecret: e.SESSION_SECRET || randomBytes(32).toString('hex'),
    // Password-free test accounts. Impossible in production by design.
    devAuth: !production && e.DEV_AUTH === 'true',
  };
  if (production) {
    const missing = [];
    if (!env.botToken) missing.push('BOT_TOKEN');
    if (!env.databaseUrl) missing.push('DATABASE_URL');
    if (!Number.isSafeInteger(env.ownerId) || env.ownerId < 1) missing.push('OWNER_TELEGRAM_ID');
    if (!env.webAppUrl.startsWith('https://')) missing.push('WEBAPP_URL or RENDER_EXTERNAL_URL (HTTPS required)');
    if ((e.SESSION_SECRET ?? '').length < 32) missing.push('SESSION_SECRET (32+ chars)');
    if (missing.length) throw new Error(`Missing or invalid configuration: ${missing.join(', ')}`);
  }
  return env;
}
export type Env = ReturnType<typeof readEnv>;
