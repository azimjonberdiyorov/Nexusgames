/** Minimal Telegram bot: /start button, deep links and notifications (long polling). */
import type { Db } from './db';
import type { Env } from './env';

export function createBot(env: Env, db: Db) {
  let stopped = false;
  const call = async (method: string, body: object) => {
    const res = await fetch(`https://api.telegram.org/bot${env.botToken}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(40_000),
    });
    const json = (await res.json()) as { ok: boolean; result: any; description?: string };
    if (!json.ok) throw new Error(`${method}: ${json.description}`);
    return json.result;
  };

  const send = (chatId: number, text: string, startParam = '') => {
    if (!env.botToken) return Promise.resolve();
    const url = env.webAppUrl + (startParam ? `/?startapp=${encodeURIComponent(startParam)}` : '');
    const reply_markup = env.webAppUrl.startsWith('https://')
      ? { inline_keyboard: [[{ text: '🎮 NEXUS GAMES', web_app: { url } }]] } : undefined;
    // A user may have blocked the bot; that must never break a game.
    return call('sendMessage', { chat_id: chatId, text, reply_markup }).catch((e) => console.warn(e.message));
  };

  async function poll() {
    let offset = 0;
    await call('deleteWebhook', {}).catch(() => {});
    while (!stopped) {
      try {
        for (const u of await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] })) {
          offset = u.update_id + 1;
          const m = u.message;
          if (m?.chat?.type !== 'private' || !m.text?.startsWith('/start')) continue;
          await db.q('update profiles set bot_chat=true where id=$1', [m.from.id]);
          const uz = m.from.language_code !== 'en';
          await send(m.chat.id, uz ? 'NEXUS GAMES’ga xush kelibsiz! O‘ynash uchun tugmani bosing.'
            : 'Welcome to NEXUS GAMES! Tap the button to play.', m.text.split(' ')[1]);
        }
      } catch (e) {
        console.warn('bot:', (e as Error).message);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  return { send, start: () => { if (env.botToken) void poll(); }, stop: () => { stopped = true; } };
}
