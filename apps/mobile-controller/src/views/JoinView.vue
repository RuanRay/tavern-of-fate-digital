<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';

const PIN = 4;
/** 通訊合約的暱稱上限 */
const NAME_MAX = 12;
const form = reactive({
  roomPin: digits(new URLSearchParams(location.search).get('pin') ?? ''),
  nickname: '',
  seatPin: '',
});
const FIELDS = [
  { key: 'roomPin', label: t.roomPin, note: t.roomPinNote, hint: '', pin: true },
  { key: 'nickname', label: t.nickname, note: '', hint: t.nicknameHint(NAME_MAX), pin: false },
  { key: 'seatPin', label: t.seatPin, note: t.seatPinNote, hint: t.seatPinHint, pin: true },
] as const;

const error = ref('');
const busy = ref(false);
const missing = computed(() => {
  if (form.roomPin.length < PIN) return t.needPin(t.roomPin, PIN - form.roomPin.length);
  if (!form.nickname.trim()) return t.needNickname;
  if (form.seatPin.length < PIN) return t.needPin(t.seatPin, PIN - form.seatPin.length);
  return '';
});

function digits(text: string): string {
  return text.replace(/\D/g, '').slice(0, PIN);
}
function onInput(key: (typeof FIELDS)[number]['key'], pin: boolean, e: Event) {
  const el = e.target as HTMLInputElement;
  if (pin) el.value = digits(el.value);
  form[key] = el.value;
  error.value = '';
}
async function join() {
  busy.value = true;
  error.value = (await send('C2S_JOIN_ROOM', { ...form })) ?? '';
  busy.value = false;
}
</script>

<template>
  <form class="page" @submit.prevent="join">
    <h2 class="title">{{ t.joinTitle }}</h2>
    <p v-if="net.notice" class="text-warn text-center">{{ net.notice }}</p>
    <div v-for="f in FIELDS" :key="f.key" class="flex flex-col gap-2 text-sm">
      <label :for="f.key" class="text-muted">{{ f.label }}{{ f.note }}</label>
      <div class="relative">
        <div v-if="f.pin" class="grid grid-cols-4 gap-2" aria-hidden="true">
          <span
            v-for="i in PIN"
            :key="i"
            class="field text-2xl"
            :class="{ 'field-next': i === form[f.key].length + 1 }"
          >
            <span v-if="f.key === 'seatPin' && form.seatPin[i - 1]" class="pin-dot" />
            <template v-else>{{ form[f.key][i - 1] }}</template>
          </span>
        </div>
        <input
          :id="f.key"
          :class="f.pin ? 'absolute inset-0 size-full opacity-0' : 'field w-full px-4 text-lg'"
          :value="form[f.key]"
          :inputmode="f.pin ? 'numeric' : 'text'"
          :maxlength="f.pin ? PIN : NAME_MAX"
          autocomplete="off"
          @input="onInput(f.key, f.pin, $event)"
        />
      </div>
      <span v-if="f.hint" class="text-muted">{{ f.hint }}</span>
    </div>
    <div class="actions">
      <button class="btn-gem" :disabled="missing !== '' || busy">{{ t.join }}</button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <p v-else-if="missing" class="text-warn">{{ missing }}</p>
    </div>
  </form>
</template>
