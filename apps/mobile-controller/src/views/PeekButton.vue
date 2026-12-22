<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { mobileStrings as t } from '@tavern/ui-tokens';

/** 防窺：按住才顯示，放開即遮（任務 P2-10 A1） */
const show = defineModel<boolean>({ required: true });
const hide = () => (show.value = false);
/** 抓住指標：牌面展開讓版面移動時，手指沒放開就不會收回 */
function down(e: PointerEvent) {
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  show.value = true;
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  show.value = true;
}
/** 切到別的 App 或鎖屏時收不到放開事件 */
onMounted(() => document.addEventListener('visibilitychange', hide));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', hide));
</script>

<template>
  <button
    class="peek"
    :aria-pressed="show"
    @pointerdown="down"
    @pointerup="hide"
    @pointercancel="hide"
    @lostpointercapture="hide"
    @keydown="onKey"
    @keyup="hide"
    @blur="hide"
    @contextmenu.prevent
  >
    {{ t.holdToPeek }}
    <span class="text-muted block text-sm">{{ t.peekWarning }}</span>
  </button>
</template>
