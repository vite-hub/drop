<script setup lang="ts">
import type { InboxAction, InboxNav, InboxStep, InboxUndo } from "~/utils/inbox"
import { dropPath } from "#shared/links"
import "~/assets/css/review-dock.css"

const { id, version, action, nav } = defineProps<{
  id: string
  version?: number
  action: (id: string, version: number | undefined, ...args: Parameters<InboxAction>) => ReturnType<InboxAction>
  step?: InboxStep
  nav?: InboxNav
  undo: InboxUndo
}>()
const emit = defineEmits<{ answered: [finished: boolean] }>()

const openedAt = Date.now()
const delivery = useInboxDelivery()
const { drop, comments } = provideDrop(
  () => id,
  () => version,
)
if (useRoute().query.comment) await Promise.all([drop, comments])
else await drop
watchEffect(() => {
  if (drop.error.value) nav?.swipe.painted(id, version)
})
watch(delivery.entries, (entries, before) => {
  const known = new Set(before.map((entry) => entry.id))
  for (const { id: key, input, createdAt } of entries)
    if (input.kind === "decision" && input.dropId === id && createdAt >= openedAt && !known.has(key))
      emit("answered", inboxAnswered(drop.data.value?.decisions, input))
})
const viewerKey = useViewerKey(
  () => drop.data.value,
  () => !version && drop.data.value?.kind === "markdown" && !drop.data.value.contentOrigin,
)
useSeoMeta({ title: () => drop.data.value?.title ?? "Inbox" })
const waiting = computed(() => waitingForReview(drop.error.value))
const here = useHerePath()
const resolveAction: InboxAction = (threadId) => action(id, version, threadId)
const missingAction = computed(() => resolveAction())
const route = useRoute()
const standalone = computed(() => {
  if (!drop.data.value) return
  const path = dropPath(drop.data.value, version)
  const comment = Number(route.query.comment)
  return comment > 0 ? `${path}${version ? "&" : "?"}comment=${comment}` : path
})
</script>

<template>
  <DropViewer
    v-if="drop.data.value"
    :key="viewerKey"
    :drop="drop.data.value"
    :inbox-drop-path="nav ? undefined : standalone"
    :inbox-step="step"
    :inbox-nav="nav"
    :inbox-action="resolveAction"
    :inbox-undo="undo"
  />
  <WorkspacePanel v-else id="inbox-missing">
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
  </WorkspacePanel>
</template>
