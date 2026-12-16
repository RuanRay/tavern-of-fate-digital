/** 基礎列舉（規格書 §8.1）。protocol 不依賴 catalog，因此在此重新宣告；字串值必須與 catalog 一致（有測試比對）。 */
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
export const OrientationSchema = z.enum(['UPRIGHT', 'REVERSED']);
export const RelicIdSchema = z.enum(['POPE_TWIN_KEYS', 'MORNINGSTAR_CHALICE', 'STARSHARD_CROWN']);
export const DieTypeSchema = z.enum(['D4', 'D8', 'D12']);
export const MinigameIdSchema = z.union(
  [1, 2, 3, 4, 5, 6, 7, 8].map((n) => z.literal(n)) as [
    z.ZodLiteral<1>,
    z.ZodLiteral<2>,
    z.ZodLiteral<3>,
    z.ZodLiteral<4>,
    z.ZodLiteral<5>,
    z.ZodLiteral<6>,
    z.ZodLiteral<7>,
    z.ZodLiteral<8>,
  ],
);
export const VictoryTypeSchema = z.enum([
  'RELIC_ESCORT',
  'ELIMINATION',
  'HIGHEST_SCORE',
  'EARLY_END',
  'NO_WINNER',
]);
export const ReactionPrefSchema = z.enum(['AUTO_USE', 'NEVER', 'ASK']);
export const PenaltyThemeSchema = z.enum([
  'ALCOHOL_STANDARD',
  'NON_ALCOHOL_PARTY',
  'PURE_BOARDGAME',
]);
export const StatKindSchema = z.enum(['HP', 'DRUNK', 'CRYSTALS', 'SOUL_FIRE']);

export type RoleId = z.infer<typeof RoleIdSchema>;
export type ConstellationId = z.infer<typeof ConstellationIdSchema>;
export type Orientation = z.infer<typeof OrientationSchema>;
export type RelicId = z.infer<typeof RelicIdSchema>;
export type DieType = z.infer<typeof DieTypeSchema>;
export type MinigameId = z.infer<typeof MinigameIdSchema>;
export type VictoryType = z.infer<typeof VictoryTypeSchema>;
export type ReactionPref = z.infer<typeof ReactionPrefSchema>;
export type PenaltyTheme = z.infer<typeof PenaltyThemeSchema>;
export type StatKind = z.infer<typeof StatKindSchema>;
