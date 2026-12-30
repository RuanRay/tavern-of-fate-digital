<script setup lang="ts">
import { computed, ref } from 'vue';
import { itemTemplate, MAJOR_BY_ID, ROLE_BY_ID } from '@tavern/catalog';
import type { PlayerAction, PrivateView, RoleId } from '@tavern/protocol';
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
import AppIcon from './AppIcon.vue';
import CardArt from './CardArt.vue';
import HoldButton from './HoldButton.vue';
import PrefPicker from './PrefPicker.vue';
import SheetPanel from './SheetPanel.vue';

const props = defineProps<{
  me: PrivateView;
  roleId: RoleId | null;
  paused: boolean;
}>();

/** 可不可用與原因都由伺服器提供；不是自由行動時段時整份為 null */
type Usable = { instanceId: string; usable: boolean; reason?: string };
function status(list: Usable[] | undefined, id: string) {
  const hit = list?.find((x) => x.instanceId === id);
  if (props.paused) return { usable: false, reason: t.paused };
  if (net.conn !== 'connected') return { usable: false, reason: t.notConnected };
  return { usable: hit?.usable ?? false, reason: hit ? (hit.reason ?? '') : t.notFreeAction };
}
const items = computed(() =>
  props.me.items.map(({ instanceId, templateId }) => {
    const card = itemTemplate(templateId);
    // 只有骰子道具與反應道具有偏好可設
    const timing = ['PRE_ROLL', 'POST_ROLL', 'REACTION'].includes(card.timing ?? '')
      ? card.timing
      : undefined;
    const value = props.me.reactionPrefs[templateId];
    return {
      pref: timing && {
        templateId,
        timing,
        value,
        label: value ? t.prefOption[value] : t.prefUnset,
      },
      id: instanceId,
      art: templateId,
      reversed: false,
      kind: 'USE_ITEM' as const,
      name: card.name,
      tag:
        card.timing === 'REACTION'
          ? t.reactionTag(value ? t.prefBrief[value] : t.prefBriefUnset)
          : (card.timingText ?? t.itemCategory[card.category]),
      lines: [card.text],
      note: [t.rarity[card.rarity], t.itemCategory[card.category], card.timingText, card.targetText]
        .filter(Boolean)
        .join('・'),
      flavor: card.flavor,
      ...status(props.me.available?.items, instanceId),
    };
  }),
);
const majors = computed(() =>
  props.me.majors.map(({ instanceId, templateId, orientation }) => {
    const card = templateId ? MAJOR_BY_ID[templateId] : undefined;
    const face =
      card && orientation ? card[orientation === 'UPRIGHT' ? 'upright' : 'reversed'] : null;
    return {
      id: instanceId,
      art: templateId,
      reversed: orientation === 'REVERSED',
      kind: 'PLAY_MAJOR' as const,
      name: card?.name ?? t.faceDown,
      tag: card ? t.revealed : '',
      lines: face ? [t.named(face.name, face.text)] : [t.faceDownNote],
      note: orientation && card ? t.orientation[orientation] : '',
      flavor: '',
      pref: undefined,
      ...status(props.me.available?.majors, instanceId),
    };
  }),
);

const role = computed(() => (props.roleId ? ROLE_BY_ID[props.roleId] : null));
const majorNote = computed(() => {
  const list = props.me.available?.majors ?? [];
  return list.some((m) => m.usable) ? t.majorReady : (list.find((m) => m.reason)?.reason ?? '');
});

/** 牌打出去或被拿走後，面板跟著關 */
const openId = ref('');
const open = computed(() => [...items.value, ...majors.value].find((c) => c.id === openId.value));
const error = ref('');
const busy = ref(false);
function show(id: string) {
  error.value = '';
  openId.value = id;
}
async function use(type: 'USE_ITEM' | 'PLAY_MAJOR', instanceId: string) {
  if (busy.value) return;
  busy.value = true;
  const action: PlayerAction = { type, instanceId };
  const failed = await send('C2S_ACTION', action);
  busy.value = false;
  error.value = failed ?? '';
  if (!failed) openId.value = '';
}
</script>

<template>
  <div class="flex flex-col gap-4 py-4">
    <template v-for="group in [items, majors]" :key="group === items ? 'items' : 'majors'">
      <h2 class="title title-sm">
        {{ group === items ? t.itemCount(items.length) : t.majorCount(majors.length) }}
      </h2>
      <p v-if="!group.length" class="text-muted text-center text-sm">{{ t.emptyHand }}</p>
      <ul v-else class="grid grid-cols-4 gap-x-1 gap-y-3">
        <li v-for="c in group" :key="c.id">
          <button class="card" :class="{ usable: c.usable }" @click="show(c.id)">
            <span class="relative mb-1 block">
              <span class="card-slot block"><CardArt :id="c.art" :reversed="c.reversed" /></span>
              <span v-if="!c.usable" class="lock"><AppIcon name="lock" :size="14" /></span>
            </span>
            <span class="text-parchment font-bold">{{ c.name }}</span>
            <span v-if="c.tag" :class="{ 'text-focus': c.usable }">{{ c.tag }}</span>
          </button>
        </li>
      </ul>
      <p v-if="group.length" class="text-muted text-center text-sm leading-6">
        <template v-if="group === items">{{ t.handLegend }}</template>
        <template v-else>
          <span v-if="majorNote" class="text-soft block">{{ majorNote }}</span>
          {{ t.majorHint }}
        </template>
      </p>
    </template>

    <template v-if="role">
      <h2 class="title title-sm">{{ t.roleSkill }}</h2>
      <div class="note text-sm leading-6">
        <h3 class="text-focus text-base font-bold">{{ role.skill.name }}</h3>
        <p>{{ role.skill.text }}</p>
        <p class="text-soft mt-1">
          <b class="text-gold mr-2">{{ t.passive(role.talent.name) }}</b>
          {{ role.talent.text }}
        </p>
      </div>
    </template>

    <SheetPanel v-if="open" :key="open.id" :title="open.name" @close="openId = ''">
      <CardArt :id="open.art" :reversed="open.reversed" />
      <p v-if="open.note" class="text-gold text-sm">{{ open.note }}</p>
      <p v-for="line in open.lines" :key="line" class="leading-7">{{ line }}</p>
      <p v-if="open.flavor" class="text-muted text-sm leading-6">{{ open.flavor }}</p>
      <PrefPicker
        v-if="open.pref"
        :template-id="open.pref.templateId"
        :timing="open.pref.timing"
        :value="open.pref.value"
        :disabled="paused || net.conn !== 'connected'"
      />
      <div class="actions">
        <HoldButton
          v-if="open.kind === 'PLAY_MAJOR'"
          class="btn-gem"
          :disabled="!open.usable || busy"
          @confirm="use('PLAY_MAJOR', open.id)"
        >
          {{ t.playMajor }}
        </HoldButton>
        <button
          v-else
          class="btn-gem"
          :disabled="!open.usable || busy"
          @click="use('USE_ITEM', open.id)"
        >
          {{ t.useItem }}
        </button>
        <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
        <p v-else-if="open.reason" class="text-warn">{{ open.reason }}</p>
      </div>
    </SheetPanel>
  </div>
</template>
