<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { InboxItem } from "#shared/inbox"

const {
  item,
  finish,
  finishItem,
  restore,
  selected = false,
  compact = false,
  count = 1,
  unread,
  leaving,
} = defineProps<{
  item: InboxItem
  selected?: boolean
  unread?: boolean
  restore?: boolean
  finish?: (item: InboxItem, snoozeUntil?: number) => Promise<boolean>
  finishItem?: InboxItem
  compact?: boolean
  count?: number
  leaving?: Leaving
}>()
const emit = defineEmits<{ open: []; hold: [on: boolean] }>()

const target = computed(() => finishItem ?? item)
const rowAction = computed(() => (target.value.recipientName ? undefined : finish))
const where = computed(() => (item.access ? undefined : (item.folder?.title ?? item.drop?.title)))
const compactFolder = computed(() => compact && item.folder)
const title = computed(() => subject.value || (compact || item.access ? "" : (item.drop?.title ?? "")))
const rowWhere = computed(() => {
  if (compactFolder.value) return
  return compact ? where.value : item.access ? undefined : (item.folder?.title ?? item.drop?.label ?? undefined)
})
const menuOpen = ref(false)
const snoozing = ref(false)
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
  if (dx !== null) offset.value = dx
}
function cancel() {
  track = null
  offset.value = 0
}
function end(event: TouchEvent) {
  const by =
    track && event.currentTarget instanceof HTMLElement
      ? endSwipe(track, event.timeStamp, event.currentTarget.clientWidth)
      : 0
  if (by) event.preventDefault()
  if (by === 1) void finish?.(target.value)
  if (by === -1) snoozing.value = true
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
    title.value,
    item.body,
    count > 1 ? `${count} updates` : "",
    title.value === where.value ? "" : where.value,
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
      v-if="offset"
      aria-hidden="true"
      class="absolute inset-0 flex items-center gap-1 bg-inverted px-4 text-sm font-medium text-inverted"
      :class="offset < 0 && 'justify-end'"
    >
      <template v-if="offset < 0"><Icon name="i-mingcute-check-line" class="size-4" /> Done</template>
      <template v-else><Icon name="i-mingcute-time-line" class="size-4" /> Snooze</template>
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
            : compact
              ? 'grid grid-cols-subgrid pointer-coarse:col-span-1'
              : 'flex gap-3 pointer-coarse:col-span-1',
        ]"
        type="button"
        @click="emit('open')"
      >
        <AuthorAvatar v-if="!compact && !item.recipientName" class="mt-0.5 self-start" :author="item.author" large />
        <UiAvatar v-else-if="!compact" :alt="item.recipientName" class="mt-0.5 size-9 shrink-0 self-start text-sm" />
        <span :class="compact ? 'contents' : 'flex min-w-0 flex-1 flex-col gap-0.5'">
          <span class="flex min-w-0 items-baseline gap-2 text-xs text-muted" :class="compact && 'col-span-full'">
            <span
              v-if="isUnread && !compact"
              aria-hidden="true"
              class="size-1.5 shrink-0 self-center rounded-full bg-info"
              data-unread
            />
            <AuthorAvatar v-if="compact && !item.recipientName" :author="item.author" />
            <span v-if="!item.recipientName && item.author.agent" class="min-w-0 truncate">
              <strong :class="compact ? 'text-sm font-semibold text-highlighted' : 'font-medium text-toned'">{{
                item.author.agent
              }}</strong>
              · {{ item.author.name }}<template v-if="item.author.via"> via {{ item.author.via }}</template>
            </span>
            <span
              v-else
              class="truncate"
              :class="compact ? 'text-sm font-semibold text-highlighted' : 'font-medium text-toned'"
              >{{ senderOrRecipient }}</span
            >
            <span v-if="!item.recipientName && !item.author.agent && inboxVerb(item)" class="truncate max-sm:hidden">{{
              inboxVerb(item)
            }}</span>
            <span v-if="count > 1" class="shrink-0 rounded-sm bg-elevated px-1 leading-4 text-toned tabular-nums">{{
              count
            }}</span>
            <span v-if="item.doneBy" class="truncate">Done by {{ item.doneBy }}</span>
            <span class="ml-auto flex max-w-3/5 shrink-0 items-baseline gap-2">
              <span v-if="rowWhere" class="inbox-where flex min-w-0 items-center gap-1 self-center">
                <span
                  v-if="!item.folder && item.drop?.label"
                  class="shrink-0 truncate rounded-sm bg-elevated px-1 font-mono leading-4 tracking-tight text-toned"
                  :class="compact && 'max-w-1/2'"
                  >{{ item.drop.label }}</span
                >
                <template v-if="item.folder || compact">
                  <Icon v-if="item.folder" class="size-3.5 shrink-0" name="i-mingcute-folder-line" />
                  <span class="truncate">{{ compact ? rowWhere : item.folder?.title }}</span>
                </template>
              </span>
              <RelativeTime class="inbox-time shrink-0 tabular-nums" format="short" :at="item.createdAt" />
            </span>
          </span>
          <span
            v-if="title"
            class="col-span-full block truncate text-sm text-highlighted"
            :class="compact ? 'font-medium' : isUnread ? 'font-semibold' : 'font-normal'"
            data-row-title
          >
            {{ title }}
          </span>
          <span
            class="text-sm break-words"
            :class="[
              compact ? 'line-clamp-2' : 'truncate',
              isUnread && (compact || !title) ? 'font-medium text-default' : 'text-toned',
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
        <InboxSnooze
          v-if="!restore"
          v-model:open="snoozing"
          @snooze="(until) => finish?.(target, until)"
          @hold="holdMenu"
        />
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
