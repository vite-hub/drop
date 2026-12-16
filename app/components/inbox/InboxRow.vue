<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { InboxItem } from "#shared/inbox"

const {
  item,
  finish,
  finishItem,
  restore,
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
  finish?: (item: InboxItem, snoozeUntil?: number) => Promise<boolean>
  finishItem?: InboxItem
  child?: boolean
  compact?: boolean
  leaving?: Leaving
}>()
const emit = defineEmits<{ open: []; hold: [on: boolean] }>()

const target = computed(() => finishItem ?? item)
const rowAction = computed(() => (target.value.recipientName ? undefined : finish))
const where = computed(() => (item.access ? undefined : (item.folder?.title ?? item.drop?.title)))
const compactFolder = computed(() => compact && item.folder)
const rowWhere = computed(() => (child || compactFolder.value ? undefined : where.value))
const menuOpen = ref(false)
const offset = ref(0)
let track: SwipeTrack | null = null
function begin(event: TouchEvent) {
  cancel()
  const touch = event.touches[0]
  track =
    rowAction.value && !restore && touch && event.touches.length === 1 && (window.visualViewport?.scale ?? 1) === 1
      ? startSwipe(touch.clientX, touch.clientY, event.timeStamp, innerWidth)
      : null
}
function move(event: TouchEvent) {
  const touch = event.touches[0]
  if (!track || !touch || event.touches.length !== 1) return cancel()
  const dx = moveSwipe(track, touch.clientX, touch.clientY, event.timeStamp)
  if (dx !== null) offset.value = Math.min(0, dx)
}
function cancel() {
  track = null
  offset.value = 0
}
function end(event: TouchEvent) {
  if (
    track &&
    event.currentTarget instanceof HTMLElement &&
    endSwipe(track, event.timeStamp, event.currentTarget.clientWidth) === 1
  ) {
    event.preventDefault()
    void finish?.(target.value)
  }
  cancel()
}
function holdMenu(open: boolean) {
  menuOpen.value = open
  if (leaving) emit("hold", open)
}

const senderOrRecipient = computed(() => (item.recipientName ? `To ${item.recipientName}` : item.author.name))
const subject = computed(() => (!item.access && item.conversationId && item.subject !== item.body ? item.subject : ""))
const isUnread = computed(() => unread || !item.read)
const { data: me } = useMe()
const mention = computed(() => {
  const name = me.value?.name
  return item.kind === "mention" && name && item.body.startsWith(`@${name}`) ? name : undefined
})
const label = computed(() =>
  [
    isUnread.value ? "Unread" : "",
    item.recipientName ? senderOrRecipient.value : writerDetail(item.author),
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
    class="relative flex items-center gap-0.5 overflow-clip rounded-lg"
    @pointerenter="leaving && emit('hold', true)"
    @pointerleave="leaving && !menuOpen && emit('hold', false)"
  >
    <div
      v-if="offset < 0"
      aria-hidden="true"
      class="absolute inset-0 flex items-center justify-end gap-1 bg-inverted pr-4 text-sm font-medium text-inverted"
    >
      <Icon name="i-mingcute-check-line" class="size-4" /> Done
    </div>
    <div
      class="group inbox-row relative grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center bg-default"
      :data-menu-open="menuOpen || undefined"
      :style="offset ? { transform: `translateX(${offset}px)` } : undefined"
    >
      <button
        @touchstart.passive="begin"
        @touchmove.passive="move"
        @touchend="end"
        @touchcancel="cancel"
        :aria-current="selected ? 'true' : undefined"
        :aria-label="label"
        class="relative col-span-full row-start-1 w-full min-w-0 touch-pan-y touch-pinch-zoom cursor-pointer gap-y-1 rounded-lg py-2.5 pr-3 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--ui-border-inverted)"
        :class="[
          selected ? 'bg-accented/70' : 'group-hover:bg-elevated group-data-menu-open:bg-elevated',
          leaving && 'opacity-60',
          compactFolder
            ? 'grid grid-cols-[minmax(0,1fr)_fit-content(33%)] items-start gap-x-3'
            : 'grid grid-cols-subgrid pointer-coarse:col-span-1',
        ]"
        type="button"
        @click="emit('open')"
      >
        <span class="flex min-w-0 items-baseline gap-2 text-xs text-muted" :class="compact && 'col-span-full'">
          <span
            v-if="isUnread && !compact"
            aria-hidden="true"
            class="size-1.5 shrink-0 self-center rounded-full bg-info"
            data-unread
          />
          <AuthorAvatar v-if="!item.recipientName" :author="item.author" />
          <span v-if="!item.recipientName && item.author.agent" class="min-w-0 truncate">
            <strong class="text-sm font-semibold text-highlighted">{{ item.author.agent }}</strong>
            · {{ item.author.name }}<template v-if="item.author.via"> via {{ item.author.via }}</template>
          </span>
          <span v-else class="truncate text-sm font-semibold text-highlighted">{{ senderOrRecipient }}</span>
          <span v-if="!item.recipientName && !item.author.agent && inboxVerb(item)" class="truncate max-sm:hidden">{{
            inboxVerb(item)
          }}</span>
          <span v-if="item.doneBy" class="truncate">Done by {{ item.doneBy }}</span>
          <span class="ml-auto flex max-w-3/5 shrink-0 items-baseline gap-2">
            <span v-if="rowWhere" class="inbox-where flex min-w-0 items-center gap-1 self-center">
              <span
                v-if="!item.folder && item.drop?.label"
                class="max-w-1/2 shrink-0 truncate rounded-sm bg-elevated px-1 font-mono leading-4 tracking-tight text-toned"
                >{{ item.drop.label }}</span
              >
              <Icon v-else-if="item.folder" class="size-3.5 shrink-0" name="i-mingcute-folder-line" />
              <span class="truncate">{{ rowWhere }}</span>
            </span>
            <RelativeTime class="inbox-time shrink-0 tabular-nums" format="short" :at="item.createdAt" />
          </span>
        </span>
        <span v-if="subject" class="col-span-full block truncate text-sm font-medium text-highlighted">
          {{ subject }}
        </span>
        <span
          class="line-clamp-2 text-sm break-words"
          :class="[
            isUnread ? 'text-default' : 'text-toned',
            compact && isUnread && 'font-medium',
            !compactFolder && 'col-span-full',
          ]"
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
        <span v-if="compactFolder" class="flex min-h-5 min-w-0 items-center gap-1.5 text-xs text-muted">
          <Icon class="size-3.5 shrink-0" name="i-mingcute-folder-line" />
          <span class="truncate">{{ where }}</span>
        </span>
        <span
          v-if="leaving"
          :key="leaving.run"
          aria-hidden="true"
          class="leaving absolute inset-x-3 bottom-0.5 h-0.5 origin-left rounded-full bg-inverted"
          :style="{
            '--leaving-ms': `${leaving.duration}ms`,
            animationPlayState: leaving.paused ? 'paused' : 'running',
          }"
        />
      </button>
      <div
        v-if="rowAction"
        class="inbox-actions relative col-start-2 row-start-1 mt-1.5 mr-1 flex items-center self-start pointer-fine:absolute pointer-fine:top-0 pointer-fine:right-0 pointer-coarse:mt-0 pointer-coarse:self-center"
      >
        <InboxSnooze v-if="!restore" @snooze="(until) => finish?.(target, until)" @hold="holdMenu" />
        <InboxDone
          class="hover:bg-accented"
          :class="{ 'pointer-coarse:hidden': !restore }"
          :title="restore ? 'Restore' : 'Done'"
          :item="target"
          :restore="restore"
          :finish="rowAction"
        />
      </div>
    </div>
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
