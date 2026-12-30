<script setup lang="ts">
import { ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { send } from '../connection.ts';

/** 接續存檔時，手機沒留下登入資料的人用座位 PIN 找回座位（規格書 §13.1） */
defineProps<{ seats: { seatIndex: number; nickname: string; connected: boolean }[] }>();

const seatIndex = ref<number | null>(null);
const seatPin = ref('');
const error = ref('');

function onPin(e: Event) {
  const el = e.target as HTMLInputElement;
  el.value = seatPin.value = el.value.replace(/\D/g, '').slice(0, 4);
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
    <p class="text-center">{{ t.resumeWaiting }}</p>
    <h2 class="title">{{ t.reclaimTitle }}</h2>
    <button
      v-for="s in seats.filter((x) => !x.connected)"
      :key="s.seatIndex"
      type="button"
      class="btn"
      :class="{ 'field-next': s.seatIndex === seatIndex }"
      :aria-pressed="s.seatIndex === seatIndex"
      @click="seatIndex = s.seatIndex"
    >
      {{ t.reclaimSeat(s.seatIndex + 1, s.nickname) }}
    </button>
    <label class="text-muted text-sm" for="reclaim-pin">{{ t.seatPin }}</label>
    <input
      id="reclaim-pin"
      class="field w-full px-4 text-lg"
      type="password"
      inputmode="numeric"
      maxlength="4"
      autocomplete="off"
      :value="seatPin"
      @input="onPin"
    />
    <button class="btn-gem w-full" :disabled="seatIndex === null || seatPin.length < 4">
      {{ t.reclaimSubmit }}
    </button>
    <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  </form>
</template>
