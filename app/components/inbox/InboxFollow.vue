<script setup lang="ts">
const { folder, compact } = defineProps<{ folder: { id: string; title: string }; compact?: boolean }>()
const { following, follow, status } = useInbox()
const active = computed(() => following.value.has(folder.id))
const label = computed(() => (active.value ? "Stop following" : "Follow comments"))
const pending = ref(false)

async function toggle() {
  pending.value = true
  await follow(folder.id, !active.value)
  pending.value = false
}
</script>

<template>
  <UTooltip :text="label" :disabled="!compact">
    <UButton
      :aria-label="`${label} ${folder.title}`"
      :aria-pressed="active"
      class="shrink-0"
      color="neutral"
      :disabled="pending || status === 'pending' || status === 'idle'"
      :icon="active ? 'i-mingcute-notification-fill' : 'i-mingcute-notification-line'"
      :label="compact ? undefined : active ? 'Following' : 'Follow comments'"
      size="sm"
      :variant="compact ? 'ghost' : 'outline'"
      @click="toggle"
    />
  </UTooltip>
</template>
