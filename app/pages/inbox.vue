<script setup lang="ts">
import { breakpointsTailwind } from "@vueuse/core"
import type { InboxItem } from "#shared/inbox"
import type { InboxEntry, InboxNav, InboxView } from "~/utils/inbox"

useSeoMeta({ title: "Inbox", robots: "noindex, nofollow" })

const route = useRoute("inbox")
const folder = computed(() => textValue(route.query.folder))
const pending = useInbox("pending", () => folder.value)
const history = useInbox("done", () => folder.value)
const { unread } = pending
const { version: releaseVersion, unread: releaseUnread, markRead: markRelease } = useReleaseNotice()

const view = computed<InboxView>(() => (route.query.view === "done" ? "done" : "messages"))
const done = computed(() => view.value === "done")
const list = computed(() => (done.value ? history : pending))
const tabs = [
  { value: "messages", label: "Inbox" },
  { value: "done", label: "Done" },
] as const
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
const listQuery = (doneView: boolean, id: string | undefined): Record<string, string> => ({
  ...(doneView ? { view: "done" } : {}),
  ...(id ? { folder: id } : {}),
})
const viewQuery = computed(() => listQuery(done.value, folder.value))
const dropId = computed(() => textValue(route.query.drop))
const version = computed(() => Number(route.query.v) || undefined)
const conversationId = computed(() => textValue(route.query.conversation))
const composing = computed(() => route.query.compose === "1")
const itemId = computed(() => textValue(route.query.item))
const release = computed(() => route.query.release === releaseVersion)
const atEnd = computed(() => route.query.end === "1" && !done.value && items.value.length > 0 && !next.value)
watch([status, atEnd], () => {
  if (route.query.end === "1" && status.value === "success" && !atEnd.value)
    void navigateTo({ path: "/inbox", query: viewQuery.value }, { replace: true })
})
const detail = computed(() =>
  Boolean(dropId.value || conversationId.value || composing.value || release.value || atEnd.value),
)
const empty = computed(
  () =>
    !detail.value &&
    !done.value &&
    !folder.value &&
    status.value === "success" &&
    !items.value.length &&
    !next.value &&
    !releaseUnread.value,
)

const wide = useBreakpoints(breakpointsTailwind, { ssrWidth: 1280 }).greaterOrEqual("lg")
const showList = computed(() => wide.value || !detail.value)

const go = (query: Record<string, string>, replace = false) => navigateTo({ path: "/inbox", query }, { replace })
const open = (item: InboxItem) => go({ ...viewQuery.value, ...inboxQuery(item) })
const openDrop = (id: string) => go({ drop: id, ...viewQuery.value })
const showView = (value: InboxView) => go(listQuery(value === "done", folder.value))
const filterFolder = (id: string | undefined) => go(listQuery(done.value, id))
const close = () => go(viewQuery.value)
const sent = () => close()
const backLabel = "Back to Inbox"

const markLabel = computed(() => (next.value ? "Mark loaded items as read" : "Mark all as read"))
const groups = computed(() => inboxGroups(items.value))
const selected = computed(() => items.value.find((item) => item.id === itemId.value))
const conversationTarget = computed(() => {
  const id = conversationId.value
  return id ? items.value.find((item) => item.conversationId === id && !item.recipientName) : undefined
})
watch(
  () => selected.value?.id,
  () => {
    const item = selected.value
    if (!item || done.value || conversationId.value) return
    const row = groups.value.find((group) => group.items.includes(item))
    void list.value.markRead(row?.items ?? [item])
  },
  { immediate: true },
)
function readAll() {
  markRelease()
  void list.value.markRead(items.value)
}

const listed = computed(() =>
  groups.value.map(({ key, head, items: updates }) => ({
    key,
    row: updates.find(({ id }) => id === itemId.value) ?? head,
    items: updates,
  })),
)
const trail = shallowRef<InboxEntry[]>([])
watch(
  [listed, itemId, detail, showList],
  () => {
    trail.value = detail.value ? inboxTrail(listed.value, trail.value, itemId.value, !showList.value) : listed.value
  },
  { immediate: true, flush: "sync" },
)
function leaveTrail(finished: InboxItem[]) {
  const ids = new Set(finished.map(({ id }) => id))
  trail.value = trail.value.filter(({ row }) => !ids.has(row.id))
}
const rows = computed(() => trail.value.map(({ row }) => row))
const rowIndex = computed(() => rows.value.findIndex((row) => row.id === itemId.value))
const loadingDrop = ref(false)
const review = useInboxWindow(rows, itemId, () => composing.value || loadingDrop.value)
const swipe = useInboxSwipe(
  () => ({
    before: atEnd.value ? rows.value.at(-1) : rows.value[rowIndex.value - 1],
    after: atEnd.value ? undefined : rows.value[rowIndex.value + 1],
  }),
  () => itemId.value,
  () => !done.value && !next.value && !atEnd.value,
  step,
)
const { previews } = swipe
const nav = computed<InboxNav | undefined>(() =>
  showList.value
    ? undefined
    : { swipe, at: rowIndex.value, count: rows.value.length, hasMore: Boolean(next.value) || !done.value },
)
const router = useRouter()
const dots = computed(() =>
  rows.value.map((row) => ({ id: row.id, title: row.drop?.title || row.subject || row.body, row })),
)
const dotLink = ({ row }: { row: InboxItem }) =>
  router.resolve({ path: "/inbox", query: { ...viewQuery.value, ...inboxQuery(row) } }).fullPath
const messageCard = useTemplateRef("messageCard")
useCardSwipe({
  inbox: () => swipe,
  card: messageCard,
  enabled: () => !wide.value && (atEnd.value || rowIndex.value >= 0),
  can: (by) =>
    by < 0
      ? atEnd.value || rowIndex.value > 0
      : !atEnd.value && (!done.value || rowIndex.value + 1 < rows.value.length || !!next.value),
  step,
  moving: () => false,
})
const scroll = useTemplateRef("scroll")
let listTop = 0
watch(
  showList,
  (show) => {
    if (show && scroll.value) scroll.value.scrollTop = listTop
  },
  { flush: "post" },
)
if (import.meta.client) {
  watch(
    () =>
      review.concurrency() &&
      status.value === "success" &&
      (items.value.length < 50 || rowIndex.value >= rows.value.length - 3) &&
      next.value,
    (cursor) => {
      if (cursor) void list.value.more()
    },
    { immediate: true },
  )
}
let navigation = 0
async function step(by: number) {
  if (composing.value || document.querySelector('[aria-modal="true"], :modal')) return false
  if (atEnd.value && by > 0) return false
  const wanted = rowIndex.value >= 0 ? review.step(by > 0 ? 1 : -1) : undefined
  let index = rowIndex.value < 0 ? (by > 0 ? 0 : rows.value.length - 1) : rowIndex.value + by
  if (!wanted && by > 0 && index === rows.value.length && itemId.value) {
    const current = itemId.value
    while (index === rows.value.length && next.value) {
      if (!(await list.value.more()) || current !== itemId.value) return false
      if (rowIndex.value >= 0) index = rowIndex.value + by
    }
    if (!done.value && index === rows.value.length && status.value === "success") {
      if (rowIndex.value >= 0) return !(await go({ ...viewQuery.value, end: "1" }, true))
      if (detail.value && !rows.value.length) return !(await close())
    }
  }
  const item = wanted ?? rows.value[index]
  if (!item) return false
  const visit = ++navigation
  try {
    if (await go({ ...viewQuery.value, ...inboxQuery(item) }, detail.value)) return false
  } finally {
    if (visit === navigation) review.settle()
  }
  scroll.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" })
  return true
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
    if (composing.value || document.querySelector("[data-pill-customize]")) return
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

const recent = shallowRef<{
  item: InboxItem
  thread: InboxItem[]
  quiet?: boolean
  reopen?: boolean
  snoozeUntil?: number
}>()
const undoMs = 8000
const [DefineUndo, ReuseUndo] = createReusableTemplate()
const undoTimer = useTimeoutFn(() => (recent.value = undefined), undoMs, { immediate: false })
watch(view, () => (recent.value = undefined))
const saving = shallowRef<InboxItem>()
const undoAvailable = computed(() => Boolean(recent.value && !saving.value && !composing.value))
function runUndo() {
  if (
    !undoAvailable.value ||
    document.querySelector('[aria-modal="true"], :modal, [data-marker], [data-move-tools], [data-pill-customize]')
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
  const restored = await list.value.changeDone(
    change.thread,
    change.snoozeUntil ? { snoozeUntil: null } : { done: false },
  )
  saving.value = undefined
  if (!restored) undoTimer.start()
  else if (recent.value === change) {
    recent.value = undefined
    if (change.reopen && !change.snoozeUntil) await open(change.item)
  }
}

const notify = useNotify()
async function finish(item: InboxItem, snoozeUntil?: number, group?: InboxItem[]) {
  if (saving.value) return false
  saving.value = item
  const source = list.value
  let thread = group ?? inboxThread(items.value, item)
  later.forget(thread.map((entry) => entry.id))
  const index = rowIndex.value
  const current = itemId.value
  const complete = !done.value
  if (item.conversationId) {
    try {
      const conversation = await $fetch<{ items: InboxItem[] }>("/api/inbox/conversation", {
        query: { id: item.conversationId },
        timeout: 3000,
      })
      thread = inboxDoneTargets(conversation.items, complete)
      later.forget(thread.map((entry) => entry.id))
    } catch (cause) {
      if (cause instanceof Error && "status" in cause && cause.status) {
        saving.value = undefined
        notify.fail("Couldn't load conversation", cause)
        return false
      }
      thread = inboxDoneTargets(thread, complete)
    }
  }
  const completed = await source.changeDone(thread, snoozeUntil ? { snoozeUntil } : { done: complete })
  if (!completed || source !== list.value) {
    saving.value = undefined
    return completed
  }
  if (!done.value) {
    recent.value = { item, thread, snoozeUntil, reopen: thread.some((entry) => entry.id === current) }
    undoTimer.start()
  }
  const finished = [...thread, item]
  leaveTrail(finished)
  if (current === itemId.value && index >= 0 && !selected.value && finished.some(({ id }) => id === current)) {
    const neighbor = rows.value[index] ?? rows.value.at(-1)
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
  done: async (item, closing, conversation) => {
    const entries = conversation?.length ? conversation : inboxThread(pending.items.value, item)
    const thread = inboxDoneTargets(entries.length ? entries : [item], true)
    if (!thread.length) return
    later.forget(thread.map((entry) => entry.id))
    if (!(await pending.changeDone(thread, { done: true })) || closing) return
    if (item.id !== itemId.value) leaveTrail(thread)
    if (view.value !== "messages") return
    recent.value = { item, thread, quiet: true, reopen: true }
    undoTimer.start()
    announcement.value = `Moved to Done: ${item.subject || item.body}`
  },
})
let openedAt = Date.now()
const act = (id: string, conversation: InboxItem[]) => {
  const item = selected.value
  if (view.value === "messages" && item?.conversationId === id) later.act(item, item.id, conversation)
}
const threadIds = (id: string) => {
  const loaded = pending.items.value
  const item = loaded.find((entry) => entry.id === id)
  return item ? inboxThread(loaded, item).map((entry) => entry.id) : [id]
}
watch(itemId, (id, previous) => {
  openedAt = Date.now()
  const now = id ? threadIds(id) : []
  if (previous && !now.includes(previous)) for (const entry of threadIds(previous)) later.leave(entry)
  for (const entry of now) later.back(entry)
})
watch(view, () => later.flush(true))
const outbox = useCommentsOutbox()
watch(outbox.entries, (entries, before) => {
  const current = selected.value
  if (view.value !== "messages" || !current) return
  const known = new Set(before?.map((entry) => entry.id))
  for (const entry of entries) {
    if (known.has(entry.id) || entry.createdAt < openedAt || dropOf(entry) !== dropId.value) continue
    const target = entry.kind === "reply" ? inboxDropTarget(items.value, current, entry.input.threadId) : current
    if (target && !target.recipientName) later.act(target, current.id)
  }
})

function inboxAction(id: string, shownVersion: number | undefined, threadId?: string) {
  const active = () => id === dropId.value && shownVersion === version.value
  if (!active()) return
  const shown = threadId && rows.value.find((row) => row.threadId === threadId)
  const current = shown || rows.value[rowIndex.value] || (saving.value?.id === itemId.value ? saving.value : undefined)
  const item = current ?? inboxDropTarget(items.value, undefined, threadId)
  if (item && !item.recipientName)
    return {
      item,
      restore: done.value,
      finish: (target: InboxItem, until?: number) => {
        const entry = trail.value.find(({ row }) => row.id === target.id)
        return active() ? finish(target, until, entry && inboxRowUpdates(entry.items)) : Promise.resolve(false)
      },
    }
}

const visibility = useDocumentVisibility()
watch(visibility, (state) => later.hide(state !== "visible"), { immediate: true })
useEventListener("pagehide", () => later.flush(true))
onScopeDispose(() => later.flush(true))
defineShortcuts({ escape: () => (detail.value && (!wide.value || conversationId.value) ? close() : undefined) })
</script>

<template>
  <div class="contents">
    <DefineUndo>
      <div
        v-if="recent && !recent.quiet"
        :key="recent.item.id"
        class="flex shrink-0 items-center gap-2 px-4 py-2 text-sm"
        role="status"
      >
        <Icon
          class="size-4 shrink-0 text-muted"
          :name="recent.snoozeUntil ? 'i-mingcute-time-line' : 'i-mingcute-check-line'"
        />
        <span class="min-w-0 flex-1 truncate">{{
          recent.snoozeUntil ? `Snoozed until ${reminderTime(recent.snoozeUntil)}` : recent.item.subject
        }}</span>
        <UiButton
          label="Undo"
          class="pointer-coarse:min-h-11"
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
    </DefineUndo>
    <p
      role="status"
      class="console-target pointer-events-none fixed top-3 left-1/2 z-50 hidden -translate-x-1/2 rounded-full bg-inverted px-3 py-1.5 text-xs font-medium whitespace-nowrap text-inverted shadow-sm"
    >
      ViteHub Console · Feedback on /inbox
    </p>
    <WorkspacePanel
      id="inbox-list"
      class="lg:w-(--w) lg:flex-none lg:border-r lg:border-default"
      :class="detail && 'max-lg:hidden'"
      :default-size="24"
      :max-size="40"
      :min-size="18"
      :resizable="wide && detail"
      :ui="{ body: 'p-0 sm:p-0 gap-0 overflow-hidden' }"
    >
      <template #body>
        <div class="flex min-h-0 flex-1 flex-col">
          <div class="flex h-12 shrink-0 items-center gap-1 border-b border-default px-2">
            <SidebarToggle class="lg:hidden" />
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
            <InboxFolders v-if="folder" :model-value="folder" @update:model-value="filterFolder" />
            <UiTooltip v-if="view === 'messages' && (unread || releaseUnread)" :text="markLabel">
              <UiButton
                :aria-label="markLabel"
                icon="i-mingcute-check-circle-line"
                size="sm"
                variant="ghost"
                @click="readAll"
              />
            </UiTooltip>
          </div>

          <InboxDelivery />
          <p v-if="list.offlineAt.value" class="px-4 py-2 text-xs text-muted" role="status">
            Offline copy from {{ new Date(list.offlineAt.value).toLocaleString() }}
          </p>
          <div
            ref="scroll"
            @scroll.passive="listTop = scroll?.scrollTop ?? 0"
            class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-24"
          >
            <InboxRelease
              v-if="view === 'messages' && !folder"
              :selected="release"
              @open="go({ release: releaseVersion })"
            />
            <div
              v-if="error && !items.length"
              class="mx-2 rounded-lg border border-dashed border-default px-6 py-12 text-center"
              role="alert"
            >
              <Icon name="i-mingcute-warning-line" class="size-6 text-error" />
              <p class="mt-3 font-medium text-highlighted">Couldn't load your Inbox</p>
              <UiButton class="mt-4" label="Try again" variant="outline" @click="refresh()" />
            </div>
            <ul
              v-else-if="(status === 'pending' || status === 'idle') && !items.length"
              aria-hidden="true"
              class="flex flex-col gap-2 px-3"
            >
              <li v-for="index in 5" :key="index"><UiSkeleton class="h-16 w-full rounded-lg" /></li>
            </ul>
            <InboxEnd v-else-if="empty" class="lg:hidden" />
            <p v-else-if="!items.length && (done || folder) && !next" class="px-3 py-12 text-center text-sm text-muted">
              {{ folder ? "Nothing from this folder." : "Nothing marked as done yet." }}
            </p>
            <InboxMessages
              v-else
              :restore="done"
              :finish="finish"
              :items="items"
              :leaving="leaving"
              :selected="itemId"
              @hold="later.hold"
              @open="open"
            />
            <div v-if="next || !folder" class="flex items-center justify-center gap-2 py-3">
              <InboxFolders v-if="!folder" :model-value="folder" @update:model-value="filterFolder" />
              <UiButton
                v-if="next"
                label="Show older"
                :loading="list.loadingMore.value"
                variant="ghost"
                @click="list.more()"
              />
            </div>
          </div>
          <p class="sr-only" role="status">{{ announcement }}</p>
          <ReuseUndo v-if="showList" class="relative border-t border-default" />
        </div>
      </template>
    </WorkspacePanel>

    <div
      class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip bg-default lg:flex-row"
      :class="!detail && 'max-lg:hidden'"
    >
      <ViewerTopNav
        v-if="detail"
        class="lg:hidden"
        :at="atEnd ? rows.length : rowIndex"
        :back="backLabel"
        :items="composing || release ? [] : dots"
        list-label="Show the Inbox list"
        :more="!atEnd && (Boolean(next) || !done)"
        name="Inbox"
        :to="dotLink"
        @back="close"
        @list="close"
        @show="(index) => open(rows[index]!)"
        @step="step"
      />
      <ReuseUndo
        v-if="!showList"
        class="absolute inset-x-2 top-12 z-40 overflow-hidden rounded-lg border border-default bg-default shadow-md"
      />
      <div ref="inboxTrack" data-inbox-track class="relative flex min-h-0 min-w-0 flex-1 bg-default">
        <InboxPreview
          v-if="!wide"
          class="right-full"
          :item="previews.before"
          :excerpt="review.excerpt(previews.before)"
        />
        <InboxPreview
          v-if="!wide"
          class="left-full"
          :item="previews.after"
          :excerpt="review.excerpt(previews.after)"
          :terminal="!done && !next"
        />
        <span
          v-if="dropId && loadingDrop"
          aria-hidden="true"
          class="loading-drop pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 origin-left bg-inverted"
        />
        <Suspense v-if="dropId" @pending="loadingDrop = true" @resolve="loadingDrop = false">
          <InboxDrop
            :id="dropId"
            :key="version ? `${dropId}@${version}` : 'latest'"
            :version="version"
            :step="step"
            :nav="nav"
            :action="inboxAction"
            :undo="{ available: undoAvailable, run: runUndo }"
          />
        </Suspense>
        <WorkspacePanel v-else id="inbox-detail" :ui="{ body: 'p-0 sm:p-0 gap-0 overflow-y-auto' }">
          <template #body>
            <InboxCompose v-if="composing" @sent="sent" />
            <div
              v-else-if="conversationId || atEnd"
              ref="messageCard"
              class="flex flex-1 touch-pan-y touch-pinch-zoom flex-col"
            >
              <InboxConversation
                v-if="conversationId"
                :id="conversationId"
                :key="conversationId"
                @drop="openDrop"
                @painted="swipe.painted"
                @replied="act"
              >
                <InboxDone :item="conversationTarget" :restore="done" :finish="finish" />
              </InboxConversation>
              <InboxEnd v-else :count="rows.length" :folder="!!folder">
                <UiButton
                  class="mt-2 pointer-coarse:min-h-11"
                  label="Previous item"
                  variant="outline"
                  @click="step(-1)"
                />
              </InboxEnd>
            </div>
            <LazyReleaseNotes v-else-if="release" class="mx-auto w-full max-w-3xl p-4 sm:p-8" />
            <InboxEnd v-else-if="empty" />
            <div
              v-else-if="items.length"
              class="grid flex-1 place-content-center justify-items-center gap-3 px-6 text-center"
            >
              <Icon name="i-mingcute-inbox-line" class="size-6 text-dimmed" />
              <p class="text-sm text-muted">Pick a message to read it here.</p>
            </div>
          </template>
        </WorkspacePanel>
      </div>
    </div>
  </div>
</template>

<style scoped>
html.vitehub-comment-mode .console-target,
html:has(> vitehub-comments:focus-within) .console-target {
  display: block;
}

.loading-drop {
  animation: loading-drop 1.2s cubic-bezier(0.2, 0.8, 0.2, 1) infinite;
}
@keyframes loading-drop {
  from {
    transform: scaleX(0);
    opacity: 1;
  }
  to {
    transform: scaleX(1);
    opacity: 0.2;
  }
}
@media (prefers-reduced-motion: reduce) {
  .loading-drop {
    animation: none;
    opacity: 0.5;
  }
}

.undo-time {
  animation: undo-time var(--undo-duration) linear forwards;
}
@keyframes undo-time {
  to {
    transform: scaleX(0);
  }
}
</style>
