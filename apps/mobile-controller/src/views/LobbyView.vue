<script setup lang="ts">
import { computed, ref, type VNode } from 'vue';
import { MINIGAMES, ROLE_BY_ID } from '@tavern/catalog';
import type { LobbySeat, PrivateView, PublicView } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import { initial } from '../placeholders.ts';
import AudioMenu from './AudioMenu.vue';
import DataMenu from './DataMenu.vue';
import HostSettings from './HostSettings.vue';
import PickRole from './PickRole.vue';
import StepBars from './StepBars.vue';

const MAX_SEATS = 6;
/** 通訊合約的暱稱上限 */
const NAME_MAX = 12;
const props = defineProps<{ lobby: NonNullable<PublicView['lobby']>; me: PrivateView }>();
const error = ref('');
const panel = ref<'settings' | 'pick' | null>(null);
const rules = computed(() => net.view?.houseRules);
const mine = computed(() => props.lobby.seats.find((s) => s.playerId === props.me.playerId));
const summary = computed(() =>
  rules.value
    ? t.rulesSummary(
        t.theme[rules.value.penaltyTheme],
        rules.value.decisionTimeoutSec,
        MINIGAMES.length - (rules.value.disabledMinigames?.length ?? 0),
      )
    : '',
);
const sober = computed(() => {
  const theme = rules.value?.penaltyTheme;
  return theme && theme !== 'ALCOHOL_STANDARD' ? t.soberNote[theme] : '';
});
const picking = computed(() => rules.value?.roleMode === 'PICK');
const status = (s: LobbySeat) => {
  if (!s.connected) return t.offline;
  if (!picking.value) return t.ready;
  return s.pickedRole ? ROLE_BY_ID[s.pickedRole].name : t.picking;
};

const naming = ref<string | null>(null);
async function rename() {
  error.value = (await send('C2S_RENAME', { nickname: naming.value ?? '' })) ?? '';
  if (!error.value) naming.value = null;
}

async function start() {
  error.value = (await send('C2S_HOST_START_GAME', {})) ?? '';
}
</script>

<template>
  <HostSettings
    v-if="panel === 'settings' && me.isHost && rules"
    :rules="rules"
    :seats="lobby.seats"
    :my-id="me.playerId"
    @close="panel = null"
  />
  <PickRole
    v-else-if="panel === 'pick' && picking"
    :seats="lobby.seats"
    :my-id="me.playerId"
    @close="panel = null"
  />
  <main v-else class="page">
    <h2 class="title">{{ t.lobbyTitle }}</h2>
    <StepBars :at="picking ? 3 : 2" :of="picking ? 3 : 2" />
    <div v-if="mine" class="flex flex-col items-center gap-2 text-center">
      <span class="avatar size-20 text-4xl" aria-hidden="true">{{ initial(mine.nickname) }}</span>
      <strong v-if="naming === null" class="text-xl">{{ mine.nickname }}</strong>
      <form v-else class="flex w-full gap-2" @submit.prevent="rename">
        <input
          v-model="naming"
          class="field min-w-0 flex-1 px-4 text-lg"
          :aria-label="t.nickname"
          :maxlength="NAME_MAX"
          autocomplete="off"
          @vue:mounted="({ el }: VNode) => (el as HTMLInputElement).focus()"
        />
        <button type="button" class="btn" @click="naming = null">{{ t.cancel }}</button>
        <button class="btn text-focus" :disabled="!naming.trim()">{{ t.save }}</button>
      </form>
      <p class="text-soft text-sm">
        {{ picking ? t.lobbyPick : t.lobbyRandom }}
      </p>
      <button v-if="picking" class="btn" @click="panel = 'pick'">
        {{ mine.pickedRole ? t.changeRole(ROLE_BY_ID[mine.pickedRole].name) : t.pickRole }}
      </button>
    </div>

    <h3 class="title title-sm">{{ t.joined(lobby.seats.length, MAX_SEATS) }}</h3>
    <ul>
      <li v-for="s in lobby.seats" :key="s.playerId" class="row">
        <span class="avatar size-10" aria-hidden="true">{{ initial(s.nickname) }}</span>
        <span class="min-w-0 flex-1 break-words">
          {{ s.playerId === me.playerId ? t.you(s.nickname) : s.nickname }}
          <small v-if="s.isHost" class="text-gold text-sm">{{ t.host }}</small>
        </span>
        <span class="text-sm" :class="s.connected ? 'text-ready' : 'text-muted'">
          {{ status(s) }}
        </span>
      </li>
    </ul>

    <h3 class="title title-sm">{{ t.rulesTitle }}</h3>
    <p class="text-soft text-sm leading-6">{{ summary }}</p>
    <p v-if="sober" class="text-sm leading-6">{{ sober }}</p>

    <p v-if="me.host?.noAlcohol" class="text-warn text-sm leading-6" role="status">
      {{ t.noAlcoholFrom(t.names(me.host.noAlcohol)) }}
    </p>
    <button v-if="me.isHost" class="btn-out self-center" @click="panel = 'settings'">
      {{ t.settings }}
    </button>
    <p v-if="me.isHost && net.view?.storageWarning" class="text-warn" role="status">
      {{ t.storageWarning[net.view.storageWarning] }}
    </p>
    <DataMenu :is-host="me.isHost" />
    <AudioMenu :is-host="me.isHost" />

    <div class="actions">
      <template v-if="me.isHost">
        <button class="btn-gem" :disabled="!lobby.canStart" @click="start">{{ t.start }}</button>
        <p v-if="lobby.startBlockReason" class="text-warn">{{ lobby.startBlockReason }}</p>
      </template>
      <p v-else class="text-muted">{{ t.lookUp }}</p>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <button v-if="naming === null && mine" class="link" @click="naming = mine.nickname">
        {{ t.rename }}
      </button>
    </div>
  </main>
</template>
