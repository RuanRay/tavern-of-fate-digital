<script setup lang="ts">
/** 接上舊戰績（規格書 §13.7）：舊手機的轉移碼，或選自己的資料輸入戰績 PIN */
import { computed, onMounted, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';

const props = defineProps<{ mode: 'code' | 'pin' }>();
const CODE = 6;
const PIN = 4;

const typed = ref('');
const picked = ref('');
const error = ref('');
const tries = ref(0);
const len = computed(() => (props.mode === 'code' ? CODE : PIN));
const ready = computed(
  () => typed.value.length === len.value && (props.mode === 'code' || picked.value !== ''),
);
const date = (ms: number) => new Date(ms).toLocaleDateString('zh-TW');

onMounted(async () => {
  net.linked = null;
  if (props.mode !== 'pin') return;
  net.profiles = null;
  error.value = (await send('C2S_LIST_PROFILES', {})) ?? '';
});
function onInput(e: Event) {
  const el = e.target as HTMLInputElement;
  el.value = el.value.replace(/\D/g, '').slice(0, len.value);
  typed.value = el.value;
  error.value = '';
}
function pick(profileId: string) {
  picked.value = profileId;
  error.value = '';
  tries.value = 0;
}
async function link() {
  const payload =
    props.mode === 'code'
      ? { transferCode: typed.value }
      : { profileId: picked.value, profilePin: typed.value };
  error.value = (await send('C2S_LINK_PROFILE', payload)) ?? '';
  if (error.value && props.mode === 'pin') tries.value += 1;
}
</script>

<template>
  <p v-if="net.linked" role="status" class="text-ready text-center">
    {{ t.linked(net.linked.nickname, net.linked.mergedGames) }}
  </p>
  <form v-else class="flex flex-col gap-2" @submit.prevent="link">
    <p class="text-warn text-sm">{{ t.linkWarning }}</p>
    <template v-if="mode === 'pin' && net.profiles">
      <p v-if="!net.profiles.profiles.length" class="text-muted">{{ t.noProfiles }}</p>
      <button
        v-for="p in net.profiles.profiles"
        :key="p.profileId"
        type="button"
        class="row w-full"
        :aria-pressed="picked === p.profileId"
        :class="{ 'text-focus': picked === p.profileId }"
        @click="pick(p.profileId)"
      >
        <span class="flex-1 text-left">{{ p.nickname }}</span>
        <span class="text-muted text-sm">{{ t.lastSeen(date(p.lastSeenAt)) }}</span>
      </button>
    </template>
    <label for="link-secret" class="text-muted text-sm">
      {{ mode === 'code' ? t.transferCode : t.profilePin }}
    </label>
    <input
      id="link-secret"
      class="field w-full px-4 text-lg"
      :type="mode === 'pin' ? 'password' : 'text'"
      inputmode="numeric"
      autocomplete="off"
      @input="onInput"
    />
    <p v-if="mode === 'pin'" class="text-muted text-sm">{{ t.pinTries(tries) }}</p>
    <button class="btn-gem" :disabled="!ready">{{ t.linkSubmit }}</button>
    <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
  </form>
</template>
