import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ConstellationIdSchema,
  DecisionKindSchema,
  DieTypeSchema,
  HouseRulesConfigSchema,
  MinigameIdSchema,
  OrientationSchema,
  ReactionPrefSchema,
  RelicIdSchema,
  RoleIdSchema,
  VictoryTypeSchema,
  type DecisionRequest,
  type PrivateView,
  type PublicView,
} from '@tavern/protocol';
import { findLeaks } from '@tavern/game-rules';
import { generateFixtures } from '../src/generate.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = resolve(HERE, '../../../packages/protocol/fixtures');

function readFixture<T>(filename: string): T {
  const raw = readFileSync(resolve(FIXTURES_DIR, filename), 'utf8');
  return JSON.parse(raw) as T;
}

function assertPublicViewSchemas(view: PublicView): void {
  expect(HouseRulesConfigSchema.safeParse(view.houseRules).success).toBe(true);
  if (view.lobby) {
    for (const seat of view.lobby.seats) {
      if (seat.pickedRole !== null) {
        expect(RoleIdSchema.safeParse(seat.pickedRole).success).toBe(true);
      }
    }
  }
  if (view.game) {
    expect(ConstellationIdSchema.safeParse(view.game.constellation.active).success).toBe(true);
    for (const p of view.game.players) {
      if (p.roleId !== null) expect(RoleIdSchema.safeParse(p.roleId).success).toBe(true);
      if (p.relic !== null) expect(RelicIdSchema.safeParse(p.relic.relicId).success).toBe(true);
      for (const m of p.publicMajors) {
        expect(OrientationSchema.safeParse(m.orientation).success).toBe(true);
      }
    }
    if (view.game.dice) {
      expect(DieTypeSchema.safeParse(view.game.dice.die).success).toBe(true);
    }
    if (view.game.duel && view.game.duel.minigame !== null) {
      expect(MinigameIdSchema.safeParse(view.game.duel.minigame).success).toBe(true);
    }
    if (view.game.result) {
      expect(VictoryTypeSchema.safeParse(view.game.result.victoryType).success).toBe(true);
    }
  }
}

describe('protocol fixtures (P1-38)', () => {
  it('A1 12 種 DecisionKind 各至少 1 份 fixture', () => {
    for (const kind of DecisionKindSchema.options) {
      const req = readFixture<DecisionRequest>(`decision-${kind}.json`);
      expect(DecisionKindSchema.parse(req.kind)).toBe(kind);
      expect(typeof req.decisionId).toBe('string');
      expect(typeof req.responderPlayerId).toBe('string');
      expect(typeof req.subjectPlayerId).toBe('string');
      expect(typeof req.prompt).toBe('string');
      expect(Array.isArray(req.options)).toBe(true);
      expect(req.options.length).toBeGreaterThan(0);
      expect(req.pick.min).toBeLessThanOrEqual(req.pick.max);
      expect(typeof req.defaultOptionId).toBe('string');
      expect(typeof req.public).toBe('boolean');
    }
  });

  it('A2 至少 5 份 PublicView：大廳、回合開始、對決中、斷片中、結算', () => {
    const lobby = readFixture<PublicView>('view-lobby.json');
    expect(lobby.phase).toBe('LOBBY');
    expect(lobby.lobby).not.toBeNull();
    expect(lobby.game).toBeNull();

    const turnStart = readFixture<PublicView>('view-turn-start.json');
    expect(turnStart.phase).toBe('IN_GAME');
    expect(turnStart.game?.turnStep).toBe('FREE_A');
    expect(turnStart.game?.waiting.kind).toBe('FREE_ACTION');

    const duel = readFixture<PublicView>('duel-in-progress.json');
    expect(duel.phase).toBe('IN_GAME');
    expect(duel.game?.duel).not.toBeNull();
    expect(duel.game?.waiting.kind).toBe('DUEL');

    const blackout = readFixture<PublicView>('view-blackout.json');
    expect(blackout.phase).toBe('IN_GAME');
    expect(blackout.game?.proxy).not.toBeNull();
    expect(blackout.game?.proxy?.responderId).not.toBe(blackout.game?.proxy?.subjectId);

    const gameOver = readFixture<PublicView>('view-game-over.json');
    expect(gameOver.phase).toBe('GAME_OVER');
    expect(gameOver.game?.result).not.toBeNull();
    expect(gameOver.game?.result?.scoreboard.length).toBeGreaterThanOrEqual(3);
  });

  it('A3 全部 fixture 通過 schema 與外洩檢查', () => {
    const publicFiles = [
      'view-lobby.json',
      'view-turn-start.json',
      'duel-in-progress.json',
      'duel-verdict.json',
      'view-blackout.json',
      'view-game-over.json',
    ];
    for (const f of publicFiles) {
      assertPublicViewSchemas(readFixture<PublicView>(f));
    }

    const priv = readFixture<PrivateView>('private-p1.json');
    expect(priv.playerId).toBe('p1');
    for (const pref of Object.values(priv.reactionPrefs)) {
      expect(ReactionPrefSchema.safeParse(pref).success).toBe(true);
    }
    for (const m of priv.majors) {
      if (m.orientation !== null) {
        expect(OrientationSchema.safeParse(m.orientation).success).toBe(true);
      }
    }

    const { checks } = generateFixtures();
    for (const c of checks) {
      if (c.state) {
        expect(findLeaks(c.state, c.payload, c.viewer)).toEqual([]);
      }
      const raw = readFileSync(resolve(FIXTURES_DIR, c.filename), 'utf8');
      for (const forbidden of [
        '"rng"',
        '"effectStack"',
        '"zones"',
        '"seed"',
        '"sessionToken"',
        '"seatPin"',
      ]) {
        expect(raw.includes(forbidden)).toBe(false);
      }
    }
  }, 60_000); // 產生一次完整 fixtures；CI 機器約 6 秒

  it('A4 pnpm fixtures 重新產生後內容不變（確定性）', () => {
    const first = generateFixtures();
    const second = generateFixtures();
    expect(Object.keys(first.files).sort()).toEqual(Object.keys(second.files).sort());
    for (const [name, data] of Object.entries(first.files)) {
      const disk = readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
      // 磁碟上的檔案經 prettier 排版，比對解析後的內容。
      expect(JSON.parse(disk)).toEqual(data);
      expect(JSON.stringify(second.files[name])).toBe(JSON.stringify(data));
    }
  }, 60_000); // 產生兩次完整 fixtures；CI 機器約 7 秒
});
