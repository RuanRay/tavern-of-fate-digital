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

/** 對決（規格書 §10）：當事人看規則、回報、開杯；裁決者看雙方回報並裁決。旁觀者不顯示 */
const props = defineProps<{ game: PublicGameView; me: PrivateView; paused: boolean }>();

const nameOf = (id: string) => props.game.players.find((p) => p.id === id)?.nickname ?? '';
const duel = computed(() => props.game.duel);
const side = computed(() => {
  const d = duel.value;
  if (d?.attackerId === props.me.playerId) return 'attacker';
  return d?.defenderId === props.me.playerId ? 'defender' : null;
});
const verdict = computed(() =>
  props.me.duelVerdict?.duelId === duel.value?.duelId ? props.me.duelVerdict : null,
);
/** 回報按鈕：畫面寫「我／對方」，送出的是攻守方 */
const choices = computed<{ label: string; winner: DuelReport }[]>(() => {
  const mine = side.value === 'attacker' ? 'ATTACKER' : 'DEFENDER';
  return [
    { label: t.iWin, winner: mine },
    { label: t.theyWin, winner: mine === 'ATTACKER' ? 'DEFENDER' : 'ATTACKER' },
    { label: t.tie, winner: 'TIE' },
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
  <section v-if="duel && (side || verdict)" class="note mt-2 flex flex-col gap-3" data-sound>
    <template v-if="side">
      <h2 class="text-focus text-xl font-bold">{{ duel.minigameTitle || t.duelPicking }}</h2>
      <p v-if="duel.minigameRules" class="leading-7">{{ duel.minigameRules }}</p>

      <p v-if="me.liarDie !== null && !duel.dice" class="text-center">
        {{ t.yourDie }}
        <strong class="text-focus block text-5xl" data-testid="liar-die">{{ me.liarDie }}</strong>
      </p>
      <p v-if="duel.dice" class="text-center">
        {{ t.diceOf(nameOf(duel.attackerId), duel.dice.attacker) }}<br />
        {{ t.diceOf(nameOf(duel.defenderId), duel.dice.defender) }}
      </p>
      <HoldButton
        v-if="me.liarDie !== null && !duel.dice"
        class="btn"
        :disabled="off"
        @confirm="act('C2S_DUEL_OPEN_CUPS', { duelId: duel.duelId })"
      >
        {{ t.openCups }}
      </HoldButton>

      <template v-if="duel.stage === 'REPORT'">
        <p v-if="duel.reported[side]" role="status" class="text-warn">{{ t.reportSent }}</p>
        <button
          v-for="c in choices"
          :key="c.winner"
          class="choice text-center"
          :disabled="off"
          @click="act('C2S_DUEL_REPORT', { duelId: duel.duelId, winner: c.winner })"
        >
          {{ c.label }}
        </button>
      </template>
      <p v-else-if="duel.stage === 'VERDICT' && !verdict" role="status" class="text-warn">
        {{ t.waitVerdict }}
      </p>
    </template>

    <template v-if="verdict">
      <h2 class="text-focus text-xl font-bold">{{ t.verdictTitle }}</h2>
      <p>{{ t.reportOf(nameOf(verdict.attackerId), reportText(verdict.reports?.attacker)) }}</p>
      <p>{{ t.reportOf(nameOf(verdict.defenderId), reportText(verdict.reports?.defender)) }}</p>
      <HoldButton
        v-for="[winner, label] in [
          ['ATTACKER', t.wins(nameOf(verdict.attackerId))],
          ['DEFENDER', t.wins(nameOf(verdict.defenderId))],
          ['REMATCH', t.rematch],
        ] as const"
        :key="winner"
        class="btn"
        :disabled="off"
        @confirm="act('C2S_HOST_DUEL_VERDICT', { duelId: verdict.duelId, winner })"
      >
        {{ label }}
      </HoldButton>
    </template>
    <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  </section>
</template>
