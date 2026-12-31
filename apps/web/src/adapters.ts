import type { GameAdapter, GameId } from '../../../packages/shared/src';
import { chess } from '../../../packages/game-chess/src';
import { checkers } from '../../../packages/game-checkers/src';

export const ADAPTERS: Record<GameId, GameAdapter> = { chess, checkers };
