<script setup lang="ts">
/** 房主換機接管（規格書 §13.2）：選座位 → 確認 → 顯示接管碼與 QR Code */
import { computed, onBeforeUnmount, ref } from 'vue';
import qrcode from 'qrcode-generator';
import type { PlayerPublic } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';

const props = defineProps<{ players: PlayerPublic[]; myId: string }>();

const others = computed(() => props.players.filter((p) => p.id !== props.myId));
const picked = ref<PlayerPublic | null>(null);
/** 代行狀態看最新的投影，不看選取當下的快照 */
const pickedBot = computed(() => props.players.find((p) => p.id === picked.value?.id)?.bot);
const error = ref('');
const resetPin = ref(false);

const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(timer));

const issued = computed(() => {
  const code = net.takeover;
  const seat = code && props.players.find((p) => p.seatIndex === code.seatIndex);
  if (!code || !seat) return null;
  const left = Math.max(0, Math.ceil((code.expiresAt - now.value - net.clockOffset) / 1000));
  const qr = qrcode(0, 'M');
  qr.addData(`${location.origin}${location.pathname}?takeover=${code.takeoverCode}`);
  qr.make();
  return {
    ...code,
    seat,
    left,
    time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
    // 白底，四周留 4 格靜區
    image: qr.createDataURL(6, 24),
  };
});

async function start() {
  const seatIndex = picked.value?.seatIndex;
  if (seatIndex === undefined) return;
  const reset = resetPin.value;
  error.value =
    (await send('C2S_HOST_SEAT_TAKEOVER', { seatIndex, ...(reset ? { resetPin: true } : {}) })) ??
    '';
  if (!error.value) net.takeoverReset = reset;
  resetPin.value = false;
  picked.value = null;
}
/** §13.5：把座位標為離開（全自動代行）或取消 */
async function setBot(bot: boolean) {
  const seatIndex = picked.value?.seatIndex;
  if (seatIndex === undefined) return;
  error.value = (await send('C2S_HOST_SET_BOT', { seatIndex, bot })) ?? '';
  if (!error.value) picked.value = null;
}
async function cancel(seatIndex: number) {
  error.value = (await send('C2S_HOST_SEAT_TAKEOVER', { seatIndex, cancel: true })) ?? '';
  if (!error.value) net.takeover = null;
}
</script>

<template>
  <section class="flex flex-col gap-2 text-center">
    <h3 class="title title-sm">{{ t.hostTakeover }}</h3>

    <template v-if="issued">
      <p>{{ t.seatName(issued.seat.seatIndex + 1, issued.seat.nickname) }}</p>
      <p v-if="issued.seat.connected" class="text-ready" role="status">{{ t.takeoverDone }}</p>
      <template v-else-if="issued.left > 0">
        <img :src="issued.image" :alt="t.takeoverQr" class="mx-auto w-48" />
        <p class="text-focus text-3xl tracking-widest" data-testid="takeover-code">
          {{ issued.takeoverCode }}
        </p>
        <p class="text-muted text-sm">
          {{ net.takeoverReset ? t.takeoverHowReset(issued.time) : t.takeoverHow(issued.time) }}
        </p>
        <button class="btn" @click="cancel(issued.seatIndex)">{{ t.takeoverCancel }}</button>
      </template>
      <p v-else class="text-warn">{{ t.takeoverExpired }}</p>
      <button
        v-if="issued.seat.connected || issued.left === 0"
        class="btn"
        @click="net.takeover = null"
      >
        {{ t.takeoverBack }}
      </button>
    </template>

    <template v-else-if="picked">
      <p>{{ t.takeoverConfirm(t.seatName(picked.seatIndex + 1, picked.nickname)) }}</p>
      <label class="flex items-center gap-2 text-left text-sm">
        <input v-model="resetPin" type="checkbox" class="check" />
        {{ t.takeoverResetPin }}
      </label>
      <div class="flex gap-2">
        <button
          class="btn flex-1"
          @click="
            picked = null;
            resetPin = false;
          "
        >
          {{ t.takeoverBack }}
        </button>
        <button class="btn text-focus flex-1" @click="start">{{ t.takeoverIssue }}</button>
      </div>
      <button class="btn" @click="setBot(!pickedBot)">
        {{ pickedBot ? t.botStop : t.botStart }}
      </button>
    </template>

    <template v-else>
      <button v-for="p in others" :key="p.id" class="row w-full" @click="picked = p">
        <span class="flex-1 text-left">{{ t.seatName(p.seatIndex + 1, p.nickname) }}</span>
        <span class="text-sm" :class="p.connected ? 'text-ready' : 'text-muted'">
          {{ p.bot ? t.bot : p.connected ? t.online : t.offline }}
        </span>
      </button>
    </template>
    <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
  </section>
</template>
