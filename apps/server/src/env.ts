import { randomBytes } from 'node:crypto';

export function readEnv(e: NodeJS.ProcessEnv = process.env) {
  const production = e.NODE_ENV === 'production';
  const env = {
    production,
    port: Number(e.PORT || 3000),
    botToken: e.BOT_TOKEN ?? '',
    botUsername: (e.BOT_USERNAME ?? '').replace('@', ''),
    webAppUrl: (e.WEBAPP_URL || e.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
    ownerId: Number(e.OWNER_TELEGRAM_ID || 0),
    databaseUrl: e.DATABASE_URL || undefined,
    /** Tests only: keep the embedded database in memory. */
    memory: false,
    sessionSecret: e.SESSION_SECRET || randomBytes(32).toString('hex'),
    // Password-free test accounts. Impossible in production by design.
    devAuth: !production && e.DEV_AUTH === 'true',
  };
  if (production) {
    const missing = (['botToken', 'databaseUrl', 'ownerId'] as const).filter((k) => !env[k]);
    if (missing.length || (e.SESSION_SECRET ?? '').length < 32) {
      throw new Error(`Missing configuration: ${[...missing, 'SESSION_SECRET (32+ chars)'].join(', ')}`);
    }
  }
  return env;
}
export type Env = ReturnType<typeof readEnv>;
