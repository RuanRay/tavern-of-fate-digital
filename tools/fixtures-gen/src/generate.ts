import {
  DEFAULT_HOUSE_RULES,
  DecisionKindSchema,
  type DecisionKind,
  type DecisionRequest,
  type LogEntry,
  type LobbySeat,
  type PrivateView,
  type PublicView,
} from '@tavern/protocol';
import {
  applyAction,
  createGame,
  eventsToLog,
  findLeaks,
  makeRand,
  randomAction,
  toDecisionRequest,
  toPrivateGamePart,
  toPublicGameView,
  type GameState,
  type ProjectionContext,
  type SeatRuntime,
} from '@tavern/game-rules';

export interface FixtureCheckRecord {
  filename: string;
  state: GameState | null;
  payload: unknown;
  viewer: string | null;
}

export interface GeneratedFixtures {
  files: Record<string, unknown>;
  checks: FixtureCheckRecord[];
}

const FIXED_STARTED_AT = 1_700_000_000_000;
const FIXED_NOW = FIXED_STARTED_AT + 18 * 60_000;

function makeSeatsRuntime(state: GameState): Record<string, SeatRuntime> {
  const seats: Record<string, SeatRuntime> = {};
  for (const id of state.turnOrder) {
    seats[id] = { connected: true, bot: false };
  }
  return seats;
}

function makeProjectionCtx(state: GameState): ProjectionContext {
  const hostId =
    state.turnOrder.find((id) => state.players[id]?.isHost) ?? state.turnOrder[0] ?? 'p1';
  return {
    seats: makeSeatsRuntime(state),
    hostId,
    now: FIXED_NOW,
  };
}

function makePublicView(state: GameState, phase: PublicView['phase'], log: LogEntry[]): PublicView {
  return {
    phase,
    paused: false,
    screenOnline: true,
    houseRules: state.houseRules,
    lobby: null,
    game: toPublicGameView(state, makeProjectionCtx(state)),
    log,
    endCountdown: null,
    resumeWaiting: null,
  };
}

function makePrivateView(state: GameState, playerId: string, log: LogEntry[]): PrivateView {
  const player = state.players[playerId];
  const part = toPrivateGamePart(state, playerId);
  const host = player?.isHost
    ? {
        joinRequests: [],
        duelVerdict: null,
        seatStatus: state.turnOrder.map((id) => {
          const p = state.players[id];
          return {
            seatIndex: p?.seatIndex ?? 0,
            playerId: id,
            nickname: p?.nickname ?? id,
            connected: true,
            bot: false,
          };
        }),
      }
    : null;
  return {
    playerId,
    seatIndex: player?.seatIndex ?? 0,
    isHost: player?.isHost ?? false,
    ...part,
    log,
    host,
    duelVerdict: null,
  };
}

function buildLobbyFixture(): PublicView {
  const seats: LobbySeat[] = [
    {
      playerId: 'p1',
      nickname: '玩家1',
      seatIndex: 0,
      isHost: true,
      connected: true,
      pickedRole: 'TEMPLAR',
    },
    {
      playerId: 'p2',
      nickname: '玩家2',
      seatIndex: 1,
      isHost: false,
      connected: true,
      pickedRole: 'RANGER',
    },
    {
      playerId: 'p3',
      nickname: '玩家3',
      seatIndex: 2,
      isHost: false,
      connected: true,
      pickedRole: 'MERCHANT',
    },
    {
      playerId: 'p4',
      nickname: '玩家4',
      seatIndex: 3,
      isHost: false,
      connected: true,
      pickedRole: 'BARD',
    },
  ];
  return {
    phase: 'LOBBY',
    paused: false,
    screenOnline: true,
    houseRules: DEFAULT_HOUSE_RULES,
    lobby: {
      roomPin: '1234',
      joinUrls: ['http://192.168.1.10:5174/?pin=1234'],
      seats,
      canStart: true,
      startBlockReason: null,
      resumable: [],
    },
    game: null,
    log: [],
    endCountdown: null,
    resumeWaiting: null,
  };
}

export function generateFixtures(): GeneratedFixtures {
  const decisions = new Map<DecisionKind, { state: GameState; req: DecisionRequest }>();
  let turnStartCapture: { state: GameState; log: LogEntry[] } | null = null;
  let duelCapture: { state: GameState; log: LogEntry[] } | null = null;
  let duelVerdictCapture: { state: GameState; log: LogEntry[] } | null = null;
  let blackoutCapture: { state: GameState; log: LogEntry[] } | null = null;
  let gameOverCapture: { state: GameState; log: LogEntry[] } | null = null;
  let privateP1Capture: { state: GameState; log: LogEntry[] } | null = null;

  const allKinds = DecisionKindSchema.options;
  const maxSeeds = 80;

  for (let i = 0; i < maxSeeds; i++) {
    const seed = 1001 + i;
    const playerCount = 4 + (i % 3); // 4, 5, 6 人局交替，覆蓋各種互動與斷片代理
    const players = Array.from({ length: playerCount }, (_, idx) => ({
      id: `p${idx + 1}`,
      nickname: `玩家${idx + 1}`,
      isHost: idx === 0,
    }));
    let state = createGame({
      gameId: `fixture-game-${seed}`,
      seed: [seed, seed * 7 + 1, seed * 13 + 3, 99],
      players,
      houseRules: DEFAULT_HOUSE_RULES,
      startedAt: FIXED_STARTED_AT,
    });
    const rand = makeRand(seed);
    let publicLog: LogEntry[] = [];
    let p1Log: LogEntry[] = [];

    if (!turnStartCapture && state.pending?.kind === 'FREE_ACTION' && state.turnStep === 'FREE_A') {
      turnStartCapture = { state, log: publicLog };
    }

    for (let step = 0; step < 3000 && state.phase !== 'GAME_OVER'; step++) {
      if (state.pending?.kind === 'DECISION') {
        const req = toDecisionRequest(state, state.pending.request.responderPlayerId);
        if (req) {
          if (!decisions.has(req.kind)) {
            decisions.set(req.kind, { state, req });
          }
          if (
            !blackoutCapture &&
            !state.pending.request.secret &&
            req.responderPlayerId !== req.subjectPlayerId
          ) {
            blackoutCapture = { state, log: publicLog };
          }
        }
      }

      if (!duelCapture && state.duel && state.pending?.kind === 'DUEL') {
        duelCapture = { state, log: publicLog };
      }

      if (!duelVerdictCapture && state.duel && state.duel.stage === 'VERDICT') {
        duelVerdictCapture = { state, log: publicLog };
      }

      if (
        !privateP1Capture &&
        state.pending?.kind === 'FREE_ACTION' &&
        state.pending.playerId === 'p1' &&
        (state.stats.actionCount >= 4 || toPrivateGamePart(state, 'p1').items.length > 0)
      ) {
        privateP1Capture = { state, log: p1Log };
      }

      const done =
        decisions.size === allKinds.length &&
        turnStartCapture !== null &&
        duelCapture !== null &&
        blackoutCapture !== null &&
        gameOverCapture !== null &&
        privateP1Capture !== null;
      if (done) break;

      const action = randomAction(state, rand);
      if (!action) break;
      const res = applyAction(state, action);
      if (res.error) break;
      state = res.state;
      publicLog = [...publicLog, ...eventsToLog(state, res.events, null)].slice(-30);
      p1Log = [...p1Log, ...eventsToLog(state, res.events, 'p1')].slice(-30);

      if (
        !turnStartCapture &&
        state.pending?.kind === 'FREE_ACTION' &&
        state.turnStep === 'FREE_A'
      ) {
        turnStartCapture = { state, log: publicLog };
      }
    }

    if (!gameOverCapture && state.phase === 'GAME_OVER' && state.result) {
      gameOverCapture = { state, log: publicLog };
    }

    const allDone =
      decisions.size === allKinds.length &&
      turnStartCapture !== null &&
      duelCapture !== null &&
      blackoutCapture !== null &&
      gameOverCapture !== null &&
      privateP1Capture !== null;
    if (allDone) break;
  }

  const missingKinds = allKinds.filter((k) => !decisions.has(k));
  if (missingKinds.length > 0) {
    throw new Error(`無法在固定種子範圍內產生所有 DecisionKind：缺少 ${missingKinds.join(', ')}`);
  }
  if (!turnStartCapture) throw new Error('未能產生 view-turn-start');
  if (!duelCapture) throw new Error('未能產生 duel-in-progress');
  if (!blackoutCapture) throw new Error('未能產生 view-blackout');
  if (!gameOverCapture) throw new Error('未能產生 view-game-over');
  if (!privateP1Capture) throw new Error('未能產生 private-p1');

  const files: Record<string, unknown> = {};
  const checks: FixtureCheckRecord[] = [];

  const add = (
    filename: string,
    state: GameState | null,
    payload: unknown,
    viewer: string | null,
  ) => {
    files[filename] = payload;
    checks.push({ filename, state, payload, viewer });
  };

  add('view-lobby.json', null, buildLobbyFixture(), null);
  add(
    'view-turn-start.json',
    turnStartCapture.state,
    makePublicView(turnStartCapture.state, 'IN_GAME', turnStartCapture.log),
    null,
  );
  add(
    'duel-in-progress.json',
    duelCapture.state,
    makePublicView(duelCapture.state, 'IN_GAME', duelCapture.log),
    null,
  );
  if (duelVerdictCapture) {
    add(
      'duel-verdict.json',
      duelVerdictCapture.state,
      makePublicView(duelVerdictCapture.state, 'IN_GAME', duelVerdictCapture.log),
      null,
    );
  }
  add(
    'view-blackout.json',
    blackoutCapture.state,
    makePublicView(blackoutCapture.state, 'IN_GAME', blackoutCapture.log),
    null,
  );
  add(
    'view-game-over.json',
    gameOverCapture.state,
    makePublicView(gameOverCapture.state, 'GAME_OVER', gameOverCapture.log),
    null,
  );
  add(
    'private-p1.json',
    privateP1Capture.state,
    makePrivateView(privateP1Capture.state, 'p1', privateP1Capture.log),
    'p1',
  );

  for (const kind of allKinds) {
    const entry = decisions.get(kind);
    if (!entry) continue;
    add(`decision-${kind}.json`, entry.state, entry.req, entry.req.responderPlayerId);
  }

  for (const c of checks) {
    if (!c.state) continue;
    const leaks = findLeaks(c.state, c.payload, c.viewer);
    if (leaks.length > 0) {
      throw new Error(`Fixture ${c.filename} 外洩檢查失敗：${leaks.join('；')}`);
    }
  }

  return { files, checks };
}
