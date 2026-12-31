<script setup lang="ts">
/** 音量面板（規格書 §11.5）：房主調大螢幕音量；每個人調自己手機的提示音 */
import { onBeforeUnmount, reactive, ref, watch } from 'vue';
import type { C2SPayload } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import { loadPromptSound, savePromptSound } from '../prompt-sound.ts';
import SheetPanel from './SheetPanel.vue';

/** 拖動滑桿時兩次送出至少隔這麼久（≤ 5 次／秒） */
const SEND_GAP_MS = 250;
const SLIDERS = [
  ['master', t.audioMaster],
  ['music', t.audioMusic],
  ['sfx', t.audioSfx],
] as const;

defineProps<{ isHost: boolean }>();
const open = ref(false);
const error = ref('');

let pending: C2SPayload<'C2S_HOST_SET_AUDIO'> = {};
let timer: ReturnType<typeof setTimeout> | undefined;
const screen = reactive({ master: 0, music: 0, sfx: 0, muted: false });
watch(
  () => net.audio,
  // 還沒送出的值不要被伺服器的舊值蓋掉
  (audio) => audio && Object.assign(screen, audio, pending),
  { immediate: true },
);

async function flush() {
  timer = undefined;
  if (Object.keys(pending).length === 0) return;
  const payload = pending;
  pending = {};
  timer = setTimeout(flush, SEND_GAP_MS);
  error.value = (await send('C2S_HOST_SET_AUDIO', payload)) ?? '';
}
function change(next: C2SPayload<'C2S_HOST_SET_AUDIO'>) {
  Object.assign(screen, next);
  pending = { ...pending, ...next };
  if (!timer) void flush();
}
onBeforeUnmount(() => clearTimeout(timer));

const prompt = reactive(loadPromptSound());
watch(prompt, savePromptSound);

const numberOf = (e: Event) => Number((e.target as HTMLInputElement).value);
const checkedOf = (e: Event) => (e.target as HTMLInputElement).checked;
</script>

<template>
  <button class="menu-row" @click="open = true">{{ t.audio }}</button>
  <SheetPanel v-if="open" :title="t.audio" @close="open = false">
    <template v-if="isHost && net.audio">
      <h3 class="title title-sm">{{ t.audioScreen }}</h3>
      <label v-for="[key, name] in SLIDERS" :key="key" class="flex flex-col text-sm">
        <span class="flex justify-between">
          <span>{{ name }}</span><span aria-hidden="true">{{ screen[key] }}</span>
        </span>
        <input
          type="range"
          min="0"
          max="100"
          class="accent-gold min-h-11 w-full"
          :aria-label="name"
          :value="screen[key]"
          @input="change({ [key]: numberOf($event) })"
        />
      </label>
      <label class="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          class="check"
          :checked="screen.muted"
          @change="change({ muted: checkedOf($event) })"
        />
        {{ t.audioMuted }}
      </label>
      <p v-if="error" role="alert" class="text-danger text-sm">{{ error }}</p>
    </template>

    <h3 class="title title-sm">{{ t.audioPhone }}</h3>
    <label class="flex min-h-11 items-center gap-2">
      <input v-model="prompt.on" type="checkbox" class="check" />
      {{ t.audioPromptOn }}
    </label>
    <label class="flex flex-col text-sm">
      <span class="flex justify-between">
        <span>{{ t.audioPromptVolume }}</span><span aria-hidden="true">{{ prompt.volume }}</span>
      </span>
      <input
        v-model.number="prompt.volume"
        type="range"
        min="0"
        max="100"
        class="accent-gold min-h-11 w-full"
        :aria-label="t.audioPromptVolume"
        :disabled="!prompt.on"
      />
    </label>
  </SheetPanel>
</template>
