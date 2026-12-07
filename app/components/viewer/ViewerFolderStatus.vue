<script setup lang="ts">
import type { DropPick, FolderRowStatus } from "#shared/types"

const props = defineProps<{ status: FolderRowStatus }>()
const answer = (pick: DropPick) => {
  const images = pick.images?.length ?? 0
  return [
    pick.choices.map((choice) => choice.title).join(", "),
    pick.text && `“${pick.text}”`,
    images && `${images} ${images === 1 ? "image" : "images"}`,
  ]
    .filter(Boolean)
    .join(" ")
}
const pickWhen = computed(() => {
  const { pick, version } = props.status
  if (!pick) return undefined
  if (pick.version < version) return `on v${pick.version}`
  return pick.beforeEdit ? "before an edit" : undefined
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
    <span v-if="status.approval" class="shrink-0">
      Approved<span v-if="status.approval.version < status.version" class="text-dimmed">
        {{ ` · on v${status.approval.version}` }}
      </span>
    </span>
    <span v-if="status.pick" class="truncate">
      {{
        `${status.approval ? " · " : ""}${status.pick.mine ? "You" : (status.pick.by ?? "Someone")}: ${answer(status.pick)}`
      }}
    </span>
    <span v-if="pickWhen" class="shrink-0 text-dimmed">{{ ` · ${pickWhen}` }}</span>
  </span>
</template>
