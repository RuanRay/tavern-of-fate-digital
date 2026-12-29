<script setup lang="ts">
/** 房主手機頂部的大螢幕一鍵靜音（規格書 §11.5）：伺服器回送後才改變 */
import { mobileStrings as t } from '@tavern/ui-tokens';
import { net, send } from '../connection.ts';
</script>

<template>
  <button
    v-if="net.audio"
    class="btn"
    :aria-pressed="net.audio.muted"
    @click="send('C2S_HOST_SET_AUDIO', { muted: !net.audio.muted })"
  >
    {{ net.audio.muted ? t.unmute : t.mute }}
  </button>
</template>
