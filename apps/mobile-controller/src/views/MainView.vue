<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PlayerPublic, PrivateView, PublicGameView, PublicView } from '@tavern/protocol';
import { mobileStrings as t, strings } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import AppIcon from './AppIcon.vue';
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
import PlayerHead from './PlayerHead.vue';
import SheetPanel from './SheetPanel.vue';

const props = defineProps<{
  view: PublicView;
  game: PublicGameView;
  me: PrivateView;
  player: PlayerPublic;
}>();
const emit = defineEmits<{ role: [] }>();

const TABS = ['action', 'hand', 'info'] as const;
const TAB_ICON = { action: 'die', hand: 'cards', info: 'eye' } as const;
const tab = ref<(typeof TABS)[number]>('action');
/** 自己是對決當事人或裁決者：行動分頁改放對決，並自動切過去 */
const dueling = computed(() => {
  const d = props.game.duel;
  if (!d || d.stage === 'DONE' || props.me.available) return false;
  return (
    [d.attackerId, d.defenderId].includes(props.me.playerId) ||
    props.me.duelVerdict?.duelId === d.duelId
  );
});
watch(dueling, (on) => on && (tab.value = 'action'));
/** 現在能用的手牌張數（伺服器判斷） */
const usable = computed(() => {
  const a = props.view.paused || net.conn !== 'connected' ? null : props.me.available;
  return a ? [...a.items, ...a.majors].filter((x) => x.usable).length : 0;
});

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
  <PlayerHead :player="player">
    <MuteButton v-if="me.isHost" />
    <button class="icon-btn" :aria-label="t.menu" @click="openSettings">
      <AppIcon name="gear" />
    </button>
    <template #note>
      <p v-if="net.conn !== 'connected'" role="status" class="text-warn text-sm">
        {{ strings[net.conn] }}
      </p>
    </template>
  </PlayerHead>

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
    <DuelPanel v-if="tab === 'action' && dueling" :game="game" :me="me" :paused="view.paused" />
    <ActionTab
      v-else-if="tab === 'action'"
      :view="view"
      :game="game"
      :me="me"
      @hand="tab = 'hand'"
    />
    <HandTab v-else-if="tab === 'hand'" :me="me" :role-id="player.roleId" :paused="view.paused" />
    <InfoTab v-else :game="game" :me="player" :public-log="view.log" :private-log="me.log" />
  </main>

  <nav class="tabs" role="tablist">
    <button v-for="id in TABS" :key="id" role="tab" :aria-selected="tab === id" @click="tab = id">
      <span class="relative">
        <AppIcon :name="TAB_ICON[id]" :size="26" />
        <span v-if="id === 'hand' && usable" class="badge" aria-hidden="true">{{ usable }}</span>
      </span>
      {{ t.tabs[id] }}
    </button>
  </nav>

  <SheetPanel v-if="settings" :title="t.menu" @close="settings = false">
    <button class="menu-row" @click="emit('role')">{{ t.myRole }}</button>
    <button v-if="me.isHost" class="menu-row" @click="undo">{{ t.undo }}</button>
    <p v-if="message" role="status" class="text-warn text-sm">{{ message }}</p>
    <DataMenu :is-host="me.isHost" />
    <HostControls v-if="me.isHost && view.phase === 'IN_GAME'" @done="settings = false" />
    <HostTakeover v-if="me.isHost" :players="game.players" :my-id="me.playerId" />
    <!-- 放最後：少用，不要把房主操作擠出畫面 -->
    <BugReport />
    <AudioMenu :is-host="me.isHost" />
  </SheetPanel>
</template>
