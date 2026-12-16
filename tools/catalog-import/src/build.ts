import { findTables, type Table } from './docx.ts';

/** 「名稱：說明」拆成兩段；沒有名稱時名稱為空字串 */
export function splitName(s: string): { name: string; text: string } {
  const m = /^([^：:]{1,8})[：:]([\s\S]*)$/.exec(s.trim());
  return m
    ? { name: (m[1] ?? '').trim(), text: (m[2] ?? '').trim() }
    : { name: '', text: s.trim() };
}

function one(tables: Table[], header: string[], index = 0): string[][] {
  const t = findTables(tables, header)[index];
  if (!t) throw new Error(`設計文件找不到表格：${header.join('｜')}`);
  return t.slice(1);
}
const cell = (r: string[], i: number): string => r[i] ?? '';
const pair = (s: string) => {
  const [a = '', b = ''] = s.split('／');
  return { upright: a, reversed: b };
};

const ROLE_ID: Record<string, string> = {
  聖殿騎士: 'TEMPLAR',
  遊俠: 'RANGER',
  商人: 'MERCHANT',
  賭徒: 'GAMBLER',
  祭司: 'PRIEST',
  吟遊詩人: 'BARD',
};
const CONS_ID: Record<string, string> = {
  牡羊: 'ARIES',
  金牛: 'TAURUS',
  雙子: 'GEMINI',
  巨蟹: 'CANCER',
  獅子: 'LEO',
  處女: 'VIRGO',
  天秤: 'LIBRA',
  天蠍: 'SCORPIO',
  射手: 'SAGITTARIUS',
  摩羯: 'CAPRICORN',
  水瓶: 'AQUARIUS',
  雙魚: 'PISCES',
};
const SUITS = [
  ['CUPS', '聖杯'],
  ['SWORDS', '寶劍'],
  ['WANDS', '權杖'],
  ['PENTACLES', '錢幣'],
] as const;
const RANKS: Record<string, number> = {
  王牌: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  侍從: 11,
  騎士: 12,
  皇后: 13,
  國王: 14,
};
const MAJOR_EN = [
  'FOOL',
  'MAGICIAN',
  'HIGH_PRIESTESS',
  'EMPRESS',
  'EMPEROR',
  'HIEROPHANT',
  'LOVERS',
  'CHARIOT',
  'STRENGTH',
  'HERMIT',
  'WHEEL_OF_FORTUNE',
  'JUSTICE',
  'HANGED_MAN',
  'DEATH',
  'TEMPERANCE',
  'DEVIL',
  'TOWER',
  'STAR',
  'MOON',
  'SUN',
  'JUDGEMENT',
  'WORLD',
];
const ITEM_EN: Record<string, string> = {
  雙生骰: 'TWIN_DIE',
  鉛心骰: 'LEAD_DIE',
  命運重擲: 'FATE_REROLL',
  巨人骰: 'GIANT_DIE',
  爆擊骰: 'CRIT_DIE',
  清醒骰: 'SOBER_DIE',
  護符骰: 'AMULET_DIE',
  侏儒骰: 'DWARF_DIE',
  翻轉骰: 'FLIP_DIE',
  詛咒骰: 'CURSE_DIE',
  推手骰: 'PUSH_DIE',
  欽定骰: 'DECREE_DIE',
  王權骰: 'ROYAL_DIE',
  盜運骰: 'LUCK_THIEF_DIE',
  解酒草: 'HANGOVER_HERB',
  治療藥水: 'HEALING_POTION',
  清水: 'CLEAR_WATER',
  木盾: 'WOODEN_SHIELD',
  烈酒: 'STRONG_LIQUOR',
  酒館地契: 'TAVERN_DEED',
  煙霧彈: 'SMOKE_BOMB',
  乞丐的錢袋: 'BEGGARS_PURSE',
  飛刀: 'THROWING_KNIFE',
  磨刀石: 'WHETSTONE',
  投石索: 'SLING',
  捕獸夾: 'BEAR_TRAP',
  交換契約: 'SWAP_CONTRACT',
  醉鬼的帳單: 'DRUNKARDS_BILL',
  沉默符: 'SILENCE_TALISMAN',
  水晶球: 'CRYSTAL_BALL',
  守護符文: 'GUARDIAN_RUNE',
  盜賊手套: 'THIEFS_GLOVES',
  替身人偶: 'SUBSTITUTE_DOLL',
  火藥桶: 'POWDER_KEG',
  傳送卷軸: 'TELEPORT_SCROLL',
  還魂符: 'REVIVAL_CHARM',
  招魂香: 'SOUL_INCENSE',
  遺囑: 'LAST_WILL',
  墓地鈴: 'GRAVE_BELL',
  怨靈鎖鏈: 'WRAITH_CHAIN',
  幽影步: 'SHADOW_STEP',
  冥河渡資: 'STYX_FARE',
};
const RARITY: Record<string, string> = {
  普通: 'COMMON',
  稀有: 'RARE',
  史詩: 'EPIC',
  傳說: 'LEGENDARY',
};
const TIMING: Record<string, string> = {
  擲骰前: 'PRE_ROLL',
  擲骰後: 'POST_ROLL',
  反應: 'REACTION',
  自己的回合: 'OWN_TURN',
  對決開始前: 'PRE_DUEL',
  自動: 'AUTO',
  買酒館時: 'BUY_TAVERN',
  代替擲骰: 'INSTEAD_OF_ROLL',
};
const TARGET: Record<string, string> = {
  自己: 'SELF',
  任何人: 'ANY',
  他人: 'OTHERS',
  自己或他人: 'SELF_OR_OTHERS',
};
const RELIC: Record<string, [string, number]> = {
  晨星聖杯: ['MORNINGSTAR_CHALICE', 17],
  教皇雙鑰: ['POPE_TWIN_KEYS', 15],
  星骸天冠: ['STARSHARD_CROWN', 19],
};
const TILE: Record<string, string> = {
  起點: 'START',
  修道院: 'MONASTERY',
  試煉之地: 'TRIAL',
  冒險者工會: 'GUILD',
  占卜帳篷: 'FORTUNE',
  墓園: 'GRAVEYARD',
  神殿: 'TEMPLE',
  黑市: 'BLACK_MARKET',
  醉倒巷: 'DRUNK_ALLEY',
  賭場: 'CASINO',
};
const DISTRICT: Record<string, string> = {
  聖杯: 'CUPS_ST',
  權杖: 'WANDS_ST',
  錢幣: 'PENTACLES_ST',
  寶劍: 'SWORDS_ST',
};
const TIER: Record<string, [string, number]> = {
  熱門: ['HOT', 5],
  普通: ['NORMAL', 4],
  冷門: ['COLD', 3],
};

function need<T>(map: Record<string, T>, key: string, what: string): T {
  const v = map[key];
  if (v === undefined) throw new Error(`未知的${what}：${key}`);
  return v;
}

export interface PrintRow {
  number: string;
  name: string;
  copies: number;
}

/** 由設計文件表格與印刷清單產生全部原文檔（檔名 → 內容） */
export function buildCatalogSources(
  tables: Table[],
  printList: PrintRow[],
): Record<string, unknown> {
  const roles = one(tables, ['角色', '生命', '晶石調整']).map((r) => ({
    id: need(ROLE_ID, cell(r, 0), '角色'),
    name: cell(r, 0),
    hp: Number(cell(r, 1)),
    crystalAdjust: Number(cell(r, 2).replace('±', '').replace('+', '')),
    talent: splitName(cell(r, 3)),
    skill: splitName(cell(r, 4)),
    skillLine: cell(r, 5).replace(/^「|」$/g, ''),
  }));
  const constellations = one(tables, ['星座', '卡名', '正面', '負面', '卡面故事']).map((r) => ({
    id: need(CONS_ID, cell(r, 0), '星座'),
    name: cell(r, 0),
    cardName: cell(r, 1),
    positive: splitName(cell(r, 2)),
    negative: splitName(cell(r, 3)),
    story: cell(r, 4),
  }));
  const minorTables = findTables(tables, ['牌', '牌義（正／逆）', '正位', '逆位']);
  if (minorTables.length !== 4) throw new Error(`小牌表格應有 4 個，找到 ${minorTables.length}`);
  const minor = SUITS.flatMap(([suit, suitName], i) =>
    (minorTables[i] ?? []).slice(1).map((r) => {
      const rank = need(RANKS, cell(r, 0), '小牌點數');
      return {
        templateId: `${suit}_${String(rank).padStart(2, '0')}`,
        suit,
        suitName,
        rank,
        rankName: cell(r, 0),
        name: `${suitName}${cell(r, 0)}`,
        meaning: pair(cell(r, 1)),
        upright: splitName(cell(r, 2)),
        reversed: splitName(cell(r, 3)),
      };
    }),
  );
  const major = one(tables, ['#', '牌', '牌義（正／逆）', '正位', '逆位']).map((r) => {
    const n = Number(cell(r, 0));
    return {
      templateId: `MAJOR_${String(n).padStart(2, '0')}_${MAJOR_EN[n] ?? ''}`,
      number: n,
      name: cell(r, 1),
      meaning: pair(cell(r, 2)),
      upright: splitName(cell(r, 3)),
      reversed: splitName(cell(r, 4)),
    };
  });
  const numberOf = new Map(printList.map((p) => [p.name, p.number]));
  const items = [
    ...one(tables, ['等級', '名稱', '效果', '時機', '對象', '張數']).map((r) => ({
      name: cell(r, 1),
      rarity: cell(r, 0),
      category: 'DICE',
      text: cell(r, 2),
      timingText: cell(r, 3),
      targetText: cell(r, 4),
      copies: Number(cell(r, 5)),
      flavor: cell(r, 6),
    })),
    ...one(tables, ['等級', '名稱', '效果', '時機', '張數', '背景小字']).map((r) => ({
      name: cell(r, 1),
      rarity: cell(r, 0),
      category: 'GENERAL',
      text: cell(r, 2),
      timingText: cell(r, 3),
      targetText: '',
      copies: Number(cell(r, 4)),
      flavor: cell(r, 5),
    })),
    ...one(tables, ['等級', '名稱', '效果', '張數', '背景小字']).map((r) => ({
      name: cell(r, 1),
      rarity: cell(r, 0),
      category: 'GHOST',
      text: cell(r, 2),
      timingText: '',
      targetText: '',
      copies: Number(cell(r, 3)),
      flavor: cell(r, 4),
    })),
  ]
    .map((it) => {
      const num = numberOf.get(it.name);
      if (!num) throw new Error(`印刷清單沒有道具：${it.name}`);
      return {
        templateId: `ITEM_${num}_${need(ITEM_EN, it.name, '道具')}`,
        number: Number(num),
        name: it.name,
        rarity: need(RARITY, it.rarity, '等級'),
        category: it.category,
        ...(it.timingText
          ? { timing: need(TIMING, it.timingText, '時機'), timingText: it.timingText }
          : {}),
        ...(it.targetText
          ? { target: need(TARGET, it.targetText, '對象'), targetText: it.targetText }
          : {}),
        copies: it.copies,
        text: it.text,
        flavor: it.flavor,
      };
    })
    .sort((a, b) => a.number - b.number);
  const relics = one(tables, ['聖物', '持有效果']).map((r) => {
    const [id, price] = need(RELIC, cell(r, 0), '聖物');
    return { id, name: cell(r, 0), price, scoreValue: price + 2, holdEffect: cell(r, 1) };
  });
  const minigames = one(tables, ['D8', '名稱', '玩法']).map((r) => ({
    id: Number(cell(r, 0)),
    name: cell(r, 1),
    rules: cell(r, 2),
  }));
  const tavernInfo = new Map(
    one(tables, ['位置', '酒館', '街區', '特色']).map((r) => [Number(cell(r, 0)), r]),
  );
  const tiles = one(tables, ['位置', '格子', '位置', '格子'])
    .flatMap(
      (r) =>
        [
          [cell(r, 0), cell(r, 1)],
          [cell(r, 2), cell(r, 3)],
        ] as const,
    )
    .map(([pos, name]) => {
      const id = Number(pos);
      const m = /^酒館（(..)區，(..)）$/.exec(name);
      if (m) {
        const info = tavernInfo.get(id);
        const [tier, price] = need(TIER, m[2] ?? '', '熱門度');
        return {
          id,
          type: 'TAVERN',
          name: info ? cell(info, 1) : '酒館',
          district: need(DISTRICT, m[1] ?? '', '街區'),
          tier,
          price,
          flavor: info ? cell(info, 3) : '',
        };
      }
      return { id, type: need(TILE, name, '格子'), name };
    })
    .sort((a, b) => a.id - b.id);
  return {
    'roles.source.json': roles,
    'constellations.source.json': constellations,
    'minor.source.json': minor,
    'major.source.json': major,
    'items.source.json': items,
    'relics.source.json': relics,
    'minigames.source.json': minigames,
    'board-classic-28.source.json': { boardId: 'CLASSIC_28', tiles },
  };
}
