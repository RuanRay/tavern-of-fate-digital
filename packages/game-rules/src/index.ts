/**
 * 規則引擎（規格書 §5）。核心介面 applyAction(state, action) → { state, events, error }。
 * 本套件禁止 Math.random、Date、計時器、Promise 與任何 I/O（ESLint 會擋）。
 */
export const ENGINE_VERSION = '1.0.1';

export {
  applyAction,
  availableActions,
  createGame,
  defaultAnswer,
  joinPlayer,
  type ApplyResult,
} from './engine.ts';
export type { NewGameConfig, NewPlayer } from './setup.ts';
export {
  duelAdjudicator,
  eventsToLog,
  finalScores,
  findLeaks,
  minigameInfo,
  publicEvents,
  statsSummary,
  toDecisionRequest,
  toPrivateGamePart,
  toPublicGameView,
  type ProjectionContext,
  type SeatRuntime,
} from './projection.ts';
export { autoAction, makeRand, randomAction, waitingOn, type Rand } from './bot.ts';
export { checkInvariants } from './invariants.ts';
export { simulate, type SimResult } from './simulate.ts';
export type { EngineAction, GameEvent, GameState, PlayerId } from './state/types.ts';
export {
  CURRENT_SCHEMA_VERSION,
  migrateState,
  type MigrationFn,
  type MigrationResult,
} from './migrations/index.ts';
