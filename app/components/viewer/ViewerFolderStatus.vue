<script setup lang="ts">
import type { DropPick, FolderRowStatus } from "#shared/types"

const props = defineProps<{ status: FolderRowStatus }>()
const answer = (pick: DropPick) =>
  [pick.choices.map((choice) => choice.title).join(", "), pick.text && `“${pick.text}”`].filter(Boolean).join(" ")
const said = computed(() => {
  const { pick } = props.status
  return pick && `${pick.mine ? "You" : (pick.by ?? "Someone")}: ${answer(pick)}`
})
const older = computed(() => {
  const { pick, approval, version } = props.status
  const at = pick?.version ?? approval?.version ?? version
  return at < version ? at : undefined
})
const waits = computed(() =>
  (props.status.open ?? 1) > 1 ? `${props.status.open} questions wait for your answer` : "Waits for your answer",
)
</script>

<template>
  <span v-if="status.asking" class="flex min-w-0 gap-1 text-xs" data-asking :title="waits">
    <span class="truncate text-default">{{ status.asking }}</span>
    <span v-if="(status.open ?? 1) > 1" class="shrink-0 text-dimmed tabular-nums">+{{ status.open! - 1 }}</span>
  </span>
  <span
    v-else
    class="flex min-w-0 items-center gap-1 text-xs text-muted"
    data-answered
    :title="status.pick ? `${status.pick.question}\n${answer(status.pick)}` : undefined"
  >
    <UIcon v-if="status.approval" class="size-3.5 shrink-0" name="i-mingcute-check-line" />
    <span class="truncate">{{ [status.approval && "Approved", said].filter(Boolean).join(" · ") }}</span>
    <span v-if="older" class="shrink-0 text-dimmed">· on v{{ older }}</span>
  </span>
</template>
