<script setup lang="ts">
import { breakpointsTailwind, useEventBus } from "@vueuse/core"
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
      { value: "messages", label: "Inbox", icon: "i-mingcute-inbox-line" },
      { value: "queue", label: "Queue", icon: "i-mingcute-list-check-line" },
      { value: "done", label: "Done", icon: "i-mingcute-check-line" },
      { value: "folders", label: "Folders", icon: "i-mingcute-folder-line" },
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
const compose = () => go({ compose: "1" })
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
    if (event.key !== "j" && event.key !== "k") return
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return
    if (view.value === "folders" || composing.value) return
    const target = event.composedPath()[0]
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.getRootNode() !== document || target.closest("input,textarea,select"))
    )
      return
    event.preventDefault()
    void step(event.key === "j" ? 1 : -1)
  },
  { capture: true },
)

async function finish(item: InboxItem) {
  const index = rowIndex.value
  const current = itemId.value
  const completed = await list.value.setDone(item)
  if (completed && wide.value && current === itemId.value && index >= 0 && !selected.value) {
    const neighbor = rows.value[index] ?? rows.value.at(-1)
    if (neighbor) await open(neighbor)
    else await close()
  }
  return completed
}

const visibility = useDocumentVisibility()
const refreshVisible = () => visibility.value === "visible" && void refresh()
useIntervalFn(refreshVisible, 60_000)
watch(visibility, refreshVisible)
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
          <div class="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3 lg:px-4 lg:pt-6">
            <UDashboardSidebarToggle class="lg:hidden" />
            <SidebarExpand />
            <div class="flex flex-wrap gap-0.5 rounded-lg bg-elevated p-0.5" role="radiogroup" aria-label="Inbox view">
              <button
                v-for="item in tabs"
                :key="item.value"
                :aria-checked="view === item.value"
                class="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
                :class="
                  view === item.value
                    ? 'bg-default text-highlighted shadow-[0_0_0_1px_rgb(0_0_0/.05),0_1px_2px_rgb(0_0_0/.08)] dark:shadow-[0_0_0_1px_rgb(255_255_255/.09)]'
                    : 'text-muted hover:text-highlighted'
                "
                role="radio"
                type="button"
                @click="showView(item.value)"
              >
                <UIcon :name="item.icon" class="size-4" />
                {{ item.label }}
                <span v-if="item.value === 'messages' && unread" class="font-mono text-xs text-muted tabular-nums">{{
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
            <UTooltip text="New message">
              <UButton
                aria-label="New message"
                color="neutral"
                icon="i-mingcute-edit-2-line"
                size="sm"
                variant="ghost"
                @click="compose"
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
                :finish="finish"
                :items="items"
                :selected="itemId"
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
        </div>
      </template>
    </UDashboardPanel>

    <div v-if="showDetail" class="relative flex min-h-0 min-w-0 flex-1">
      <InboxDrop
        v-if="dropId"
        :id="dropId"
        :key="`${dropId}@${version ?? ''}`"
        :version="version"
        :step="view === 'folders' ? undefined : step"
        v-slot="{ threadId }"
      >
        <InboxDone :item="inboxDropTarget(items, selected, threadId)" :restore="done" :finish="finish" />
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
          <InboxConversation v-else-if="conversationId" :id="conversationId" :key="conversationId" @drop="openDrop">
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
