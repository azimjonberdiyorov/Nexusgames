/**
 * English draughts (American checkers), 8x8:
 * men move and capture forward only, kings move one square diagonally,
 * captures are mandatory, a jump chain must be completed, promotion ends the turn.
 * Draw: threefold repetition, or 80 half-moves without a capture or man move.
 */
import type { Color, Difficulty, GameAdapter, Move, Piece, Status } from '../../shared/src';

/** Board chars: '.', 'w', 'W' (king), 'b', 'B' (king). */
export interface CheckersState { board: string; turn: Color; quiet: number; seen: Record<string, number> }

const START = (() => {
  let b = '';
  for (let i = 0; i < 64; i++) {
    const r = Math.floor(i / 8);
    b += (r + (i % 8)) % 2 === 1 ? (r < 3 ? 'b' : r > 4 ? 'w' : '.') : '.';
  }
  return b;
})();

export const encode = (s: CheckersState) => JSON.stringify(s);
export const decode = (s: string) => JSON.parse(s) as CheckersState;

const owner = (p: string): Color | null => (p === '.' ? null : (p.toLowerCase() as Color));
const dirs = (p: string): [number, number][] => {
  if (p === 'W' || p === 'B') return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const dr = p === 'w' ? -1 : 1;
  return [[dr, -1], [dr, 1]];
};
const at = (r: number, c: number) => (r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1);
const crowns = (p: string, to: number) => (p === 'w' && to < 8) || (p === 'b' && to >= 56);
const make = (path: number[], captures: number[]): Move => ({
  from: path[0]!, to: path[path.length - 1]!, path, captures, id: path.join('-'),
});

function jumps(b: string[], p: string, pos: number, path: number[], taken: number[], out: Move[]) {
  let extended = false;
  for (const [dr, dc] of dirs(p)) {
    const r = Math.floor(pos / 8);
    const c = pos % 8;
    const mid = at(r + dr, c + dc);
    const land = at(r + 2 * dr, c + 2 * dc);
    if (mid < 0 || land < 0 || taken.includes(mid)) continue;
    const enemy = owner(b[mid]!);
    if (!enemy || enemy === owner(p)) continue;
    if (b[land] !== '.' && land !== path[0]) continue;
    extended = true;
    if (crowns(p, land)) out.push(make([...path, land], [...taken, mid]));
    else jumps(b, p, land, [...path, land], [...taken, mid], out);
  }
  if (!extended && taken.length) out.push(make(path, taken));
}

export function generate(board: string, turn: Color): Move[] {
  const b = board.split('');
  const caps: Move[] = [];
  const quiet: Move[] = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i]!;
    if (owner(p) !== turn) continue;
    jumps(b, p, i, [i], [], caps);
    if (caps.length) continue;
    for (const [dr, dc] of dirs(p)) {
      const to = at(Math.floor(i / 8) + dr, (i % 8) + dc);
      if (to >= 0 && b[to] === '.') quiet.push(make([i, to], []));
    }
  }
  return caps.length ? caps : quiet;
}

export function play(board: string, m: Move): string {
  const b = board.split('');
  const p = b[m.from]!;
  b[m.from] = '.';
  for (const c of m.captures) b[c] = '.';
  b[m.to] = crowns(p, m.to) ? p.toUpperCase() : p;
  return b.join('');
}

function statusOf(s: CheckersState): Status {
  if (!generate(s.board, s.turn).length) return { over: true, winner: s.turn === 'w' ? 'b' : 'w', reason: 'blocked' };
  if ((s.seen[s.board + s.turn] ?? 0) >= 3) return { over: true, winner: null, reason: 'repetition' };
  if (s.quiet >= 80) return { over: true, winner: null, reason: 'fifty' };
  return { over: false, winner: null, reason: null };
}

const squareName = (i: number) => `${'abcdefgh'[i % 8]}${8 - Math.floor(i / 8)}`;

export const checkers: GameAdapter = {
  id: 'checkers',
  init: () => encode({ board: START, turn: 'w', quiet: 0, seen: { [START + 'w']: 1 } }),
  board: (s) => decode(s).board.split('').map((p): Piece | null =>
    p === '.' ? null : { color: owner(p)!, type: p === p.toUpperCase() ? 'k' : 'man' }),
  turn: (s) => decode(s).turn,
  legalMoves(state) {
    const s = decode(state);
    return statusOf(s).over ? [] : generate(s.board, s.turn);
  },
  apply(state, id) {
    const s = decode(state);
    const move = this.legalMoves(state).find((m) => m.id === id);
    if (!move) return null;
    const progress = move.captures.length > 0 || s.board[move.from] === s.board[move.from]!.toLowerCase();
    const board = play(s.board, move);
    const turn: Color = s.turn === 'w' ? 'b' : 'w';
    const seen = progress ? {} : { ...s.seen };
    seen[board + turn] = (seen[board + turn] ?? 0) + 1;
    return {
      state: encode({ board, turn, quiet: progress ? 0 : s.quiet + 1, seen }),
      notation: move.path.map(squareName).join(move.captures.length ? 'x' : '-'),
      move,
    };
  },
  status: (s) => statusOf(decode(s)),
  checkSquare: () => null,
};

/* ---------- AI: negamax with alpha-beta ---------- */

function evaluate(board: string, turn: Color): number {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const p = board[i]!;
    if (p === '.') continue;
    const r = Math.floor(i / 8);
    let v = p === p.toUpperCase() ? 175 : 100 + (p === 'w' ? 7 - r : r) * 4;
    if ((p === 'w' && r === 7) || (p === 'b' && r === 0)) v += 10; // back-row guard
    if (i % 8 >= 2 && i % 8 <= 5 && r >= 2 && r <= 5) v += 5; // centre
    score += p.toLowerCase() === turn ? v : -v;
  }
  return score;
}

function search(board: string, turn: Color, depth: number, alpha: number, beta: number, deadline: number): number {
  const list = generate(board, turn);
  if (!list.length) return -100_000 - depth;
  // Do not stop in the middle of a capture sequence.
  if ((depth <= 0 && !list[0]!.captures.length) || depth < -8 || Date.now() > deadline) return evaluate(board, turn);
  for (const m of list) {
    const v = -search(play(board, m), turn === 'w' ? 'b' : 'w', depth - 1, -beta, -alpha, deadline);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

export const AI_LEVELS: Record<Difficulty, { depth: number; blunder: number; ms: number }> = {
  beginner: { depth: 1, blunder: 0.45, ms: 300 },
  intermediate: { depth: 4, blunder: 0.08, ms: 800 },
  expert: { depth: 9, blunder: 0, ms: 2000 },
};

export function bestMove(state: string, level: Difficulty, random = Math.random): Move | null {
  const s = decode(state);
  const list = checkers.legalMoves(state);
  if (list.length <= 1) return list[0] ?? null;
  const { depth, blunder, ms } = AI_LEVELS[level];
  if (random() < blunder) return list[Math.floor(random() * list.length)]!;
  const deadline = Date.now() + ms;
  let best = list[0]!;
  let bestScore = -Infinity;
  for (const m of list) {
    const v = -search(play(s.board, m), s.turn === 'w' ? 'b' : 'w', depth - 1, -Infinity, -bestScore, deadline);
    if (v > bestScore) { bestScore = v; best = m; }
    if (Date.now() > deadline) break;
  }
  return best;
}
