<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const { item, finish } = defineProps<{
  item?: InboxItem
  restore?: boolean
  iconOnly?: boolean
  finish: (item: InboxItem) => Promise<boolean>
}>()

const toggle = () => (item && !item.recipientName ? finish(item) : undefined)
</script>

<template>
  <UButton
    v-if="item && !item.recipientName"
    class="shrink-0"
    color="neutral"
    :icon="restore ? 'i-mingcute-back-line' : 'i-mingcute-check-line'"
    :aria-label="restore ? 'Restore' : 'Done'"
    :label="iconOnly ? undefined : restore ? 'Restore' : 'Done'"
    loading-auto
    size="xs"
    variant="ghost"
    @click="toggle"
  />
</template>
