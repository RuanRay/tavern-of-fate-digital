/**
 * 卡表 schema（規格書 §8.1、§9.6；任務 P1-02）。凍結後只能經合約變更修改。
 * 原文欄位由 tools/catalog-import 從設計文件抽取，不得手改。
 */
import { z } from 'zod';

export const RoleIdSchema = z.enum(['TEMPLAR', 'RANGER', 'MERCHANT', 'GAMBLER', 'PRIEST', 'BARD']);
export const ConstellationIdSchema = z.enum([
  'ARIES',
  'TAURUS',
  'GEMINI',
  'CANCER',
  'LEO',
  'VIRGO',
  'LIBRA',
  'SCORPIO',
  'SAGITTARIUS',
  'CAPRICORN',
  'AQUARIUS',
  'PISCES',
]);
export const ItemCategorySchema = z.enum(['DICE', 'GENERAL', 'GHOST']);
export const ItemRaritySchema = z.enum(['COMMON', 'RARE', 'EPIC', 'LEGENDARY']);
export const ItemTimingSchema = z.enum([
  'PRE_ROLL',
  'POST_ROLL',
  'REACTION',
  'OWN_TURN',
  'PRE_DUEL',
  'AUTO',
  'BUY_TAVERN',
  'INSTEAD_OF_ROLL',
]);
export const ItemTargetSchema = z.enum(['SELF', 'ANY', 'OTHERS', 'SELF_OR_OTHERS']);
export const RelicIdSchema = z.enum(['POPE_TWIN_KEYS', 'MORNINGSTAR_CHALICE', 'STARSHARD_CROWN']);
export const StreetDistrictSchema = z.enum(['CUPS_ST', 'WANDS_ST', 'PENTACLES_ST', 'SWORDS_ST']);
export const TileTypeSchema = z.enum([
  'START',
  'TAVERN',
  'MONASTERY',
  'TRIAL',
  'GUILD',
  'FORTUNE',
  'GRAVEYARD',
  'TEMPLE',
  'BLACK_MARKET',
  'DRUNK_ALLEY',
  'CASINO',
]);
export const TarotSuitSchema = z.enum(['CUPS', 'SWORDS', 'WANDS', 'PENTACLES']);

const NamedText = z.object({ name: z.string(), text: z.string().min(1) });

export const RoleSchema = z.object({
  id: RoleIdSchema,
  name: z.string(),
  hp: z.union([z.literal(7), z.literal(8)]),
  crystalAdjust: z.number().int(),
  talent: NamedText,
  skill: NamedText,
  skillLine: z.string(),
});

export const ConstellationSchema = z.object({
  id: ConstellationIdSchema,
  name: z.string(),
  cardName: z.string(),
  positive: NamedText,
  negative: NamedText,
  story: z.string(),
});

const TarotFaces = {
  meaning: z.object({ upright: z.string(), reversed: z.string() }),
  upright: NamedText,
  reversed: NamedText,
};
export const MinorTarotSchema = z.object({
  templateId: z.string().regex(/^(CUPS|SWORDS|WANDS|PENTACLES)_(0[1-9]|1[0-4])$/),
  suit: TarotSuitSchema,
  suitName: z.string(),
  rank: z.number().int().min(1).max(14),
  rankName: z.string(),
  name: z.string(),
  ...TarotFaces,
});
export const MajorTarotSchema = z.object({
  templateId: z.string().regex(/^MAJOR_(0\d|1\d|2[01])_[A-Z_]+$/),
  number: z.number().int().min(0).max(21),
  name: z.string(),
  ...TarotFaces,
});

export const ItemSchema = z.object({
  templateId: z.string().regex(/^ITEM_\d{2}_[A-Z_]+$/),
  number: z.number().int().min(1),
  name: z.string(),
  rarity: ItemRaritySchema,
  category: ItemCategorySchema,
  timing: ItemTimingSchema.optional(),
  timingText: z.string().optional(),
  target: ItemTargetSchema.optional(),
  targetText: z.string().optional(),
  copies: z.number().int().min(1),
  text: z.string().min(1),
  flavor: z.string(),
});

export const RelicSchema = z.object({
  id: RelicIdSchema,
  name: z.string(),
  price: z.number().int(),
  scoreValue: z.number().int(),
  holdEffect: z.string(),
});

export const MinigameSchema = z.object({
  id: z.number().int().min(1).max(8),
  name: z.string(),
  rules: z.string(),
});

export const TileSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.number().int(),
    type: z.literal('TAVERN'),
    name: z.string(),
    district: StreetDistrictSchema,
    tier: z.enum(['HOT', 'NORMAL', 'COLD']),
    price: z.number().int(),
    flavor: z.string(),
  }),
  z.object({ id: z.number().int(), type: TileTypeSchema.exclude(['TAVERN']), name: z.string() }),
]);
export const BoardSchema = z.object({
  boardId: z.literal('CLASSIC_28'),
  tiles: z.array(TileSchema),
});

export type RoleId = z.infer<typeof RoleIdSchema>;
export type ConstellationId = z.infer<typeof ConstellationIdSchema>;
export type ItemCategory = z.infer<typeof ItemCategorySchema>;
export type ItemRarity = z.infer<typeof ItemRaritySchema>;
export type ItemTiming = z.infer<typeof ItemTimingSchema>;
export type ItemTarget = z.infer<typeof ItemTargetSchema>;
export type RelicId = z.infer<typeof RelicIdSchema>;
export type StreetDistrict = z.infer<typeof StreetDistrictSchema>;
export type TileType = z.infer<typeof TileTypeSchema>;
export type TarotSuit = z.infer<typeof TarotSuitSchema>;
export type Role = z.infer<typeof RoleSchema>;
export type Constellation = z.infer<typeof ConstellationSchema>;
export type MinorTarot = z.infer<typeof MinorTarotSchema>;
export type MajorTarot = z.infer<typeof MajorTarotSchema>;
export type Item = z.infer<typeof ItemSchema>;
export type Relic = z.infer<typeof RelicSchema>;
export type Minigame = z.infer<typeof MinigameSchema>;
export type Tile = z.infer<typeof TileSchema>;
export type Board = z.infer<typeof BoardSchema>;
