<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ROLE_BY_ID } from '@tavern/catalog';
import { mobileStrings as t, strings } from '@tavern/ui-tokens';
import { confirmAdult, net, reconnect, send, setRoleSeen } from './connection.ts';
import { play } from './sound.ts';
import { alertCues } from './sound-cues.ts';
import rose from './assets/rose.svg';
import MuteButton from './views/MuteButton.vue';
import DecisionPanel from './views/DecisionPanel.vue';
import EndCountdown from './views/EndCountdown.vue';
import JoinRequests from './views/JoinRequests.vue';
import JoinView from './views/JoinView.vue';
import LobbyView from './views/LobbyView.vue';
import MainView from './views/MainView.vue';
import PauseMask from './views/PauseMask.vue';
import ResumeSeats from './views/ResumeSeats.vue';
import RoleView from './views/RoleView.vue';

/** 剛斷線先轉黃（§12.5 階段 A），超過 3 秒才轉灰 */
const light = computed(() => {
  if (net.conn === 'connected') return 'bg-ready';
  return net.offlineLong ? 'bg-muted' : 'bg-focus';
});
const statLabel = {
  hp: t.statHp,
  drunk: t.statDrunk,
  crystals: t.statCrystal,
  soulFire: t.soulFire,
};
const phase = computed(() => net.view?.phase);
watch(
  () => net.view,
  (next, prev) => alertCues(prev ?? null, next ?? null, net.me?.playerId ?? '').forEach(play),
);
/** 喝酒模式才需要；無酒精模式不擋，由大廳說明（規格書 §19.2） */
const needAge = computed(
  () => net.view?.houseRules.penaltyTheme === 'ALCOHOL_STANDARD' && !net.adult,
);
const player = computed(() => net.view?.game?.players.find((p) => p.id === net.me?.playerId));
/** 看過自己的角色之後才進主畫面；主畫面有自己的頂部 */
const inMain = computed(
  () => !!net.me && !needAge.value && !!net.view?.game && !!player.value && net.roleSeen,
);
// 抽角色畫面可能捲到底部，不要把捲動位置帶進主畫面
watch(inMain, (value) => value && window.scrollTo(0, 0), { flush: 'post' });

/** 伺服器要我回答的決策；回答或逾時後，下一份投影就沒有它了 */
const decision = computed(() => {
  const d = net.view?.game && !needAge.value ? net.me?.decision : null;
  return d && d.decisionId !== net.closedDecision ? d : null;
});
const proxy = computed(() => {
  const d = decision.value;
  if (!d || d.subjectPlayerId === d.responderPlayerId) return null;
  // 反應道具一律問道具主人本人（規格書 §6.7），主體不同也不是代理
  if (d.kind === 'REACTION_ITEM_WINDOW') return null;
  const p = net.view?.game?.players.find((x) => x.id === d.subjectPlayerId);
  if (!p) return null;
  return {
    seat: p.seatIndex + 1,
    name: p.nickname,
    role: p.roleId ? ROLE_BY_ID[p.roleId].name : '',
  };
});
const answer = (decisionId: string, optionIds: string[]) =>
  send('C2S_DECISION_RESPONSE', { decisionId, choice: { optionIds } });

const error = ref('');
const told = ref(false);
async function noAlcohol() {
  error.value = (await send('C2S_NO_ALCOHOL', {})) ?? '';
  told.value = !error.value;
}
async function goSober() {
  if (!net.view) return;
  const houseRules = { ...net.view.houseRules, penaltyTheme: 'NON_ALCOHOL_PARTY' as const };
  error.value = (await send('C2S_HOST_UPDATE_LOBBY', { houseRules })) ?? '';
}
</script>

<template>
  <div class="screen">
    <header
      v-if="!inMain"
      class="text-muted flex min-h-11 flex-wrap items-center justify-between gap-x-3 text-sm"
    >
      <h1 class="tracking-widest">{{ strings.gameTitle }}</h1>
      <span class="flex items-center gap-2">
        <span class="inline-block size-2 rounded-full" :class="light" />
        <span>{{ strings[net.conn] }}</span>
      </span>
      <span v-if="net.view?.lobby?.roomPin" data-testid="room-no">
        {{ t.roomNo(net.view.lobby.roomPin, net.me?.isHost ?? false) }}
      </span>
      <MuteButton v-if="net.me?.isHost" class="ml-auto" />
    </header>

    <!-- 大螢幕離線時遊戲照常進行（規格書 §11.7）；開局前不顯示 -->
    <p
      v-if="net.view?.game && !net.view.screenOnline && !net.offlineLong && !net.revoked"
      class="bg-warn text-stage -mx-4 px-4 py-2 text-center text-sm font-bold"
      role="status"
    >
      {{ t.screenOffline }}
    </p>

    <main v-if="net.revoked" class="page items-center justify-center text-center">
      <h2 class="text-focus text-2xl font-bold">{{ t.revokedTitle }}</h2>
      <p class="text-muted">{{ t.revokedHint }}</p>
    </main>

    <template v-else-if="net.view">
      <JoinRequests
        v-if="net.me?.host?.joinRequests.length && net.view.game && !net.offlineLong"
        :requests="net.me.host.joinRequests"
        :players="net.view.game.players"
      />
      <template v-if="!net.me">
        <JoinView v-if="phase !== 'RESUME_LOBBY'" :running="phase !== 'LOBBY'" />
        <ResumeSeats v-else :seats="net.view.resumeWaiting ?? []" />
      </template>

      <main v-else-if="needAge" class="page relative isolate items-center text-center">
        <img
          :src="rose"
          alt=""
          class="pointer-events-none absolute top-0 left-1/2 -z-10 size-80 max-w-none -translate-x-1/2 opacity-30"
        />
        <span class="age-badge">
          <span>{{ t.ageBadge }}</span>
        </span>
        <h2 class="foil text-3xl leading-11">{{ t.ageTitle }}</h2>
        <p class="leading-8">
          <span v-for="line in t.ageLines" :key="line" class="block">{{ line }}</span>
        </p>
        <p class="text-muted text-sm leading-6">{{ t.ageNote }}</p>
        <!-- 房主未滿 18 歲時也要有路可走 -->
        <button v-if="net.me.isHost" class="link" @click="goSober">{{ t.ageSober }}</button>
        <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
        <button class="btn-gem mt-auto" @click="confirmAdult">{{ t.ageConfirm }}</button>
        <template v-if="!net.me.isHost && phase === 'LOBBY'">
          <p v-if="told" role="status" class="text-focus text-sm">{{ t.noAlcoholSent }}</p>
          <button v-else class="link" @click="noAlcohol">{{ t.noAlcohol }}</button>
        </template>
      </main>

      <p v-else-if="phase === 'RESUME_LOBBY'" class="m-auto">{{ t.resumeWaiting }}</p>
      <LobbyView v-else-if="net.view.lobby" :lobby="net.view.lobby" :me="net.me" />
      <MainView
        v-else-if="inMain && net.view.game && player"
        :view="net.view"
        :game="net.view.game"
        :me="net.me"
        :player="player"
        @role="setRoleSeen(false)"
      />
      <template v-else-if="net.view.game && player?.roleId">
        <RoleView
          :player="player"
          :role-id="player.roleId"
          :picked="net.view.houseRules.roleMode === 'PICK'"
        />
        <button class="btn-gem self-center" @click="setRoleSeen(true)">{{ t.enterGame }}</button>
      </template>
      <p v-else class="m-auto">{{ t.lookUp }}</p>
      <template v-if="net.me && net.view.game && !net.offlineLong">
        <PauseMask
          v-if="net.view.paused"
          :is-host="net.me.isHost"
          :players="net.view.game.players"
          :my-id="net.me.playerId"
        />
        <EndCountdown
          v-else-if="net.view.endCountdown"
          :ends-at="net.view.endCountdown.endsAt"
          :is-host="net.me.isHost"
        />
      </template>
      <!-- 對話框會蓋住「重新連線」：斷線遮罩出現時收起，重連後照伺服器資料重開 -->
      <DecisionPanel
        v-if="decision && !net.offlineLong && !net.view.paused"
        :key="decision.decisionId"
        :decision="decision"
        :offset="net.clockOffset"
        :paused="net.view.paused"
        :online="net.conn === 'connected'"
        :players="net.view.game?.players ?? []"
        :stock="net.view.game?.blackMarket ?? []"
        :proxy="proxy"
        :submit="(ids: string[]) => answer(decision?.decisionId ?? '', ids)"
      />
    </template>

    <div v-if="net.offlineLong && !net.revoked" class="offline">
      <div class="offline-card" role="alert">
        <p class="text-warn text-lg">{{ t.offlineTitle }}</p>
        <p class="text-muted text-sm">{{ t.offlineHint }}</p>
        <button class="btn" @click="reconnect">{{ t.reconnect }}</button>
      </div>
    </div>
    <div v-if="net.summary.length" class="summary" role="status">
      <p class="text-gold text-sm">{{ t.summaryTitle }}</p>
      <p v-for="c in net.summary" :key="c.stat">{{ t.change(statLabel[c.stat], c.from, c.to) }}</p>
    </div>
  </div>
</template>
