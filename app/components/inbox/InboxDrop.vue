<script setup lang="ts">
import type { InboxAction, InboxUndo } from "~/utils/inbox"
import { dropPath } from "#shared/links"

const { id, version, action } = defineProps<{
  id: string
  version?: number
  action: (id: string, version: number | undefined, ...args: Parameters<InboxAction>) => ReturnType<InboxAction>
  step?: (by: number) => void
  undo: InboxUndo
}>()

defineSlots<{ default(props: { path?: string }): unknown }>()

const { drop, comments } = provideDrop(
  () => id,
  () => version,
)
await Promise.all([drop, comments])
const viewerKey = useViewerKey(() => drop.data.value)
useSeoMeta({ title: () => drop.data.value?.title ?? "Inbox" })
const waiting = computed(() => waitingForReview(drop.error.value))
const here = useHerePath()
const resolveAction: InboxAction = (threadId) => action(id, version, threadId)
const missingAction = computed(() => resolveAction())
</script>

<template>
  <DropViewer
    v-if="drop.data.value"
    :key="viewerKey"
    :inbox-step="step"
    :inbox-action="resolveAction"
    :inbox-undo="undo"
  >
    <template #inbox-tools><slot :path="dropPath(drop.data.value, version)" /></template>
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
