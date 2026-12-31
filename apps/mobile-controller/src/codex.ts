/** 規則速查與卡牌圖鑑的內容（P3-08）：文字一律取自 catalog 原文，不改寫 */
import {
  BOARD_INDEX,
  CONSTELLATIONS,
  ITEMS,
  MAJOR_TAROT,
  MINIGAMES,
  MINOR_TAROT,
  RELICS,
  ROLES,
  type MajorTarot,
  type MinorTarot,
} from '@tavern/catalog';
import { mobileStrings as t, TILE_TEXTS } from '@tavern/ui-tokens';

export type CodexKey = keyof typeof t.codexSections;

export interface CodexEntry {
  name: string;
  /** 名稱下的一行小字 */
  meta: string;
  copies?: number;
  texts: { label: string; text: string }[];
}

export interface CodexSection {
  key: CodexKey;
  entries: CodexEntry[];
}

const line = (label: string, text: string) => ({ label, text });
const filled = (...lines: { label: string; text: string }[]) => lines.filter((l) => l.text);
const joined = (...parts: string[]) => parts.filter(Boolean).join('・');

const tarot = (c: MajorTarot | MinorTarot): CodexEntry => ({
  name: c.name,
  meta: '',
  texts: [
    line(t.named(t.upright, c.upright.name), c.upright.text),
    line(t.named(t.reversed, c.reversed.name), c.reversed.text),
  ],
});

export const RULE_SECTIONS: CodexSection[] = [
  {
    key: 'roles',
    entries: ROLES.map((r) => ({
      name: r.name,
      meta: t.stat(t.statHp, r.hp),
      texts: [
        line(t.named(t.talentName, r.talent.name), r.talent.text),
        line(t.named(t.skillName, r.skill.name), r.skill.text),
        line(t.skillShout, r.skillLine),
      ],
    })),
  },
  {
    key: 'constellations',
    entries: CONSTELLATIONS.map((c) => ({
      name: c.name,
      meta: c.cardName,
      texts: filled(
        line(t.named(t.positive, c.positive.name), c.positive.text),
        line(t.named(t.negative, c.negative.name), c.negative.text),
        line('', c.story),
      ),
    })),
  },
  {
    key: 'minigames',
    entries: MINIGAMES.map((m) => ({ name: m.name, meta: '', texts: [line('', m.rules)] })),
  },
];

/** 棋盤格效果：同類型的格子列出位置 */
export const TILE_SECTION: CodexSection = {
  key: 'tiles',
  entries: [...new Set(BOARD_INDEX.tiles.map((x) => x.type))].flatMap((type) =>
    (TILE_TEXTS[type] ?? []).map((x) => ({
      name: x.name,
      meta: t.tilePositions(BOARD_INDEX.of(type)),
      texts: filled(
        line(t.tileStay, x.stay),
        line(t.tilePass, x.pass ?? ''),
        line(t.tileGhost, x.ghost ?? ''),
      ),
    })),
  ),
};

export const CARD_SECTIONS: CodexSection[] = [
  {
    key: 'items',
    entries: ITEMS.map((i) => ({
      name: i.name,
      meta: joined(
        t.rarity[i.rarity],
        t.codexCategory[i.category],
        t.codexCopies(i.copies),
        i.timingText ? t.codexTiming(i.timingText) : '',
        i.targetText ? t.codexTarget(i.targetText) : '',
      ),
      copies: i.copies,
      texts: filled(line('', i.text), line('', i.flavor)),
    })),
  },
  {
    key: 'relics',
    entries: RELICS.map((r) => ({ name: r.name, meta: '', texts: [line('', r.holdEffect)] })),
  },
  { key: 'major', entries: MAJOR_TAROT.map(tarot) },
  { key: 'minor', entries: MINOR_TAROT.map(tarot) },
];
