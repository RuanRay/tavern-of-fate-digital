<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { itemTemplate, MAJOR_BY_ID, MINOR_BY_ID, RELIC_BY_ID } from '@tavern/catalog';
import type { DecisionOption, DecisionRequest } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import CardArt from './CardArt.vue';
import HoldButton from './HoldButton.vue';
import PeekButton from './PeekButton.vue';
import { audible } from '../sound-cues.ts';
import type { Proxy } from './proxy.ts';

const props = defineProps<{
  decision: DecisionRequest;
  /** 伺服器時鐘減手機時鐘（毫秒） */
  offset: number;
  paused: boolean;
  online: boolean;
  /** 替別人決定時是對方的公開資料；替自己決定（含晨星聖杯持有者斷片）時為 null */
  proxy: Proxy | null;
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

/** 只能選 1 個時點了就送出；其他情況（含偷看，規格書 §12.3）先選再按確認 */
const single = computed(
  () => !props.decision.peek && props.decision.pick.min === 1 && props.decision.pick.max === 1,
);
const enough = computed(
  () =>
    !props.decision.options.length ||
    (picked.value.length >= props.decision.pick.min &&
      picked.value.length <= props.decision.pick.max),
);
const costlyPick = computed(() =>
  props.decision.options.some((o) => o.costly && picked.value.includes(o.id)),
);

/** 偷看：按住之前畫面上沒有任何牌名與牌面 */
const revealed = ref(false);
const masked = computed(() => !!props.decision.peek && !revealed.value);
function label(o: DecisionOption, i: number): string {
  const name = masked.value ? (t.maskedOption[o.id] ?? t.nthCard(i + 1)) : o.label;
  return o.playerId === props.decision.responderPlayerId ? t.yourself(name) : name;
}
/** 轉不轉的決策：並列目前朝向與轉 180 度後的效果 */
const faces = computed(() => {
  const card = props.decision.options.find((o) => o.card?.orientation)?.card;
  if (props.decision.kind !== 'TAROT_ORIENTATION' || masked.value || !card) return [];
  const tarot = (card.kind === 'MINOR' ? MINOR_BY_ID : MAJOR_BY_ID)[card.templateId];
  if (!tarot) return [];
  const up = card.orientation === 'UPRIGHT';
  return [
    {
      title: t.faceNow(t.orientation[up ? 'UPRIGHT' : 'REVERSED']),
      ...tarot[up ? 'upright' : 'reversed'],
    },
    {
      title: t.faceFlipped(t.orientation[up ? 'REVERSED' : 'UPRIGHT']),
      ...tarot[up ? 'reversed' : 'upright'],
    },
  ];
});

/** 代理別人時送出前再確認一次（規格書 §12.4） */
const asking = ref<string[] | null>(null);
async function send(optionIds: string[]) {
  if (locked.value) return;
  if (props.proxy && !asking.value) {
    asking.value = optionIds;
    return;
  }
  asking.value = null;
  sent.value = true;
  error.value = (await props.submit(optionIds)) ?? '';
  if (error.value) sent.value = false;
}
function toggle(id: string) {
  asking.value = null;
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
    :data-sound="audible(decision, !!proxy) || undefined"
    :class="{ 'is-proxy': proxy }"
    :aria-label="t.decisionTitle(decision.kind)"
    @cancel.prevent
    @close="open"
  >
    <div v-if="proxy" role="status" class="proxy-banner">
      <p class="font-bold">{{ t.proxyFor(proxy.seat, proxy.name, proxy.role) }}</p>
      <p class="text-sm">{{ t.proxyStats(proxy.hp, proxy.crystals, proxy.relic) }}</p>
    </div>
    <div class="text-muted flex min-h-11 items-center justify-between gap-2 text-sm">
      <span>{{ t.decisionTitle(decision.kind) }}</span>
      <span v-if="paused" class="text-warn">{{ t.paused }}</span>
      <span v-else-if="seconds !== null && !expired" class="text-focus text-2xl" role="timer">
        {{ t.secondsLeft(seconds) }}
      </span>
    </div>
    <!-- 焦點放在問題上：放在第一個選項會看起來像已經選了 -->
    <h2 class="text-focus text-xl leading-8 font-bold outline-none" tabindex="-1" autofocus>
      {{ decision.prompt }}
    </h2>
    <p v-if="!single && decision.options.length" class="text-muted text-sm">
      {{ t.pickCount(decision.pick.min, decision.pick.max, picked.length) }}
    </p>
    <p v-if="!decision.options.length" class="note">{{ t.noOptions }}</p>

    <div v-for="f in faces" :key="f.title" class="note">
      <p class="text-gold text-sm">{{ f.title }}</p>
      <p>{{ t.named(f.name, f.text) }}</p>
    </div>

    <ul class="flex flex-col gap-2">
      <li v-for="(o, i) in decision.options" :key="o.id">
        <component
          :is="single && o.costly ? HoldButton : 'button'"
          class="choice"
          :disabled="locked"
          :aria-pressed="single ? undefined : picked.includes(o.id)"
          @click="single ? !o.costly && send([o.id]) : toggle(o.id)"
          @confirm="send([o.id])"
        >
          <CardArt
            v-if="!masked && o.card"
            :id="o.card.templateId"
            :reversed="o.card.orientation === 'REVERSED'"
          />
          <span class="block text-lg">{{ label(o, i) }}</span>
          <span v-if="!masked && !faces.length && describe(o)" class="text-muted block text-sm">
            {{ describe(o) }}
          </span>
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
      <PeekButton v-if="decision.peek" v-model="revealed" />
      <button v-if="asking && proxy" class="btn-gem" :disabled="locked" @click="send(asking)">
        {{ t.confirmProxy(proxy.name) }}
      </button>
      <template v-else-if="!single || !decision.options.length">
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
