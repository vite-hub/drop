<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const { item, finish } = defineProps<{
  item?: InboxItem
  restore?: boolean
  iconOnly?: boolean
  finish: (item: InboxItem) => Promise<boolean>
}>()

const saving = ref(false)
async function toggle() {
  if (!item || item.recipientName || saving.value) return
  saving.value = true
  try {
    await finish(item)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiButton
    v-if="item && !item.recipientName"
    class="shrink-0"
    :icon="restore ? 'i-mingcute-back-line' : 'i-mingcute-check-line'"
    :aria-label="restore ? 'Restore' : 'Done'"
    :label="iconOnly ? undefined : restore ? 'Restore' : 'Done'"
    :loading="saving"
    size="xs"
    variant="ghost"
    @click="toggle"
  />
</template>
