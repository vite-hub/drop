<script setup lang="ts">
defineProps<{ compact?: boolean; selected?: boolean }>()
const emit = defineEmits<{ open: [] }>()
const { releaseTitle, version, unread, markRead } = useReleaseNotice()
</script>

<template>
  <div v-if="unread || selected" class="group inbox-row relative">
    <button
      type="button"
      :aria-current="selected ? 'true' : undefined"
      class="flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-lg py-2.5 pr-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--ui-border-inverted)"
      :class="[compact ? 'pl-2.5' : 'pl-4', selected ? 'bg-accented/70' : 'group-hover:bg-elevated']"
      @click="emit('open')"
    >
      <Icon name="i-mingcute-gift-line" class="mt-0.5 size-4 shrink-0 text-muted" />
      <span class="min-w-0">
        <span class="block pr-8 font-semibold text-highlighted">Drop v{{ version }} is out</span>
        <span class="mt-0.5 block text-xs text-muted">{{ releaseTitle }}</span>
      </span>
    </button>
    <span
      v-if="unread && !compact"
      aria-hidden="true"
      class="pointer-events-none absolute top-4 left-1.5 size-1.5 rounded-full bg-info"
    />
    <UiButton
      v-if="unread"
      class="inbox-actions absolute top-1.5 right-1"
      aria-label="Mark as read"
      title="Mark as read"
      icon="i-mingcute-check-circle-line"
      size="xs"
      variant="ghost"
      @click="markRead"
    />
  </div>
</template>
