<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { InboxItem } from "#shared/inbox"

const {
  item,
  selected = false,
  child = false,
  compact = false,
  unread,
  leaving,
} = defineProps<{
  item: InboxItem
  selected?: boolean
  unread?: boolean
  restore?: boolean
  finish?: (item: InboxItem) => Promise<boolean>
  finishItem?: InboxItem
  child?: boolean
  compact?: boolean
  leaving?: Leaving
}>()
const emit = defineEmits<{ open: []; hold: [on: boolean] }>()

const senderOrRecipient = computed(() => (item.recipientName ? `To ${item.recipientName}` : item.author.name))
const subject = computed(() => (!item.access && item.conversationId && item.subject !== item.body ? item.subject : ""))
const where = computed(() => (item.access ? undefined : (item.folder?.title ?? item.drop?.title)))
const isUnread = computed(() => unread || !item.read)
const { data: me } = useMe()
const mention = computed(() => {
  const name = me.value?.name
  return item.kind === "mention" && name && item.body.startsWith(`@${name}`) ? name : undefined
})
const label = computed(() =>
  [
    isUnread.value ? "Unread" : "",
    senderOrRecipient.value,
    item.recipientName ? "" : inboxVerb(item),
    subject.value,
    item.body,
    child ? "" : where.value,
    leaving ? "Moves to Done in a moment" : "",
  ]
    .filter(Boolean)
    .join(", "),
)
</script>

<template>
  <div
    class="flex items-center gap-0.5"
    @pointerenter="leaving && emit('hold', true)"
    @pointerleave="leaving && emit('hold', false)"
  >
    <button
      :aria-current="selected ? 'true' : undefined"
      :aria-label="label"
      class="relative w-full min-w-0 cursor-pointer gap-y-1 rounded-lg py-2.5 pr-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
      :class="[
        compact ? 'pl-2.5' : 'pl-6',
        selected ? 'bg-accented/70' : 'hover:bg-elevated',
        leaving && 'opacity-60',
        compact && item.folder
          ? 'grid grid-cols-[minmax(0,1fr)_fit-content(33%)] items-start gap-x-3'
          : 'flex flex-col',
      ]"
      type="button"
      @click="emit('open')"
    >
      <span
        v-if="isUnread && !compact"
        aria-hidden="true"
        class="absolute top-[1.15rem] left-2.5 size-1.5 rounded-full bg-info"
        data-unread
      />
      <span class="col-span-full flex min-w-0 items-center gap-2 text-xs text-muted">
        <UiAvatar
          v-if="!item.recipientName"
          :alt="item.author.name"
          class="size-5 shrink-0 text-[9px]"
          :src="item.author.image ?? undefined"
        />
        <span class="truncate text-sm font-semibold text-highlighted">{{ senderOrRecipient }}</span>
        <span v-if="item.author.agent" class="truncate">via {{ item.author.agent }}</span>
        <span v-if="!item.recipientName" class="truncate max-sm:hidden">{{ inboxVerb(item) }}</span>
        <span v-if="item.doneBy" class="truncate">Done by {{ item.doneBy }}</span>
        <RelativeTime class="ml-auto shrink-0 tabular-nums" format="short" :at="item.createdAt" />
      </span>
      <span v-if="subject" class="col-span-full block truncate text-sm font-medium text-highlighted">
        {{ subject }}
      </span>
      <span
        class="line-clamp-2 text-sm break-words"
        :class="[isUnread ? 'text-default' : 'text-toned', compact && isUnread && 'font-medium']"
      >
        <template v-if="mention">
          <span
            class="inline-flex items-center gap-1 rounded-full bg-elevated pr-1.5 align-middle text-xs font-medium text-highlighted"
          >
            <UiAvatar :alt="mention" class="size-4 text-[8px]" :src="me?.image ?? undefined" />{{ mention }}
          </span>
          {{ item.body.slice(mention.length + 1) }}
        </template>
        <template v-else>{{ item.body }}</template>
      </span>
      <span
        v-if="!child && where"
        class="flex min-w-0 items-center gap-1.5 text-xs text-muted"
        :class="compact && item.folder && 'min-h-5'"
      >
        <span
          v-if="!item.folder && item.drop?.label"
          class="max-w-1/2 shrink-0 truncate rounded-sm bg-elevated px-1 font-mono leading-4 tracking-tight text-toned"
          >{{ item.drop.label }}</span
        >
        <Icon v-else-if="item.folder" class="size-3.5 shrink-0" name="i-mingcute-folder-line" />
        <span class="truncate">{{ where }}</span>
      </span>
      <span
        v-if="leaving"
        :key="leaving.run"
        aria-hidden="true"
        class="leaving absolute inset-x-3 bottom-0.5 h-0.5 origin-left rounded-full bg-inverted"
        :style="{ '--leaving-ms': `${leaving.duration}ms`, animationPlayState: leaving.paused ? 'paused' : 'running' }"
      />
    </button>
    <InboxDone v-if="finish" :item="finishItem ?? item" :restore="restore" :finish="finish" />
  </div>
</template>

<style scoped>
.leaving {
  animation: leaving var(--leaving-ms) linear forwards;
}
@keyframes leaving {
  to {
    transform: scaleX(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .leaving {
    animation: none;
  }
}
</style>
