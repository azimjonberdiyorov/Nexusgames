export type Color = 'w' | 'b';
export type GameId = 'chess' | 'checkers';
export type Difficulty = 'beginner' | 'intermediate' | 'expert';
export type Role = 'OWNER' | 'SUPER_ADMIN' | 'ADMIN' | 'MODERATOR' | 'USER';
export type EndReason =
  | 'checkmate' | 'stalemate' | 'repetition' | 'fifty' | 'material' | 'blocked'
  | 'resign' | 'timeout' | 'abandon' | 'aborted' | 'adjudicated';

export interface Move {
  from: number;
  to: number;
  /** Stable identifier of the move (UCI for chess, square path for checkers). */
  id: string;
  path: number[];
  captures: number[];
  promotion?: 'q' | 'r' | 'b' | 'n';
}

export interface Piece { color: Color; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' | 'man' }

export interface Status { over: boolean; winner: Color | null; reason: EndReason | null }

/** Squares are 0..63, row-major, index 0 = top-left as seen by the first mover ('w'). */
export interface GameAdapter {
  id: GameId;
  init(): string;
  board(state: string): (Piece | null)[];
  turn(state: string): Color;
  legalMoves(state: string): Move[];
  apply(state: string, moveId: string): { state: string; notation: string; move: Move } | null;
  status(state: string): Status;
  checkSquare(state: string): number | null;
}

export const GAMES = [
  { id: 'chess', category: 'board', released: true },
  { id: 'checkers', category: 'board', released: true },
  { id: 'backgammon', category: 'board', released: false },
  { id: 'domino', category: 'casual', released: false },
  { id: 'reversi', category: 'board', released: false },
  { id: 'durak', category: 'card', released: false },
  { id: 'tictactoe', category: 'casual', released: false },
] as const;

export const TIME_CONTROLS = ['none', '1+0', '3+0', '3+2', '5+0', '10+0', '15+10'] as const;

/** "M+S" (minutes + increment seconds) or "none". Returns null when invalid. */
export function parseTimeControl(tc: string): { base: number; inc: number } | null | 'none' {
  if (tc === 'none') return 'none';
  const m = /^(\d{1,3})\+(\d{1,2})$/.exec(tc);
  if (!m) return null;
  const min = Number(m[1]);
  const inc = Number(m[2]);
  if (min < 1 || min > 180 || inc > 60) return null;
  return { base: min * 60_000, inc: inc * 1000 };
}

/** XP needed to go from `level` to `level + 1`. */
export const xpForNext = (level: number) => 50 + (level - 1) * 10;

export function levelFromXp(xp: number) {
  let level = 1;
  let rest = xp;
  while (level < 100 && rest >= xpForNext(level)) rest -= xpForNext(level++);
  return { level, into: rest, need: level >= 100 ? 0 : xpForNext(level) };
}

export function rankName(level: number) {
  if (level <= 5) return 'beginner';
  if (level <= 10) return 'amateur';
  if (level <= 20) return 'skilled';
  if (level <= 35) return 'professional';
  if (level <= 50) return 'expert';
  if (level <= 75) return 'master';
  return 'grandmaster';
}

/** score: 1 win, 0.5 draw, 0 loss. */
export function eloDelta(rating: number, opponent: number, score: number, games: number) {
  const expected = 1 / (1 + 10 ** ((opponent - rating) / 400));
  const k = games < 30 ? 40 : 20;
  return Math.round(k * (score - expected));
}

export const DEFAULT_SETTINGS = {
  xpWin: 30,
  xpDraw: 10,
  xpLoss: 5,
  xpStreak: 15,
  xpTournament: 100,
  graceSeconds: 60,
  /** Rated/XP games per day against the same opponent (anti-farming). */
  pairDailyLimit: 5,
  /** Minimum half-moves before a game counts for XP and rating. */
  minPlies: 4,
};
export type Settings = typeof DEFAULT_SETTINGS;
