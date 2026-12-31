<script setup lang="ts">
import { computed, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';

/** 接續存檔時，手機沒留下登入資料的人用座位 PIN 找回座位（規格書 §13.1） */
const props = defineProps<{
  seats: { seatIndex: number; nickname: string; connected: boolean }[];
}>();

const PIN = 4;
const free = computed(() => props.seats.filter((s) => !s.connected));
const seatIndex = ref<number | null>(null);
const seatPin = ref('');
const error = ref('');
/** 還不能送出的原因 */
const missing = computed(() => {
  if (free.value.length === 0) return t.reclaimNone;
  if (seatIndex.value === null) return t.reclaimPick;
  return seatPin.value.length < PIN ? t.needPin(t.seatPin, PIN - seatPin.value.length) : '';
});

function onPin(e: Event) {
  const el = e.target as HTMLInputElement;
  el.value = seatPin.value = el.value.replace(/\D/g, '').slice(0, PIN);
  error.value = '';
}
async function submit() {
  if (seatIndex.value === null) return;
  error.value =
    (await send('C2S_RECLAIM_SEAT', { seatIndex: seatIndex.value, seatPin: seatPin.value })) ?? '';
}
</script>

<template>
  <form class="page" @submit.prevent="submit">
    <h2 class="title">{{ t.reclaimTitle }}</h2>
    <p class="text-muted text-center text-sm">{{ t.resumeWaiting }}</p>
    <div class="flex flex-col gap-2">
      <button
        v-for="s in free"
        :key="s.seatIndex"
        type="button"
        class="seat-pick"
        :aria-label="t.reclaimSeat(s.seatIndex + 1, s.nickname)"
        :aria-pressed="s.seatIndex === seatIndex"
        @click="seatIndex = s.seatIndex"
      >
        <span class="avatar size-10 text-lg">{{ s.seatIndex + 1 }}</span>
        <span class="min-w-0 truncate text-lg">{{ s.nickname }}</span>
      </button>
    </div>
    <div class="flex flex-col gap-2 text-sm">
      <label for="reclaim-pin" class="text-muted">{{ t.seatPin }}</label>
      <div class="relative">
        <div class="grid grid-cols-4 gap-2" aria-hidden="true">
          <span
            v-for="i in PIN"
            :key="i"
            class="field text-2xl"
            :class="{ 'field-next': i === seatPin.length + 1 }"
          >
            <span v-if="seatPin.length >= i" class="pin-dot" />
          </span>
        </div>
        <input
          id="reclaim-pin"
          class="absolute inset-0 size-full opacity-0"
          type="password"
          inputmode="numeric"
          :maxlength="PIN"
          autocomplete="off"
          :value="seatPin"
          @input="onPin"
        />
      </div>
      <span class="text-muted">{{ t.takeoverPinHint }}</span>
    </div>
    <div class="actions">
      <button class="btn-gem" :disabled="missing !== ''">{{ t.reclaimSubmit }}</button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <p v-else-if="missing" class="text-warn">{{ missing }}</p>
    </div>
  </form>
</template>
