<script setup lang="ts">
import { computed, ref } from 'vue';
import { itemTemplate, ROLE_BY_ID } from '@tavern/catalog';
import type { PlayerAction, PrivateView, PublicGameView, PublicView } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import rose from '../assets/rose.svg';
import AppIcon from './AppIcon.vue';
import CardArt from './CardArt.vue';
import HoldButton from './HoldButton.vue';
import ReactionList from './ReactionList.vue';
import RolePortrait from './RolePortrait.vue';

const props = defineProps<{ view: PublicView; game: PublicGameView; me: PrivateView }>();
const emit = defineEmits<{ hand: [] }>();
const find = (id: string) => props.game.players.find((p) => p.id === id);
const nameOf = (id: string) => find(id)?.nickname ?? '';

const over = computed(() => props.view.phase === 'GAME_OVER');
const owner = computed(() => find(props.game.turnOwnerId));
const myRole = computed(() => find(props.me.playerId)?.roleId);
/** 能不能按只看伺服器給的可用動作；暫停或斷線時一律停用 */
const can = computed(() =>
  props.view.paused || net.conn !== 'connected' ? null : props.me.available,
);
/** 現在能用的道具（伺服器判斷），提醒玩家去手牌分頁 */
const usableItems = computed(() =>
  props.me.items.filter((i) => can.value?.items.find((x) => x.instanceId === i.instanceId)?.usable),
);
const usableNames = computed(() => usableItems.value.map((i) => itemTemplate(i.templateId).name));
const step = computed(() => {
  const a = props.me.available;
  if (a) return a.canRoll ? t.stepBefore : t.stepAfter;
  return props.game.waiting.kind === 'FREE_ACTION' ? t.stepFree : t.stepWait;
});
const title = computed(() => {
  if (over.value) return t.gameOver;
  if (props.view.paused) return t.paused;
  return props.me.available ? t.yourTurn : t.turnOf(owner.value?.nickname ?? '');
});
/** 正在等什麼；私下決策只說「命運流轉中」，不透露是誰（規格書 §6.7） */
const waiting = computed(() => {
  const w = props.game.waiting;
  if (over.value) return t.winners((props.game.result?.winnerIds ?? []).map(nameOf));
  if (props.me.available) return props.me.available.canRoll ? t.hintBeforeRoll : t.hintAfterRoll;
  switch (w.kind) {
    case 'FREE_ACTION':
      return t.waitFor(nameOf(w.playerId));
    case 'DECISION':
      return w.playerId === props.me.playerId ? w.prompt : t.waitFor(nameOf(w.playerId));
    case 'FATE_FLOWING':
      return t.waitFate;
    case 'DUEL':
      return t.waitDuel;
    default:
      return t.waitNone;
  }
});
const duel = computed(() => {
  const d = props.game.duel;
  return d ? t.duelVs(nameOf(d.attackerId), nameOf(d.defenderId), d.minigameTitle) : '';
});

const error = ref('');
const busy = ref(false);
/** 結算後由房主決定下一步 */
async function after(event: 'C2S_HOST_START_GAME' | 'C2S_HOST_RETURN_LOBBY') {
  if (busy.value) return;
  busy.value = true;
  error.value = (await send(event, {})) ?? '';
  busy.value = false;
}
async function act(action: PlayerAction) {
  if (busy.value) return;
  busy.value = true;
  error.value = (await send('C2S_ACTION', action)) ?? '';
  busy.value = false;
}
</script>

<template>
  <div class="relative flex w-full flex-1 flex-col gap-4 py-5" data-sound>
    <img
      v-if="me.available && !over"
      :src="rose"
      alt=""
      class="pointer-events-none absolute top-[44%] left-1/2 size-80 max-w-none -translate-1/2 opacity-10"
    />
    <div
      class="relative flex w-full flex-col items-center gap-2.5 text-center"
      :class="{ 'my-auto': me.available || over }"
    >
      <p v-if="!over" class="text-muted text-sm tracking-[0.2em]">
        {{ t.roundStep(game.round, step) }}
      </p>
      <RolePortrait
        v-if="owner?.roleId && !me.available && !over"
        :role-id="owner.roleId"
        class="size-22 border-3 text-4xl"
      />
      <p v-if="game.isFinalRound && !over" class="text-warn text-sm">{{ t.finalRound }}</p>
      <h2
        class="max-w-full break-words"
        :class="me.available ? 'foil text-[40px] leading-14 tracking-widest' : 'text-2xl font-bold'"
      >
        {{ title }}
      </h2>
      <p v-if="duel" class="text-soft">{{ duel }}</p>
      <p class="text-soft">{{ waiting }}</p>
      <p v-if="game.nextPlayerId === me.playerId && !over" class="text-focus">{{ t.youAreNext }}</p>
    </div>

    <ReactionList v-if="!me.available && !over" :me="me" :disabled="!!view.paused" />

    <div
      class="relative flex w-full flex-col items-center gap-3 text-center"
      :class="me.available || over ? 'mb-auto' : 'mt-auto'"
    >
      <template v-if="!over">
        <HoldButton
          v-if="me.available?.canEndTurn"
          class="btn-gem"
          :disabled="!can || busy"
          @confirm="act({ type: 'END_TURN' })"
        >
          {{ t.endTurn }}
        </HoldButton>
        <button
          v-else
          class="btn-gem"
          :disabled="!can?.canRoll || busy"
          @click="act({ type: 'ROLL' })"
        >
          <AppIcon name="die" />
          {{ t.roll }}
        </button>
        <template v-if="myRole">
          <HoldButton
            class="btn-out py-1"
            :disabled="!can?.skill.usable || busy"
            @confirm="act({ type: 'USE_SKILL' })"
          >
            {{ t.useSkill(ROLE_BY_ID[myRole].skill.name) }}
          </HoldButton>
          <p v-if="me.available?.skill.reason" class="text-muted text-sm">
            {{ me.available.skill.reason }}
          </p>
        </template>
      </template>
      <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
      <template v-if="over && me.isHost">
        <button class="btn-gem" :disabled="busy" @click="after('C2S_HOST_START_GAME')">
          {{ t.playAgain }}
        </button>
        <button class="link" :disabled="busy" @click="after('C2S_HOST_RETURN_LOBBY')">
          {{ t.backToLobby }}
        </button>
      </template>
    </div>

    <button
      v-if="usableItems[0]"
      class="note thumb border-focus relative flex min-h-11 w-full items-center gap-3 text-left"
      :aria-label="t.usableItems(usableNames)"
      @click="emit('hand')"
    >
      <span class="flex-none"><CardArt :id="usableItems[0].templateId" /></span>
      <span class="min-w-0 flex-1 leading-6">
        {{ t.names(usableNames) }}
        <span class="text-focus">{{ t.usableNow }}</span>
      </span>
      <span class="text-soft flex-none text-sm">{{ t.goHand }}</span>
      <AppIcon name="next" :size="18" />
    </button>
  </div>
</template>
