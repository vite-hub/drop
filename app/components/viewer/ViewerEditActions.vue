<script setup lang="ts">
import { ConnectionStatus, ConnectionStatusLabel } from "vite-hub/ui"

defineProps<{
  live: ReturnType<typeof useLiveEditor>
}>()
</script>

<template>
  <UiButton v-if="live.refused.value" size="xs" :label="`Open v${live.refused.value}`" @click="live.openRefused()" />
  <UiButton v-else-if="!live.writable.value" label="Close" size="xs" variant="ghost" @click="live.leave" />
  <template v-else-if="live.saveError.value">
    <UiButton
      v-if="live.hasPastedProperties.value"
      label="Save without pasted properties"
      size="xs"
      variant="ghost"
      :disabled="live.saving.value || live.uploading.value"
      @click="live.saveWithoutPastedProperties"
    />
    <UiButton label="Not saved · Retry" size="xs" :loading="live.saving.value" variant="ghost" @click="live.save" />
  </template>
  <ConnectionStatus
    v-else-if="live.status.value !== 'connected'"
    class="px-2 text-xs text-muted data-[status=reconnecting]:text-error"
    :status="live.status.value"
  >
    <ConnectionStatusLabel />
  </ConnectionStatus>
</template>
