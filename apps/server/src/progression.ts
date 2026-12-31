import { DEFAULT_SETTINGS, eloDelta, type Color, type GameId, type Settings } from '../../../packages/shared/src';
import type { Db, Query } from './db';

export async function getSettings(q: Query): Promise<Settings> {
  const [row] = await q('select data from platform_settings');
  return { ...DEFAULT_SETTINGS, ...(row?.data ?? {}) };
}

export async function addXp(q: Query, userId: number, amount: number, reason: string, ref: string) {
  if (amount <= 0) return;
  const rows = await q(
    'insert into xp_transactions(user_id,amount,reason,ref) values($1,$2,$3,$4) on conflict do nothing returning id',
    [userId, amount, reason, ref],
  );
  if (rows.length) await q('update profiles set xp = xp + $2 where id = $1', [userId, amount]);
}

async function unlock(q: Query, userId: number, game: GameId) {
  const [s] = await q(
    `select coalesce(sum(wins),0)::int wins, coalesce(sum(games),0)::int games,
      coalesce(sum(wins) filter (where game=$2),0)::int game_wins from player_ratings where user_id=$1`,
    [userId, game],
  );
  const [p] = await q('select streak, xp from profiles where id=$1', [userId]);
  const earned = [
    s!.games >= 1 && 'first_game', s!.wins >= 1 && 'first_win', s!.wins >= 10 && 'wins_10',
    s!.game_wins >= 25 && `${game}_25`, p!.streak >= 3 && 'streak_3', p!.streak >= 10 && 'streak_10', p!.xp >= 1000 && 'xp_1000',
  ].filter(Boolean);
  for (const code of earned) {
    await q('insert into user_achievements(user_id,code) values($1,$2) on conflict do nothing', [userId, code]);
  }
}

export interface Result { sessionId: string; winner: Color | null; reason: string }

/**
 * Finishes a session exactly once and awards XP/ELO in the same transaction.
 * Returns false if it was already finished.
 */
export function finishSession(db: Db, { sessionId, winner, reason }: Result) {
  return db.tx(async (q) => {
    const [s] = await q(
      `update game_sessions set status='finished', reason=$2, finished_at=now(),
         winner_id = case $3::text when 'w' then white_id when 'b' then black_id end
       where id=$1 and status='active' returning *`,
      [sessionId, reason, winner],
    );
    if (!s) return false;
    if (reason === 'aborted') return true;
    const cfg = await getSettings(q);
    const [{ plies }] = (await q('select count(*)::int plies from game_moves where session_id=$1', [sessionId])) as any;
    const [{ recent }] = (await q(
      `select count(*)::int recent from game_sessions where rated and game=$3 and id<>$4
        and finished_at > now() - interval '1 day'
        and least(white_id,black_id)=least($1::bigint,$2::bigint) and greatest(white_id,black_id)=greatest($1::bigint,$2::bigint)`,
      [s.white_id, s.black_id, s.game, sessionId],
    )) as any;
    if (plies < cfg.minPlies || recent >= cfg.pairDailyLimit) return true;
    await q('update game_sessions set rated=true where id=$1', [sessionId]);

    const ids = [s.white_id, s.black_id] as number[];
    const before = [];
    for (const id of ids) {
      await q('insert into player_ratings(user_id,game) values($1,$2) on conflict do nothing', [id, s.game]);
      const [r] = await q('select rating, games from player_ratings where user_id=$1 and game=$2 for update', [id, s.game]);
      before.push(r!);
    }
    for (const [i, id] of ids.entries()) {
      const color: Color = i === 0 ? 'w' : 'b';
      const score = winner === null ? 0.5 : winner === color ? 1 : 0;
      const delta = eloDelta(before[i]!.rating, before[1 - i]!.rating, score, before[i]!.games);
      await q(
        `update player_ratings set rating=rating+$3, games=games+1, wins=wins+$4, losses=losses+$5, draws=draws+$6
         where user_id=$1 and game=$2`,
        [id, s.game, delta, score === 1 ? 1 : 0, score === 0 ? 1 : 0, score === 0.5 ? 1 : 0],
      );
      await q('insert into rating_history(user_id,game,session_id,delta) values($1,$2,$3,$4)', [id, s.game, sessionId, delta]);
      const [p] = await q('update profiles set streak = case when $2 then streak+1 else 0 end where id=$1 returning streak', [id, score === 1]);
      await addXp(q, id, score === 1 ? cfg.xpWin : score === 0.5 ? cfg.xpDraw : cfg.xpLoss, 'game', sessionId);
      if (score === 1 && p!.streak % 3 === 0) await addXp(q, id, cfg.xpStreak, 'streak', sessionId);
      await unlock(q, id, s.game);
    }
    return true;
  });
}
