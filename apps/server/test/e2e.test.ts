/** Boots the real server (embedded PostgreSQL) and talks to it over HTTP and WebSocket. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createDb } from '../src/db';
import { readEnv } from '../src/env';
import { startServer } from '../src/server';

let server: Awaited<ReturnType<typeof startServer>>;
let base = '';

beforeAll(async () => {
  // In-memory database: no DATABASE_URL and no data directory.
  const env = readEnv({ DEV_AUTH: 'true', PORT: '0', OWNER_TELEGRAM_ID: '1' });
  server = await startServer({ ...env, port: 0, databaseUrl: undefined, memory: true });
  base = `http://localhost:${server.port}`;
}, 60_000);
afterAll(async () => server.close());

async function user(id: number) {
  const login = await fetch(`${base}/api/login`, { method: 'POST', body: JSON.stringify({ devUser: id }) });
  const { token } = await login.json();
  const call = async (path: string, method = 'GET', body?: object) => {
    const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const inbox: any[] = [];
  let ws!: WebSocket;
  const until = async (test: (m: any) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const at = inbox.findIndex(test);
      if (at >= 0) return inbox.splice(0, at + 1).at(-1);
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`user ${id}: message not received`);
  };
  const open = async () => {
    ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'auth', token }));
    await until((m) => m.t === 'ready');
  };
  await open();
  return { id, call, until, open, send: (m: object) => ws.send(JSON.stringify(m)), drop: () => ws.close() };
}
type User = Awaited<ReturnType<typeof user>>;

async function foolsMate(a: User, b: User, start: any) {
  const [white, black] = start.players.w.id === a.id ? [a, b] : [b, a];
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  let end: any;
  for (const [i, move] of moves.entries()) {
    (i % 2 ? black : white).send({ t: 'move', id: start.id, move });
    end = await a.until((m) => m.t === 'game' && m.game.moves.length === i + 1);
  }
  return { white, black, end };
}

describe('server', () => {
  let owner: User;
  let second: User;
  let third: User;

  it('signs users in and bootstraps a single owner', async () => {
    [owner, second, third] = [await user(1), await user(2), await user(3)];
    expect((await owner.call('/api/me')).body.role).toBe('OWNER');
    expect((await second.call('/api/me')).body.role).toBe('USER');
    expect((await fetch(`${base}/api/me`)).status).toBe(401);
    await expect(server.ctx.db.q("update user_roles set role='ADMIN' where role='OWNER'")).rejects.toThrow(/permanent/);
    await expect(server.ctx.db.q("delete from user_roles where role='OWNER'")).rejects.toThrow(/permanent/);
  });

  it('enforces role permissions', async () => {
    expect((await second.call('/api/admin/stats')).status).toBe(403);
    expect((await owner.call('/api/admin/users/2/role', 'POST', { role: 'SUPER_ADMIN' })).status).toBe(200);
    expect((await second.call('/api/admin/users/1/role', 'POST', { role: 'USER' })).status).toBe(403);
    expect((await second.call('/api/admin/users/1/ban', 'POST', { banned: true })).status).toBe(403);
    expect((await second.call('/api/admin/users/3/role', 'POST', { role: 'SUPER_ADMIN' })).status).toBe(403);
    expect((await second.call('/api/admin/audit')).status).toBe(403);
    expect((await owner.call('/api/admin/audit')).body.length).toBeGreaterThan(0);
  });

  it('plays a private room game and awards XP and ELO once', async () => {
    const { body } = await owner.call('/api/rooms', 'POST', { game: 'chess', timeControl: '5+0' });
    expect((await owner.call(`/api/rooms/${body.code}/join`, 'POST', {})).status).toBe(400);
    const joins = await Promise.all([second, third].map((u) => u.call(`/api/rooms/${body.code}/join`, 'POST', {})));
    expect(joins.map((j) => j.status).sort()).toEqual([200, 404]);
    const rival = joins[0]!.status === 200 ? second : third;
    const { game } = await owner.until((m) => m.t === 'game');
    const stranger = rival === second ? third : second;
    stranger.send({ t: 'move', id: game.id, move: 'e2e4' });
    expect((await stranger.until((m) => m.t === 'error')).code).toBe('forbidden');

    const { black, end } = await foolsMate(owner, rival, game);
    expect(end.game.reason).toBe('checkmate');
    const me = (await black.call('/api/me')).body;
    expect(me.xp).toBe(30);
    expect(me.ratings[0].rating).toBe(1220);
    black.send({ t: 'resign', id: game.id });
    expect((await black.until((m) => m.t === 'error')).code).toBe('game_not_found');
    for (const board of ['global', 'chess']) {
      for (const period of ['day', 'all']) {
        const lb = (await black.call(`/api/leaderboard?board=${board}&period=${period}`)).body;
        expect(lb.me.rank).toBe(1);
      }
    }
  });

  it('matches players, handles reconnection and resignation', async () => {
    owner.send({ t: 'queue', game: 'checkers', tc: 'none' });
    await owner.until((m) => m.t === 'queued');
    third.send({ t: 'queue', game: 'checkers', tc: 'none' });
    const { game } = await third.until((m) => m.t === 'game');
    third.drop();
    await owner.until((m) => m.t === 'game' && m.game.away[3] > 0);
    await third.open();
    third.send({ t: 'sync' });
    await third.until((m) => m.t === 'game' && m.game.id === game.id && !m.game.over);
    third.send({ t: 'resign', id: game.id });
    const end = await owner.until((m) => m.t === 'game' && m.game.over);
    expect(end.game.reason).toBe('resign');
    expect(end.game.winner).toBe(end.game.players.w.id === 1 ? 'w' : 'b');
  });

  it('ends a game on time using the server clock', async () => {
    const id = await server.ctx.games.create('chess', '1+0', 1, 3);
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      owner.send({ t: 'move', id, move: 'e2e4' });
      const end = await owner.until((m) => m.t === 'game' && m.game.id === id && m.game.over);
      expect(end.game.reason).toBe('timeout');
    } finally {
      Date.now = realNow;
    }
  });

  it('runs a tournament to the end', async () => {
    const created = await owner.call('/api/admin/tournaments', 'POST', { name: 'Cup', game: 'chess', format: 'single', maxPlayers: 4 });
    const id = created.body.id;
    for (const u of [owner, third]) await u.call(`/api/tournaments/${id}/register`, 'POST', { join: true });
    await owner.call(`/api/admin/tournaments/${id}/start`, 'POST', {});
    const match = (await owner.call(`/api/tournaments/${id}`)).body.matches[0];
    expect((await owner.call(`/api/matches/${match.id}/play`, 'POST', {})).body.waiting).toBe(true);
    expect((await third.call(`/api/matches/${match.id}/play`, 'POST', {})).body.waiting).toBe(false);
    const { game } = await owner.until((m) => m.t === 'game' && m.game.moves.length === 0 && !m.game.over);
    expect((await foolsMate(owner, third, game)).end.game.over).toBe(true);
    await expect.poll(async () => (await owner.call(`/api/tournaments/${id}`)).body.tournament.status).toBe('finished');
  });

  it('validates preferences and blocks banned users', async () => {
    expect((await third.call('/api/me/prefs', 'PUT', { background: 'data:text/html;base64,AAAA' })).status).toBe(400);
    expect((await third.call('/api/me/prefs', 'PUT', { mode: 'dark' })).status).toBe(200);
    await owner.call('/api/admin/users/3/ban', 'POST', { banned: true });
    expect((await third.call('/api/me')).status).toBe(403);
  });
});

describe('migrations', () => {
  it('tracks migrations, preserves OWNER, and awards XP idempotently across restarts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nexus-migrations-'));
    try {
      let db = await createDb(undefined, dir);
      try {
        const applied = await db.q('select name from public.nexus_schema_migrations order by name');
        expect(applied.map((m) => m.name)).toEqual([
          '0001_init.sql',
          '0002_owner_guard_and_idempotent_xp.sql',
          '0003_owner_truncate_guard.sql',
        ]);
        await db.q("insert into profiles(id,name) values(91,'RPC test')");
        await db.q("select public.award_xp_idempotent(91,'test',25,'test-ref')");
        await db.q("select public.award_xp_idempotent(91,'test',25,'test-ref')");
        await db.q("insert into user_roles(user_id,role) values(91,'OWNER')");
        await expect(db.q('truncate table user_roles')).rejects.toThrow(/OWNER role is permanent/);
        const [profile] = await db.q('select xp from profiles where id=91');
        const [owner] = await db.q("select count(*)::int count from user_roles where role='OWNER'");
        const [transactions] = await db.q("select count(*)::int count from xp_transactions where user_id=91");
        expect(profile!.xp).toBe(25);
        expect(owner!.count).toBe(1);
        expect(transactions!.count).toBe(1);
      } finally {
        await db.close();
      }

      db = await createDb(undefined, dir);
      try {
        const applied = await db.q('select name from public.nexus_schema_migrations');
        expect(applied).toHaveLength(3);
      } finally {
        await db.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
