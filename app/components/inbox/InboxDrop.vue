<script setup lang="ts">
import type { InboxAction } from "~/utils/inbox"

const { id, version, action } = defineProps<{
  id: string
  version?: number
  action: InboxAction
  step?: (by: number) => void
}>()

const { drop, comments } = provideDrop(
  () => id,
  () => version,
)
await Promise.all([drop, comments])
const viewerKey = useViewerKey(() => drop.data.value)
useSeoMeta({ title: () => drop.data.value?.title ?? "Inbox" })
const waiting = computed(() => waitingForReview(drop.error.value))
const here = useHerePath()
const missingAction = computed(() => action())
</script>

<template>
  <DropViewer v-if="drop.data.value" :key="viewerKey" :inbox-step="step" :inbox-action="action">
    <template #inbox-tools><slot /></template>
  </DropViewer>
  <UDashboardPanel v-else id="inbox-missing">
    <template #body>
      <InboxDone v-if="missingAction" v-bind="missingAction" />
      <slot />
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
