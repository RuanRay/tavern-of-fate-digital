import { describe, expect, it } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { DecisionKindSchema, type DecisionRequest } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import DecisionPanel from '../src/views/DecisionPanel.vue';

const FIXTURES = import.meta.glob<DecisionRequest>(
  '../../../packages/protocol/fixtures/decision-*.json',
  { eager: true, import: 'default' },
);
const fixture = (kind: string): DecisionRequest => {
  const hit = Object.entries(FIXTURES).find(([f]) => f.endsWith(`decision-${kind}.json`));
  if (!hit) throw new Error(`沒有 ${kind} 的範例`);
  return hit[1];
};
const render = (decision: DecisionRequest) =>
  renderToString(
    createSSRApp(DecisionPanel, {
      decision,
      offset: 0,
      paused: false,
      online: true,
      proxy: null,
      submit: () => Promise.resolve(null),
    }),
  );
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

describe('P2-09 決策面板', () => {
  it.each(DecisionKindSchema.options)('A1 %s 顯示標題、問題與伺服器給的全部選項', async (kind) => {
    const d = fixture(kind);
    const html = await render(d);
    expect(html).toContain(t.decisionTitle(kind));
    expect(html).toContain(d.prompt);
    expect(d.options.length).toBeGreaterThan(0);
    // 偷看的決策點開前不顯示牌名（P2-10），多一顆「點一下看牌」與確認
    for (const o of d.options)
      if (d.peek) expect(html).not.toContain(o.label);
      else expect(html).toContain(o.label);
    const single = !d.peek && d.pick.min === 1 && d.pick.max === 1;
    const extra = (single ? 0 : 1) + (d.peek ? 1 : 0);
    expect(buttons(html)).toHaveLength(d.options.length + extra);
  });

  it('A1 高代價選項要長按；未知的 kind 顯示通用清單', async () => {
    expect(await render(fixture('BUY_TAVERN'))).toContain(t.holdHint);
    const unknown = { ...fixture('BUY_TAVERN'), kind: 'NEW_KIND' as DecisionRequest['kind'] };
    const html = await render(unknown);
    expect(html).toContain(t.decisionTitle('NEW_KIND'));
    expect(html).toContain('不買');
  });

  it('A2 選項數為 0 顯示「無可選項」，只能確認', async () => {
    const html = await render({ ...fixture('CHOOSE_TARGET_PLAYER'), options: [] });
    expect(html).toContain('無可選項');
    expect(buttons(html)).toHaveLength(1);
    expect(html).toContain(t.submitChoice);
    expect(buttons(html)[0]).not.toContain('disabled');
  });

  it('A4 倒數歸零顯示「已由系統代行」並停用；還有時間時顯示秒數', async () => {
    const d = fixture('BUY_TAVERN');
    const late = await render({ ...d, endsAt: Date.now() - 1 });
    expect(late).toContain('已由系統代行');
    for (const b of buttons(late)) expect(b).toContain('disabled');
    const early = await render({ ...d, endsAt: Date.now() + 29_500 });
    expect(early).toContain(t.secondsLeft(30));
    expect(early).not.toContain('已由系統代行');
  });
});
