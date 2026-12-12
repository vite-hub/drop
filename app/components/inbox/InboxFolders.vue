<script setup lang="ts">
import type { InboxFolder } from "#shared/inbox"
import type { DropSummary } from "#shared/types"

const { selected } = defineProps<{ selected?: string }>()
const emit = defineEmits<{ open: [id: string] }>()

const { following, followedFolders } = useInbox()
const { data: mine } = useDrops()
const { data: shared } = useSharedWithMe()
const folders = computed(() => {
  const byId = new Map<string, InboxFolder & Pick<DropSummary, "owner">>()
  for (const drop of [...shared.value, ...mine.value])
    if (followable(drop) && !byId.has(drop.id)) byId.set(drop.id, drop)
  for (const folder of followedFolders.value)
    if (following.value.has(folder.id) && !byId.has(folder.id)) byId.set(folder.id, folder)
  return [...byId.values()].toSorted(
    (a, b) => Number(following.value.has(b.id)) - Number(following.value.has(a.id)) || b.updatedAt - a.updatedAt,
  )
})
</script>

<template>
  <p v-if="!folders.length" class="px-3 py-10 text-center text-sm text-muted">
    Shared folders show up here. Follow one to hear about the comments on its drops.
  </p>
  <ul v-else class="flex flex-col gap-0.5">
    <li v-for="folder in folders" :key="folder.id" class="flex items-center gap-0.5">
      <button
        :aria-current="selected === folder.id ? 'true' : undefined"
        class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
        :class="selected === folder.id ? 'bg-accented/70' : 'hover:bg-elevated'"
        type="button"
        @click="emit('open', folder.id)"
      >
        <UIcon class="size-4 shrink-0 text-muted" name="i-mingcute-folder-line" />
        <span class="min-w-0">
          <span class="block truncate font-medium text-highlighted">{{ folder.title }}</span>
          <span class="block truncate text-xs text-muted">
            {{ following.has(folder.id) ? "Following" : "Not following" }}
            <template v-if="folder.owner"> · {{ folder.owner.name }}</template>
          </span>
        </span>
      </button>
      <InboxFollow :folder="folder" compact />
    </li>
  </ul>
</template>
