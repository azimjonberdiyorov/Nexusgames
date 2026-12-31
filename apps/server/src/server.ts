/** One process serves the built web app, the JSON API, the WebSocket and the bot. */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { z, ZodError } from 'zod';
import { handleApi, login, type Ctx } from './api';
import { verifySession } from './auth';
import { createBot } from './bot';
import { createDb } from './db';
import type { Env } from './env';
import { AppError, GameManager } from './games';
import type { Channel } from './notify';
import { Tournaments } from './tournaments';

const WEB = fileURLToPath(new URL('../../web/dist', import.meta.url));
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain',
};

/** Fixed-window limiter; adequate for a single instance. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, number>();
  const timer = setInterval(() => hits.clear(), windowMs);
  timer.unref();
  return (key: string) => {
    const n = (hits.get(key) ?? 0) + 1;
    hits.set(key, n);
    if (n > max) throw new AppError('rate_limited', 429);
  };
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 500_000) throw new AppError('too_large', 413);
    chunks.push(c);
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  } catch {
    throw new AppError('bad_json');
  }
}

function serveStatic(path: string, res: ServerResponse) {
  let file = normalize(join(WEB, path));
  if (!file.startsWith(WEB + sep) || !existsSync(file) || !statSync(file).isFile()) file = join(WEB, 'index.html');
  if (!existsSync(file)) return void res.writeHead(404).end('Run "npm run build" first.');
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
}

export async function startServer(env: Env) {
  const db = await createDb(
    env.databaseUrl,
    env.databaseUrl || env.memory ? undefined : fileURLToPath(new URL('../../../.data', import.meta.url)),
    env.databaseCaCert,
    env.production,
  );
  const sockets = new Map<number, Set<WebSocket>>();
  const bot = createBot(env, db);
  const ch: Channel = {
    online: (id) => !!sockets.get(id)?.size,
    send(id, message) {
      const data = JSON.stringify(message);
      for (const s of sockets.get(id) ?? []) s.send(data);
    },
    telegram: (id, text) => void bot.send(id, text),
  };
  const games = new GameManager(db, ch);
  const tournaments = new Tournaments(db, ch, games);
  const ctx: Ctx = { db, env, ch, games, tournaments };
  await games.restore();

  const apiLimit = limiter(240, 60_000);
  const loginLimit = limiter(30, 60_000);

  const http = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/health') return void res.end('ok');
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
    const json = (status: number, body: unknown) =>
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
    try {
      const body = req.method === 'GET' ? {} : await readBody(req);
      if (url.pathname === '/api/login' && req.method === 'POST') {
        // The last X-Forwarded-For entry is the one appended by the hosting proxy.
        loginLimit(String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',').pop()!.trim());
        return void json(200, await login(ctx, body));
      }
      const userId = verifySession(req.headers.authorization?.replace('Bearer ', '') ?? '', env.sessionSecret);
      if (!userId) throw new AppError('unauthorized', 401);
      apiLimit(String(userId));
      json(200, await handleApi(ctx, req.method ?? 'GET', url, userId, body));
    } catch (e) {
      if (e instanceof AppError) return void json(e.status, { error: e.code });
      if (e instanceof ZodError) return void json(400, { error: 'bad_request' });
      console.error(e);
      json(500, { error: 'server_error' });
    }
  });

  const messages = z.discriminatedUnion('t', [
    z.object({ t: z.literal('queue'), game: z.enum(['chess', 'checkers']), tc: z.string().max(8) }),
    z.object({ t: z.literal('unqueue') }),
    z.object({ t: z.literal('move'), id: z.string().max(20), move: z.string().max(60) }),
    z.object({ t: z.literal('resign'), id: z.string().max(20) }),
    z.object({ t: z.literal('sync') }),
    z.object({ t: z.literal('ping') }),
  ]);
  const wsLimit = limiter(120, 10_000);
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 2048 });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (socket) => {
    let userId = 0;
    alive.set(socket, true);
    socket.on('pong', () => alive.set(socket, true));
    const authTimer = setTimeout(() => socket.close(4001), 5000);
    socket.on('message', async (raw) => {
      try {
        const data = JSON.parse(raw.toString());
        if (!userId) {
          const id = data.t === 'auth' ? verifySession(String(data.token), env.sessionSecret) : null;
          const [p] = id ? await db.q('select banned from profiles where id=$1', [id]) : [];
          if (!id || !p || p.banned) return socket.close(4001);
          clearTimeout(authTimer);
          userId = id;
          if (!sockets.has(id)) sockets.set(id, new Set());
          sockets.get(id)!.add(socket);
          await games.connected(id);
          socket.send(JSON.stringify({ t: 'ready', activeGame: games.activeGame(id) }));
          return;
        }
        wsLimit(String(userId));
        const [p] = await db.q('select banned from profiles where id=$1', [userId]);
        if (p?.banned) return socket.close(4003);
        const m = messages.parse(data);
        if (m.t === 'queue') await games.enqueue(userId, m.game, m.tc);
        else if (m.t === 'unqueue') games.dequeue(userId);
        else if (m.t === 'move') await games.move(userId, m.id, m.move);
        else if (m.t === 'resign') await games.resign(userId, m.id);
        else if (m.t === 'sync') games.sync(userId);
      } catch (e) {
        if (!(e instanceof AppError) && !(e instanceof ZodError)) console.error(e);
        socket.send(JSON.stringify({ t: 'error', code: e instanceof AppError ? e.code : 'bad_request' }));
        games.sync(userId);
      }
    });
    socket.on('close', () => {
      clearTimeout(authTimer);
      if (!userId) return;
      sockets.get(userId)?.delete(socket);
      void games.disconnected(userId).catch(console.error);
    });
  });

  const heartbeat = setInterval(() => {
    for (const s of wss.clients) {
      if (!alive.get(s)) { s.terminate(); continue; }
      alive.set(s, false);
      s.ping();
    }
  }, 15_000);

  await new Promise<void>((resolve) => http.listen(env.port, resolve));
  bot.start();

  return {
    ctx,
    port: (http.address() as { port: number }).port,
    async close() {
      bot.stop();
      clearInterval(heartbeat);
      games.dispose();
      for (const s of wss.clients) s.terminate();
      wss.close();
      http.closeAllConnections();
      await new Promise((r) => http.close(r));
      await db.close();
    },
  };
}
