<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { ROLES } from '@tavern/catalog';
import type { RoleId } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { cancelJoin, net, profile, requestJoin, send } from '../connection.ts';
import LinkProfile from './LinkProfile.vue';
import RecordsPanel from './RecordsPanel.vue';
import AppIcon from './AppIcon.vue';
import StepBars from './StepBars.vue';
import SheetPanel from './SheetPanel.vue';

const PIN = 4;
const CODE = 6;
/** 通訊合約的暱稱上限 */
const NAME_MAX = 12;
/** 遊戲進行中不能直接入座：接管原座位，或申請中途加入 */
const props = defineProps<{ running?: boolean }>();
const query = new URLSearchParams(location.search);
const takeover = ref(query.has('takeover'));
const form = reactive({
  roomPin: digits(query.get('pin') ?? '', PIN),
  nickname: '',
  seatPin: '',
  takeoverCode: digits(query.get('takeover') ?? '', CODE),
});
const JOIN = [
  { key: 'roomPin', label: t.roomPin, note: t.roomPinNote, hint: '', len: PIN },
  { key: 'nickname', label: t.nickname, note: '', hint: t.nicknameHint(NAME_MAX), len: 0 },
  { key: 'seatPin', label: t.seatPin, note: t.seatPinNote, hint: t.seatPinHint, len: PIN },
] as const;
/** 換機接管（規格書 §13.2）：房主給的接管碼＋原本的座位 PIN */
const TAKEOVER = [
  { key: 'takeoverCode', label: t.takeoverCode, note: t.takeoverCodeNote, hint: '', len: CODE },
  { key: 'seatPin', label: t.seatPin, note: '', hint: t.takeoverPinHint, len: PIN },
] as const;
const fields = computed(() => (takeover.value ? TAKEOVER : JOIN));
const midgame = ref(false);
/** 遊戲中還沒選要做什麼時，只顯示說明與按鈕 */
const waiting = computed(() => props.running && !takeover.value && !midgame.value);

/** 新手機（還沒有玩家資料）：詢問要不要接上舊戰績（規格書 §13.7） */
const skipped = ref(false);
const linking = ref<'code' | 'pin' | null>(null);
/** 舊手機不必入座就能看戰績、產生轉移碼（入座中的資料不能被別支手機接上） */
const records = ref(false);
const ask = computed(() => !takeover.value && !net.hasProfile && !skipped.value);

/** 自選角色模式的中途加入：列出場上沒人用的角色（規格書 §13.11） */
const role = ref<RoleId | ''>('');
const freeRoles = computed(() => {
  if (!midgame.value || net.view?.houseRules.roleMode !== 'PICK') return [];
  const used = new Set(net.view.game?.players.map((p) => p.roleId));
  return ROLES.filter((r) => !used.has(r.id));
});

const error = ref('');
const busy = ref(false);
const missing = computed(() => {
  for (const f of fields.value) {
    if (f.len === 0) {
      if (!form.nickname.trim()) return t.needNickname;
    } else if (form[f.key].length < f.len) return t.needPin(f.label, f.len - form[f.key].length);
  }
  return '';
});

function digits(text: string, len: number): string {
  return text.replace(/\D/g, '').slice(0, len);
}
function onInput(key: keyof typeof form, len: number, e: Event) {
  const el = e.target as HTMLInputElement;
  if (len) el.value = digits(el.value, len);
  form[key] = el.value;
  error.value = '';
}
function toggle() {
  takeover.value = !takeover.value;
  error.value = '';
}
async function submit() {
  busy.value = true;
  const { roomPin, nickname, seatPin, takeoverCode } = form;
  const join = { roomPin, nickname, seatPin, ...profile() };
  error.value =
    (await (takeover.value
      ? send('C2S_CLAIM_SEAT_TAKEOVER', { takeoverCode, seatPin })
      : props.running
        ? requestJoin({ ...join, ...(role.value ? { roleId: role.value } : {}) })
        : send('C2S_JOIN_ROOM', join))) ?? '';
  busy.value = false;
}
</script>

<template>
  <div v-if="net.join" class="m-auto flex flex-col items-center gap-4 text-center" role="status">
    <p class="text-focus text-xl">{{ t.midgameStatus[net.join.status] }}</p>
    <button v-if="net.join.status.startsWith('WAITING')" class="btn" @click="cancelJoin">
      {{ t.cancel }}
    </button>
    <button v-else class="btn" @click="net.join = null">{{ t.midgameBack }}</button>
  </div>
  <div v-else-if="waiting" class="m-auto flex flex-col items-center gap-4 text-center">
    <p>{{ t.gameRunning }}</p>
    <button class="btn" @click="midgame = true">{{ t.midgameOpen }}</button>
    <button class="btn" @click="toggle">{{ t.takeoverOpen }}</button>
  </div>
  <form v-else class="page" @submit.prevent="submit">
    <h2 class="title">
      {{ takeover ? t.takeoverTitle : running ? t.midgameTitle : t.joinTitle }}
    </h2>
    <StepBars v-if="!takeover && !running" :at="1" :of="2" />
    <p v-if="net.notice" class="text-warn text-center">{{ net.notice }}</p>
    <section v-if="ask" class="bg-stage/60 flex flex-col gap-2 p-4 text-center">
      <p>{{ t.linkAsk }}</p>
      <div class="flex gap-2">
        <button type="button" class="btn flex-1" @click="linking = 'code'">
          {{ t.linkByCode }}
        </button>
        <button type="button" class="btn flex-1" @click="linking = 'pin'">{{ t.linkByPin }}</button>
      </div>
      <button type="button" class="btn" @click="skipped = true">{{ t.linkSkip }}</button>
    </section>
    <div v-for="f in fields" :key="f.key" class="flex flex-col gap-2 text-sm">
      <label :for="f.key" class="text-muted">{{ f.label }}{{ f.note }}</label>
      <div class="relative">
        <div
          v-if="f.len"
          class="grid gap-2"
          :style="{ gridTemplateColumns: `repeat(${f.len}, minmax(0, 1fr))` }"
          aria-hidden="true"
        >
          <span
            v-for="i in f.len"
            :key="i"
            class="field text-[28px] font-bold"
            :class="{ 'field-next': i === form[f.key].length + 1 }"
          >
            <span v-if="f.key === 'seatPin' && form.seatPin[i - 1]" class="pin-dot" />
            <template v-else>{{ form[f.key][i - 1] }}</template>
          </span>
        </div>
        <input
          :id="f.key"
          :class="f.len ? 'absolute inset-0 size-full opacity-0' : 'field w-full px-4 text-lg'"
          :value="form[f.key]"
          :inputmode="f.len ? 'numeric' : 'text'"
          :maxlength="f.len || NAME_MAX"
          autocomplete="off"
          @input="onInput(f.key, f.len, $event)"
        />
      </div>
      <span v-if="f.hint" class="text-muted">{{ f.hint }}</span>
    </div>
    <div v-if="freeRoles.length" class="flex flex-col gap-2 text-sm">
      <label for="midgame-role" class="text-muted">{{ t.midgameRole }}</label>
      <select id="midgame-role" v-model="role" class="field w-full px-4" @change="error = ''">
        <option value="">{{ t.midgameAnyRole }}</option>
        <option v-for="r in freeRoles" :key="r.id" :value="r.id">{{ r.name }}</option>
      </select>
    </div>
    <div class="actions">
      <button class="btn-gem" :disabled="missing !== '' || busy">
        {{ takeover ? t.takeoverSubmit : running ? t.midgameSubmit : t.join }}
      </button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <p v-else-if="missing" class="text-warn flex items-center gap-1.5">
        <AppIcon name="lock" :size="16" />{{ missing }}
      </p>
      <button v-if="net.hasProfile" type="button" class="btn" @click="records = true">
        {{ t.myRecords }}
      </button>
      <button type="button" class="btn" @click="toggle">
        {{ takeover ? t.takeoverBack : t.takeoverOpen }}
      </button>
    </div>
  </form>
  <SheetPanel v-if="linking" :title="t.linkTitle" @close="linking = null">
    <LinkProfile :mode="linking" />
  </SheetPanel>
  <SheetPanel v-if="records" :title="t.myRecords" @close="records = false">
    <RecordsPanel :is-host="false" />
  </SheetPanel>
</template>
