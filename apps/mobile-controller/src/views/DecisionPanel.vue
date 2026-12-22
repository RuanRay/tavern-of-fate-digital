<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { itemTemplate, MAJOR_BY_ID, MINOR_BY_ID, RELIC_BY_ID } from '@tavern/catalog';
import type { DecisionOption, DecisionRequest } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import HoldButton from './HoldButton.vue';

const props = defineProps<{
  decision: DecisionRequest;
  /** 伺服器時鐘減手機時鐘（毫秒） */
  offset: number;
  paused: boolean;
  online: boolean;
  /** 斷片代理時是「替誰決定」；替自己決定時為空字串 */
  proxyFor: string;
  /** 成功回 null，失敗回原因 */
  submit: (optionIds: string[]) => Promise<string | null>;
}>();

const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
const dialog = ref<HTMLDialogElement>();
/** 決策一定要回答：返回鍵關掉後立刻重開 */
const open = () => dialog.value?.showModal();
onMounted(() => {
  open();
  timer = setInterval(() => (now.value = Date.now()), 250);
});
onBeforeUnmount(() => clearInterval(timer));

/** 暫停中伺服器凍結倒數，不顯示秒數 */
const seconds = computed(() => {
  const end = props.decision.endsAt;
  if (end === undefined || end === null || props.paused) return null;
  return Math.max(0, Math.ceil((end - now.value - props.offset) / 1000));
});
const expired = computed(() => seconds.value === 0);

const picked = ref<string[]>([]);
const sent = ref(false);
const error = ref('');
const locked = computed(() => sent.value || expired.value || props.paused || !props.online);

/** 只能選 1 個時點了就送出；其他情況先勾選再按確認 */
const single = computed(() => props.decision.pick.min === 1 && props.decision.pick.max === 1);
const enough = computed(
  () =>
    !props.decision.options.length ||
    (picked.value.length >= props.decision.pick.min &&
      picked.value.length <= props.decision.pick.max),
);
const costlyPick = computed(() =>
  props.decision.options.some((o) => o.costly && picked.value.includes(o.id)),
);

async function send(optionIds: string[]) {
  if (locked.value) return;
  sent.value = true;
  error.value = (await props.submit(optionIds)) ?? '';
  if (error.value) sent.value = false;
}
function toggle(id: string) {
  const { max } = props.decision.pick;
  if (picked.value.includes(id)) picked.value = picked.value.filter((x) => x !== id);
  else if (max === 1) picked.value = [id];
  else if (picked.value.length < max) picked.value = [...picked.value, id];
}

/** 牌面說明用卡表原文 */
function describe(o: DecisionOption): string {
  const card = o.card;
  if (!card) return o.detail ?? '';
  if (card.kind === 'ITEM') return o.detail ?? itemTemplate(card.templateId).text;
  if (card.kind === 'RELIC')
    return RELIC_BY_ID[card.templateId as keyof typeof RELIC_BY_ID].holdEffect;
  const tarot = (card.kind === 'MINOR' ? MINOR_BY_ID : MAJOR_BY_ID)[card.templateId];
  const face = tarot?.[card.orientation === 'REVERSED' ? 'reversed' : 'upright'];
  return face ? t.named(face.name, face.text) : (o.detail ?? '');
}
</script>

<template>
  <dialog
    ref="dialog"
    class="decision"
    :aria-label="t.decisionTitle(decision.kind)"
    @cancel.prevent
    @close="open"
  >
    <div class="text-muted flex min-h-11 items-center justify-between gap-2 text-sm">
      <span>{{ t.decisionTitle(decision.kind) }}</span>
      <span v-if="paused" class="text-warn">{{ t.paused }}</span>
      <span v-else-if="seconds !== null && !expired" class="text-focus text-2xl" role="timer">
        {{ t.secondsLeft(seconds) }}
      </span>
    </div>
    <p v-if="proxyFor" class="text-warn text-sm">{{ t.proxyFor(proxyFor) }}</p>
    <!-- 焦點放在問題上：放在第一個選項會看起來像已經選了 -->
    <h2 class="text-focus text-xl leading-8 font-bold outline-none" tabindex="-1" autofocus>
      {{ decision.prompt }}
    </h2>
    <p v-if="!single && decision.options.length" class="text-muted text-sm">
      {{ t.pickCount(decision.pick.min, decision.pick.max, picked.length) }}
    </p>
    <p v-if="!decision.options.length" class="note">{{ t.noOptions }}</p>

    <ul class="flex flex-col gap-2">
      <li v-for="o in decision.options" :key="o.id">
        <component
          :is="single && o.costly ? HoldButton : 'button'"
          class="choice"
          :disabled="locked"
          :aria-pressed="single ? undefined : picked.includes(o.id)"
          @click="single ? !o.costly && send([o.id]) : toggle(o.id)"
          @confirm="send([o.id])"
        >
          <span class="block text-lg">{{ o.label }}</span>
          <span v-if="describe(o)" class="text-muted block text-sm">{{ describe(o) }}</span>
        </component>
      </li>
    </ul>

    <template v-if="decision.excluded?.length">
      <h3 class="text-muted text-sm">{{ t.excluded }}</h3>
      <ul class="text-muted text-sm leading-7">
        <li v-for="x in decision.excluded" :key="x.id">{{ x.reason }}</li>
      </ul>
    </template>

    <div class="actions">
      <p v-if="expired" role="status" class="text-warn">{{ t.autoResolved }}</p>
      <p v-else-if="!online" role="status" class="text-warn">{{ t.notConnected }}</p>
      <p v-else-if="sent" role="status" class="text-muted">{{ t.answered }}</p>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <template v-if="!single || !decision.options.length">
        <HoldButton
          v-if="costlyPick"
          class="btn-gem"
          :disabled="locked || !enough"
          @confirm="send(picked)"
        >
          {{ t.submitChoice }}
        </HoldButton>
        <button v-else class="btn-gem" :disabled="locked || !enough" @click="send(picked)">
          {{ t.submitChoice }}
        </button>
      </template>
    </div>
  </dialog>
</template>
