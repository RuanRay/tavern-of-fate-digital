/**
 * 比對基準（擴充架構 E1）：固定種子跑完整對局，逐步比對狀態與事件的雜湊。
 * 重構規則程式（不改規則）時，這裡必須完全不變；規則真的改了才更新快照，並在 PR 說明是哪條規則。
 * 快照在本資料夾的 __snapshots__，屬於受保護路徑。
 */
import { describe, expect, it } from 'vitest';
import { ITEMS, MAJOR_TAROT, MINOR_TAROT } from '@tavern/catalog';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { makeRand, randomAction } from '../../src/bot.ts';
import { applyAction, createGame } from '../../src/engine.ts';

/** 53 位元字串雜湊（cyrb53），可以接續；只用來比對有沒有變，不作安全用途 */
class Hash {
  private a = 0xdeadbeef;
  private b = 0x41c6ce57;
  update(text: string): void {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      this.a = Math.imul(this.a ^ c, 2654435761);
      this.b = Math.imul(this.b ^ c, 1597334677);
    }
    this.a =
      Math.imul(this.a ^ (this.a >>> 16), 2246822507) ^
      Math.imul(this.b ^ (this.b >>> 13), 3266489909);
    this.b =
      Math.imul(this.b ^ (this.b >>> 16), 2246822507) ^
      Math.imul(this.a ^ (this.a >>> 13), 3266489909);
  }
  get hex(): string {
    return [this.a, this.b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
}

const usedItems = new Set<string>();
const drawnFaces = new Set<string>();
const usedSkills = new Set<string>();

/** 跑完一局；回傳步數、勝利方式與「每一步的狀態＋事件」雜湊 */
function replay(n: number, seed: number): string {
  let s = createGame({
    gameId: `golden-${n}-${seed}`,
    seed: [seed, seed * 7 + 1, seed * 13 + 3, n],
    players: Array.from({ length: n }, (_, i) => ({
      id: `p${i + 1}`,
      nickname: `玩家${i + 1}`,
      isHost: i === 0,
    })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });
  const rand = makeRand(seed * 10 + n);
  const hash = new Hash();
  hash.update(JSON.stringify(s));
  let steps = 0;
  for (; s.phase !== 'GAME_OVER'; steps++) {
    const a = randomAction(s, rand);
    if (!a) throw new Error(`第 ${steps} 步沒有合法動作`);
    if (a.type === 'PLAYER_ACTION' && a.action.type === 'USE_SKILL')
      usedSkills.add(s.players[a.playerId]?.roleId ?? '');
    const r = applyAction(s, a);
    if (r.error) throw new Error(`第 ${steps} 步被拒：${r.error}`);
    s = r.state;
    hash.update(JSON.stringify(s));
    hash.update(JSON.stringify(r.events));
    for (const e of r.events) {
      if (e.t === 'ITEM_USED') usedItems.add(e.templateId);
      if (e.t === 'TAROT') drawnFaces.add(`${e.templateId}:${e.orientation}`);
    }
  }
  return `${steps} 步 ${s.result?.victoryType ?? ''} ${hash.hex}`;
}

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

describe('比對基準：固定種子的完整對局', () => {
  it('3～6 人各 12 局逐步結果不變，且涵蓋所有牌面、道具與技能', { timeout: 120_000 }, () => {
    for (const n of [3, 4, 5, 6])
      expect(Object.fromEntries(SEEDS.map((k) => [`種子 ${k}`, replay(n, k)]))).toMatchSnapshot(
        `${n} 人`,
      );
    // 基準要有代表性：沒被用到的內容，重構時改壞了不會被發現
    const faces = [...MAJOR_TAROT, ...MINOR_TAROT].flatMap((t) => [
      `${t.templateId}:UPRIGHT`,
      `${t.templateId}:REVERSED`,
    ]);
    expect(faces.filter((x) => !drawnFaces.has(x))).toEqual([]);
    // 守護符文只有護送中的持有者被挑戰時能用，隨機對局很難遇到；由 rulings.test.ts 的情境測試涵蓋
    // 遺囑要持有者死亡時正好擁有酒館，這 48 局沒有遇到；同樣由 rulings.test.ts 涵蓋（RUL-12）
    expect(ITEMS.map((i) => i.templateId).filter((x) => !usedItems.has(x))).toEqual([
      'ITEM_31_GUARDIAN_RUNE',
      'ITEM_38_LAST_WILL',
    ]);
    // 遊俠的技能在抽小牌時發動，不是 USE_SKILL
    expect([...usedSkills].sort()).toEqual(['BARD', 'GAMBLER', 'MERCHANT', 'PRIEST', 'TEMPLAR']);
  });
});
