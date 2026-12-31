import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { eloDelta, levelFromXp, parseTimeControl } from '../../../packages/shared/src';
import { chess, toIndex } from '../../../packages/game-chess/src';
import { bestMove, checkers, encode, generate } from '../../../packages/game-checkers/src';
import { signSession, validateInitData, verifySession } from '../src/auth';
import { readEnv } from '../src/env';
import { nextRound, standings, type Format, type PMatch } from '../src/pairing';

const playChess = (ids: string[]) => ids.reduce((s, id) => chess.apply(s, id)!.state, chess.init());

describe('chess', () => {
  it('detects checkmate', () => {
    const s = playChess(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(chess.status(s)).toEqual({ over: true, winner: 'b', reason: 'checkmate' });
    expect(chess.legalMoves(s)).toEqual([]);
  });
  it('rejects illegal moves', () => expect(chess.apply(chess.init(), 'e2e5')).toBeNull());
  it('supports en passant and castling', () => {
    const s = playChess(['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    expect(chess.legalMoves(s).find((m) => m.id === 'e5d6')!.captures).toEqual([toIndex('d5')]);
    const c = playChess(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6']);
    expect(chess.apply(c, 'e1g1')!.notation).toBe('O-O');
  });
  it('detects threefold repetition after reloading state', () => {
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    expect(chess.status(playChess([...cycle, ...cycle])).reason).toBe('repetition');
  });
});

const position = (pieces: Record<number, string>, turn: 'w' | 'b' = 'w') => {
  const b = Array(64).fill('.');
  for (const [i, p] of Object.entries(pieces)) b[Number(i)] = p;
  return encode({ board: b.join(''), turn, quiet: 0, seen: {} });
};

describe('checkers', () => {
  it('has 7 opening moves', () => expect(checkers.legalMoves(checkers.init())).toHaveLength(7));
  it('forces captures and completes multi-jumps', () => {
    const moves = checkers.legalMoves(position({ 56: 'w', 62: 'w', 49: 'b', 35: 'b', 1: 'b' }));
    expect(moves.map((m) => m.path)).toEqual([[56, 42, 28]]);
    expect(moves[0]!.captures).toEqual([49, 35]);
  });
  it('does not let men capture backwards but lets kings', () => {
    expect(checkers.legalMoves(position({ 28: 'w', 37: 'b' })).every((m) => !m.captures.length)).toBe(true);
    expect(checkers.legalMoves(position({ 28: 'W', 37: 'b' }))[0]!.captures).toEqual([37]);
  });
  it('crowns a man and ends the turn', () => {
    const next = checkers.apply(position({ 17: 'w', 10: 'b', 12: 'b' }), '17-3')!;
    expect(checkers.board(next.state)[3]).toEqual({ color: 'w', type: 'k' });
    expect(checkers.turn(next.state)).toBe('b');
  });
  it('declares a blocked player the loser', () => expect(checkers.status(position({ 28: 'w' }, 'b')).winner).toBe('w'));
  it('AI only plays legal moves and finishes games', () => {
    let s = checkers.init();
    for (let i = 0; i < 400 && !checkers.status(s).over; i++) s = checkers.apply(s, bestMove(s, 'beginner')!.id)!.state;
    expect(checkers.status(s).over).toBe(true);
  });
  it('expert AI takes the better capture', () => {
    const s = position({ 44: 'w', 35: 'b', 37: 'b', 19: 'b', 1: 'b' });
    expect(bestMove(s, 'expert')!.captures.length).toBe(2);
  });
  it('generator returns nothing for an empty side', () => expect(generate('.'.repeat(64), 'w')).toEqual([]));
});

describe('progression maths', () => {
  it('levels and ELO', () => {
    expect(levelFromXp(0).level).toBe(1);
    expect(levelFromXp(50).level).toBe(2);
    expect(eloDelta(1200, 1200, 1, 0)).toBe(20);
    expect(eloDelta(1200, 1200, 0.5, 40)).toBe(0);
    expect(parseTimeControl('3+2')).toEqual({ base: 180_000, inc: 2000 });
    expect(parseTimeControl('0+0')).toBeNull();
  });
});

describe('telegram authentication', () => {
  const sign = (token: string, fields: Record<string, string>) => {
    const check = Object.entries(fields).sort().map(([k, v]) => `${k}=${v}`).join('\n');
    const key = createHmac('sha256', 'WebAppData').update(token).digest();
    return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(check).digest('hex') }).toString();
  };
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 42, first_name: 'A' }) };
  it('accepts valid data only', () => {
    expect(validateInitData(sign('T', fields), 'T')?.id).toBe(42);
    expect(validateInitData(sign('T', fields), 'other')).toBeNull();
    expect(validateInitData(sign('T', fields).replace('42', '43'), 'T')).toBeNull();
    expect(validateInitData(sign('T', { ...fields, auth_date: '1000' }), 'T')).toBeNull();
    expect(validateInitData(`${sign('T', fields)}&user=forged`, 'T')).toBeNull();
    expect(validateInitData(sign('T', { ...fields, user: JSON.stringify({ id: -1 }) }), 'T')).toBeNull();
  });
  it('rejects forged session tokens', () => {
    const t = signSession(7, 'secret');
    expect(verifySession(t, 'secret')).toBe(7);
    expect(verifySession(t.replace(/^7/, '8'), 'secret')).toBeNull();
    expect(verifySession(signSession(-7, 'secret'), 'secret')).toBeNull();
  });
});

describe('production configuration', () => {
  const config = {
    NODE_ENV: 'production',
    BOT_TOKEN: 'placeholder-token',
    DATABASE_URL: 'postgresql://db.example.test/nexus',
    OWNER_TELEGRAM_ID: '42',
    SESSION_SECRET: 'x'.repeat(32),
    RENDER_EXTERNAL_URL: 'https://nexus.example.test',
  };

  it('uses Render URL by default and rejects a non-HTTPS Mini App override', () => {
    expect(readEnv(config).webAppUrl).toBe('https://nexus.example.test');
    expect(() => readEnv({ ...config, WEBAPP_URL: 'http://nexus.example.test' })).toThrow(/HTTPS required/);
  });
});

describe('tournament pairing', () => {
  const run = (format: Format, n: number) => {
    const players = Array.from({ length: n }, (_, i) => i + 1);
    const matches: PMatch[] = [];
    for (let round = 1; round < 60; round++) {
      const pairs = nextRound(format, players, matches);
      if (!pairs.length) return { matches, table: standings(players, matches) };
      const seen = pairs.flat().filter((x) => x !== null);
      expect(new Set(seen).size).toBe(seen.length);
      for (const [white, black] of pairs) matches.push({ round, white, black, result: black === null ? 'bye' : white < black ? 'white' : 'black' });
    }
    throw new Error('tournament never ended');
  };
  it.each([2, 3, 5, 8, 13])('ends correctly with %i players', (n) => {
    const alive = (f: Format, limit: number) => run(f, n).table.filter((s) => s.losses < limit).length;
    expect(alive('single', 1)).toBe(1);
    expect(alive('double', 2)).toBe(1);
    expect(run('round_robin', n).matches.filter((m) => m.black !== null)).toHaveLength((n * (n - 1)) / 2);
    expect(Math.max(...run('swiss', n).matches.map((m) => m.round))).toBe(Math.ceil(Math.log2(n)));
  });
});
