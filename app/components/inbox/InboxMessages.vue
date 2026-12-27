<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const {
  items,
  selected,
  finish,
  restore,
  leaving = new Map(),
} = defineProps<{
  items: InboxItem[]
  selected?: string
  leaving?: ReadonlyMap<string, Leaving>
  restore: boolean
  finish: (item: InboxItem, snoozeUntil?: number, group?: InboxItem[]) => Promise<boolean>
}>()
const emit = defineEmits<{ open: [item: InboxItem]; hold: [id: string | undefined] }>()

const now = useNow({ scheduler: (update) => useIntervalFn(update, 60_000) })
const rows = computed(() => {
  const label = inboxDayLabel(now.value)
  let last: string | undefined
  return inboxGroups(items).map((group) => {
    const day = label(group.head.createdAt)
    const heading = day === last ? undefined : day
    last = day
    const fading = group.items.find((entry) => leaving.has(entry.id))
    return {
      group,
      heading,
      leaving: fading && { id: fading.id, ...leaving.get(fading.id)! },
    }
  })
})
const finishGroup = (group: InboxGroup) => (item: InboxItem, until?: number) =>
  finish(item, until, inboxRowUpdates(group.items))
</script>

<template>
  <TransitionGroup
    tag="ul"
    move-class="motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
    class="flex flex-col"
  >
    <li v-for="row in rows" :key="row.group.key">
      <h2 v-if="row.heading" class="px-2.5 pt-2 pb-1 text-xs font-medium text-muted">{{ row.heading }}</h2>
      <InboxRow
        :count="row.group.items.length"
        :finish="finishGroup(row.group)"
        :finish-item="row.group.items.find((item) => !item.recipientName)"
        :restore="restore"
        :item="row.group.head"
        :unread="row.group.unread > 0"
        :leaving="row.leaving"
        :selected="row.group.items.some((item) => item.id === selected)"
        @hold="(on) => emit('hold', on ? row.leaving?.id : undefined)"
        @open="emit('open', row.group.head)"
      />
    </li>
  </TransitionGroup>
</template>
