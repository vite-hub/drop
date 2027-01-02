<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import type { InboxItem } from "#shared/inbox"
import type { Viewer } from "#shared/types"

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
const canSnooze = computed(() => !restore && !target.value.recipientName)
const where = computed(() => item.folder?.title ?? item.drop?.title)
const compactFolder = computed(() => compact && item.folder)
const preview = computed(() => inboxPreview(item))
const title = computed(() => (compact && (!item.conversationId || !preview.value.excerpt) ? "" : preview.value.title))
const excerpt = computed(() => (title.value ? preview.value.excerpt : item.body))
const menuOpen = ref(false)
const snoozing = ref(false)
const offset = ref(0)
let track: SwipeTrack | null = null
function begin(event: TouchEvent) {
  cancel()
  const touch = event.touches[0]
  track =
    finish && !restore && touch && event.touches.length === 1 && (window.visualViewport?.scale ?? 1) === 1
      ? startSwipe(touch.clientX, touch.clientY, event.timeStamp, innerWidth)
      : null
}
function move(event: TouchEvent) {
  const touch = event.touches[0]
  if (!track || !touch || event.touches.length !== 1) return cancel()
  const dx = moveSwipe(track, touch.clientX, touch.clientY, event.timeStamp)
  if (dx !== null) offset.value = canSnooze.value ? dx : Math.min(dx, 0)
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
  if (by === -1 && canSnooze.value) snoozing.value = true
  cancel()
}
function holdMenu(open: boolean) {
  menuOpen.value = open
  if (leaving) emit("hold", open)
}

const senderOrRecipient = computed(() => (item.recipientName ? `To ${item.recipientName}` : item.author.name))
const isUnread = computed(() => unread || !item.read)
const { data: me } = useNuxtData<Viewer | null>(keys.me)
const mention = computed(() => {
  const name = me.value?.name
  return item.kind === "mention" && name && item.body.startsWith(`@${name}`) ? name : undefined
})
const working = computed(() => item.author.state === "working" && item.author.agent)
const label = computed(() =>
  [
    isUnread.value ? "Unread" : "",
    item.recipientName ? senderOrRecipient.value : writerDetail(item.author),
    item.recipientName ? "" : inboxVerb(item),
    title.value,
    item.author.state ? `${item.author.agent} is ${item.author.state}` : "",
    working.value ? "" : excerpt.value,
    count > 1 ? `${count} updates` : "",
    title.value === where.value ? "" : where.value,
    item.doneBy ? `Done by ${item.doneBy}` : "",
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
        class="relative transition-colors duration-150 ease-out col-span-full row-start-1 w-full min-w-0 touch-pan-y touch-pinch-zoom cursor-pointer gap-y-1 rounded-lg pr-3 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-inverted"
        :class="[
          selected ? 'bg-accented/70' : 'group-hover:bg-elevated group-data-menu-open:bg-elevated',
          leaving && 'opacity-60',
          compactFolder
            ? 'grid grid-cols-[minmax(0,1fr)_fit-content(33%)] items-start gap-x-3 py-2.5'
            : compact
              ? 'grid grid-cols-subgrid py-2.5'
              : 'flex items-center gap-3 py-2 pointer-coarse:col-span-1',
        ]"
        type="button"
        @click="emit('open')"
      >
        <AgentState
          v-if="!compact"
          class="group-hover:[--agent-state-behind:var(--ui-bg-elevated)]"
          :state="item.author.state"
        >
          <InboxSource :item="item" :user-id="me?.id" />
        </AgentState>
        <span :class="compact ? 'contents' : 'flex min-w-0 flex-1 flex-col gap-0.5'">
          <span v-if="compact" class="col-span-full flex min-w-0 items-center gap-2 text-xs text-muted">
            <AuthorAvatar v-if="!item.recipientName" :author="item.author" />
            <span v-if="!item.recipientName && item.author.agent" class="min-w-0 truncate">
              <strong class="text-sm font-semibold text-highlighted">{{ item.author.agent }}</strong>
              · {{ item.author.name }}<template v-if="item.author.via"> via {{ item.author.via }}</template>
            </span>
            <span v-else class="truncate text-sm font-semibold text-highlighted">{{ senderOrRecipient }}</span>
            <span v-if="!item.recipientName && !item.author.agent && inboxVerb(item)" class="truncate max-sm:hidden">{{
              inboxVerb(item)
            }}</span>
            <span class="inbox-meta ml-auto flex max-w-3/5 shrink-0 items-center gap-2">
              <span v-if="!item.folder && item.drop" class="flex min-w-0 items-center gap-1">
                <span
                  v-if="item.drop.label"
                  class="max-w-1/2 truncate rounded-sm bg-elevated px-1 font-mono leading-4 text-toned"
                  >{{ item.drop.label }}</span
                >
                <span class="truncate">{{ where }}</span>
              </span>
              <RelativeTime class="shrink-0 tabular-nums" format="short" :at="item.createdAt" />
            </span>
          </span>
          <span
            v-if="title"
            class="col-span-full flex min-w-0 items-center gap-2 text-sm text-highlighted"
            :class="[compact ? 'font-medium' : isUnread && 'font-semibold', finish && !compact && 'inbox-heading']"
            data-row-title
          >
            <span class="truncate">{{ title }}</span>
            <span v-if="count > 1" class="shrink-0 rounded-sm bg-elevated px-1 text-xs text-toned tabular-nums">{{
              count
            }}</span>
            <span
              v-if="isUnread && !compact"
              aria-hidden="true"
              class="ml-auto size-1.5 shrink-0 rounded-full bg-info"
              data-unread
            />
          </span>
          <AgentWorking v-if="working" class="col-span-full truncate text-sm text-muted" :name="working" />
          <span
            v-else-if="excerpt"
            class="text-sm break-words"
            :class="[
              compact ? 'line-clamp-2' : 'truncate',
              isUnread && compact ? 'font-medium text-default' : 'text-toned',
              !compactFolder && 'col-span-full',
            ]"
          >
            <template v-if="mention">
              <span
                class="inline-flex items-center gap-1 rounded-full bg-elevated pr-1.5 align-middle text-xs font-medium text-highlighted"
              >
                <UiAvatar :alt="mention" size="3xs" :src="me?.image ?? undefined" />{{ mention }}
              </span>
              {{ excerpt.slice(mention.length + 1) }}
            </template>
            <template v-else>{{ excerpt }}</template>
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
        v-if="finish"
        class="inbox-actions relative rounded-md transition-opacity duration-150 ease-out col-start-2 row-start-1 mr-1 flex items-center pointer-fine:absolute pointer-fine:right-0"
        :class="compact || excerpt || working ? 'self-start pointer-fine:top-1.5' : 'self-center'"
      >
        <InboxSnooze
          v-if="canSnooze"
          v-model:open="snoozing"
          @snooze="(until) => finish?.(target, until)"
          @hold="holdMenu"
        />
        <InboxDone
          icon-only
          class="hover:bg-accented pointer-coarse:size-11"
          :class="{ 'pointer-coarse:hidden': canSnooze }"
          :title="restore ? 'Restore' : 'Done'"
          :item="target"
          :restore="restore"
          :finish="finish"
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
