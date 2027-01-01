<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"
const { item, excerpt, terminal } = defineProps<{ item?: InboxItem; excerpt?: string; terminal?: boolean }>()
</script>

<template>
  <div
    inert
    aria-hidden="true"
    class="pointer-events-none absolute inset-y-0 w-full overflow-hidden bg-default px-5 py-14"
  >
    <template v-if="item">
      <p class="mb-2 text-sm text-muted">{{ item.author.name }}</p>
      <h2 class="mb-5 text-xl font-semibold tracking-tight text-highlighted">{{ item.drop?.title || item.subject }}</h2>
      <p class="whitespace-pre-wrap break-words text-default">{{ excerpt || item.body }}</p>
    </template>
    <p v-else-if="terminal" class="mt-24 text-center text-lg font-semibold tracking-tight">You're all caught up</p>
  </div>
</template>
