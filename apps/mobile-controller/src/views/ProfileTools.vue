<script setup lang="ts">
/** 我的戰績裡的換手機工具：轉移碼、戰績 PIN、接上舊戰績（規格書 §13.7） */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import LinkProfile from './LinkProfile.vue';

/** 有玩家資料才能轉出或設 PIN */
defineProps<{ hasRecords: boolean; hasPin: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const mode = ref<'code' | 'pin' | null>(null);
const pin = ref('');
const saved = ref(false);
const error = ref('');

const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(timer));
onMounted(() => (net.transfer = null));
const left = computed(() => {
  if (!net.transfer) return 0;
  return Math.max(0, Math.ceil((net.transfer.expiresAt - now.value - net.clockOffset) / 1000));
});
const time = computed(
  () => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}`,
);

async function transfer() {
  now.value = Date.now();
  error.value = (await send('C2S_CREATE_PROFILE_TRANSFER', {})) ?? '';
}
function onPin(e: Event) {
  const el = e.target as HTMLInputElement;
  el.value = el.value.replace(/\D/g, '').slice(0, 4);
  pin.value = el.value;
  saved.value = false;
}
async function savePin() {
  error.value = (await send('C2S_SET_PROFILE_PIN', { profilePin: pin.value })) ?? '';
  if (error.value) return;
  saved.value = true;
  emit('changed');
}
</script>

<template>
  <section class="border-line flex flex-col gap-2 border-t pt-4">
    <template v-if="hasRecords">
      <template v-if="net.transfer && left > 0">
        <p class="text-focus text-center text-3xl tracking-widest" data-testid="transfer-code">
          {{ net.transfer.code }}
        </p>
        <p class="text-muted text-center text-sm">{{ t.transferHow(time) }}</p>
      </template>
      <p v-else-if="net.transfer" class="text-warn text-center">{{ t.transferExpired }}</p>
      <button class="btn" @click="transfer">{{ t.transferOut }}</button>

      <label for="profile-pin" class="text-muted text-sm">{{ t.setPinHint }}</label>
      <input
        id="profile-pin"
        class="field w-full px-4"
        type="password"
        inputmode="numeric"
        autocomplete="off"
        @input="onPin"
      />
      <button class="btn" :disabled="pin.length < 4" @click="savePin">
        {{ hasPin ? t.changePin : t.setPin }}
      </button>
      <p v-if="saved" role="status" class="text-ready text-sm">{{ t.pinSaved }}</p>
    </template>

    <template v-if="mode">
      <LinkProfile :key="mode" :mode="mode" />
      <button class="btn" @click="((mode = null), emit('changed'))">{{ t.closeSheet }}</button>
    </template>
    <div v-else class="flex gap-2">
      <button class="btn flex-1" @click="mode = 'code'">{{ t.linkByCode }}</button>
      <button class="btn flex-1" @click="mode = 'pin'">{{ t.linkByPin }}</button>
    </div>
    <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
  </section>
</template>
