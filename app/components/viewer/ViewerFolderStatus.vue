<script setup lang="ts">
import type { DropPick, FolderRowStatus } from "#shared/types"

const props = defineProps<{ status: FolderRowStatus }>()
const answer = (pick: DropPick) =>
  [pick.choices.map((choice) => choice.title).join(", "), pick.text && `“${pick.text}”`].filter(Boolean).join(" ")
const note = computed(() => {
  const { pick, approval } = props.status
  return [
    pick && !pick.mine && pick.by,
    pick && pick.version < props.status.version && `v${pick.version}`,
    approval && `approved v${approval.version}`,
  ]
    .filter(Boolean)
    .join(" · ")
})
</script>

<template>
  <span v-if="status.asking" class="flex min-w-0 items-center gap-1.5 text-xs" data-asking>
    <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-primary" />
    <span class="truncate text-default">{{ status.asking }}</span>
  </span>
  <span v-else class="flex min-w-0 items-center gap-1 text-xs" data-answered>
    <UIcon v-if="status.approval" class="size-3.5 shrink-0 text-muted" name="i-mingcute-check-line" />
    <span class="truncate">
      <template v-if="status.pick">
        <span class="text-muted">{{ status.pick.question }}</span> {{ answer(status.pick) }}
      </template>
      <span v-if="note" class="text-dimmed">{{ status.pick ? " · " : "" }}{{ note }}</span>
    </span>
  </span>
</template>
