import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONSTELLATIONS,
  ITEMS,
  MAJOR_TAROT,
  MINIGAMES,
  MINOR_TAROT,
  parsePrintList,
  RELICS,
  ROLES,
} from '@tavern/catalog';
import { CARD_SECTIONS, RULE_SECTIONS, type CodexKey } from '../src/codex.ts';

const csv = new URL('../../../docs/rules/印刷清單.csv', import.meta.url);
const { rows } = parsePrintList(readFileSync(csv, 'utf8'));
const entries = (key: CodexKey) =>
  [...RULE_SECTIONS, ...CARD_SECTIONS].find((s) => s.key === key)?.entries ?? [];
const texts = (key: CodexKey) => entries(key).map((e) => e.texts.map((x) => x.text));

describe('P3-08 規則速查與卡牌圖鑑', () => {
  it('A1 道具種類、名稱與張數和印刷清單一致', () => {
    expect(entries('items').map((e) => [e.name, e.copies])).toEqual(
      rows.map((r) => [r.name, r.copies]),
    );
    expect(entries('items')).toHaveLength(42);
  });

  it('A1 其他分類的張數', () => {
    const count = (key: CodexKey) => entries(key).length;
    expect([count('major'), count('minor'), count('relics')]).toEqual([22, 56, 3]);
    expect([count('roles'), count('constellations'), count('minigames')]).toEqual([6, 12, 8]);
  });

  it('A2 原文與 catalog 逐字相同', () => {
    expect(texts('items')).toEqual(ITEMS.map((i) => [i.text, i.flavor].filter(Boolean)));
    expect(texts('relics')).toEqual(RELICS.map((r) => [r.holdEffect]));
    for (const [key, cards] of [
      ['major', MAJOR_TAROT],
      ['minor', MINOR_TAROT],
    ] as const) {
      expect(texts(key)).toEqual(cards.map((c) => [c.upright.text, c.reversed.text]));
    }
    expect(texts('roles')).toEqual(ROLES.map((r) => [r.talent.text, r.skill.text, r.skillLine]));
    expect(texts('constellations')).toEqual(
      CONSTELLATIONS.map((c) => [c.positive.text, c.negative.text, c.story].filter(Boolean)),
    );
    expect(texts('minigames')).toEqual(MINIGAMES.map((m) => [m.rules]));
  });
});
