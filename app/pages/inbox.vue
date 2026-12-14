<script setup lang="ts">
import { breakpointsTailwind } from "@vueuse/core"
import type { InboxItem } from "#shared/inbox"
import type { InboxView } from "~/utils/inbox"

useSeoMeta({ title: "Inbox", robots: "noindex, nofollow" })

const route = useRoute("inbox")
const pending = useInbox()
const history = useInbox("done")
const queue = useInbox("queue")
const { unread } = pending
const { unread: releaseUnread, markRead: markRelease } = useReleaseNotice()

const view = computed<InboxView>(() => {
  const value = route.query.view
  return value === "folders" || value === "done" || value === "queue" ? value : "messages"
})
const done = computed(() => view.value === "done")
const list = computed(() => (view.value === "queue" ? queue : done.value ? history : pending))
const tabs = computed(() =>
  (
    [
      { value: "messages", label: "Inbox" },
      { value: "queue", label: "Queue" },
      { value: "done", label: "Done" },
      { value: "folders", label: "Folders" },
    ] as const
  ).filter(
    (tab) =>
      tab.value !== "queue" || view.value === "queue" || pending.followedFolders.value.some((folder) => folder.queue),
  ),
)
const items = computed(() => list.value.items.value)
const next = computed(() => list.value.next.value)
const status = computed(() => list.value.status.value)
const error = computed(() => list.value.error.value)
const refresh = () => list.value.refresh()
if (import.meta.client) useEventBus("drop:moved").on(refresh)
watch(
  list,
  (active, previous) => {
    if ((previous || active !== pending) && import.meta.client) void active.refresh()
  },
  { immediate: true },
)
const viewQuery = computed((): Record<string, string> => (view.value === "messages" ? {} : { view: view.value }))
const dropId = computed(() => textValue(route.query.drop))
const version = computed(() => Number(route.query.v) || undefined)
const conversationId = computed(() => textValue(route.query.conversation))
const composing = computed(() => route.query.compose === "1")
const itemId = computed(() => textValue(route.query.item))
const detail = computed(() => Boolean(dropId.value || conversationId.value || composing.value))
const full = computed(() => route.query.full === "1")

const wide = useBreakpoints(breakpointsTailwind, { ssrWidth: 1280 }).greaterOrEqual("lg")
const showList = computed(() => (wide.value ? !(full.value && detail.value) : !detail.value))
const showDetail = computed(() => wide.value || detail.value)

const setQuery = useSetQuery()
const go = (query: Record<string, string>) => navigateTo({ path: "/inbox", query })
const open = (item: InboxItem) => go({ ...viewQuery.value, ...inboxQuery(item) })
const openFolder = (id: string) => go({ view: "folders", drop: id, ...(full.value ? { full: "1" } : {}) })
const openDrop = (id: string) => go({ drop: id, ...viewQuery.value })
const showView = (value: InboxView) => go(value === "messages" ? {} : { view: value })
const close = () => go(viewQuery.value)
const sent = (id: string) => go({ conversation: id })
const toggleFull = () => setQuery({ full: full.value ? undefined : "1" })
const back = () => (wide.value ? toggleFull() : close())
const backLabel = computed(() => (view.value === "folders" ? "Back to folders" : "Back to Inbox"))

const markLabel = computed(() => (next.value ? "Mark loaded items as read" : "Mark all as read"))
const selected = computed(() => items.value.find((item) => item.id === itemId.value))
const conversationTarget = computed(() => {
  const id = conversationId.value
  return id ? items.value.find((item) => item.conversationId === id && !item.recipientName) : undefined
})
watch(
  () => selected.value?.id,
  () => {
    const item = selected.value
    if (item && !done.value && !conversationId.value) void list.value.markRead(inboxThread(items.value, item))
  },
  { immediate: true },
)
function readAll() {
  markRelease()
  void list.value.markRead(items.value)
}

const expanded = ref(new Set<string>())
const rows = computed(() =>
  inboxGroups(items.value).flatMap((group) => {
    if (!expanded.value.has(group.key)) return [group.items.find((item) => item.id === itemId.value) ?? group.head]
    return group.folder ? inboxSites(group).flatMap((site) => site.items) : group.items
  }),
)
const rowIndex = computed(() => rows.value.findIndex((row) => row.id === itemId.value))
const scroll = useTemplateRef("scroll")
if (import.meta.client) {
  watchEffect(() => {
    if (view.value === "folders" || composing.value) return
    if (itemId.value && rowIndex.value === -1) return
    const upcoming = rows.value[rowIndex.value + 1]
    if (!upcoming?.drop || upcoming.drop.id === dropId.value) return
    const query = inboxQuery(upcoming)
    if (query.drop) warmDrop(upcoming.drop, { version: Number(query.v) || undefined })
  })
}
async function step(by: number) {
  if (view.value === "folders" || composing.value || document.querySelector('[aria-modal="true"], :modal')) return
  const index = rowIndex.value < 0 ? (by > 0 ? 0 : rows.value.length - 1) : rowIndex.value + by
  if (index === rows.value.length && next.value) await list.value.more()
  const item = rows.value[index]
  if (!item) return
  await go({ ...viewQuery.value, ...inboxQuery(item), ...(full.value ? { full: "1" } : {}) })
  scroll.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" })
}

useEventListener(
  "keydown",
  (event: KeyboardEvent) => {
    const undo = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z"
    if (!undo && event.key !== "j" && event.key !== "k") return
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      (!undo && (event.ctrlKey || event.metaKey)) ||
      event.shiftKey
    )
      return
    if (view.value === "folders" || composing.value || document.querySelector("[data-pill-customize]")) return
    const target = event.composedPath()[0]
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.getRootNode() !== document || target.closest("input,textarea,select"))
    )
      return
    if (undo) {
      if (!event.repeat && runUndo()) event.preventDefault()
      return
    }
    event.preventDefault()
    void step(event.key === "j" ? 1 : -1)
  },
  { capture: true },
)

const recent = shallowRef<{ item: InboxItem; thread: InboxItem[]; quiet?: boolean }>()
const undoMs = 8000
const undoTimer = useTimeoutFn(() => (recent.value = undefined), undoMs, { immediate: false })
watch(view, () => (recent.value = undefined))
const saving = shallowRef<InboxItem>()
const undoAvailable = computed(() =>
  Boolean(recent.value && !saving.value && view.value !== "folders" && !composing.value),
)
function runUndo() {
  if (
    !undoAvailable.value ||
    document.querySelector('[aria-modal="true"], :modal, [data-marker], [data-pill-customize]')
  )
    return false
  void undoDone()
  return true
}
async function undoDone() {
  const change = recent.value
  if (!change || saving.value) return
  saving.value = change.item
  undoTimer.stop()
  later.forget(change.thread.map((entry) => entry.id))
  const restored = await list.value.changeDone(change.thread, false)
  saving.value = undefined
  if (!restored) undoTimer.start()
  else if (recent.value === change) {
    recent.value = undefined
    await open(change.item)
  }
}

async function finish(item: InboxItem) {
  if (saving.value) return false
  saving.value = item
  const source = list.value
  const thread = inboxThread(items.value, item)
  later.forget(thread.map((entry) => entry.id))
  const index = rowIndex.value
  const current = itemId.value
  const completed = await source.changeDone(thread, !done.value)
  if (!completed || source !== list.value) {
    saving.value = undefined
    return completed
  }
  if (!done.value) {
    recent.value = { item, thread }
    undoTimer.start()
  }
  if (current === itemId.value && index >= 0 && !selected.value) {
    const neighbor = wide.value && (rows.value[index] ?? rows.value.at(-1))
    if (neighbor) await open(neighbor)
    else await close()
  }
  saving.value = undefined
  return completed
}

const leaving = shallowRef<ReadonlyMap<string, Leaving>>(new Map())
const announcement = ref("")
const later = inboxAutoDone({
  change: (state) => (leaving.value = state),
  done: async (item, threads, closing) => {
    const loaded = pending.items.value
    const own = new Set(inboxThread(loaded, item))
    const thread = loaded.filter((entry) => own.has(entry) || (entry.threadId && threads.has(entry.threadId)))
    if (!(await pending.changeDone(thread.length ? thread : [item], true, { keepalive: closing })) || closing) return
    recent.value = { item, thread, quiet: true }
    undoTimer.start()
    announcement.value = `Moved to Done: ${item.subject || item.body}`
  },
})
let openedAt = Date.now()
const act = (threadId?: string) => {
  if (view.value === "messages" && selected.value) later.act(selected.value, threadId)
}
const threadIds = (id: string) => {
  const item = items.value.find((entry) => entry.id === id)
  return item ? inboxThread(items.value, item).map((entry) => entry.id) : [id]
}
watch(itemId, (id, previous) => {
  openedAt = Date.now()
  const now = id ? threadIds(id) : []
  if (previous && !now.includes(previous)) for (const entry of threadIds(previous)) later.leave(entry)
  for (const entry of now) later.back(entry)
})
watch(view, () => later.flush(false))
const outbox = useCommentsOutbox()
watch(outbox.entries, (entries, before) => {
  const known = new Set(before?.map((entry) => entry.id))
  for (const entry of entries)
    if (!known.has(entry.id) && entry.createdAt >= openedAt && dropOf(entry) === dropId.value)
      act(entry.kind === "reply" ? entry.input.threadId : undefined)
})

function inboxAction(id: string, shownVersion: number | undefined, threadId?: string) {
  const active = () => id === dropId.value && shownVersion === version.value
  if (!active()) return
  const current = selected.value ?? (saving.value?.id === itemId.value ? saving.value : undefined)
  const item = inboxDropTarget(items.value, current, threadId)
  if (item && !item.recipientName)
    return {
      item,
      restore: done.value,
      finish: (target: InboxItem) => (active() ? finish(target) : Promise.resolve(false)),
    }
}

const visibility = useDocumentVisibility()
const refreshVisible = () => visibility.value === "visible" && void refresh()
useIntervalFn(refreshVisible, 60_000)
watch(visibility, refreshVisible)
watch(visibility, (state) => later.hide(state !== "visible"), { immediate: true })
useEventListener("pagehide", () => later.flush(true))
onScopeDispose(() => later.flush(true))
defineShortcuts({ escape: () => (detail.value && !showList.value ? back() : undefined) })
</script>

<template>
  <div class="contents">
    <UDashboardPanel
      v-if="showList"
      id="inbox-list"
      :default-size="24"
      :max-size="40"
      :min-size="18"
      :resizable="wide && detail"
      :ui="{ body: 'p-0 sm:p-0 gap-0 overflow-hidden' }"
    >
      <template #body>
        <div class="flex min-h-0 flex-1 flex-col">
          <div class="mb-2 flex h-12 shrink-0 items-center gap-1 border-b border-default px-2">
            <UDashboardSidebarToggle class="lg:hidden" />
            <SidebarExpand />
            <div class="flex min-w-0 items-center overflow-x-auto" role="group" aria-label="Inbox view">
              <button
                v-for="item in tabs"
                :key="item.value"
                :aria-pressed="view === item.value"
                class="relative flex h-12 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-inverted"
                :class="
                  view === item.value
                    ? 'text-highlighted after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-inverted'
                    : 'text-muted hover:text-highlighted'
                "
                type="button"
                @click="showView(item.value)"
              >
                {{ item.label }}
                <span v-if="item.value === 'messages' && unread" class="text-xs text-muted tabular-nums">{{
                  unread
                }}</span>
              </button>
            </div>
            <span class="flex-1" />
            <UTooltip v-if="view === 'messages' && (unread || releaseUnread)" :text="markLabel">
              <UButton
                :aria-label="markLabel"
                color="neutral"
                icon="i-mingcute-check-circle-line"
                size="sm"
                variant="ghost"
                @click="readAll"
              />
            </UTooltip>
          </div>

          <div ref="scroll" class="min-h-0 flex-1 overflow-y-auto px-2 pb-24">
            <InboxFolders v-if="view === 'folders'" :selected="dropId" @open="openFolder" />
            <template v-else>
              <InboxRelease v-if="view === 'messages'" />
              <div
                v-if="error && !items.length"
                class="mx-2 rounded-lg border border-dashed border-default px-6 py-12 text-center"
                role="alert"
              >
                <UIcon name="i-mingcute-warning-line" class="size-6 text-error" />
                <p class="mt-3 font-medium text-highlighted">Couldn't load your Inbox</p>
                <UButton class="mt-4" color="neutral" label="Try again" variant="outline" @click="refresh()" />
              </div>
              <ul
                v-else-if="(status === 'pending' || status === 'idle') && !items.length"
                aria-hidden="true"
                class="flex flex-col gap-2 px-3"
              >
                <li v-for="index in 5" :key="index"><USkeleton class="h-16 w-full rounded-lg" /></li>
              </ul>
              <p
                v-else-if="!items.length && (view !== 'messages' || !releaseUnread) && !next"
                class="px-3 py-12 text-center text-sm text-muted"
              >
                {{ done ? "Nothing marked as done yet." : "You're all caught up." }}
              </p>
              <InboxMessages
                v-else
                v-model:expanded="expanded"
                :restore="done"
                :finish="done ? finish : undefined"
                :items="items"
                :leaving="leaving"
                :selected="itemId"
                @hold="later.hold"
                @open="open"
              />
              <div v-if="next" class="flex justify-center py-3">
                <UButton
                  color="neutral"
                  label="Show older"
                  :loading="list.loadingMore.value"
                  variant="ghost"
                  @click="list.more()"
                />
              </div>
            </template>
          </div>
          <p class="sr-only" role="status">{{ announcement }}</p>
          <div
            v-if="recent && !recent.quiet"
            :key="recent.item.id"
            class="relative flex shrink-0 items-center gap-2 border-t border-default px-4 py-2 text-sm"
            role="status"
          >
            <UIcon class="size-4 shrink-0 text-muted" name="i-mingcute-check-line" />
            <span class="min-w-0 flex-1 truncate">{{ recent.item.subject }}</span>
            <UButton
              label="Undo"
              class="pointer-coarse:min-h-11"
              color="neutral"
              size="sm"
              variant="ghost"
              :disabled="!!saving"
              @click="undoDone"
            />
            <span
              aria-hidden="true"
              class="absolute inset-x-0 top-0 h-0.5 origin-left bg-inverted undo-time motion-reduce:hidden"
              :style="{ '--undo-duration': undoMs + 'ms' }"
            />
          </div>
        </div>
      </template>
    </UDashboardPanel>

    <div v-if="showDetail" class="relative flex min-h-0 min-w-0 flex-1">
      <Suspense v-if="dropId">
        <InboxDrop
          :id="dropId"
          :key="`${dropId}@${version ?? ''}`"
          :version="version"
          :step="view === 'folders' ? undefined : step"
          :action="inboxAction"
          :undo="{ available: undoAvailable, run: runUndo }"
        >
          <UTooltip :text="showList ? 'Full screen' : backLabel">
            <UButton
              :aria-label="showList ? 'Full screen' : backLabel"
              class="shrink-0"
              data-review-primary
              color="neutral"
              :icon="showList ? 'i-mingcute-fullscreen-line' : 'i-mingcute-arrow-left-line'"
              size="xs"
              @click="showList ? toggleFull() : back()"
            />
          </UTooltip>
        </InboxDrop>
      </Suspense>
      <UDashboardPanel v-else id="inbox-detail" :ui="{ body: 'p-0 sm:p-0 gap-0 overflow-y-auto' }">
        <template #body>
          <UButton
            v-if="detail && !showList"
            class="mt-2 ml-2 self-start"
            color="neutral"
            icon="i-mingcute-arrow-left-line"
            :label="backLabel"
            size="sm"
            variant="ghost"
            @click="back"
          />
          <InboxCompose v-if="composing" @sent="sent" />
          <InboxConversation
            v-else-if="conversationId"
            :id="conversationId"
            :key="conversationId"
            @drop="openDrop"
            @replied="act()"
          >
            <InboxDone :item="conversationTarget" :restore="done" :finish="finish" />
          </InboxConversation>
          <div v-else class="m-auto max-w-xs px-6 text-center">
            <UIcon name="i-mingcute-inbox-line" class="size-6 text-dimmed" />
            <p class="mt-3 text-sm text-muted">
              {{ view === "folders" ? "Pick a folder to read it here." : "Pick a message to read it here." }}
            </p>
          </div>
        </template>
      </UDashboardPanel>
    </div>
  </div>
</template>

<style scoped>
.undo-time {
  animation: undo-time var(--undo-duration) linear forwards;
}
@keyframes undo-time {
  to {
    transform: scaleX(0);
  }
}
</style>
