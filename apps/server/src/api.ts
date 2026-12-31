import { z } from 'zod';
import { DEFAULT_SETTINGS, GAMES, levelFromXp, TIME_CONTROLS, type Role } from '../../../packages/shared/src';
import { signSession, validateInitData, type TgUser } from './auth';
import type { Db } from './db';
import type { Env } from './env';
import { AppError, type GameManager } from './games';
import { notify, type Channel } from './notify';
import { getSettings } from './progression';
import type { Tournaments } from './tournaments';

export interface Ctx { db: Db; env: Env; ch: Channel; games: GameManager; tournaments: Tournaments }
interface Req { userId: number; role: Role; body: unknown; query: URLSearchParams; params: string[] }

const RANK: Record<Role, number> = { USER: 0, MODERATOR: 1, ADMIN: 2, SUPER_ADMIN: 3, OWNER: 4 };

export async function roleOf(db: Db, userId: number): Promise<Role> {
  const [r] = await db.q('select role from user_roles where user_id=$1', [userId]);
  return (r?.role as Role) ?? 'USER';
}

/** Creates or refreshes the profile of a Telegram user whose identity the server has verified. */
export async function upsertUser(db: Db, env: Env, u: TgUser) {
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 64) || 'Player';
  await db.q(
    `insert into profiles(id,username,name,avatar_url,lang) values($1,$2,$3,$4,$5)
     on conflict (id) do update set username=$2, name=$3, avatar_url=$4`,
    [u.id, u.username ?? null, name, u.photo_url?.startsWith('https://') ? u.photo_url : null, u.language_code === 'en' ? 'en' : 'uz']);
  if (env.ownerId === u.id) {
    // The first bootstrap wins; later changes of OWNER_TELEGRAM_ID cannot replace the owner.
    await db.q(
      `insert into user_roles(user_id,role) select $1,'OWNER'
       where not exists (select 1 from user_roles where role='OWNER')
       on conflict (user_id) do nothing`, [u.id]);
  }
}

export async function login(ctx: Ctx, body: unknown) {
  const b = z.object({ initData: z.string().max(4096).optional(), devUser: z.number().int().min(1).max(999).optional() }).parse(body);
  let user: TgUser | null = null;
  if (b.initData) user = validateInitData(b.initData, ctx.env.botToken);
  else if (ctx.env.devAuth && b.devUser) user = { id: b.devUser, first_name: `Dev ${b.devUser}` };
  if (!user) throw new AppError('unauthorized', 401);
  await upsertUser(ctx.db, ctx.env, user);
  return { token: signSession(user.id, ctx.env.sessionSecret), botUsername: ctx.env.botUsername };
}

export const audit = (db: Db, actor: number, action: string, details: object = {}) =>
  db.q('insert into admin_audit_logs(actor_id,action,details) values($1,$2,$3)', [actor, action, JSON.stringify(details)]);

const prefsSchema = z.object({
  mode: z.enum(['dark', 'light', 'system']),
  boards: z.record(z.enum(['chess', 'checkers']), z.object({
    theme: z.string().max(20), pieces: z.string().max(20),
    moveHint: z.enum(['dot', 'ring', 'none']),
    lastMove: z.boolean(), coords: z.boolean(), flip: z.boolean(),
    lastColor: z.string().regex(/^#[0-9a-f]{6}$/i), selectColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  })).optional(),
  // Small, client-resized image; only raster types are accepted.
  background: z.string().max(400_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).nullable().optional(),
}).partial().strict();

const PERIOD: Record<string, string> = { day: "date_trunc('day', now())", week: "date_trunc('week', now())", month: "date_trunc('month', now())" };
const PAGE = 20;

async function leaderboard(db: Db, userId: number, query: URLSearchParams) {
  const board = z.enum(['global', 'chess', 'checkers']).parse(query.get('board') ?? 'global');
  const period = z.enum(['day', 'week', 'month', 'all']).parse(query.get('period') ?? 'all');
  const page = z.coerce.number().int().min(0).max(1000).parse(query.get('page') ?? 0);
  const params: unknown[] = [];
  let source: string;
  if (board === 'global') {
    source = period === 'all'
      ? 'select id user_id, xp score from profiles where xp > 0'
      : `select user_id, sum(amount)::int score from xp_transactions where created_at >= ${PERIOD[period]} group by user_id`;
  } else {
    params.push(board);
    source = period === 'all'
      ? 'select user_id, rating score from player_ratings where game=$1 and games > 0'
      : `select user_id, sum(delta)::int score from rating_history where game=$1 and created_at >= ${PERIOD[period]} group by user_id`;
  }
  const ranked = `with s as (${source}), r as (
    select s.user_id, s.score, p.name, p.username, p.avatar_url, p.xp,
      (row_number() over (order by s.score desc, s.user_id))::int as rank
    from s join profiles p on p.id=s.user_id where not p.banned)`;
  const rows = await db.q(`${ranked} select * from r order by rank limit ${PAGE + 1} offset ${page * PAGE}`, params);
  const [me] = await db.q(`${ranked} select * from r where user_id=$${params.length + 1}`, [...params, userId]);
  const view = (r: Record<string, any>) => ({ ...r, level: levelFromXp(r.xp).level });
  return { rows: rows.slice(0, PAGE).map(view), me: me ? view(me) : null, more: rows.length > PAGE };
}

async function profile(db: Db, id: number) {
  const [p] = await db.q('select id,username,name,avatar_url,lang,xp,streak,created_at from profiles where id=$1', [id]);
  if (!p) throw new AppError('not_found', 404);
  return {
    ...p, ...levelFromXp(p.xp), role: await roleOf(db, id),
    ratings: await db.q('select game,rating,games,wins,losses,draws from player_ratings where user_id=$1', [id]),
    achievements: (await db.q('select code from user_achievements where user_id=$1 order by created_at', [id])).map((a) => a.code),
    history: await db.q(
      `select s.id, s.game, s.reason, s.finished_at, s.winner_id, o.name opponent, h.delta
       from game_sessions s
       join profiles o on o.id = case when s.white_id=$1 then s.black_id else s.white_id end
       left join rating_history h on h.session_id=s.id and h.user_id=$1
       where (s.white_id=$1 or s.black_id=$1) and s.status='finished' and s.reason<>'aborted'
       order by s.finished_at desc limit 20`, [id]),
  };
}

type Handler = (ctx: Ctx, req: Req) => Promise<unknown>;
const routes: [string, RegExp, Role, Handler][] = [];
const route = (method: string, path: string, min: Role, h: Handler) =>
  routes.push([method, new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), min, h]);
const num = (s: string | undefined) => z.coerce.number().int().parse(s);

route('GET', '/api/me', 'USER', async ({ db, games }, r) => ({
  ...(await profile(db, r.userId)),
  prefs: (await db.q('select data from user_preferences where user_id=$1', [r.userId]))[0]?.data ?? {},
  activeGame: games.activeGame(r.userId),
  unread: (await db.q('select count(*)::int n from notifications where user_id=$1 and not read', [r.userId]))[0]!.n,
}));
route('PUT', '/api/me/lang', 'USER', async ({ db }, r) => {
  const { lang } = z.object({ lang: z.enum(['uz', 'en']) }).parse(r.body);
  await db.q('update profiles set lang=$2 where id=$1', [r.userId, lang]);
});
route('PUT', '/api/me/prefs', 'USER', async ({ db }, r) => {
  const data = prefsSchema.parse(r.body);
  await db.q(
    `insert into user_preferences(user_id,data) values($1,$2)
     on conflict (user_id) do update set data = user_preferences.data || excluded.data`, [r.userId, JSON.stringify(data)]);
});
route('GET', '/api/catalog', 'USER', async ({ games }) =>
  GAMES.map((g) => ({ ...g, active: g.id === 'chess' || g.id === 'checkers' ? games.activeCount(g.id) : null })));
route('GET', '/api/leaderboard', 'USER', ({ db }, r) => leaderboard(db, r.userId, r.query));
route('GET', '/api/notifications', 'USER', async ({ db }, r) => {
  const rows = await db.q('select id,text,read,created_at from notifications where user_id=$1 order by id desc limit 30', [r.userId]);
  await db.q('update notifications set read=true where user_id=$1 and not read', [r.userId]);
  return rows;
});
route('GET', '/api/friends', 'USER', ({ db }, r) =>
  db.q('select p.id, p.name, p.username from friendships f join profiles p on p.id=f.friend_id where f.user_id=$1 order by p.name limit 100', [r.userId]));
route('POST', '/api/reports', 'USER', async ({ db }, r) => {
  const b = z.object({ targetId: z.number().int(), text: z.string().trim().min(3).max(500) }).parse(r.body);
  await db.q('insert into reports(reporter_id,target_id,text) select $1,id,$3 from profiles where id=$2 and id<>$1', [r.userId, b.targetId, b.text]);
});

route('POST', '/api/rooms', 'USER', async ({ games }, r) => {
  const b = z.object({ game: z.enum(['chess', 'checkers']), timeControl: z.string().max(8) }).parse(r.body);
  return { code: await games.createRoom(r.userId, b.game, b.timeControl) };
});
route('GET', '/api/rooms/:code', 'USER', async ({ db }, r) => {
  const [room] = await db.q(
    `select r.code, r.game, r.time_control, r.host_id, p.name host_name,
       case when r.status='open' and r.expires_at <= now() then 'expired' else r.status end status
     from game_rooms r join profiles p on p.id=r.host_id where code=$1`, [r.params[0]]);
  if (!room) throw new AppError('room_unavailable', 404);
  return room;
});
route('POST', '/api/rooms/:code/join', 'USER', async ({ games }, r) => ({ sessionId: await games.joinRoom(r.params[0]!, r.userId) }));

route('GET', '/api/tournaments', 'USER', ({ tournaments }) => tournaments.list());
route('GET', '/api/tournaments/:id', 'USER', ({ tournaments }, r) => tournaments.details(num(r.params[0]), r.userId));
route('POST', '/api/tournaments/:id/register', 'USER', async ({ tournaments }, r) => {
  const { join } = z.object({ join: z.boolean() }).parse(r.body);
  await tournaments.register(num(r.params[0]), r.userId, join);
});
route('POST', '/api/matches/:id/play', 'USER', ({ tournaments }, r) => tournaments.play(num(r.params[0]), r.userId));

/* ---------- administration ---------- */

route('POST', '/api/admin/tournaments', 'ADMIN', async ({ db, tournaments }, r) => {
  const t = z.object({
    name: z.string().trim().min(2).max(60), game: z.enum(['chess', 'checkers']),
    format: z.enum(['single', 'double', 'round_robin', 'swiss']),
    timeControl: z.string().max(8).default(TIME_CONTROLS[4]!),
    maxPlayers: z.number().int().min(2).max(128), startsAt: z.string().datetime().nullable().optional(),
  }).parse(r.body);
  const id = await tournaments.create(r.userId, t);
  await audit(db, r.userId, 'tournament.create', { id, ...t });
  return { id };
});
route('POST', '/api/admin/tournaments/:id/:action', 'ADMIN', async ({ db, tournaments }, r) => {
  const action = z.enum(['start', 'cancel']).parse(r.params[1]);
  await tournaments[action](num(r.params[0]));
  await audit(db, r.userId, `tournament.${action}`, { id: num(r.params[0]) });
});
route('POST', '/api/admin/matches/:id/result', 'ADMIN', async ({ db, tournaments }, r) => {
  const { result } = z.object({ result: z.enum(['white', 'black', 'draw']) }).parse(r.body);
  await tournaments.adjudicate(num(r.params[0]), result);
  await audit(db, r.userId, 'match.adjudicate', { id: num(r.params[0]), result });
});

route('GET', '/api/admin/users', 'MODERATOR', ({ db }, r) => db.q(
  `select p.id, p.name, p.username, p.xp, p.banned, coalesce(u.role,'USER') role
   from profiles p left join user_roles u on u.user_id=p.id
   where p.name ilike $1 or p.username ilike $1 or p.id::text = $2 order by p.created_at desc limit 30`,
  [`%${(r.query.get('q') ?? '').slice(0, 40)}%`, r.query.get('q') ?? '']));
route('POST', '/api/admin/users/:id/ban', 'MODERATOR', async ({ db }, r) => {
  const { banned } = z.object({ banned: z.boolean() }).parse(r.body);
  const id = num(r.params[0]);
  if (RANK[await roleOf(db, id)] >= RANK[r.role]) throw new AppError('forbidden', 403);
  await db.q('update profiles set banned=$2 where id=$1', [id, banned]);
  await audit(db, r.userId, banned ? 'user.ban' : 'user.unban', { id });
});
route('POST', '/api/admin/users/:id/role', 'SUPER_ADMIN', async ({ db }, r) => {
  const { role } = z.object({ role: z.enum(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'USER']) }).parse(r.body);
  const id = num(r.params[0]);
  const current = await roleOf(db, id);
  // Only roles strictly below your own can be changed or granted; OWNER is untouchable.
  if (RANK[current] >= RANK[r.role] || RANK[role] >= RANK[r.role]) throw new AppError('forbidden', 403);
  if (role === 'USER') await db.q('delete from user_roles where user_id=$1', [id]);
  else await db.q('insert into user_roles(user_id,role) select id,$2 from profiles where id=$1 on conflict (user_id) do update set role=$2', [id, role]);
  await audit(db, r.userId, 'user.role', { id, from: current, to: role });
});
route('GET', '/api/admin/reports', 'MODERATOR', ({ db }) => db.q(
  `select r.id, r.text, r.target_id, t.name target, a.name reporter, r.created_at from reports r
   join profiles t on t.id=r.target_id join profiles a on a.id=r.reporter_id where not resolved order by r.id desc limit 50`));
route('POST', '/api/admin/reports/:id/resolve', 'MODERATOR', async ({ db }, r) => {
  await db.q('update reports set resolved=true where id=$1', [num(r.params[0])]);
  await audit(db, r.userId, 'report.resolve', { id: num(r.params[0]) });
});
route('GET', '/api/admin/stats', 'ADMIN', async ({ db }) => (await db.q(
  `select (select count(*)::int from profiles) users,
    (select count(*)::int from game_sessions) games,
    (select count(*)::int from game_sessions where status='active') active,
    (select count(*)::int from tournaments) tournaments`))[0]);
route('POST', '/api/admin/announce', 'SUPER_ADMIN', async ({ db, ch }, r) => {
  const { text } = z.object({ text: z.string().trim().min(2).max(500) }).parse(r.body);
  const users = await db.q('select id from profiles where not banned');
  // Delivered in the background and paced to stay inside Telegram's rate limits.
  void (async () => {
    for (const u of users) {
      await notify(db, ch, u.id, 'announcement', text);
      await new Promise((done) => setTimeout(done, 50));
    }
  })().catch(console.error);
  await audit(db, r.userId, 'announce', { text });
});
route('GET', '/api/admin/settings', 'OWNER', ({ db }) => getSettings(db.q));
route('PUT', '/api/admin/settings', 'OWNER', async ({ db }, r) => {
  const shape = Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, z.number().int().min(k === 'graceSeconds' ? 10 : 0).max(1000)]));
  const data = z.object(shape).partial().strict().parse(r.body);
  await db.q('insert into platform_settings(data) values($1) on conflict (id) do update set data=$1',
    [JSON.stringify({ ...(await getSettings(db.q)), ...data })]);
  await audit(db, r.userId, 'settings.update', data);
});
route('GET', '/api/admin/audit', 'OWNER', ({ db }, r) => db.q(
  `select l.id, l.action, l.details, l.created_at, p.name actor from admin_audit_logs l join profiles p on p.id=l.actor_id
   order by l.id desc limit 50 offset $1`, [Math.max(0, num(r.query.get('page') ?? '0')) * 50]));

export async function handleApi(ctx: Ctx, method: string, url: URL, userId: number, body: unknown) {
  const [banned] = await ctx.db.q('select banned from profiles where id=$1', [userId]);
  if (!banned) throw new AppError('unauthorized', 401);
  if (banned.banned) throw new AppError('banned', 403);
  for (const [m, re, min, handler] of routes) {
    const match = m === method && re.exec(url.pathname);
    if (!match) continue;
    const role = await roleOf(ctx.db, userId);
    if (RANK[role] < RANK[min]) throw new AppError('forbidden', 403);
    return (await handler(ctx, { userId, role, body, query: url.searchParams, params: match.slice(1) })) ?? { ok: true };
  }
  throw new AppError('not_found', 404);
}
