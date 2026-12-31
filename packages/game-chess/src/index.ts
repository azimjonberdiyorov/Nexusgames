import { Chess, type Square } from 'chess.js';
import type { GameAdapter, Move, Piece, Status } from '../../shared/src';

/** State is PGN, so repetition and the fifty-move rule survive a server restart. */
const load = (state: string) => {
  const c = new Chess();
  if (state) c.loadPgn(state);
  return c;
};
export const toIndex = (s: string) => (8 - Number(s[1])) * 8 + (s.charCodeAt(0) - 97);
export const toSquare = (i: number) => `${'abcdefgh'[i % 8]}${8 - Math.floor(i / 8)}` as Square;

function moves(c: Chess): Move[] {
  return c.moves({ verbose: true }).map((m) => {
    const from = toIndex(m.from);
    const to = toIndex(m.to);
    const captures = m.captured ? [m.isEnPassant() ? Math.floor(from / 8) * 8 + (to % 8) : to] : [];
    return {
      from, to, captures, path: [from, to],
      id: m.from + m.to + (m.promotion ?? ''),
      promotion: m.promotion as Move['promotion'],
    };
  });
}

function status(c: Chess): Status {
  if (c.isCheckmate()) return { over: true, winner: c.turn() === 'w' ? 'b' : 'w', reason: 'checkmate' };
  const reason = c.isStalemate() ? 'stalemate'
    : c.isInsufficientMaterial() ? 'material'
    : c.isThreefoldRepetition() ? 'repetition'
    : c.isDrawByFiftyMoves() ? 'fifty'
    : null;
  return { over: reason !== null, winner: null, reason };
}

export const chess: GameAdapter = {
  id: 'chess',
  init: () => '',
  board: (s) => load(s).board().flat().map((p): Piece | null => (p ? { color: p.color, type: p.type } : null)),
  turn: (s) => load(s).turn(),
  legalMoves: (s) => {
    const c = load(s);
    return status(c).over ? [] : moves(c);
  },
  apply(state, id) {
    const c = load(state);
    if (status(c).over) return null;
    const move = moves(c).find((m) => m.id === id);
    if (!move) return null;
    const done = c.move({ from: id.slice(0, 2), to: id.slice(2, 4), promotion: id[4] });
    return { state: c.pgn(), notation: done.san, move };
  },
  status: (s) => status(load(s)),
  checkSquare: (s) => {
    const c = load(s);
    if (!c.isCheck()) return null;
    const i = c.board().flat().findIndex((p) => p?.type === 'k' && p.color === c.turn());
    return i < 0 ? null : i;
  },
};

export const chessFen = (state: string) => load(state).fen();
