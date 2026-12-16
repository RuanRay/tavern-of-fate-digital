/** 卡牌效果分派：CARD_EFFECT 依 templateId 與方向找處理器（實作筆記 §2） */
import { defineOp, EngineError } from '../kernel.ts';
import type { CardEffectFrame } from '../frames.ts';
import { MINOR } from './minor.ts';
import { MAJOR } from './major.ts';
import type { Handler } from './common.ts';

export const CARD_HANDLERS: Record<string, Handler> = { ...MINOR, ...MAJOR };

defineOp<CardEffectFrame>('CARD_EFFECT', (s, f) => {
  const t = s.tarot[f.instanceId];
  if (!t) throw new EngineError(`沒有塔羅牌 ${f.instanceId}`);
  const h = CARD_HANDLERS[`${t.templateId}:${t.orientation === 'UPRIGHT' ? 'U' : 'R'}`];
  if (!h) throw new EngineError(`卡牌沒有處理器：${t.templateId}`);
  h(s, f);
});
