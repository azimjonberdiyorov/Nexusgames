import { randomBytes } from 'node:crypto';
import { parseTimeControl, type Color, type GameAdapter, type GameId } from '../../../packages/shared/src';
import { chess } from '../../../packages/game-chess/src';
import { checkers } from '../../../packages/game-checkers/src';
import type { Db, Row } from './db';
import { notify, type Channel } from './notify';
import { finishSession, getSettings } from './progression';

export const ADAPTERS: Record<GameId, GameAdapter> = { chess, checkers };

export class AppError extends Error {
  constructor(public code: string, public status = 400) { super(code); }
}

interface Live {
  id: string; game: GameId; tc: string; inc: number; state: string;
  players: Record<Color, { id: number; name: string; avatar: string | null; rating: number }>;
  clock: Record<Color, number> | null; turnStarted: number;
  moves: string[]; lastMove: number[] | null; matchId: number | null;
  flag?: NodeJS.Timeout; away: Map<number, { until: number; timer: NodeJS.Timeout }>;
}

export class GameManager {
  private live = new Map<string, Live>();
  private byUser = new Map<number, string>();
  private queue = new Map<number, { game: GameId; tc: string; rating: number }>();
  private chain: Promise<unknown> = Promise.resolve();
  /** Called after a tournament game ends. */
  onTournamentGame: (matchId: number, winner: Color | null, reason: string) => Promise<void> = async () => {};

  constructor(private db: Db, private ch: Channel) {}

  /** All state changes run one at a time, which rules out double moves, joins and results. */
  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => {});
    return run;
  }

  activeGame = (userId: number) => this.byUser.get(userId) ?? null;
  activeCount(game: GameId) {
    let n = 0;
    for (const g of this.live.values()) if (g.game === game) n += 2 - g.away.size;
    return n;
  }

  private async player(id: number, game: GameId) {
    const [p] = await this.db.q(
      `select p.name, p.avatar_url, coalesce(r.rating,1200) rating from profiles p
       left join player_ratings r on r.user_id=p.id and r.game=$2 where p.id=$1`, [id, game]);
    return { id, name: p!.name as string, avatar: p!.avatar_url as string | null, rating: p!.rating as number };
  }

  private async load(row: Row, lastMove: number[] | null = null) {
    const g: Live = {
      id: row.id, game: row.game, tc: row.time_control, state: row.state,
      inc: (parseTimeControl(row.time_control) as { inc?: number }).inc ?? 0,
      players: { w: await this.player(row.white_id, row.game), b: await this.player(row.black_id, row.game) },
      clock: row.white_ms === null ? null : { w: Number(row.white_ms), b: Number(row.black_ms) },
      turnStarted: Date.now(), lastMove, matchId: row.tournament_match_id,
      moves: (await this.db.q('select notation from game_moves where session_id=$1 order by ply', [row.id])).map((m) => m.notation),
      away: new Map(),
    };
    this.live.set(g.id, g);
    this.byUser.set(row.white_id, g.id);
    this.byUser.set(row.black_id, g.id);
    this.armFlag(g);
    return g;
  }

  /** After a restart: active games continue; server downtime is not charged to any clock. */
  async restore() {
    for (const row of await this.db.q("select * from game_sessions where status='active'")) {
      const g = await this.load(row);
      for (const c of ['w', 'b'] as const) await this.markAway(g, g.players[c].id);
    }
  }

  private async start(game: GameId, tc: string, white: number, black: number, matchId: number | null = null) {
    if (this.byUser.has(white) || this.byUser.has(black)) throw new AppError('already_playing', 409);
    const time = parseTimeControl(tc);
    if (time === null) throw new AppError('bad_time_control');
    const ms = time === 'none' ? null : time.base;
    const [row] = await this.db.q(
      `insert into game_sessions(id,game,white_id,black_id,time_control,state,white_ms,black_ms,tournament_match_id)
       values($1,$2,$3,$4,$5,$6,$7,$7,$8) returning *`,
      [randomBytes(9).toString('base64url'), game, white, black, tc, ADAPTERS[game].init(), ms, matchId]);
    this.queue.delete(white);
    this.queue.delete(black);
    const g = await this.load(row!);
    for (const c of ['w', 'b'] as const) if (!this.ch.online(g.players[c].id)) await this.markAway(g, g.players[c].id);
    this.broadcast(g);
    return g.id;
  }

  create(game: GameId, tc: string, white: number, black: number, matchId: number | null = null) {
    return this.lock(() => this.start(game, tc, white, black, matchId));
  }

  /* ---------- matchmaking and rooms ---------- */

  enqueue(userId: number, game: GameId, tc: string) {
    return this.lock(async () => {
      if (!ADAPTERS[game] || parseTimeControl(tc) === null) throw new AppError('bad_request');
      if (this.byUser.has(userId)) throw new AppError('already_playing', 409);
      const { rating } = await this.player(userId, game);
      const rival = [...this.queue]
        .filter(([id, e]) => id !== userId && e.game === game && e.tc === tc && this.ch.online(id))
        .sort(([, a], [, b]) => Math.abs(a.rating - rating) - Math.abs(b.rating - rating))[0];
      if (!rival) {
        this.queue.set(userId, { game, tc, rating });
        this.ch.send(userId, { t: 'queued' });
        return;
      }
      const flip = Math.random() < 0.5;
      await this.start(game, tc, flip ? userId : rival[0], flip ? rival[0] : userId);
    });
  }

  dequeue(userId: number) {
    this.queue.delete(userId);
    this.ch.send(userId, { t: 'unqueued' });
  }

  async createRoom(hostId: number, game: GameId, tc: string) {
    if (!ADAPTERS[game] || parseTimeControl(tc) === null) throw new AppError('bad_request');
    await this.db.q("update game_rooms set status='cancelled' where host_id=$1 and status='open'", [hostId]);
    const code = randomBytes(6).toString('base64url');
    await this.db.q(
      "insert into game_rooms(code,game,time_control,host_id,expires_at) values($1,$2,$3,$4, now() + interval '30 minutes')",
      [code, game, tc, hostId]);
    return code;
  }

  joinRoom(code: string, guestId: number) {
    return this.lock(async () => {
      const [room] = await this.db.q(
        `select r.*, p.banned from game_rooms r join profiles p on p.id=r.host_id
         where code=$1 and status='open' and expires_at > now()`, [code]);
      if (!room || room.banned) throw new AppError('room_unavailable', 404);
      if (room.host_id === guestId) throw new AppError('own_room');
      if (this.byUser.has(guestId) || this.byUser.has(room.host_id)) throw new AppError('already_playing', 409);
      await this.db.q("update game_rooms set status='used', guest_id=$2 where code=$1", [code, guestId]);
      await this.db.q('insert into friendships(user_id,friend_id) values($1,$2),($2,$1) on conflict do nothing', [room.host_id, guestId]);
      const flip = Math.random() < 0.5;
      const id = await this.start(room.game, room.time_control, flip ? guestId : room.host_id, flip ? room.host_id : guestId);
      const guest = await this.player(guestId, room.game);
      await notify(this.db, this.ch, room.host_id, 'invite_joined', guest.name);
      return id;
    });
  }

  /* ---------- play ---------- */

  view(g: Live) {
    const turn = ADAPTERS[g.game].turn(g.state);
    const clock = g.clock && { ...g.clock, [turn]: Math.max(0, g.clock[turn] - (Date.now() - g.turnStarted)) };
    return {
      id: g.id, game: g.game, tc: g.tc, state: g.state, turn, clock, moves: g.moves, lastMove: g.lastMove,
      players: g.players, over: false, winner: null as Color | null, reason: null as string | null,
      away: Object.fromEntries([...g.away].map(([id, a]) => [id, a.until - Date.now()])),
    };
  }

  private broadcast(g: Live, extra: object = {}) {
    const message = { t: 'game', game: { ...this.view(g), ...extra } };
    this.ch.send(g.players.w.id, message);
    this.ch.send(g.players.b.id, message);
  }

  sync(userId: number) {
    const g = this.live.get(this.byUser.get(userId) ?? '');
    if (g) this.ch.send(userId, { t: 'game', game: this.view(g) });
  }

  private mine(userId: number, sessionId: string) {
    const g = this.live.get(sessionId);
    if (!g) throw new AppError('game_not_found', 404);
    const color: Color | null = g.players.w.id === userId ? 'w' : g.players.b.id === userId ? 'b' : null;
    if (!color) throw new AppError('forbidden', 403);
    return { g, color };
  }

  move(userId: number, sessionId: string, moveId: string) {
    return this.lock(async () => {
      const { g, color } = this.mine(userId, sessionId);
      const adapter = ADAPTERS[g.game];
      if (adapter.turn(g.state) !== color) throw new AppError('not_your_turn');
      const elapsed = Date.now() - g.turnStarted;
      if (g.clock && elapsed >= g.clock[color]) return this.end(g, color === 'w' ? 'b' : 'w', 'timeout');
      const next = adapter.apply(g.state, moveId);
      if (!next) throw new AppError('illegal_move');
      const clock = g.clock && { ...g.clock, [color]: g.clock[color] - elapsed + g.inc };
      await this.db.tx(async (q) => {
        await q('insert into game_moves(session_id,ply,move,notation) values($1,$2,$3,$4)', [g.id, g.moves.length + 1, moveId, next.notation]);
        await q('update game_sessions set state=$2, white_ms=$3, black_ms=$4, turn_started_at=now() where id=$1',
          [g.id, next.state, clock ? Math.round(clock.w) : null, clock ? Math.round(clock.b) : null]);
      });
      Object.assign(g, { state: next.state, clock, turnStarted: Date.now(), lastMove: next.move.path });
      g.moves.push(next.notation);
      const status = adapter.status(g.state);
      if (status.over) return this.end(g, status.winner, status.reason!);
      this.armFlag(g);
      this.broadcast(g);
    });
  }

  resign(userId: number, sessionId: string) {
    return this.lock(async () => {
      const { g, color } = this.mine(userId, sessionId);
      await this.end(g, color === 'w' ? 'b' : 'w', 'resign');
    });
  }

  private armFlag(g: Live) {
    clearTimeout(g.flag);
    if (!g.clock) return;
    const turn = ADAPTERS[g.game].turn(g.state);
    g.flag = setTimeout(() => {
      void this.lock(async () => {
        if (this.live.get(g.id) !== g || ADAPTERS[g.game].turn(g.state) !== turn) return;
        if (Date.now() - g.turnStarted < g.clock![turn]) return this.armFlag(g);
        g.clock![turn] = 0;
        await this.end(g, turn === 'w' ? 'b' : 'w', 'timeout');
      }).catch(console.error);
    }, Math.max(0, g.clock[turn] - (Date.now() - g.turnStarted)) + 20);
  }

  private async markAway(g: Live, userId: number) {
    if (g.away.has(userId)) return;
    const { graceSeconds } = await getSettings(this.db.q);
    const timer = setTimeout(() => {
      void this.lock(async () => {
        if (this.live.get(g.id) !== g || !g.away.has(userId)) return;
        const loser: Color = g.players.w.id === userId ? 'w' : 'b';
        // Both gone, or the game barely started: nobody wins.
        if (g.away.size === 2 || g.moves.length < 2) await this.end(g, null, 'aborted');
        else await this.end(g, loser === 'w' ? 'b' : 'w', 'abandon');
      }).catch(console.error);
    }, graceSeconds * 1000);
    g.away.set(userId, { until: Date.now() + graceSeconds * 1000, timer });
  }

  connected(userId: number) {
    return this.lock(async () => {
      const g = this.live.get(this.byUser.get(userId) ?? '');
      if (!g) return;
      clearTimeout(g.away.get(userId)?.timer);
      g.away.delete(userId);
      this.broadcast(g);
    });
  }

  disconnected(userId: number) {
    return this.lock(async () => {
      this.queue.delete(userId);
      const g = this.live.get(this.byUser.get(userId) ?? '');
      if (!g || this.ch.online(userId)) return;
      await this.markAway(g, userId);
      this.broadcast(g);
    });
  }

  private async end(g: Live, winner: Color | null, reason: string) {
    const done = await finishSession(this.db, { sessionId: g.id, winner, reason });
    clearTimeout(g.flag);
    for (const a of g.away.values()) clearTimeout(a.timer);
    this.live.delete(g.id);
    this.byUser.delete(g.players.w.id);
    this.byUser.delete(g.players.b.id);
    if (!done) return;
    g.away.clear();
    this.broadcast(g, { over: true, winner, reason });
    if (g.matchId) await this.onTournamentGame(g.matchId, winner, reason);
  }

  /** Stops timers (shutdown and tests). */
  dispose() {
    for (const g of this.live.values()) {
      clearTimeout(g.flag);
      for (const a of g.away.values()) clearTimeout(a.timer);
    }
  }
}
