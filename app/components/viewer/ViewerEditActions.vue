<script setup lang="ts">
import { ConnectionStatus, ConnectionStatusLabel } from "vite-hub/ui"

defineProps<{
  live: ReturnType<typeof useLiveEditor>
  done?: boolean
}>()
</script>

<template>
  <UiButton v-if="live.refused.value" size="xs" :label="`Open v${live.refused.value}`" @click="live.openRefused()" />
  <UiButton v-else-if="!live.writable.value" label="Close" size="xs" variant="ghost" @click="live.leave" />
  <UiButton
    v-else-if="live.saveError.value"
    label="Not saved · Retry"
    size="xs"
    :loading="live.saving.value"
    variant="ghost"
    @click="live.save"
  />
  <ConnectionStatus
    v-else-if="live.status.value !== 'connected'"
    class="px-2 text-xs text-muted data-[status=reconnecting]:text-error"
    :status="live.status.value"
  >
    <ConnectionStatusLabel />
  </ConnectionStatus>
  <UiButton v-else-if="done" label="Done" size="xs" variant="ghost" @click="live.leave" />
</template>
