/** 賭場（設計文件「棋盤」賭場、規格書 §7.5） */
import { ask, defineOp, emit, opt, push } from '../kernel.ts';
import { mk, type CasinoFrame } from '../frames.ts';
import type { PlayerId } from '../state/types.ts';
import { P, clockwiseFrom, isAlive, nick } from '../util.ts';
import { diceStart, type DiceResult } from './dice.ts';
import { gainCrystals, loseCrystals } from './stats.ts';

defineOp<CasinoFrame>('CASINO', (s, f) => {
  const host = P(s, f.host);
  if (host.isGhost) return;
  if (f.stage === 0) {
    const max = Math.min(3, host.crystals);
    if (max < 1) return;
    const ans = ask(s, f, {
      responder: f.host,
      kind: 'CASINO_BET',
      prompt: '賭場：要押多少晶石開局？其他人只能跟同樣的金額',
      options: [
        opt('0', '不開局'),
        ...Array.from({ length: max }, (_, i) =>
          opt(String(i + 1), `押 ${i + 1}`, { costly: true }),
        ),
      ],
      defaultOptionId: '0',
    });
    if (!ans) return;
    const bet = Number(ans[0]);
    if (!bet) return;
    emit(s, { t: 'TEXT', text: `${host.nickname}在賭場押 ${bet} 晶石開局`, tone: 'INFO' });
    push(s, mk<CasinoFrame>('CASINO', { host: f.host, stage: 1, bet, idx: 0, joiners: [] }));
    return;
  }
  const bet = f.bet ?? 0;
  const others = clockwiseFrom(s, f.host, false).filter((x) => isAlive(s, x));
  if (f.stage === 1) {
    const idx = f.idx ?? 0;
    const pid = others[idx];
    if (!pid) {
      push(s, mk<CasinoFrame>('CASINO', { host: f.host, stage: 2, bet, joiners: f.joiners ?? [] }));
      return;
    }
    let joiners = f.joiners ?? [];
    if (P(s, pid).crystals >= bet) {
      const ans = ask(s, f, {
        responder: pid,
        kind: 'CASINO_BET',
        prompt: `${host.nickname}在賭場押 ${bet} 晶石，要跟注嗎？`,
        options: [opt('NO', '不跟'), opt('YES', `跟注 ${bet}`, { costly: true })],
        defaultOptionId: 'NO',
      });
      if (!ans) return;
      if (ans[0] === 'YES') joiners = [...joiners, pid];
    }
    push(s, mk<CasinoFrame>('CASINO', { host: f.host, stage: 1, bet, idx: idx + 1, joiners }));
    return;
  }
  if (f.stage === 2) {
    const joiners = f.joiners ?? [];
    if (joiners.length === 0) {
      emit(s, { t: 'TEXT', text: '沒有人跟注，退回押注', tone: 'INFO' });
      return;
    }
    const players = [f.host, ...joiners];
    for (const pid of players) loseCrystals(s, pid, bet);
    push(
      s,
      diceStart({
        purpose: 'CASINO',
        rollers: players.map((p) => ({ rollerId: p, moverId: p })),
        starter: f.host,
        comparison: true,
        then: mk<CasinoFrame>('CASINO', { host: f.host, stage: 3, bet, joiners }),
      }),
    );
    return;
  }
  const results = (f['results'] ?? []) as DiceResult[];
  const pot = bet * results.length;
  const best = Math.max(...results.map((r) => r.final));
  const winners = results.filter((r) => r.final === best).map((r) => r.moverId);
  const share = Math.floor(pot / winners.length);
  for (const w of winners) gainCrystals(s, w, share);
  const names = winners.map((w) => nick(s, w)).join('、');
  emit(s, {
    t: 'TEXT',
    text:
      winners.length > 1
        ? `賭場平手：${names}平分 ${share * winners.length}，餘數 ${pot - share * winners.length} 歸銀行`
        : `${names}贏得賭場 ${pot} 晶石`,
    tone: 'GOOD',
  });
});

export type { PlayerId };
