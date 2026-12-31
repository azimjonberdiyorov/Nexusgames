import { useEffect, useState } from 'react';
import type { GameId, Move, Piece } from '../../../packages/shared/src';
import { ADAPTERS } from './adapters';

export interface BoardPrefs {
  theme: string; pieces: string; moveHint: 'dot' | 'ring' | 'none';
  lastMove: boolean; coords: boolean; flip: boolean; lastColor: string; selectColor: string;
}

/** light square, dark square, texture */
export const THEMES: Record<GameId, Record<string, [string, string, string?]>> = {
  chess: {
    'Classic Wood': ['#e8cfa6', '#a8774c', 'repeating-linear-gradient(95deg,#0000 0 7px,#00000012 7px 9px)'],
    'Ocean Blue': ['#cfe3f5', '#3f78ad'], 'Royal Black': ['#8d8a99', '#2b2933'],
    Emerald: ['#e3efd9', '#2f7a58'], 'Minimal White': ['#ffffff', '#cfd4dc'],
  },
  checkers: {
    Classic: ['#f1d9b5', '#8b4a2b'], 'Nexus Blue': ['#b9c6ff', '#232a63'],
    'Luxury Gold': ['#f6e3a1', '#4a3a12', 'linear-gradient(135deg,#ffd76a22,#0000 60%)'], 'Minimal White': ['#ffffff', '#c9ced8'],
  },
};
export const PIECES: Record<string, [string, string]> = {
  classic: ['#fbf7ee', '#1d1b1a'], neon: ['#7dd3fc', '#7c3aed'], ruby: ['#fde68a', '#9f1239'],
};
export const DEFAULT_PREFS: Record<GameId, BoardPrefs> = {
  chess: { theme: 'Ocean Blue', pieces: 'classic', moveHint: 'dot', lastMove: true, coords: true, flip: false, lastColor: '#facc15', selectColor: '#8b5cf6' },
  checkers: { theme: 'Classic', pieces: 'classic', moveHint: 'dot', lastMove: true, coords: true, flip: false, lastColor: '#facc15', selectColor: '#8b5cf6' },
};

const GLYPH: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };

export function PieceView({ piece, style }: { piece: Piece; style: string }) {
  const colors = PIECES[style] ?? PIECES.classic!;
  const fill = colors[piece.color === 'w' ? 0 : 1];
  const edge = piece.color === 'w' ? '#1f2937' : '#f3f4f6';
  return (
    <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full">
      <text x="50" y="80" textAnchor="middle" fontSize="84" fill={fill} stroke={edge} strokeWidth="2.5"
        fontFamily="'Segoe UI Symbol','Noto Sans Symbols2','Apple Symbols',serif">{GLYPH[piece.type] + '\uFE0E'}</text>
    </svg>
  );
}

function Disc({ piece, style }: { piece: Piece; style: string }) {
  const colors = PIECES[style] ?? PIECES.classic!;
  return (
    <span className="pointer-events-none absolute inset-[11%] grid place-items-center rounded-full"
      style={{ background: colors[piece.color === 'w' ? 0 : 1], boxShadow: '0 3px 0 #0006, inset 0 0 0 3px #8886' }}>
      {piece.type === 'k' && <span className="text-lg font-bold text-amber-500">♛</span>}
    </span>
  );
}

export function Board({ game, state, prefs, flipped, lastMove, canMove, onMove }: {
  game: GameId; state: string; prefs: BoardPrefs; flipped: boolean; lastMove: number[] | null;
  canMove: boolean; onMove: (id: string) => void;
}) {
  const adapter = ADAPTERS[game];
  const pieces = adapter.board(state);
  const [path, setPath] = useState<number[]>([]);
  const [promo, setPromo] = useState<Move[]>([]);
  useEffect(() => { setPath([]); setPromo([]); }, [state]);

  const legal = canMove ? adapter.legalMoves(state) : [];
  const matching = legal.filter((m) => path.length && path.every((s, i) => m.path[i] === s));
  // Clickable targets: the next step of a jump chain, or a final destination.
  const targets = new Set(matching.flatMap((m) => [m.path[path.length]!, m.to]));
  const check = adapter.checkSquare(state);
  const [light, dark, texture] = THEMES[game][prefs.theme] ?? Object.values(THEMES[game])[0]!;

  function click(sq: number) {
    if (path.length && targets.has(sq)) {
      const finals = matching.filter((m) => m.to === sq);
      if (finals.length && finals[0]!.promotion) return setPromo(finals);
      const step = matching.filter((m) => m.path[path.length] === sq);
      if (finals.length === 1 || (finals.length && !step.length)) return onMove(finals[0]!.id);
      return setPath([...path, sq]);
    }
    setPath(legal.some((m) => m.from === sq) ? [sq] : []);
  }

  const order = Array.from({ length: 64 }, (_, i) => (flipped ? 63 - i : i));
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[min(100%,64vh)] select-none overflow-hidden rounded-2xl shadow-xl" style={{ containerType: 'inline-size' }}>
      <div className="grid h-full w-full grid-cols-8 grid-rows-8">
        {order.map((sq, i) => {
          const isDark = (Math.floor(sq / 8) + (sq % 8)) % 2 === 1;
          const piece = pieces[sq];
          const marked = prefs.lastMove && lastMove?.includes(sq);
          return (
            <button key={sq} onClick={() => click(sq)} aria-label={`${'abcdefgh'[sq % 8]}${8 - Math.floor(sq / 8)}`}
              className="relative" style={{ background: isDark ? dark : light, backgroundImage: texture }}>
              {marked && <span className="absolute inset-0 opacity-45" style={{ background: prefs.lastColor }} />}
              {path.includes(sq) && <span className="absolute inset-0 opacity-65" style={{ background: prefs.selectColor }} />}
              {check === sq && <span className="absolute inset-0 bg-[radial-gradient(circle,#ef4444cc,#0000_70%)]" />}
              {piece && (game === 'checkers' ? <Disc piece={piece} style={prefs.pieces} /> : <PieceView piece={piece} style={prefs.pieces} />)}
              {targets.has(sq) && prefs.moveHint === 'dot' && <span className="absolute inset-[37%] rounded-full bg-emerald-500/80" />}
              {targets.has(sq) && prefs.moveHint === 'ring' && <span className="absolute inset-[6%] rounded-full border-4 border-emerald-500/80" />}
              {prefs.coords && i % 8 === 0 && <span className="absolute left-0.5 top-0 text-[9px] font-bold text-black/60 mix-blend-difference invert">{8 - Math.floor(sq / 8)}</span>}
              {prefs.coords && i >= 56 && <span className="absolute bottom-0 right-0.5 text-[9px] font-bold text-black/60 mix-blend-difference invert">{'abcdefgh'[sq % 8]}</span>}
            </button>
          );
        })}
      </div>
      {promo.length > 0 && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/70">
          {promo.map((m) => (
            <button key={m.id} onClick={() => onMove(m.id)} className="relative h-16 w-16 rounded-xl bg-slate-400">
              <PieceView piece={{ color: adapter.turn(state), type: m.promotion! }} style={prefs.pieces} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
