<script setup lang="ts">
const { id, version } = defineProps<{ id: string; version?: number; step?: (by: number) => void }>()

const { drop, comments } = provideDrop(
  () => id,
  () => version,
)
await Promise.all([drop, comments])
const viewerKey = useViewerKey(() => drop.data.value)
useSeoMeta({ title: () => drop.data.value?.title ?? "Inbox" })
const waiting = computed(() => waitingForReview(drop.error.value))
const here = useHerePath()
</script>

<template>
  <DropViewer v-if="drop.data.value" :key="viewerKey" :inbox-step="step">
    <template #inbox-tools="tools"><slot v-bind="tools" /></template>
  </DropViewer>
  <UDashboardPanel v-else id="inbox-missing">
    <template #body>
      <slot :thread-id="undefined" />
      <ContentUnavailable
        v-if="drop.error.value"
        :status="drop.error.value.status"
        :path="here"
        :waiting-for-review="waiting"
      />
      <p v-else class="m-auto text-sm text-muted">Loading…</p>
    </template>
  </UDashboardPanel>
</template>
