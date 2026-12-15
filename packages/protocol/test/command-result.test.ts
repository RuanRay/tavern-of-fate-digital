import { describe, expect, it } from 'vitest';
import { CommandEnvelopeSchema, CommandResultSchema } from '../src/index.ts';
import { z } from 'zod';

describe('CommandResult', () => {
  it('接受成功與失敗兩種回條', () => {
    expect(CommandResultSchema.parse({ ok: true, stateVersion: 3 })).toEqual({
      ok: true,
      stateVersion: 3,
    });
    expect(
      CommandResultSchema.safeParse({ ok: false, code: 'STALE', message: '狀態已更新' }).success,
    ).toBe(true);
  });
  it('拒絕未定義的錯誤碼', () => {
    expect(CommandResultSchema.safeParse({ ok: false, code: 'OOPS', message: '' }).success).toBe(
      false,
    );
  });
  it('指令外層要求 clientMsgId', () => {
    const schema = CommandEnvelopeSchema(z.object({}));
    expect(schema.safeParse({ payload: {} }).success).toBe(false);
    expect(schema.safeParse({ clientMsgId: 'abcd1234', payload: {} }).success).toBe(true);
  });
});
