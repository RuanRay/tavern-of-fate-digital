<script setup lang="ts">
import { computed, ref } from 'vue';
import type {
  C2SEventName,
  C2SPayload,
  DuelReport,
  PrivateView,
  PublicGameView,
} from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import HoldButton from './HoldButton.vue';
import RolePortrait from './RolePortrait.vue';

/** 對決（規格書 §10）：當事人看規則、回報、開杯；裁決者看雙方回報並裁決。旁觀者不顯示 */
const props = defineProps<{ game: PublicGameView; me: PrivateView; paused: boolean }>();

const find = (id: string) => props.game.players.find((p) => p.id === id);
const nameOf = (id: string) => find(id)?.nickname ?? '';
const duel = computed(() => props.game.duel);
const side = computed(() => {
  const d = duel.value;
  if (d?.attackerId === props.me.playerId) return 'attacker';
  return d?.defenderId === props.me.playerId ? 'defender' : null;
});
const verdict = computed(() =>
  props.me.duelVerdict?.duelId === duel.value?.duelId ? props.me.duelVerdict : null,
);
const pair = computed(() =>
  duel.value ? [duel.value.attackerId, duel.value.defenderId].map(find) : [],
);
/** 主按鈕、外框按鈕、文字連結依序 */
const LOOK = ['btn-gem', 'btn-out', 'link'];
/** 回報按鈕：畫面寫「我／對方」，送出的是攻守方 */
const choices = computed<{ label: string; winner: DuelReport }[]>(() => {
  const mine = side.value === 'attacker' ? 'ATTACKER' : 'DEFENDER';
  return [
    { label: t.iWin, winner: mine },
    { label: t.theyWin, winner: mine === 'ATTACKER' ? 'DEFENDER' : 'ATTACKER' },
    { label: t.tieAgain, winner: 'TIE' },
  ];
});
const reportText = (w: DuelReport | null | undefined) => {
  const v = verdict.value;
  if (!v || !w) return t.noReport;
  return w === 'TIE' ? t.tie : t.wins(nameOf(w === 'ATTACKER' ? v.attackerId : v.defenderId));
};

const busy = ref(false);
const error = ref('');
const off = computed(() => busy.value || props.paused || net.conn !== 'connected');
async function act<E extends C2SEventName>(event: E, payload: C2SPayload<E>) {
  if (off.value) return;
  busy.value = true;
  error.value = (await send(event, payload)) ?? '';
  busy.value = false;
}
</script>

<template>
  <section
    v-if="duel && (side || verdict)"
    class="flex flex-1 flex-col gap-3 py-4 text-center"
    data-sound
  >
    <div class="flex items-start justify-center gap-4">
      <template v-for="(p, i) in pair" :key="i">
        <span v-if="i" class="foil mt-4 flex-none text-[28px]" aria-hidden="true">{{
          t.duel
        }}</span>
        <span class="flex w-24 min-w-0 flex-col items-center gap-1 text-sm">
          <RolePortrait v-if="p?.roleId" :role-id="p.roleId" class="size-17 border-3 text-3xl" />
          <span class="max-w-full break-words">{{ p?.nickname }}</span>
        </span>
      </template>
    </div>
    <template v-if="side">
      <p class="text-soft text-sm">{{ t.duelSide[side] }}</p>
      <div class="frame parchment text-left">
        <p v-if="duel.minigame" class="text-sm text-[#6b430e]">{{ t.gameNo(duel.minigame) }}</p>
        <h2 class="text-2xl leading-9 font-bold">{{ duel.minigameTitle || t.duelPicking }}</h2>
        <p v-if="duel.minigameRules" class="leading-7">{{ duel.minigameRules }}</p>
      </div>
      <p v-if="duel.stakes" class="text-soft text-left text-sm leading-6">{{ duel.stakes }}</p>

      <p v-if="me.liarDie !== null && !duel.dice">
        {{ t.yourDie }}
        <strong class="text-focus block text-5xl" data-testid="liar-die">{{ me.liarDie }}</strong>
      </p>
      <p v-if="duel.dice">
        {{ t.diceOf(nameOf(duel.attackerId), duel.dice.attacker) }}<br />
        {{ t.diceOf(nameOf(duel.defenderId), duel.dice.defender) }}
      </p>
      <HoldButton
        v-if="me.liarDie !== null && !duel.dice"
        class="btn-out self-center py-1"
        :disabled="off"
        @confirm="act('C2S_DUEL_OPEN_CUPS', { duelId: duel.duelId })"
      >
        {{ t.openCups }}
      </HoldButton>

      <div v-if="duel.stage === 'REPORT'" class="mt-auto flex flex-col items-center gap-2">
        <p v-if="duel.reported[side]" role="status" class="text-warn">{{ t.reportSent }}</p>
        <button
          v-for="(c, i) in choices"
          :key="c.winner"
          :class="LOOK[i]"
          :disabled="off"
          @click="act('C2S_DUEL_REPORT', { duelId: duel.duelId, winner: c.winner })"
        >
          {{ c.label }}
        </button>
      </div>
      <p v-else-if="duel.stage === 'VERDICT' && !verdict" role="status" class="text-warn">
        {{ t.waitVerdict }}
      </p>
    </template>

    <template v-if="verdict">
      <h2 class="title">{{ t.verdictTitle }}</h2>
      <div class="note text-left">
        <p>{{ t.reportOf(nameOf(verdict.attackerId), reportText(verdict.reports?.attacker)) }}</p>
        <p>{{ t.reportOf(nameOf(verdict.defenderId), reportText(verdict.reports?.defender)) }}</p>
      </div>
      <div class="mt-auto flex flex-col items-center gap-2">
        <HoldButton
          v-for="[winner, label] in [
            ['ATTACKER', t.wins(nameOf(verdict.attackerId))],
            ['DEFENDER', t.wins(nameOf(verdict.defenderId))],
            ['REMATCH', t.rematch],
          ] as const"
          :key="winner"
          class="btn-out py-1"
          :disabled="off"
          @confirm="act('C2S_HOST_DUEL_VERDICT', { duelId: verdict.duelId, winner })"
        >
          {{ label }}
        </HoldButton>
      </div>
    </template>
    <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  </section>
</template>
