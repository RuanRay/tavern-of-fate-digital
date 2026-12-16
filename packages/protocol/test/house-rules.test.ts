import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES, HouseRulesConfigSchema } from '../src/index.ts';

describe('HouseRulesConfig disabledMinigames', () => {
  it('A3 嘗試停用 7 種 → Zod 拒絕（INVALID）', () => {
    const seven = HouseRulesConfigSchema.safeParse({
      ...DEFAULT_HOUSE_RULES,
      disabledMinigames: ['1', '2', '3', '4', '5', '6', '7'],
    });
    expect(seven.success).toBe(false);

    const eight = HouseRulesConfigSchema.safeParse({
      ...DEFAULT_HOUSE_RULES,
      disabledMinigames: ['1', '2', '3', '4', '5', '6', '7', '8'],
    });
    expect(eight.success).toBe(false);

    const invalidId = HouseRulesConfigSchema.safeParse({
      ...DEFAULT_HOUSE_RULES,
      disabledMinigames: ['9'],
    });
    expect(invalidId.success).toBe(false);
  });

  it('A4 沒有此欄位的舊房規與舊存檔照常運作', () => {
    expect('disabledMinigames' in DEFAULT_HOUSE_RULES).toBe(false);
    expect(HouseRulesConfigSchema.safeParse(DEFAULT_HOUSE_RULES).success).toBe(true);

    const legacy = {
      penaltyTheme: 'NON_ALCOHOL_PARTY',
      decisionTimeoutSec: 20,
      roleMode: 'PICK',
    };
    const parsed = HouseRulesConfigSchema.safeParse(legacy);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.disabledMinigames).toBeUndefined();
    }

    const sixDisabled = HouseRulesConfigSchema.safeParse({
      ...DEFAULT_HOUSE_RULES,
      disabledMinigames: ['1', '2', '3', '4', '6', '7'],
    });
    expect(sixDisabled.success).toBe(true);
  });
});
