import { parseTimeControl, type Color } from '../../../packages/shared/src';
import type { Db } from './db';
import { AppError, type GameManager } from './games';
import { notify, type Channel } from './notify';
import { nextRound, standings, type Format, type PMatch } from './pairing';
import { addXp, getSettings } from './progression';

export class Tournaments {
  private ready = new Map<number, Set<number>>();
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private db: Db, private ch: Channel, private games: GameManager) {
    games.onTournamentGame = (id, winner, reason) => this.gameEnded(id, winner, reason);
  }

  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => {});
    return run;
  }

  private async get(id: number) {
    const [t] = await this.db.q('select * from tournaments where id=$1', [id]);
    if (!t) throw new AppError('not_found', 404);
    return t;
  }

  list() {
    return this.db.q(
      `select t.*, (select count(*)::int from tournament_players p where p.tournament_id=t.id) players,
        w.name winner_name from tournaments t left join profiles w on w.id=t.winner_id order by t.id desc limit 50`);
  }

  async details(id: number, userId: number) {
    const tournament = await this.get(id);
    const players = await this.db.q(
      `select p.id, p.name from tournament_players t join profiles p on p.id=t.user_id
       where tournament_id=$1 order by joined_at, p.id`, [id]);
    const matches = await this.db.q('select * from tournament_matches where tournament_id=$1 order by round, id', [id]);
    return {
      tournament, players, matches, joined: players.some((p) => p.id === userId),
      standings: standings(players.map((p) => p.id), toPairing(matches)).map(({ id, points, losses }) => ({ id, points, losses })),
    };
  }

  async create(by: number, t: { name: string; game: string; format: Format; timeControl: string; maxPlayers: number; startsAt?: string | null }) {
    if (parseTimeControl(t.timeControl) === null) throw new AppError('bad_time_control');
    const [row] = await this.db.q(
      `insert into tournaments(name,game,format,time_control,max_players,starts_at,created_by)
       values($1,$2,$3,$4,$5,$6,$7) returning id`,
      [t.name, t.game, t.format, t.timeControl, t.maxPlayers, t.startsAt ?? null, by]);
    return row!.id as number;
  }

  register(id: number, userId: number, join: boolean) {
    return this.lock(async () => {
      const t = await this.get(id);
      if (t.status !== 'registration') throw new AppError('registration_closed', 409);
      if (!join) return void (await this.db.q('delete from tournament_players where tournament_id=$1 and user_id=$2', [id, userId]));
      const [{ n }] = (await this.db.q('select count(*)::int n from tournament_players where tournament_id=$1 and user_id<>$2', [id, userId])) as any;
      if (n >= t.max_players) throw new AppError('tournament_full', 409);
      await this.db.q('insert into tournament_players(tournament_id,user_id) values($1,$2) on conflict do nothing', [id, userId]);
    });
  }

  start(id: number) {
    return this.lock(async () => {
      const t = await this.get(id);
      if (t.status !== 'registration') throw new AppError('already_started', 409);
      const [{ n }] = (await this.db.q('select count(*)::int n from tournament_players where tournament_id=$1', [id])) as any;
      if (n < 2) throw new AppError('not_enough_players', 409);
      await this.db.q("update tournaments set status='running' where id=$1", [id]);
      await this.advance(id);
    });
  }

  async cancel(id: number) {
    await this.db.q("update tournaments set status='cancelled' where id=$1 and status<>'finished'", [id]);
  }

  /** A player signals readiness; the game starts when both have done so. */
  play(matchId: number, userId: number) {
    return this.lock(async () => {
      const [m] = await this.db.q(
        `select m.*, t.game, t.time_control, t.status from tournament_matches m
         join tournaments t on t.id=m.tournament_id where m.id=$1`, [matchId]);
      if (!m || m.status !== 'running' || m.result || m.session_id) throw new AppError('match_unavailable', 409);
      if (userId !== m.white_id && userId !== m.black_id) throw new AppError('forbidden', 403);
      const set = this.ready.get(matchId) ?? new Set<number>();
      this.ready.set(matchId, set.add(userId));
      const other = userId === m.white_id ? m.black_id : m.white_id;
      if (!set.has(other)) {
        const [p] = await this.db.q('select name from profiles where id=$1', [userId]);
        await notify(this.db, this.ch, other, 'tournament_wait', p!.name);
        return { waiting: true };
      }
      this.ready.delete(matchId);
      const session = await this.games.create(m.game, m.time_control, m.white_id, m.black_id, matchId);
      await this.db.q('update tournament_matches set session_id=$2 where id=$1', [matchId, session]);
      return { waiting: false };
    });
  }

  private gameEnded(matchId: number, winner: Color | null, reason: string) {
    return this.lock(async () => {
      const [m] = await this.db.q(
        `select m.*, t.format from tournament_matches m join tournaments t on t.id=m.tournament_id where m.id=$1`, [matchId]);
      if (!m || m.result) return;
      // Aborted games are replayed. Elimination draws are replayed once with colours swapped, then black advances.
      const elimination = m.format === 'single' || m.format === 'double';
      if (reason === 'aborted' || (!winner && elimination && m.replays === 0)) {
        const swap = reason !== 'aborted';
        await this.db.q(
          `update tournament_matches set session_id=null, replays = replays + $2::int,
             white_id = case when $2::int=1 then black_id else white_id end,
             black_id = case when $2::int=1 then white_id else black_id end where id=$1`,
          [matchId, swap ? 1 : 0]);
        return;
      }
      const result = winner === 'w' ? 'white' : winner === 'b' || elimination ? 'black' : 'draw';
      await this.db.q('update tournament_matches set result=$2 where id=$1', [matchId, result]);
      await this.advance(m.tournament_id);
    });
  }

  /** Organiser decision for no-shows and disputes (audited by the caller). */
  adjudicate(matchId: number, result: 'white' | 'black' | 'draw') {
    return this.lock(async () => {
      const [m] = await this.db.q(
        `select m.*, t.format, t.status from tournament_matches m join tournaments t on t.id=m.tournament_id where m.id=$1`, [matchId]);
      if (!m || m.result || m.status !== 'running') throw new AppError('match_unavailable', 409);
      if (result === 'draw' && (m.format === 'single' || m.format === 'double')) throw new AppError('draw_not_allowed');
      if (m.session_id) {
        const [s] = await this.db.q("select 1 from game_sessions where id=$1 and status='active'", [m.session_id]);
        if (s) throw new AppError('game_in_progress', 409);
      }
      await this.db.q('update tournament_matches set result=$2 where id=$1', [matchId, result]);
      await this.advance(m.tournament_id);
    });
  }

  private async advance(id: number) {
    const t = await this.get(id);
    if (t.status !== 'running') return;
    const matches = await this.db.q('select * from tournament_matches where tournament_id=$1', [id]);
    if (matches.some((m) => !m.result)) return;
    const players = (await this.db.q(
      `select p.id from tournament_players t join profiles p on p.id=t.user_id
       left join player_ratings r on r.user_id=p.id and r.game=$2
       where tournament_id=$1 order by coalesce(r.rating,1200) desc, joined_at, p.id`, [id, t.game])).map((p) => p.id as number);
    const pairs = nextRound(t.format, players, toPairing(matches));
    if (!pairs.length) {
      const winner = standings(players, toPairing(matches)).sort((a, b) =>
        t.format === 'single' || t.format === 'double' ? a.losses - b.losses || b.points - a.points : 0)[0]!.id;
      const cfg = await getSettings(this.db.q);
      await this.db.tx(async (q) => {
        await q("update tournaments set status='finished', winner_id=$2 where id=$1", [id, winner]);
        await addXp(q, winner, cfg.xpTournament, 'tournament', String(id));
        await q("insert into user_achievements(user_id,code) values($1,'champion') on conflict do nothing", [winner]);
      });
      await notify(this.db, this.ch, winner, 'tournament_won', t.name);
      return;
    }
    const round = t.round + 1;
    await this.db.tx(async (q) => {
      await q('update tournaments set round=$2 where id=$1', [id, round]);
      for (const [w, b] of pairs) {
        await q('insert into tournament_matches(tournament_id,round,white_id,black_id,result) values($1,$2,$3,$4,$5)',
          [id, round, w, b, b === null ? 'bye' : null]);
      }
    });
    for (const p of players) await notify(this.db, this.ch, p, 'tournament_round', t.name);
    if (pairs.every(([, b]) => b === null)) await this.advance(id);
  }
}

const toPairing = (rows: Record<string, any>[]): PMatch[] =>
  rows.map((m) => ({ round: m.round, white: m.white_id, black: m.black_id, result: m.result }));
