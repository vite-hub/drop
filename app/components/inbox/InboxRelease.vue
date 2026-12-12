<script setup lang="ts">
const emit = defineEmits<{ open: [] }>()
const { releaseTitle, version, to, unread, markRead } = useReleaseNotice()
</script>

<template>
  <div v-if="releaseTitle" class="relative flex items-start gap-1">
    <NuxtLink
      :to="to"
      class="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg py-2.5 pr-3 pl-6 text-sm outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
      @click="emit('open')"
    >
      <UIcon name="i-mingcute-gift-line" class="mt-0.5 size-4 shrink-0 text-muted" />
      <span class="min-w-0">
        <span :class="unread ? 'font-semibold text-highlighted' : 'text-toned'">Drop v{{ version }} is out</span>
        <span class="mt-0.5 block text-xs text-muted">{{ releaseTitle }}</span>
      </span>
    </NuxtLink>
    <span v-if="unread" aria-hidden="true" class="absolute top-4 left-2.5 size-1.5 rounded-full bg-info" />
    <UButton
      v-if="unread"
      class="mt-1.5 mr-1 shrink-0"
      color="neutral"
      aria-label="Mark as read"
      title="Mark as read"
      icon="i-mingcute-check-circle-line"
      size="xs"
      variant="ghost"
      @click="markRead"
    />
  </div>
</template>
