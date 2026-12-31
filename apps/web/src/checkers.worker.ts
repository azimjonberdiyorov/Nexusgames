import { bestMove } from '../../../packages/game-checkers/src';

self.onmessage = (e) => self.postMessage(bestMove(e.data.state, e.data.level)?.id ?? null);
