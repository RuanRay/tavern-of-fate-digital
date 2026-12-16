/** 房規（規格書 §14） */
import { z } from 'zod';
import { PenaltyThemeSchema } from './enums.ts';

const MINIGAME_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;

export const CustomMinigameSchema = z.object({
  title: z.string().trim().min(1).max(20),
  description: z.string().trim().min(1).max(200),
});
export const HouseRulesConfigSchema = z.object({
  penaltyTheme: PenaltyThemeSchema,
  decisionTimeoutSec: z.union([z.literal(20), z.literal(30), z.literal(45)]),
  customMinigames: z.partialRecord(z.enum(MINIGAME_KEYS), CustomMinigameSchema).optional(),
  disabledMinigames: z
    .array(z.enum(MINIGAME_KEYS))
    .max(6)
    .refine((ids) => 8 - new Set(ids).size >= 2, {
      message: '至少保留 2 種可用小遊戲',
    })
    .optional(),
  roleMode: z.enum(['RANDOM', 'PICK']),
});
export type HouseRulesConfig = z.infer<typeof HouseRulesConfigSchema>;

export const DEFAULT_HOUSE_RULES: HouseRulesConfig = {
  penaltyTheme: 'ALCOHOL_STANDARD',
  decisionTimeoutSec: 30,
  roleMode: 'RANDOM',
};

export const AudioSettingsSchema = z.object({
  master: z.number().int().min(0).max(100),
  music: z.number().int().min(0).max(100),
  sfx: z.number().int().min(0).max(100),
  muted: z.boolean(),
});
export type AudioSettings = z.infer<typeof AudioSettingsSchema>;
export const DEFAULT_AUDIO: AudioSettings = { master: 80, music: 60, sfx: 80, muted: false };
