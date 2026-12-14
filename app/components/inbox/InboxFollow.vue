<script setup lang="ts">
const { drop, compact, allPreviews } = defineProps<{
  drop: { id: string; title: string }
  compact?: boolean
  allPreviews?: boolean
}>()
const { following, follow, status } = useInbox()
const active = computed(() => following.value.has(drop.id))
const label = computed(() => {
  if (allPreviews) return active.value ? "Following all previews" : "Follow all previews"
  return active.value ? "Following" : "Follow comments"
})
const action = computed(() => (active.value ? "Stop following" : label.value))
const pending = ref(false)

async function toggle() {
  pending.value = true
  await follow(drop.id, !active.value)
  pending.value = false
}
</script>

<template>
  <UiTooltip :text="action" :disabled="!compact">
    <UiButton
      :aria-label="`${action} ${drop.title}`"
      :aria-pressed="active"
      class="shrink-0"
      :disabled="pending || status === 'pending' || status === 'idle'"
      :icon="active ? 'i-mingcute-notification-fill' : 'i-mingcute-notification-line'"
      :label="compact ? undefined : label"
      size="sm"
      :variant="compact ? 'ghost' : 'outline'"
      @click="toggle"
    />
  </UiTooltip>
</template>
