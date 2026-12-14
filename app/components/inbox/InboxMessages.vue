<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const {
  items,
  selected,
  compact = false,
  finish,
  restore,
  leaving = new Map(),
} = defineProps<{
  items: InboxItem[]
  selected?: string
  compact?: boolean
  leaving?: ReadonlyMap<string, Leaving>
  restore: boolean
  finish: (item: InboxItem, snoozeUntil?: number, group?: InboxItem[]) => Promise<boolean>
}>()
const emit = defineEmits<{ open: [item: InboxItem]; hold: [id: string | undefined] }>()

const groups = computed(() => inboxGroups(items))
const open = defineModel<Set<string>>("expanded", { required: true })
function fold(key: string) {
  const next = new Set(open.value)
  if (!next.delete(key)) next.add(key)
  open.value = next
}
const count = (n: number) => `${n} ${n === 1 ? "update" : "updates"}`
const leavingOf = (group: InboxGroup) => {
  const item = group.items.find((entry) => leaving.has(entry.id))
  return item && { id: item.id, ...leaving.get(item.id)! }
}
function finishGroup(group: InboxGroup) {
  if (group.head.conversationId) return finish
  if (!restore) return (item: InboxItem, until?: number) => finish(item, until, group.items)
}
const contains = (group: InboxGroup) => group.items.some((item) => item.id === selected)
const title = (group: InboxGroup) =>
  group.folder?.title ?? (group.head.conversationId ? group.head.subject : group.head.drop?.title)
</script>

<template>
  <TransitionGroup
    tag="ul"
    move-class="motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
    class="flex flex-col gap-0.5"
  >
    <li v-for="group in groups" :key="group.key">
      <template v-if="group.items.length === 1">
        <InboxRow
          :compact="compact"
          :finish="finish"
          :restore="restore"
          :item="group.head"
          :leaving="leaving.get(group.head.id)"
          :selected="group.head.id === selected"
          @hold="(on) => emit('hold', on ? group.head.id : undefined)"
          @open="emit('open', group.head)"
        />
      </template>
      <template v-else-if="!open.has(group.key)">
        <div class="flex items-center gap-0.5">
          <InboxRow
            :compact="compact"
            :finish="finishGroup(group)"
            :finish-item="group.items.find((item) => !item.recipientName)"
            :restore="restore"
            class="min-w-0 flex-1"
            :item="group.head"
            :unread="group.unread > 0"
            :leaving="leavingOf(group)"
            :selected="contains(group)"
            @hold="(on) => emit('hold', on ? leavingOf(group)?.id : undefined)"
            @open="emit('open', group.head)"
          />
          <button
            :aria-expanded="false"
            :aria-label="`Show ${count(group.items.length)} in ${title(group)}`"
            class="mr-1 flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1.5 text-xs text-muted tabular-nums outline-none hover:bg-accented hover:text-highlighted focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
            type="button"
            @click="fold(group.key)"
          >
            {{ group.items.length }}
            <Icon class="size-3.5" name="i-mingcute-down-line" />
          </button>
        </div>
      </template>
      <template v-else>
        <button
          :aria-controls="`inbox-group-${group.key}`"
          :aria-expanded="true"
          :aria-label="`Hide ${count(group.items.length)} in ${title(group)}`"
          class="relative flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg py-2.5 pr-3 text-left text-sm outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
          :class="compact ? 'pl-2.5' : 'pl-4'"
          type="button"
          @click="fold(group.key)"
        >
          <span
            v-if="group.unread && !compact"
            aria-hidden="true"
            class="absolute top-1/2 left-1.5 size-1.5 -translate-y-1/2 rounded-full bg-info"
          />
          <Icon
            class="size-4 shrink-0 text-muted"
            :name="group.folder ? 'i-mingcute-folder-line' : 'i-mingcute-document-2-line'"
          />
          <span class="truncate font-medium text-highlighted">{{ title(group) }}</span>
          <span class="ml-auto flex shrink-0 items-center gap-0.5 text-xs text-muted tabular-nums">
            {{ group.items.length }}
            <Icon class="size-3.5" name="i-mingcute-up-line" />
          </span>
        </button>
        <div :id="`inbox-group-${group.key}`" class="ml-3 border-l border-default pl-1">
          <template v-if="group.folder">
            <section v-for="site in inboxSites(group)" :key="site.id">
              <h3 class="flex items-center gap-1.5 px-5 pt-2 pb-0.5 text-xs font-medium text-muted">
                <Icon class="size-3.5" name="i-mingcute-world-2-line" />
                <span class="truncate">{{ site.title }}</span>
              </h3>
              <InboxRow
                :compact="compact"
                :finish="finish"
                :restore="restore"
                v-for="item in site.items"
                :key="item.id"
                child
                :item="item"
                :leaving="leaving.get(item.id)"
                :selected="item.id === selected"
                @hold="(on) => emit('hold', on ? item.id : undefined)"
                @open="emit('open', item)"
              />
            </section>
          </template>
          <InboxRow
            :compact="compact"
            :finish="finish"
            :restore="restore"
            v-for="item in group.items"
            v-else
            :key="item.id"
            child
            :item="item"
            :leaving="leaving.get(item.id)"
            :selected="item.id === selected"
            @hold="(on) => emit('hold', on ? item.id : undefined)"
            @open="emit('open', item)"
          />
        </div>
      </template>
    </li>
  </TransitionGroup>
</template>
