<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { strings } from '@tavern/ui-tokens';

type ConnState = 'connecting' | 'connected' | 'disconnected';

const state = ref<ConnState>('connecting');
// 手機隨時可能斷線（規格書 §2.3）：Socket.IO 會自動重連
const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io();
socket.on('S2C_SERVER_INFO', () => (state.value = 'connected'));
socket.on('disconnect', () => (state.value = 'disconnected'));
socket.io.on('reconnect_attempt', () => (state.value = 'connecting'));
onBeforeUnmount(() => socket.close());

const label: Record<ConnState, string> = {
  connecting: strings.connecting,
  connected: strings.connected,
  disconnected: strings.disconnected,
};
const light: Record<ConnState, string> = {
  connecting: 'bg-yellow-400',
  connected: 'bg-green-500',
  disconnected: 'bg-gray-400',
};
</script>

<template>
  <main class="mx-auto flex min-h-dvh max-w-[430px] flex-col items-center justify-center gap-6 p-6">
    <h1 class="text-gold text-4xl font-bold tracking-widest">
      {{ strings.gameTitle }}
    </h1>
    <p class="text-center">
      {{ strings.mobileWelcome }}
    </p>
    <div class="flex min-h-11 items-center gap-2 text-sm">
      <span
        class="inline-block size-3 rounded-full"
        :class="light[state]"
      />
      <span>{{ label[state] }}</span>
    </div>
  </main>
</template>
