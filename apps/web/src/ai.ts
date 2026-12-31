/** AI runs on the player's device: checkers in a Web Worker, chess with Stockfish (also a worker). */
import type { Difficulty, GameId } from '../../../packages/shared/src';
import { chessFen } from '../../../packages/game-chess/src';

const STOCKFISH = { beginner: { skill: 0, depth: 1, random: 0.4 }, intermediate: { skill: 7, depth: 7, random: 0 }, expert: { skill: 20, depth: 16, random: 0 } };

export function createAi(game: GameId, level: Difficulty, onMove: (moveId: string) => void) {
  if (game === 'checkers') {
    const w = new Worker(new URL('./checkers.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => e.data && onMove(e.data);
    return { think: (state: string) => w.postMessage({ state, level }), stop: () => w.terminate() };
  }
  const cfg = STOCKFISH[level];
  const engine = new Worker('/stockfish/stockfish.js');
  engine.postMessage('uci');
  engine.postMessage(`setoption name Skill Level value ${cfg.skill}`);
  engine.onmessage = (e) => {
    const m = /^bestmove (\S+)/.exec(String(e.data));
    if (m && m[1] !== '(none)') onMove(m[1]!);
  };
  return {
    think(state: string, legal: string[] = []) {
      // The beginner level sometimes plays a random legal move.
      if (Math.random() < cfg.random && legal.length) return void setTimeout(() => onMove(legal[Math.floor(Math.random() * legal.length)]!), 300);
      engine.postMessage(`position fen ${chessFen(state)}`);
      engine.postMessage(`go depth ${cfg.depth} movetime 1500`);
    },
    stop: () => engine.terminate(),
  };
}
