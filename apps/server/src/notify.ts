import type { Db } from './db';

const TEXT = {
  uz: {
    invite_joined: 'Do‘stingiz xonaga qo‘shildi: {a}', tournament_round: '«{a}» turniri: yangi raund boshlandi.',
    tournament_wait: '{a} turnir o‘yinida sizni kutyapti.', tournament_won: 'Tabriklaymiz! «{a}» turnirida g‘olib bo‘ldingiz.',
    announcement: '{a}', game_over: 'O‘yin tugadi.',
  },
  en: {
    invite_joined: 'Your friend joined the room: {a}', tournament_round: 'Tournament “{a}”: a new round has started.',
    tournament_wait: '{a} is waiting for you in a tournament match.', tournament_won: 'Congratulations! You won “{a}”.',
    announcement: '{a}', game_over: 'The game is over.',
  },
};
export type NoticeKind = keyof typeof TEXT.en;

export interface Channel {
  online(userId: number): boolean;
  send(userId: number, message: object): void;
  /** Telegram bot message; no-op without a bot token. */
  telegram(userId: number, text: string): void;
}

export async function notify(db: Db, ch: Channel, userId: number, kind: NoticeKind, a = '') {
  const [p] = await db.q('select lang, bot_chat from profiles where id=$1', [userId]);
  if (!p) return;
  const text = TEXT[p.lang === 'en' ? 'en' : 'uz'][kind].replace('{a}', () => a);
  await db.q('insert into notifications(user_id,kind,text) values($1,$2,$3)', [userId, kind, text]);
  ch.send(userId, { t: 'notify', text });
  if (!ch.online(userId) && p.bot_chat) ch.telegram(userId, text);
}
