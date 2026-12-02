<script setup lang="ts">
import { CommentComposer, type CommentComposerSubmit } from "vite-hub/ui"
import { projectHues, QUEUE_NARROW } from "#shared/queue"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"
import type { DropComment } from "#shared/types"
import type { QueueKey, TaskDecision, ViewerQueue } from "~/composables/useViewerQueue"

const props = defineProps<{ queue: ViewerQueue; canDecide: boolean; canComment: boolean }>()
const emit = defineEmits<{ insets: [insets: { top: number; right: number; bottom: number }]; openLatest: [] }>()
const queue = props.queue
const staleHistory = computed(() => queue.historyError.value === "stale")
const dropComments = injectDropComments()!
const { user, people } = dropComments
const accept = COMMENT_IMAGE_TYPES.join(",")

const wide = useMediaQuery("(min-width: 1024px)")
const narrow = useMediaQuery(`(max-width: ${QUEUE_NARROW}px)`)
const BAR = 44
const SIDE = 288
useHead({
  meta: [
    {
      name: "viewport",
      content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
    },
  ],
})
const bar = useTemplateRef<HTMLElement>("bar")
const { height: barHeight } = useElementSize(bar, undefined, { box: "border-box" })
const activity = useTemplateRef<HTMLElement>("activity")
const { height: activityHeight } = useElementSize(activity, undefined, { box: "border-box" })
watchEffect(() =>
  emit("insets", {
    top: Math.ceil(barHeight.value) || BAR,
    right: wide.value ? SIDE : 0,
    bottom: queue.summary.value ? 0 : Math.ceil(activityHeight.value),
  }),
)

const total = computed(() => queue.tasks.value.length)
const task = queue.task
const decided = computed(() => (task.value ? queue.decision(task.value) : undefined))

const messageCount = (list: DropComment[]) => list.reduce((sum, comment) => sum + 1 + comment.replies.length, 0)
const comments = computed(() => (task.value ? queue.threadsOf(task.value) : []))
const log = useTemplateRef<HTMLElement>("log")
watch(
  () => [task.value?.id, messageCount(comments.value)],
  async () => {
    await nextTick()
    log.value?.scrollTo({ top: log.value.scrollHeight })
  },
  { flush: "post" },
)

const draft = queue.draft
let keyboardDictation: typeof draft.value
const draftPeople = computed(() => [...(draft.value?.people.values() ?? []), ...people.value])
const searchPeople = (query: string) => queue.searchPeople(query, dropComments.users)
const send = (sent: CommentComposerSubmit) => {
  dictation.cancel()
  keyboardDictation = undefined
  return queue.submit(sent.body, sent.files, sent.mentions)
}

const composer = useTemplateRef<HTMLElement>("composer")
const notesOpen = ref(false)
const helpOpen = ref(false)
function focusComposer(text = "") {
  const field = composer.value?.querySelector("textarea")
  if (!field) return
  field.focus({ preventScroll: true })
  if (text && draft.value && !draft.value.sending) {
    dictation.cancel()
    draft.value.body += text
  }
}
const dictation = useDictation()
function editDraft(body: string) {
  dictation.cancel()
  if (!draft.value) return
  draft.value.body = body
  draft.value.error = undefined
  if (!body) {
    draft.value.commentOnly = false
    keyboardDictation = undefined
  } else if (keyboardDictation === draft.value) draft.value.commentOnly = true
}
function dictate() {
  const target = draft.value
  if (!target || target.sending) return
  if (dictation.listening.value) return dictation.stop()
  const typed = target.body.trimEnd()
  const listening = dictation.start((spoken) => {
    if (spoken) target.commentOnly = true
    target.body = [typed, spoken].filter(Boolean).join(" ")
  })
  if (!listening) {
    keyboardDictation = target
    focusComposer()
  }
}
watch(
  [draft, narrow, () => props.canComment],
  () => {
    dictation.cancel()
    keyboardDictation = undefined
  },
  { flush: "sync" },
)

let summaryTouch: Touch | undefined
function startSummarySwipe(event: TouchEvent) {
  summaryTouch = narrow.value && event.touches.length === 1 ? event.touches[0] : undefined
}
function cancelSummarySwipe() {
  summaryTouch = undefined
}
function endSummarySwipe(event: TouchEvent) {
  const start = summaryTouch
  cancelSummarySwipe()
  if (!start || !narrow.value || event.touches.length) return
  const end = Array.from(event.changedTouches).find((touch) => touch.identifier === start.identifier)
  if (!end) return
  const across = end.clientX - start.clientX
  const down = end.clientY - start.clientY
  if (across < 48 || across <= Math.abs(down) * 1.5) return
  event.preventDefault()
  queue.prev()
}
async function focusNotes() {
  if (!wide.value) notesOpen.value = true
  await nextTick()
  const field = document.querySelector<HTMLTextAreaElement>("[data-queue-notes] textarea")
  field?.focus({ preventScroll: true })
}

function press(key: QueueKey, extra: { n?: number; text?: string } = {}) {
  if (key === "next") return queue.next()
  if (key === "prev") return queue.prev()
  if (key === "undo") return void queue.undo()
  if (key === "help") return void (helpOpen.value = !helpOpen.value)
  if (key === "pick" && extra.n && extra.n === writeKey.value && !queue.summary.value && props.canComment) {
    if (draft.value && !draft.value.sending) draft.value.commentOnly = true
    return focusComposer()
  }
  if (key === "pick" && extra.n && props.canDecide) return queue.pick(String(extra.n))
  if (key === "focus" && !queue.summary.value) return focusComposer()
  if (key === "type" && extra.text && !queue.summary.value && props.canComment) return focusComposer(extra.text)
}
defineExpose({ press })

const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=dialog], [role=menu]"
useEventListener(
  window,
  "keydown",
  (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return
    const origin = event.composedPath()[0]
    const target = origin instanceof Element ? origin : null
    if (target && target.getRootNode() !== document) return
    const mod = event.metaKey || event.ctrlKey
    const use = (key: QueueKey, extra?: { n?: number; text?: string }) => {
      event.preventDefault()
      event.stopPropagation()
      press(key, extra)
    }
    if (mod && !event.altKey && (event.key === "?" || event.key === "/")) return use("help")
    if (target?.closest(EDITABLE) || document.querySelector("[role=dialog][data-state=open]")) return
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z") return use("undo")
    if (mod || event.altKey) return
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    if (key === "j" || key === "ArrowDown") return use("next")
    if (key === "k" || key === "ArrowUp") return use("prev")
    if (/^[1-9]$/.test(event.key)) return use("pick", { n: Number(event.key) })
    if (key === "n") {
      event.preventDefault()
      event.stopPropagation()
      return void focusNotes()
    }
    if (event.key === "Enter" && !target?.closest("a[href], button")) return use("focus")
    if (event.key.length === 1 && event.key !== " " && !target?.closest("a[href], button"))
      return use("type", { text: event.key })
  },
  { capture: true },
)

function composerKeys(event: KeyboardEvent) {
  const field = event.target instanceof HTMLTextAreaElement ? event.target : null
  if (!field || event.isComposing) return
  const current = draft.value
  if (!current || current.sending) return
  const empty = !current.body.trim() && !current.files.length
  if (event.key === "Escape") {
    field.blur()
    event.stopPropagation()
    return
  }
  if (!empty || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
  if (event.key === "Enter" && !current.body) {
    event.preventDefault()
    event.stopPropagation()
    if (props.canDecide && !current.commentOnly && !dictation.listening.value) queue.done()
    return
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault()
    event.stopPropagation()
    if (event.key === "ArrowDown") queue.next()
    else queue.prev()
  }
}

const decisionLabel = (decision: TaskDecision) =>
  decision.kind === "open" ? "Not decided" : decision.kind === "done" ? "Done" : decision.label
const writeKey = computed(() =>
  task.value && task.value.options.length < 9 ? task.value.options.length + 1 : undefined,
)
const placeholder = computed(() => {
  if (draft.value?.commentOnly) return "Leave a comment…"
  if (narrow.value) return "Write or dictate your answer…"
  if (!props.canDecide) return "Leave a comment…"
  return task.value?.options.length
    ? "Something else… ↵ on an empty box marks it done."
    : "Leave a comment. ↵ on an empty box marks it done."
})
const hasActivity = computed(() => comments.value.length > 0 || (decided.value && decided.value.kind !== "open"))
const firstOpen = computed(() => queue.counts.value.all.find((entry) => entry.decision.kind === "open"))
const route = useRoute()
const handledDay = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" })
const handled = computed(() =>
  queue.handled.value.map((item) => {
    const thread = queue.threadsOf(item)
    const count = messageCount(thread)
    return {
      item,
      decision: queue.decision(item),
      to: { query: { ...route.query, v: String(item.version), task: item.id } },
      detail: [
        `Last in v${item.version}`,
        ...(item.handledAt ? [`gone ${handledDay.format(item.handledAt)}`] : []),
        ...(count ? [`${count} ${count === 1 ? "comment" : "comments"}`] : []),
      ].join(" · "),
    }
  }),
)
const hues = computed(() =>
  projectHues(
    queue.tasks.value.map((item) => item.id),
    queue.handled.value.map((item) => item.id),
  ),
)
const preview = (comment: DropComment) => {
  const replies = comment.replies
  const last = replies.at(-1)?.body ?? comment.body
  return last.length > 160 ? `${last.slice(0, 157)}…` : last
}
const shortcuts = computed(() => [
  { keys: ["J"], label: "Next task" },
  { keys: ["K"], label: "Previous task" },
  { keys: ["1–9"], label: "Pick an option, again to unpick" },
  ...(props.canComment && writeKey.value ? [{ keys: [String(writeKey.value)], label: "Write only a comment" }] : []),
  { keys: ["↵"], label: "Focus the box; on an empty box, mark done unless writing only a comment" },
  { keys: ["N"], label: "Write a note for the agent" },
  { keys: ["Esc"], label: "Leave the box" },
  { keys: ["⌘", "Z"], label: "Undo the last decision" },
  { keys: ["⌘", "?"], label: "These shortcuts" },
])
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-10 text-default" data-queue>
    <header
      ref="bar"
      class="pointer-events-auto absolute top-0 left-0 flex items-center gap-2 border-b border-default bg-default pt-[env(safe-area-inset-top)] pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))]"
      :style="{ height: `calc(${BAR}px + env(safe-area-inset-top, 0px))`, right: wide ? `${SIDE}px` : '0' }"
    >
      <nav aria-label="Queue" class="flex min-w-0 items-center gap-1.5 text-sm">
        <button
          class="shrink-0 rounded px-1 text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-primary pointer-coarse:min-h-11"
          type="button"
          @click="queue.go(total)"
        >
          Queue
        </button>
        <UIcon name="i-mingcute-right-line" class="size-3.5 shrink-0 text-dimmed" />
        <ViewerQueueTaskId
          v-if="task"
          :id="task.id"
          :hues="hues"
          class="text-[13px] text-default"
          :thread="decided?.kind === 'open' ? task.thread : undefined"
          linked
        />
        <span v-else class="text-default">Summary</span>
      </nav>
      <div class="ml-auto flex items-center gap-1">
        <span class="mr-1 font-mono text-[13px] text-muted tabular-nums" aria-live="polite">
          <template v-if="task">{{ queue.at.value + 1 }} / {{ total }}</template>
          <template v-else-if="total">{{ queue.counts.value.decided }} of {{ total }} decided</template>
        </span>
        <UTooltip :kbds="['K']" text="Previous task">
          <UButton
            aria-label="Previous task"
            class="pointer-coarse:size-11 pointer-coarse:justify-center"
            color="neutral"
            :icon="narrow ? 'i-mingcute-left-line' : 'i-mingcute-up-line'"
            size="sm"
            variant="ghost"
            :disabled="queue.at.value === 0"
            @click="queue.prev()"
          />
        </UTooltip>
        <UTooltip :kbds="['J']" :text="queue.at.value + 1 >= total ? 'Summary' : 'Next task'">
          <UButton
            aria-label="Next task"
            class="pointer-coarse:size-11 pointer-coarse:justify-center"
            color="neutral"
            :icon="narrow ? 'i-mingcute-right-line' : 'i-mingcute-down-line'"
            size="sm"
            variant="ghost"
            :disabled="queue.summary.value"
            @click="queue.next()"
          />
        </UTooltip>
        <UButton
          v-if="!wide"
          color="neutral"
          icon="i-mingcute-inbox-line"
          :label="queue.notes.value.length ? String(queue.notes.value.length) : undefined"
          aria-label="Notes for the agent"
          class="pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
          size="sm"
          variant="ghost"
          @click="notesOpen = true"
        />
      </div>
    </header>

    <section
      v-if="task"
      ref="activity"
      aria-label="Activity"
      class="pointer-events-auto absolute bottom-0 left-0 bg-default"
      :style="{ right: wide ? `${SIDE}px` : '0' }"
    >
      <div
        class="mx-auto w-full max-w-[calc(690px+3rem)] px-6 pb-14 max-md:pr-[max(1rem,env(safe-area-inset-right))] max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:pl-[max(1rem,env(safe-area-inset-left))]"
      >
        <div class="border-t border-default pt-3">
          <h2 v-if="hasActivity" class="mb-2 text-[13px] font-medium text-muted">Activity</h2>
          <ol v-if="hasActivity" ref="log" class="mb-3 max-h-[22dvh] space-y-3 overflow-y-auto overscroll-contain">
            <li v-if="decided && decided.kind !== 'open'" class="flex items-center gap-2 text-[13px] text-muted">
              <UIcon name="i-mingcute-check-circle-line" class="size-4 shrink-0" />
              <span>
                Decided <span class="font-medium text-default">{{ decisionLabel(decided) }}</span>
                <template v-if="decided.note">: “{{ decided.note }}”</template>
              </span>
            </li>
            <ViewerQueueMessages :comments="comments" />
          </ol>
          <div v-if="canComment && draft" class="flex items-end gap-2">
            <div
              ref="composer"
              class="min-w-0 flex-1 pointer-coarse:[&_textarea]:text-base"
              data-comment-editor
              data-queue-composer
              @keydown.capture="composerKeys"
            >
              <span v-if="writeKey" aria-hidden="true" data-queue-composer-key>{{ writeKey }}</span>
              <CommentComposer
                :key="task.id"
                :model-value="draft.body"
                v-model:files="draft.files"
                v-model:mentions="draft.mentions"
                :accept="accept"
                allow-empty
                :autofocus="false"
                :busy="draft.sending"
                :error="draft.error"
                frame="none"
                :guard="false"
                layout="row"
                :placeholder="placeholder"
                :people="draftPeople"
                size="md"
                :user="user"
                :users="searchPeople"
                @update:model-value="editDraft"
                @submit="send"
              />
            </div>
            <button
              v-if="narrow"
              :aria-label="dictation.listening.value ? 'Stop dictating' : 'Dictate an answer'"
              :aria-pressed="dictation.listening.value"
              class="relative mb-1 grid size-14 shrink-0 touch-manipulation place-items-center rounded-full border border-default bg-elevated text-default transition-transform duration-100 ease-out select-none active:scale-[.96] disabled:opacity-50 aria-pressed:border-transparent aria-pressed:bg-inverted aria-pressed:text-inverted motion-reduce:transition-none"
              :disabled="draft.sending"
              type="button"
              @click="dictate"
            >
              <span
                v-if="dictation.listening.value"
                aria-hidden="true"
                class="absolute -inset-1 animate-pulse rounded-full border-2 border-inverted/40 motion-reduce:animate-none"
              />
              <span v-if="dictation.listening.value" aria-hidden="true" class="size-4 rounded-[3px] bg-current" />
              <UIcon v-else name="i-mingcute-mic-line" class="size-6" />
            </button>
          </div>
          <p v-if="narrow && dictation.problem.value" class="mt-2 text-[13px] text-muted" role="status">
            {{ dictation.problem.value }}
          </p>
          <p v-if="!canComment || !draft" class="text-[13px] text-muted">Sign in to comment on tasks.</p>
        </div>
      </div>
    </section>

    <section
      v-if="queue.summary.value"
      aria-label="Summary"
      class="pointer-events-auto absolute bottom-0 left-0 overflow-y-auto bg-default"
      :class="{ 'touch-pan-y touch-pinch-zoom': narrow }"
      :style="{ top: `${Math.ceil(barHeight) || BAR}px`, right: wide ? `${SIDE}px` : '0' }"
      @touchstart.passive="startSummarySwipe"
      @touchend="endSummarySwipe"
      @touchcancel="cancelSummarySwipe"
    >
      <div class="mx-auto w-full max-w-[49rem] px-6 py-10">
        <h1 class="text-2xl font-semibold tracking-tight">Summary</h1>
        <p class="mt-1 text-sm text-muted">
          {{ queue.counts.value.decided }} decided · {{ queue.counts.value.commented }} with comments only ·
          {{ queue.counts.value.skipped }} skipped · {{ queue.notes.value.length }}
          {{ queue.notes.value.length === 1 ? "note" : "notes" }}
        </p>
        <ol class="mt-6 divide-y divide-default border-y border-default">
          <li v-for="(entry, index) in queue.counts.value.all" :key="entry.item.id">
            <button
              class="group flex w-full items-start gap-3 px-1 py-3 text-left hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-primary"
              type="button"
              @click="queue.go(index)"
            >
              <span class="w-6 shrink-0 pt-0.5 text-right font-mono text-xs text-dimmed tabular-nums">{{
                index + 1
              }}</span>
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline gap-2">
                  <ViewerQueueTaskId
                    :id="entry.item.id"
                    :hues="hues"
                    class="shrink-0 text-xs text-muted"
                    :thread="entry.decision.kind === 'open' ? entry.item.thread : undefined"
                  />
                  <span class="truncate text-sm font-medium">{{ entry.item.title }}</span>
                </span>
                <span
                  v-if="entry.decision.kind !== 'open' && entry.decision.note"
                  class="mt-1 block text-[13px] text-muted"
                  >“{{ entry.decision.note }}”</span
                >
                <span v-if="entry.comments.length" class="mt-1 flex items-start gap-1.5 text-[13px] text-muted">
                  <UIcon name="i-mingcute-chat-1-line" class="mt-0.5 size-3.5 shrink-0" />
                  <span class="line-clamp-2">
                    {{ preview(entry.comments.at(-1)!) }}
                    <template v-if="messageCount(entry.comments) > 1">
                      · {{ messageCount(entry.comments) }} comments</template
                    >
                  </span>
                </span>
              </span>
              <UBadge
                class="shrink-0"
                color="neutral"
                :variant="entry.decision.kind === 'open' ? 'outline' : 'soft'"
                :label="
                  entry.decision.kind === 'open'
                    ? entry.comments.length
                      ? 'Commented'
                      : 'Skipped'
                    : decisionLabel(entry.decision)
                "
                size="sm"
              />
            </button>
          </li>
        </ol>
        <template v-if="queue.notes.value.length">
          <h2 class="mt-8 text-sm font-medium">Notes for the agent</h2>
          <ul class="mt-2 space-y-2">
            <li v-for="note in queue.notes.value" :key="note.id" class="text-sm text-muted">
              {{ preview(note) }}
            </li>
          </ul>
        </template>
        <div class="mt-8 flex flex-wrap items-center gap-2">
          <UButton
            v-if="firstOpen"
            color="neutral"
            label="Go to the first undecided task"
            variant="outline"
            @click="queue.open(firstOpen.item.id)"
          />
          <span class="text-[13px] text-muted"
            >Pick a task to change it. <UKbd value="meta" /> <UKbd value="Z" /> brings back the last decision.</span
          >
        </div>
        <template v-if="handled.length">
          <h2 class="mt-10 flex items-baseline gap-2 text-sm font-medium">
            Handled <span class="font-mono text-xs font-normal text-muted tabular-nums">{{ handled.length }}</span>
          </h2>
          <p class="mt-1 text-[13px] text-muted">
            Tasks that earlier versions had. Each opens the last version it was in.
          </p>
          <ol class="mt-3 divide-y divide-default border-y border-default" data-queue-handled>
            <li v-for="entry in handled" :key="entry.item.id">
              <NuxtLink
                class="flex w-full items-start gap-3 px-1 py-3 hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-primary"
                :to="entry.to"
              >
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline gap-2">
                    <ViewerQueueTaskId :id="entry.item.id" :hues="hues" class="shrink-0 text-xs text-muted" />
                    <span class="truncate text-sm font-medium">{{ entry.item.title }}</span>
                  </span>
                  <span
                    v-if="entry.decision.kind !== 'open' && entry.decision.note"
                    class="mt-1 block text-[13px] text-muted"
                    >“{{ entry.decision.note }}”</span
                  >
                  <span class="mt-1 block text-[13px] text-muted">{{ entry.detail }}</span>
                </span>
                <UBadge
                  class="shrink-0"
                  color="neutral"
                  :variant="entry.decision.kind === 'open' ? 'outline' : 'soft'"
                  :label="decisionLabel(entry.decision)"
                  size="sm"
                />
              </NuxtLink>
            </li>
          </ol>
        </template>
        <p v-if="queue.historyLoading.value" class="mt-4 text-sm text-muted" role="status">Loading queue history…</p>
        <p v-if="queue.historyError.value" class="mt-4 text-sm text-muted" role="status">
          {{
            staleHistory
              ? "The queue changed. Open the latest version to view its history."
              : "Could not load queue history."
          }}
        </p>
        <UButton
          v-if="
            !queue.historyLoading.value &&
            (queue.historyError.value || (handled.length && queue.nextOffset.value !== null))
          "
          class="mt-4"
          color="neutral"
          variant="outline"
          :label="
            staleHistory
              ? 'Open latest version'
              : queue.historyError.value
                ? 'Retry queue history'
                : 'Load more handled tasks'
          "
          @click="staleHistory ? emit('openLatest') : queue.loadHandled()"
        />
      </div>
    </section>

    <aside
      v-if="wide"
      class="pointer-events-auto absolute top-0 right-0 bottom-0 flex flex-col border-l border-default bg-default"
      :style="{ width: `${SIDE}px` }"
    >
      <ViewerQueueSide :can-comment="canComment" :can-decide="canDecide" :queue="queue" />
    </aside>
    <USlideover v-else v-model:open="notesOpen" side="right" title="Queue" :ui="{ body: 'p-0 sm:p-0' }">
      <template #body>
        <ViewerQueueSide :can-comment="canComment" :can-decide="canDecide" :queue="queue" />
      </template>
    </USlideover>

    <UModal v-model:open="helpOpen" title="Queue shortcuts" :ui="{ content: 'max-w-sm' }">
      <template #body>
        <dl class="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
          <template v-for="shortcut in shortcuts" :key="shortcut.label">
            <dt class="flex justify-end gap-1"><UKbd v-for="key in shortcut.keys" :key="key" :value="key" /></dt>
            <dd class="text-muted">{{ shortcut.label }}</dd>
          </template>
        </dl>
      </template>
    </UModal>
  </div>
</template>
