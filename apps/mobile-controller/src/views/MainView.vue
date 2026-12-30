<script setup lang="ts">
import { computed, ref } from 'vue';
import { ROLE_BY_ID } from '@tavern/catalog';
import type { PlayerPublic, PrivateView, PublicGameView, PublicView } from '@tavern/protocol';
import { mobileStrings as t, strings } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import { initial, roleFrame } from '../placeholders.ts';
import RoleAvatar from './RoleAvatar.vue';
import ActionTab from './ActionTab.vue';
import BugReport from './BugReport.vue';
import AudioMenu from './AudioMenu.vue';
import DataMenu from './DataMenu.vue';
import DuelPanel from './DuelPanel.vue';
import HandTab from './HandTab.vue';
import HostControls from './HostControls.vue';
import MuteButton from './MuteButton.vue';
import HostTakeover from './HostTakeover.vue';
import InfoTab from './InfoTab.vue';
import SheetPanel from './SheetPanel.vue';

const props = defineProps<{
  view: PublicView;
  game: PublicGameView;
  me: PrivateView;
  player: PlayerPublic;
}>();
const emit = defineEmits<{ role: [] }>();

const TABS = ['action', 'hand', 'info'] as const;
const tab = ref<(typeof TABS)[number]>('action');
const stats = computed(() => {
  const p = props.player;
  return [
    p.isGhost
      ? { label: t.soulFire, value: p.soulFire, max: '', color: 'text-ready' }
      : { label: t.statHp, value: p.hp, max: t.ofMax(p.maxHp), color: '' },
    { label: t.statDrunk, value: p.drunk, max: '', color: 'text-warn' },
    { label: t.statCrystal, value: p.crystals, max: '', color: 'text-crystal' },
  ];
});
const subtitle = computed(() =>
  [
    t.seat(props.player.seatIndex + 1),
    props.player.roleId ? ROLE_BY_ID[props.player.roleId].name : '',
    props.player.isGhost ? t.ghost : '',
    ...props.player.statuses.map((s) => s.label),
  ]
    .filter(Boolean)
    .join('・'),
);

const settings = ref(false);
const message = ref('');
function openSettings() {
  message.value = '';
  settings.value = true;
}
async function undo() {
  message.value = (await send('C2S_HOST_UNDO', {})) ?? t.undoSent;
}
const answerError = ref('');
async function answer(requestId: string, accept: boolean) {
  answerError.value = (await send('C2S_UNDO_RESPONSE', { requestId, accept })) ?? '';
}
</script>

<template>
  <header class="border-line border-b py-2">
    <div class="flex items-center gap-3">
      <span
        v-if="player.roleId"
        class="avatar size-12 text-2xl"
        :style="roleFrame(player.roleId)"
        aria-hidden="true"
      >
        {{ initial(ROLE_BY_ID[player.roleId].name) }}
        <RoleAvatar :role-id="player.roleId" />
      </span>
      <div class="min-w-0 flex-1">
        <h1 class="text-xl break-words">{{ player.nickname }}</h1>
        <p class="text-gold text-sm">{{ subtitle }}</p>
      </div>
      <MuteButton v-if="me.isHost" />
      <button class="btn" @click="openSettings">{{ t.menu }}</button>
    </div>
    <p v-if="net.conn !== 'connected'" role="status" class="text-warn text-sm">
      {{ strings[net.conn] }}
    </p>
    <dl class="mt-2 grid grid-cols-3 gap-2">
      <div v-for="s in stats" :key="s.label" class="bg-panel/40 px-3 py-1">
        <dt class="text-muted text-sm">{{ s.label }}</dt>
        <dd class="text-3xl" :class="s.color">
          {{ s.value }}<small class="text-muted text-sm">{{ s.max }}</small>
        </dd>
      </div>
    </dl>
  </header>

  <div v-if="me.undoRequest" role="alertdialog" :aria-label="t.undo" class="note mt-2">
    <p>{{ t.undoAsk(me.undoRequest.actionText) }}</p>
    <div class="mt-2 flex gap-2">
      <button class="btn flex-1" @click="answer(me.undoRequest.requestId, false)">
        {{ t.refuse }}
      </button>
      <button class="btn text-focus flex-1" @click="answer(me.undoRequest.requestId, true)">
        {{ t.accept }}
      </button>
    </div>
    <p v-if="answerError" role="alert" class="text-danger text-sm">{{ answerError }}</p>
  </div>

  <main class="flex flex-1 flex-col">
    <DuelPanel :game="game" :me="me" :paused="view.paused" />
    <ActionTab v-if="tab === 'action'" :view="view" :game="game" :me="me" @hand="tab = 'hand'" />
    <HandTab v-else-if="tab === 'hand'" :me="me" :paused="view.paused" />
    <InfoTab v-else :game="game" :me="player" :public-log="view.log" :private-log="me.log" />
  </main>

  <nav class="tabs" role="tablist">
    <button v-for="id in TABS" :key="id" role="tab" :aria-selected="tab === id" @click="tab = id">
      {{ t.tabs[id] }}
    </button>
  </nav>

  <SheetPanel v-if="settings" :title="t.menu" @close="settings = false">
    <button class="row w-full" @click="emit('role')">{{ t.myRole }}</button>
    <button v-if="me.isHost" class="row w-full" @click="undo">{{ t.undo }}</button>
    <p v-if="message" role="status" class="text-warn text-sm">{{ message }}</p>
    <DataMenu :is-host="me.isHost" />
    <HostControls v-if="me.isHost && view.phase === 'IN_GAME'" @done="settings = false" />
    <HostTakeover v-if="me.isHost" :players="game.players" :my-id="me.playerId" />
    <!-- 放最後：少用，不要把房主操作擠出畫面 -->
    <BugReport />
    <AudioMenu :is-host="me.isHost" />
  </SheetPanel>
</template>
