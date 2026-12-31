<script setup lang="ts">
import { computed, ref } from 'vue';
import { MINIGAMES } from '@tavern/catalog';
import type { C2SPayload, HouseRulesConfig, LobbySeat } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';
import AppIcon from './AppIcon.vue';
import MinigameSettings from './MinigameSettings.vue';

const props = defineProps<{ rules: HouseRulesConfig; seats: LobbySeat[]; myId: string }>();
const emit = defineEmits<{ close: [] }>();

type Change = Partial<HouseRulesConfig>;
const groups = computed(() => [
  {
    label: t.penaltyMode,
    note: '',
    options: (['ALCOHOL_STANDARD', 'NON_ALCOHOL_PARTY', 'PURE_BOARDGAME'] as const).map((v) => ({
      text: t.theme[v],
      sub: t.themeSub[v],
      on: props.rules.penaltyTheme === v,
      change: { penaltyTheme: v } as Change,
    })),
  },
  {
    label: t.timeout,
    note: t.timeoutNote,
    options: ([20, 30, 45] as const).map((v) => ({
      text: t.seconds(v),
      sub: '',
      on: props.rules.decisionTimeoutSec === v,
      change: { decisionTimeoutSec: v } as Change,
    })),
  },
  {
    label: t.roleMode,
    note: '',
    options: (['RANDOM', 'PICK'] as const).map((v) => ({
      text: t.roleModes[v],
      sub: t.roleModeSub[v],
      on: props.rules.roleMode === v,
      change: { roleMode: v } as Change,
    })),
  },
]);
/** 可以轉讓或請離的座位；暫代房主也不能動原房主（伺服器會再檢查） */
const others = computed(() => props.seats.filter((s) => s.playerId !== props.myId && !s.isHost));

const editingGames = ref(false);
const confirming = ref<{ kind: 'kick' | 'transfer'; id: string } | null>(null);
const error = ref('');
/** 等伺服器回覆前不送下一筆：整份房規一起送，連按會用舊值蓋掉前一筆 */
const busy = ref(false);

async function update(payload: C2SPayload<'C2S_HOST_UPDATE_LOBBY'>) {
  if (busy.value) return;
  busy.value = true;
  error.value = (await send('C2S_HOST_UPDATE_LOBBY', payload)) ?? '';
  busy.value = false;
}
async function confirmSeat() {
  const c = confirming.value;
  confirming.value = null;
  if (c) await update(c.kind === 'kick' ? { kickPlayerId: c.id } : { transferHostTo: c.id });
}
</script>

<template>
  <MinigameSettings v-if="editingGames" :rules="rules" @close="editingGames = false" />
  <main v-else class="page">
    <h2 class="title">{{ t.settings }}</h2>
    <div v-for="g in groups" :key="g.label" role="group" :aria-label="g.label" class="text-sm">
      <p class="text-muted mb-2">{{ g.label }}</p>
      <div class="segments">
        <button
          v-for="o in g.options"
          :key="o.text"
          :aria-pressed="o.on"
          @click="update({ houseRules: { ...rules, ...o.change } })"
        >
          <span class="text-base">{{ o.text }}</span>
          <span v-if="o.sub" class="text-muted">{{ o.sub }}</span>
        </button>
      </div>
      <p v-if="g.note" class="text-muted mt-2">{{ g.note }}</p>
    </div>

    <button class="row justify-between" @click="editingGames = true">
      <span>{{ t.minigames }}</span>
      <span class="text-soft flex items-center gap-1.5 text-sm">
        {{ t.minigameCount(MINIGAMES.length - (rules.disabledMinigames?.length ?? 0)) }}
        <AppIcon name="next" :size="18" />
      </span>
    </button>

    <template v-if="others.length">
      <h3 class="title title-sm">{{ t.seats }}</h3>
      <ul>
        <li v-for="s in others" :key="s.playerId" class="row flex-wrap">
          <span class="min-w-0 flex-1 break-words">{{ s.nickname }}</span>
          <template v-if="confirming?.id !== s.playerId">
            <button class="btn" @click="confirming = { kind: 'transfer', id: s.playerId }">
              {{ t.transfer }}
            </button>
            <button class="btn text-danger" @click="confirming = { kind: 'kick', id: s.playerId }">
              {{ t.kick }}
            </button>
          </template>
          <template v-else>
            <span class="text-warn w-full text-sm">{{ t.confirmText[confirming.kind] }}</span>
            <button class="btn flex-1" @click="confirming = null">{{ t.cancel }}</button>
            <button class="btn text-focus flex-1" @click="confirmSeat">{{ t.confirm }}</button>
          </template>
        </li>
      </ul>
    </template>

    <div class="actions">
      <button class="btn-gem" @click="emit('close')">{{ t.backToLobby }}</button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
    </div>
  </main>
</template>
