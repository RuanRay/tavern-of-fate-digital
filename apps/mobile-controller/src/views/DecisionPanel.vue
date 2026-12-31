<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { itemTemplate, MAJOR_BY_ID, MINOR_BY_ID, RELIC_BY_ID } from '@tavern/catalog';
import type { DecisionOption, DecisionRequest, MarketSlot, PlayerPublic } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import CardArt from './CardArt.vue';
import HoldButton from './HoldButton.vue';
import AppIcon from './AppIcon.vue';
import PeekButton from './PeekButton.vue';
import PlayerHead from './PlayerHead.vue';
import PlayerStats from './PlayerStats.vue';
import RolePortrait from './RolePortrait.vue';
import { audible } from '../sound-cues.ts';
import type { Proxy } from './proxy.ts';

const props = defineProps<{
  decision: DecisionRequest;
  /** 伺服器時鐘減手機時鐘（毫秒） */
  offset: number;
  paused: boolean;
  online: boolean;
  /** 場上玩家的公開資料：選玩家時附頭像與數值 */
  players?: PlayerPublic[];
  /** 黑市陳列：買不了的商品要從這裡找牌面 */
  stock?: MarketSlot[];
  /** 替別人決定時是對方的稱呼；替自己決定（含晨星聖杯持有者斷片）時為 null */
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
const askingText = computed(() =>
  t.names(props.decision.options.filter((o) => asking.value?.includes(o.id)).map((o) => o.label)),
);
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

/** 頂部放誰的資料：代理時是被代理的人，逛黑市時是自己（要看晶石） */
const head = computed(() =>
  props.proxy || market.value
    ? props.players?.find((p) => p.id === props.decision.subjectPlayerId)
    : undefined,
);

/** 黑市：先點卡看效果，再按住購買；「不買」直接送出 */
const market = computed(() => props.decision.kind === 'BLACK_MARKET_BUY');
const goods = computed(() => (market.value ? props.decision.options.filter((o) => o.card) : []));
const list = computed(() => props.decision.options.filter((o) => !goods.value.includes(o)));
/** 選玩家的選項附上那位玩家的公開資料 */
const rows = computed(() =>
  list.value.map((o) => ({ o, p: props.players?.find((p) => p.id === o.playerId) })),
);
const chosen = computed(() => goods.value.find((o) => picked.value.includes(o.id)));
/** 買不了的商品變灰，附上伺服器給的原因 */
const soldOut = computed(() =>
  market.value
    ? (props.stock ?? []).flatMap((slot) => {
        const reason = props.decision.excluded?.find((x) => x.id === slot.id)?.reason;
        const { name } =
          slot.kind === 'RELIC'
            ? RELIC_BY_ID[slot.templateId as keyof typeof RELIC_BY_ID]
            : itemTemplate(slot.templateId);
        return reason ? [{ slot, reason, name }] : [];
      })
    : [],
);
/** 伺服器的選項文字是「牌名（價格）」，拆成兩行 */
const split = (o: DecisionOption) => o.label.split(/[\uff08\uff09]/);

/** 偷看轉牌：整張牌加「轉 180°／確認並蓋回」 */
const peekCard = computed(() =>
  props.decision.peek && faces.value.length
    ? props.decision.options.find((o) => o.card?.orientation)?.card
    : undefined,
);
const turned = computed(() => picked.value.includes('ROTATE'));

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
      {{ t.proxyFor(proxy.seat, proxy.name, proxy.role) }}
    </div>
    <PlayerHead v-if="head" :player="head" class="-mt-4" />
    <div class="flex min-h-11 items-center justify-between gap-2">
      <span class="w-14 text-sm">
        <span v-if="paused" class="text-warn">{{ t.paused }}</span>
        <span v-else-if="seconds !== null && !expired" class="text-focus text-lg" role="timer">
          {{ t.secondsLeft(seconds) }}
        </span>
      </span>
      <span class="title">{{ t.decisionTitle(decision.kind) }}</span>
      <span class="flex w-14 justify-end">
        <button
          v-if="peekCard"
          class="icon-btn"
          :aria-label="t.tapToHide"
          @click="revealed = false"
        >
          <AppIcon name="close" :size="22" />
        </button>
      </span>
    </div>
    <!-- 焦點放在問題上：放在第一個選項會看起來像已經選了 -->
    <h2 class="text-center text-lg leading-7 outline-none" tabindex="-1" autofocus>
      {{ decision.prompt }}
    </h2>
    <p v-if="peekCard" class="text-muted -mt-3 text-center text-sm">{{ t.onlyYouSee }}</p>
    <p v-else-if="!single && decision.options.length" class="text-muted text-center text-sm">
      {{ t.pickCount(decision.pick.min, decision.pick.max, picked.length) }}
    </p>
    <p v-if="!decision.options.length" class="note">{{ t.noOptions }}</p>

    <div v-if="peekCard" class="peek-card py-2">
      <CardArt
        :id="peekCard.templateId"
        :reversed="(peekCard.orientation === 'REVERSED') !== turned"
      />
    </div>
    <div v-for="(f, i) in faces" :key="f.title" class="note" :class="i ? 'note-off' : ''">
      <p class="text-sm" :class="i ? 'text-muted' : 'text-focus'">{{ f.title }}</p>
      <p>{{ t.named(f.name, f.text) }}</p>
    </div>

    <template v-if="goods.length">
      <ul class="shelf">
        <li v-for="o in goods" :key="o.id">
          <button
            class="card"
            :class="{ usable: picked.includes(o.id) }"
            :disabled="locked"
            :aria-label="o.label"
            :aria-pressed="picked.includes(o.id)"
            @click="toggle(o.id)"
          >
            <span class="card-slot mb-1 block"><CardArt :id="o.card?.templateId ?? null" /></span>
            <span class="text-base font-bold">{{ split(o)[0] }}</span>
            <span v-if="o.buy" class="text-crystal flex items-center justify-center gap-1">
              <AppIcon name="gem" :size="14" />{{ o.buy.price }}
              <s v-if="o.buy.basePrice" class="text-muted ml-1">{{ o.buy.basePrice }}</s>
            </span>
            <span v-else class="text-crystal">{{ split(o)[1] }}</span>
          </button>
        </li>
        <li v-for="x in soldOut" :key="x.slot.id">
          <button
            class="card opacity-45 grayscale"
            disabled
            :aria-label="t.named(x.name, x.reason)"
          >
            <span class="card-slot mb-1 block"><CardArt :id="x.slot.templateId" /></span>
            <span class="text-base font-bold">{{ x.name }}</span>
            <span class="flex items-center justify-center gap-1">
              <AppIcon name="gem" :size="14" />{{ x.slot.price }}
            </span>
            <span class="text-danger text-sm">{{ x.reason }}</span>
          </button>
        </li>
      </ul>
      <p v-if="chosen" class="note">
        <b class="text-focus">{{ split(chosen)[0] }}</b><br />{{ describe(chosen) }}
      </p>
      <p v-else class="text-muted text-center text-sm">{{ t.marketHint }}</p>
      <p v-if="chosen?.buy" class="text-soft">
        {{ t.buyAfter(chosen.buy.crystalsLeft, chosen.buy.discard) }}
      </p>
    </template>

    <ul v-if="!peekCard && !market" class="flex flex-col gap-2">
      <li v-for="({ o, p }, i) in rows" :key="o.id">
        <component
          :is="single && o.costly ? HoldButton : 'button'"
          class="choice"
          :class="{ who: p }"
          :disabled="locked"
          :aria-pressed="single && !asking ? undefined : (asking ?? picked).includes(o.id)"
          @click="single ? !o.costly && send([o.id]) : toggle(o.id)"
          @confirm="send([o.id])"
        >
          <RolePortrait v-if="p?.roleId" :role-id="p.roleId" class="size-10" />
          <CardArt
            v-if="!masked && o.card"
            :id="o.card.templateId"
            :reversed="o.card.orientation === 'REVERSED'"
          />
          <span class="block min-w-0 flex-1 text-lg break-words">{{ label(o, i) }}</span>
          <PlayerStats v-if="p" :player="p" />
          <span v-if="!masked && !faces.length && describe(o)" class="text-muted block text-sm">
            {{ describe(o) }}
          </span>
        </component>
      </li>
    </ul>

    <template v-if="decision.excluded?.length && !soldOut.length">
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
      <PeekButton v-if="decision.peek" v-show="!peekCard" v-model="revealed" />
      <div v-if="peekCard" class="flex w-full justify-center gap-2.5">
        <button
          class="btn-out min-h-15 max-w-34 shrink"
          :aria-pressed="turned"
          :disabled="locked"
          @click="picked = turned ? [] : ['ROTATE']"
        >
          {{ t.turnCard }}
        </button>
        <button
          class="btn-gem min-h-15 max-w-54 shrink"
          :disabled="locked"
          @click="send(turned ? picked : ['KEEP'])"
        >
          {{ t.confirmHide }}
        </button>
      </div>
      <button v-if="asking && proxy" class="btn-gem" :disabled="locked" @click="send(asking)">
        {{ t.proxyPick(proxy.name, askingText) }}
        <span class="text-sm font-normal">{{ t.confirmProxy(proxy.name) }}</span>
      </button>
      <HoldButton
        v-else-if="chosen"
        class="btn-gem py-1.5"
        :disabled="locked"
        @confirm="send(picked)"
      >
        {{ t.buyHold }}
        <span v-if="chosen.buy" class="text-sm font-normal">
          {{ t.buyLine(split(chosen)[0] ?? '', chosen.buy.price) }}
        </span>
      </HoldButton>
      <template v-else-if="!peekCard && (!single || !decision.options.length)">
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
      <!-- 看了一樣不想買：回去挑別的，不會離開黑市 -->
      <button v-if="chosen" class="choice link" :disabled="locked" @click="toggle(chosen.id)">
        {{ t.backToMarket }}
      </button>
      <template v-else-if="market">
        <button
          v-for="o in list"
          :key="o.id"
          class="choice link"
          :disabled="locked"
          @click="send([o.id])"
        >
          {{ o.label }}
        </button>
      </template>
    </div>
  </dialog>
</template>
