<script setup lang="ts">
import {
  Bubble,
  BubbleContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
} from "vite-hub/ui"
import "vite-hub/ui/styles/chat.css"
import type { ComponentPublicInstance } from "vue"
import type ViewerChatScroll from "~/components/viewer/ViewerChatScroll.vue"
import type ViewerPageComposer from "~/components/viewer/ViewerPageComposer.vue"
import type ViewerPoll from "~/components/viewer/ViewerPoll.vue"
import type { DocHeaderWho } from "#shared/doc-header"
import { isEmoji } from "#shared/emoji"
import type { DropComment, DropDetail, DropPick } from "#shared/types"
import type { Sent } from "~/composables/useDrop"
import { MentionText } from "~/components/viewer/mention-text"

const QuestionMarkdown = defineAsyncComponent(() =>
  import("~/components/viewer/question-markdown").then((module) => module.QuestionMarkdown),
)

const props = defineProps<{
  comments: DropComment[]
  decisions: NonNullable<DropDetail["decisions"]>
  picks: (DropPick | null)[]
  askedAt: number
  asker: DocHeaderWho
  owner: boolean
  version: number
  draftScope?: string
  busy?: boolean
  readonly?: boolean
  variants?: { id: string; label: string }[]
  pick?: { quote?: string; label?: string }
  pin?: (body: string, files: File[], mentions: string[]) => void
  unread?: ReadonlySet<string>
  peeking?: boolean
}>()
const emit = defineEmits<{
  openComment: [comment: DropComment]
  draftChange: [id: string, pending: boolean]
  answer: [index: number, value: DecisionAnswer | null, onSaved?: (saved: boolean) => void]
  edit: [index: number, id: string, body: string, mentions: string[]]
  resolve: [index: number, resolved: boolean]
  unpick: []
  read: [messages: string[]]
}>()
const shown = defineModel<number>("shown", { default: 0 })

const items = computed(() =>
  chatItems({
    comments: props.comments,
    decisions: props.decisions,
    askedAt: props.askedAt,
    asker: {
      name: props.asker.agent?.label ?? props.asker.name,
      image: props.asker.image,
      agent: Boolean(props.asker.agent),
    },
    owner: props.owner,
    variants: props.variants,
  }),
)
const day = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" })
const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
function dayLabel(at: number) {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
  return days > -2 ? relative.format(days, "day").replace(/^./, (c) => c.toUpperCase()) : day.format(at)
}
const sameDay = (a: ChatItem, b: ChatItem) => new Date(a.at).toDateString() === new Date(b.at).toDateString()
const sameRun = (a: ChatItem | undefined, b: ChatItem | undefined) =>
  Boolean(a && b) &&
  a!.mine === b!.mine &&
  a!.from.name === b!.from.name &&
  a!.from.agent === b!.from.agent &&
  sameDay(a!, b!)
const quickAsk = computed(() => {
  const at = items.value.findLastIndex((item) => item.kind === "message" && item.quickReplies)
  return items.value.slice(at + 1).some((item) => item.mine) ? undefined : items.value[at]?.id
})
const isImage = (type: string) => type.startsWith("image/")
const byId = computed(() => new Map(items.value.map((item) => [item.id, item])))
const messageIdOf = (item: ChatItem) => (item.kind === "message" ? item.messageId : undefined) ?? item.id
const told = shallowReactive(new Set<string>())
watch(
  () => props.unread,
  () => told.clear(),
)
const isNew = (item: ChatItem) => Boolean(props.unread?.has(messageIdOf(item))) && !told.has(messageIdOf(item))
const threadReplies = computed(() =>
  Map.groupBy(items.value, (item) => (item.kind === "message" ? item.thread : undefined)),
)
function repliesOf(id: string) {
  const list = threadReplies.value.get(id)
  if (!list) return undefined
  return {
    count: list.length,
    unread: list.filter(isNew).length,
    at: list.at(-1)!.at,
    faces: [...new Map(list.map(({ from }) => [from.name, from])).values()].slice(0, 3),
  }
}
const inView = (item: ChatItem, view: string | undefined) => {
  const threadOf = item.kind === "message" ? item.thread : undefined
  return threadOf === view || (view !== undefined && item.id === view)
}
const rowsOf = (view?: string) => {
  const list = items.value.filter((item) => inView(item, view))
  return list.map((item, index) => {
    const before = list[index - 1]
    const message = item.kind === "message" ? item : undefined
    const chips = !view && item.id === quickAsk.value ? message?.quickReplies : undefined
    const quote = message?.quotes ? byId.value.get(message.quotes) : undefined
    return {
      item,
      message,
      picture:
        message?.ref &&
        message.ref.comment.kind !== "text" &&
        message.attachments.findLast((file) => isImage(file.contentType) && file.filename.startsWith("screenshot.")),
      question: item.kind === "question" ? item : undefined,
      decision: item.kind === "question" && item.index !== undefined ? props.decisions[item.index] : undefined,
      quote,
      chips,
      big: Boolean(message && !message.attachments.length && isEmoji(message.body)),
      day: !before || !sameDay(before, item) ? dayLabel(item.at) : undefined,
      first: !sameRun(before, item),
      last: !sameRun(item, list[index + 1]) || Boolean(chips),
      replies: !view && message?.threaded ? repliesOf(item.id) : undefined,
      starts:
        !view && message?.reply && "comment" in message.reply && (!message.quotes || message.threaded)
          ? message.reply.comment
          : undefined,
      reply:
        !view && item.reply && !message?.pending && (!props.readonly || "comment" in item.reply)
          ? item.reply
          : undefined,
    }
  })
}
const rows = computed(() => rowsOf())
const ids = computed(() => items.value.map((item) => item.id))

const thread = ref<string>()
const views = computed(() => [
  { id: undefined, rows: rows.value },
  ...(thread.value ? [{ id: thread.value, rows: rowsOf(thread.value) }] : []),
])
const opened = ref<string[]>([])
watch(
  () => thread.value !== undefined && !byId.value.has(thread.value),
  (gone) => gone && (thread.value = undefined),
)
let chatWasAtEnd = true
function enterThread(id: string) {
  if (!thread.value) chatWasAtEnd = scroll()?.nearEnd() ?? true
  if (props.pin) emit("unpick")
  if (!opened.value.includes(id)) opened.value.push(id)
  thread.value = id
}
async function openThread(id: string) {
  const start = !repliesOf(id)
  enterThread(id)
  await nextTick()
  if (start || window.matchMedia("(pointer: fine)").matches) focus()
}
async function moveToThread(id: string) {
  const written = composer.value!.take(threadComposers.get(id)?.fileCount)
  if (!written) return
  replyId.value = undefined
  await openThread(id)
  threadComposer()?.restore(written)
}
function leaveThread() {
  thread.value = undefined
}
async function backToChat() {
  leaveThread()
  await nextTick()
  if (window.matchMedia("(pointer: fine)").matches) focus()
}
function escape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || !thread.value) return
  event.preventDefault()
  void backToChat()
}

const polls = shallowReactive(new Map<number, InstanceType<typeof ViewerPoll>>())
function holdPoll(index: number, poll: Element | ComponentPublicInstance | null) {
  // SAFETY: only ViewerPoll's ref in this template calls this.
  if (poll) polls.set(index, poll as InstanceType<typeof ViewerPoll>)
  else polls.delete(index)
}

const composer = useTemplateRef<InstanceType<typeof ViewerPageComposer>>("composer")
const threadComposers = new Map<string, InstanceType<typeof ViewerPageComposer>>()
function holdComposer(id: string, held: Element | ComponentPublicInstance | null) {
  // SAFETY: only ViewerPageComposer's ref in this template calls this.
  if (held) threadComposers.set(id, held as InstanceType<typeof ViewerPageComposer>)
  else threadComposers.delete(id)
}
const threadComposer = () => (thread.value ? threadComposers.get(thread.value) : undefined)
function focus() {
  ;(threadComposer() ?? composer.value)?.focus()
}
const replyId = ref<string>()
watch(
  () => Boolean(props.pin),
  (picked) => {
    if (!picked) return
    replyId.value = undefined
    thread.value = undefined
  },
)
const replying = computed(() => rows.value.find(({ item, reply }) => reply && item.id === replyId.value))
const answering = computed(() => replying.value && answerIndex(replying.value))
const draft = injectReviewDraft()!
watch(
  draft.scope,
  () => {
    replyId.value = undefined
  },
  { flush: "sync" },
)
const written = draft.body
const text = computed({
  get: () => (answering.value === undefined ? written.value : draftOf(answering.value)),
  set: (value) => {
    if (answering.value === undefined) written.value = value
    else setDraft(answering.value, value)
  },
})
const placeholder = computed(() => {
  if (props.pin) return "Say something about it…"
  if (!replying.value) return "Write a message…"
  return (answering.value !== undefined && props.decisions[answering.value]?.note) || "Write your reply…"
})
const draftOf = (index: number) => polls.get(index)?.draft ?? ""
function setDraft(index: number, value: string) {
  const poll = polls.get(index)
  if (poll) poll.draft = value
}
function replyTo(id: string) {
  const item = byId.value.get(id)
  if (item?.kind === "message" && item.threaded && item.reply && "comment" in item.reply)
    return void openThread(item.reply.comment)
  if (props.pin) emit("unpick")
  replyId.value = id
  composer.value?.focus()
}
function cancelReply(event: Event) {
  if (event.defaultPrevented || thread.value || (!replying.value && !props.pin)) return
  event.preventDefault()
  event.stopPropagation()
  if (props.pin) emit("unpick")
  replyId.value = undefined
  composer.value?.focus()
}

const { addReply } = injectDrop()!
const notify = useNotify()
async function send(
  target: ChatReplyTarget,
  body: string,
  files: File[] = [],
  mentions: string[] = [],
): Promise<Sent<unknown>> {
  if ("comment" in target) return addReply(target.comment, body, files, mentions, target.message)
  const pick = props.picks[target.question] ?? null
  const kept = (pick?.images ?? []).map((image) => image.id)
  const value = writeAnswer(pick, body, kept, files)
  return new Promise((resolve) => {
    emit("answer", target.question, value && { ...value, message: true, mentions, replyTo: target.message }, (saved) =>
      resolve(saved ? { value: saved } : {}),
    )
  })
}
async function deliver(body: string, files?: File[], mentions?: string[]) {
  const row = replying.value!
  const target = row.item.kind === "message" && row.item.threaded ? row.starts : undefined
  if (target) await openThread(target)
  const sent = await send(target ? { comment: target, message: target } : row.reply!, body, files, mentions)
  if (target && !("value" in sent) && thread.value === target) leaveThread()
  if ("value" in sent && replyId.value === row.item.id) replyId.value = undefined
  return sent
}
const sendInThread = (id: string) => (body: string, files: File[], mentions: string[]) =>
  addReply(id, body, files, mentions, id)
async function sendQuick(target: ChatReplyTarget, emoji: string, threadId?: string) {
  if (threadId) await openThread(threadId)
  scroll()?.scrollToEnd()
  const sent = await send(threadId ? { comment: threadId, message: threadId } : target, emoji)
  if (!("value" in sent)) notify.alert("Couldn't send your reply", sent.error)
}

const editing = ref<string>()
function saveEdit(index: number, id: string, body: string, mentions: string[]) {
  editing.value = undefined
  emit("edit", index, id, body, mentions)
}
const answerIndex = ({ reply }: { reply?: ChatReplyTarget }) =>
  reply && "question" in reply ? reply.question : undefined
const mayResolve = (index: number) =>
  !props.readonly && (props.owner || props.decisions[index]!.thread.some((message) => message.mine))

const log = useTemplateRef<HTMLElement>("log")
const logVisible = useElementVisibility(log)
const flashed = ref<string>()
const endFlash = useTimeoutFn(() => (flashed.value = undefined), 2200, { immediate: false })
let targeting: symbol | undefined
let linkedChat = false
async function show(id: string) {
  const navigation = Symbol()
  targeting = navigation
  flashed.value = undefined
  const item = byId.value.get(id)
  const inThread = item?.kind === "message" ? item.thread : undefined
  if (inThread) enterThread(inThread)
  else if (id !== thread.value) thread.value = undefined
  await until(logVisible).toBe(true)
  await nextTick()
  if (targeting !== navigation) return
  const view = scroll()
  firstNew.value = unreadHere.value[0]?.id
  await nextTick()
  await view?.reveal(id, "center")
  if (targeting !== navigation) return
  targeting = undefined
  if (view !== scroll()) return
  if (thread.value) readOnScroll()
  else {
    if (reading.value && view?.nearEnd()) readOnScroll()
    else if (reading.value && item && isNew(item) && view?.visibleMessages().has(id)) markRead([item])
    linkedChat = true
  }
  flashed.value = id
  endFlash.start()
}
function browseQuote(id: string) {
  readOnScroll()
  void show(id)
}
async function open(index: number, option?: number, reply?: string) {
  const decision = props.decisions[index]
  if (!decision) return
  shown.value = index
  await show(reply && byId.value.has(reply) ? reply : `question:${decision.id}`)
  if (option !== undefined) polls.get(index)?.focus(option)
}

const scrolls = useTemplateRef<InstanceType<typeof ViewerChatScroll>[]>("scrolls")
const scroll = () => scrolls.value?.at(thread.value ? -1 : 0)
const pageVisible = useDocumentVisibility()
const reading = computed(() => logVisible.value && pageVisible.value === "visible" && !props.peeking)
const unreadItems = computed(() => items.value.filter(isNew))
const unreadHere = computed(() => unreadItems.value.filter((item) => inView(item, thread.value)))
const elsewhere = computed(() => unreadItems.value.filter((item) => !inView(item, thread.value)))
const newest = computed(() => {
  const inThreads = elsewhere.value.flatMap((item) => (item.kind === "message" && item.thread ? [item.thread] : []))
  return { count: inThreads.length, threads: new Set(inThreads).size, open: () => openThread(inThreads[0]!) }
})
const firstNew = ref<string>()
function markRead(list: ChatItem[]) {
  const messages = list.map(messageIdOf)
  for (const message of messages) told.add(message)
  emit("read", messages)
}
function readOnScroll() {
  if (targeting || !reading.value || !unreadHere.value.length) return
  const visible = scroll()?.visibleMessages()
  const seen = unreadHere.value.filter((item) => visible?.has(item.id))
  if (seen.length) markRead(seen)
}
watch(logVisible, (visible) => {
  if (!visible && !thread.value && !targeting) linkedChat = false
})
let enteredAt = 0
async function showNew() {
  const first = unreadHere.value[0]?.id
  firstNew.value = first
  if (!first) return
  const view = thread.value
  if (!view) enteredAt = 0
  await nextTick()
  if (view !== thread.value || targeting) return
  await scroll()?.reveal(first, "nearest")
  readOnScroll()
}
watch(
  [thread, reading, pageVisible],
  ([view], [previous, , page]) => {
    if (targeting || !reading.value) return
    if ((view || linkedChat) && page === "hidden") {
      if (!view) firstNew.value = unreadHere.value[0]?.id ?? firstNew.value
      void nextTick(readOnScroll)
      return
    }
    if (previous && !view ? !chatWasAtEnd : page === "hidden" && !scroll()?.atEnd) {
      firstNew.value = unreadHere.value[0]?.id ?? firstNew.value
      return
    }
    if (!view && linkedChat) {
      void nextTick(readOnScroll)
      return
    }
    if (!view) enteredAt = Date.now()
    void showNew()
  },
  { flush: "sync" },
)
watch([unreadHere, () => scroll()?.atEnd], ([, atEnd]) => {
  if (targeting || !reading.value) return
  if (!unreadHere.value.length) return
  if (thread.value || linkedChat) {
    if (!atEnd || !scroll()?.nearEnd()) firstNew.value = unreadHere.value[0]!.id
    void nextTick(readOnScroll)
    return
  }
  if (!atEnd || !scroll()?.nearEnd()) firstNew.value = unreadHere.value[0]!.id
  else if (unreadHere.value[0]!.at < enteredAt) void showNew()
  else void nextTick(readOnScroll)
})

const PULL = 48
const pulled = shallowRef<{ id: string; by: number }>()
let pull: { pointer: number; id: string; track: SwipeTrack } | undefined
function press(event: PointerEvent, id: string) {
  const track =
    event.pointerType === "touch" && startSwipe(event.clientX, event.clientY, event.timeStamp, window.innerWidth)
  pull = track ? { pointer: event.pointerId, id, track } : undefined
}
function drag(event: PointerEvent) {
  if (pull?.pointer !== event.pointerId) return
  const by = moveSwipe(pull.track, event.clientX, event.clientY, event.timeStamp)
  if (by !== null) pulled.value = { id: pull.id, by: Math.min(76, Math.max(0, by < 56 ? by : 56 + (by - 56) / 4)) }
}
function drop() {
  const moved = pulled.value
  letGo()
  if (moved && moved.by >= PULL) replyTo(moved.id)
}
function letGo() {
  pull = undefined
  pulled.value = undefined
}

defineExpose({
  inThread: computed(() => Boolean(thread.value)),
  choose(index: number, option: number) {
    if (thread.value) return false
    polls.get(index)?.choose(option)
    return true
  },
  focus,
  escape,
  leaveThread,
  clearReply() {
    replyId.value = undefined
    leaveThread()
  },
  fail: (reason?: string) => composer.value?.fail(reason),
  show,
  composing: computed(() => Boolean(editing.value)),
  open,
  draftOf,
  setDraft,
})
</script>

<template>
  <div ref="log" class="chat flex min-h-0 flex-1 flex-col" @keydown.esc="escape" @scroll.capture="readOnScroll">
    <header v-if="thread" class="thread-head">
      <button
        :aria-label="elsewhere.length ? `Back to the chat, ${elsewhere.length} new` : 'Back to the chat'"
        title="Back to the chat"
        type="button"
        @click="backToChat"
      >
        <Icon name="i-mingcute-arrow-left-line" />
        <i v-if="elsewhere.length" class="dot" />
      </button>
      <h3>Thread</h3>
    </header>
    <div
      v-for="view in views"
      v-show="view.id === thread"
      :key="view.id ?? ''"
      class="flex min-h-0 flex-1 flex-col"
      :data-view="view.id ?? ''"
    >
      <MessageScroller class="min-h-0 flex-1">
        <ViewerChatScroll
          ref="scrolls"
          @pointerdown.self="readOnScroll"
          @wheel.passive="readOnScroll"
          @touchmove.passive="readOnScroll"
          @keydown.self.up.down.page-up.page-down.home.end="readOnScroll"
        >
          <MessageScrollerContent
            :aria-label="view.id ? 'Thread' : 'Chat'"
            class="gap-0! overflow-x-clip px-3 pb-4"
            :class="view.id ? 'pt-0' : 'pt-3'"
            :items="view.rows.map(({ item }) => item.id)"
            role="log"
          >
            <p v-if="!items.length" class="m-auto max-w-xs p-6 text-center text-sm text-balance text-muted">
              No messages yet. Messages here comment on the whole drop.
            </p>
            <MessageScrollerItem
              v-for="{
                item,
                message,
                picture,
                question,
                decision,
                quote,
                chips,
                big,
                day,
                first,
                last,
                replies,
                starts,
                reply,
              } in view.rows"
              :key="item.id"
              :class="{ 'first:mt-auto': !view.id }"
              :message-id="item.id"
            >
              <p v-if="day" class="mt-3.5 text-center text-xs text-muted">{{ day }}</p>
              <p v-if="item.id === firstNew" class="new">New</p>
              <div
                class="message"
                :class="{ own: item.mine, same: !first }"
                :data-flash="flashed === item.id || undefined"
                :data-message="item.id"
                :style="pulled?.id === item.id ? { translate: `${pulled.by}px`, transition: 'none' } : undefined"
                @pointercancel="letGo"
                @pointerdown="reply && press($event, item.id)"
                @pointermove="drag"
                @pointerup="drop"
              >
                <span
                  v-if="pulled?.id === item.id"
                  aria-hidden="true"
                  class="pull"
                  :data-ready="pulled.by >= PULL || undefined"
                  :style="{ opacity: pulled.by / PULL }"
                >
                  <Icon name="i-mingcute-corner-up-left-line" />
                </span>
                <span v-if="!item.mine" class="self-end">
                  <ViewerChatFace v-if="last" :speaker="item.from" />
                </span>
                <Bubble
                  :align="item.mine ? 'end' : 'start'"
                  :class="{
                    wide: decision,
                    big,
                    bare: big && !quote,
                    'opacity-60': message?.pending,
                    'opacity-55': question && !decision,
                  }"
                  variant="soft"
                >
                  <BubbleContent>
                    <b v-if="!item.mine && first" class="name">{{ item.from.name }}</b>
                    <ViewerPoll
                      v-if="decision && question?.index !== undefined"
                      :key="askedAt"
                      :ref="(poll) => holdPoll(question!.index!, poll)"
                      :busy="busy"
                      :decision="decision"
                      :draft-scope="draftScope"
                      :pick="picks[question.index] ?? null"
                      :readonly="readonly"
                      :version="version"
                      @focusin="shown = question.index"
                      @pointerdown="shown = question.index"
                      @choose="emit('answer', question.index, chooseOptions(picks[question.index] ?? null, $event))"
                    >
                      <template v-if="decision.thread.length">
                        <span v-if="decision.resolved" class="text-xs text-muted">
                          Resolved<template v-if="decision.resolved.by"> by {{ decision.resolved.by }}</template>
                        </span>
                        <button
                          v-if="mayResolve(question.index)"
                          class="resolve"
                          :disabled="busy"
                          type="button"
                          @click="emit('resolve', question.index, !decision.resolved)"
                        >
                          {{ decision.resolved ? "Reopen" : "Resolve thread" }}
                        </button>
                      </template>
                      <time :datetime="new Date(item.at).toISOString()" :title="messageTimeTitle(item.at)">{{
                        clock.format(item.at)
                      }}</time>
                    </ViewerPoll>
                    <template v-else-if="question">
                      <h4 class="font-semibold">{{ question.question }}</h4>
                      <ul class="my-1 list-disc ps-5">
                        <li v-for="(option, at) in question.options" :key="at">{{ option }}</li>
                      </ul>
                      <p class="text-xs text-warning">Replaced by a newer question</p>
                    </template>
                    <template v-else-if="message">
                      <button
                        v-if="message.ref"
                        :aria-label="`Show where: ${message.ref.label}`"
                        :class="picture || message.ref.comment.quote ? 'place' : 'ref'"
                        :title="message.ref.label"
                        type="button"
                        @click="emit('openComment', message.ref.comment)"
                      >
                        <img v-if="picture" alt="" loading="lazy" :src="picture.url" />
                        <span v-else-if="message.ref.comment.quote" class="words">
                          <Icon name="i-mingcute-quote-left-line" /><span>{{ message.ref.comment.quote }}</span>
                        </span>
                        <template v-else>{{ message.ref.label }}</template>
                        <LazyViewerMoveChanges
                          v-if="message.ref.comment.changes"
                          class="p-2.5"
                          :changes="message.ref.comment.changes"
                        />
                      </button>
                      <ViewerChatQuote v-if="quote" class="quoted" :item="quote" jumps @click="browseQuote(quote.id)" />
                      <ViewerChatEdit
                        v-if="message.edit && editing === item.id && answerIndex(message) !== undefined"
                        :busy="busy"
                        :message="message.edit"
                        @cancel="editing = undefined"
                        @save="(body, mentions) => saveEdit(answerIndex(message!)!, item.id, body, mentions)"
                      />
                      <template v-else>
                        <span
                          v-for="file in message.attachments.filter((entry) => entry !== picture)"
                          :key="file.id"
                          class="mb-1 block"
                        >
                          <img
                            v-if="isImage(file.contentType)"
                            :alt="file.filename"
                            class="max-h-40 rounded-lg"
                            loading="lazy"
                            :src="file.url"
                          />
                          <a v-else class="underline" :href="file.url" rel="noopener" target="_blank">{{
                            file.filename
                          }}</a>
                        </span>
                        <div class="body">
                          <QuestionMarkdown
                            v-if="message.body && answerIndex(message) !== undefined && message.reply?.message"
                            :body="message.body"
                            :names="message.mentioned"
                          />
                          <MentionText v-else :body="message.body" :names="message.mentioned" />
                          <time :datetime="new Date(item.at).toISOString()" :title="messageTimeTitle(item.at)">{{
                            clock.format(item.at)
                          }}</time>
                        </div>
                      </template>
                    </template>
                  </BubbleContent>
                  <span
                    v-if="reply && editing !== item.id"
                    class="tools"
                    :class="{ editable: message?.edit && !readonly }"
                  >
                    <button
                      v-if="message?.edit && !readonly"
                      aria-label="Edit your message"
                      :disabled="busy"
                      title="Edit"
                      type="button"
                      @click="editing = item.id"
                    >
                      <Icon name="i-mingcute-pencil-line" />
                    </button>
                    <button
                      v-if="starts"
                      :aria-label="`${message?.threaded ? 'Reply in the thread of' : 'Start a thread from'}: ${chatText(item)}`"
                      :title="message?.threaded ? 'Reply in thread' : 'Start a thread'"
                      type="button"
                      @click="openThread(starts)"
                    >
                      <Icon name="i-mingcute-message-4-line" />
                    </button>
                    <button
                      v-if="!message?.threaded"
                      :aria-label="`Reply to: ${chatText(item)}`"
                      title="Reply"
                      type="button"
                      @click="replyTo(item.id)"
                    >
                      <Icon name="i-mingcute-corner-up-left-line" />
                    </button>
                  </span>
                </Bubble>
                <div v-if="chips && reply" aria-label="Quick replies" class="chips" role="group">
                  <button
                    v-for="emoji in chips"
                    :key="emoji"
                    :aria-label="`Send ${emoji}`"
                    type="button"
                    @click="sendQuick(reply, emoji, message?.threaded ? starts : undefined)"
                  >
                    {{ emoji }}
                  </button>
                </div>
                <button
                  v-if="replies"
                  class="thread-line"
                  title="Open the thread"
                  type="button"
                  @click="openThread(item.id)"
                >
                  <span aria-hidden="true" class="faces">
                    <ViewerChatFace v-for="face in replies.faces" :key="face.name" :speaker="face" />
                  </span>
                  {{ replies.count }} {{ replies.count === 1 ? "reply" : "replies" }}
                  <span v-if="replies.unread" class="badge">{{ replies.unread }} new</span>
                  <time v-else :datetime="new Date(replies.at).toISOString()" :title="messageTimeTitle(replies.at)">{{
                    messageTime(replies.at, Date.now())
                  }}</time>
                </button>
              </div>
            </MessageScrollerItem>
          </MessageScrollerContent>
        </ViewerChatScroll>
        <MessageScrollerButton aria-label="Scroll to the newest message" @click="readOnScroll">
          <Icon name="i-mingcute-down-line" />
        </MessageScrollerButton>
      </MessageScroller>
    </div>
    <slot name="agent-mentions" :activity="ids" />
    <slot v-if="!thread" name="tray" :news="newest" />
    <div
      class="relative mx-3 mb-3 shrink-0 rounded-[22px] border border-default bg-default focus-within:border-accented"
      @keydown.esc="cancelReply"
    >
      <div v-if="pick" class="picked">
        <Icon v-if="pick.quote" name="i-mingcute-quote-left-line" />
        <span>{{ pick.quote ?? pick.label }}</span>
        <button aria-label="Remove what you picked" title="Remove" type="button" @click="emit('unpick')">
          <Icon name="i-mingcute-close-line" />
        </button>
      </div>
      <div v-if="replying && !thread" class="replying">
        <ViewerChatQuote class="flex-1" :item="replying.item" />
        <button
          v-if="replying.starts"
          aria-label="Reply in a thread instead"
          class="instead"
          type="button"
          @click="moveToThread(replying.starts)"
        >
          <Icon name="i-mingcute-message-4-line" />
        </button>
        <button aria-label="Cancel the reply" type="button" @click="cancelReply">
          <Icon name="i-mingcute-close-line" />
        </button>
      </div>
      <p
        v-if="!thread && answering !== undefined && polls.get(answering)?.draftError"
        class="px-3 pt-1.5 text-xs text-error"
        role="alert"
      >
        Couldn't save this draft. Copy it before leaving.
      </p>
      <ViewerPageComposer
        v-show="!thread"
        ref="composer"
        v-model="text"
        :deliver="replying ? deliver : undefined"
        :draft="draft"
        :pin="pin"
        label="Message"
        :placeholder="placeholder"
        @sent="scroll()?.scrollToEnd()"
        @draft-change="(id, pending) => emit('draftChange', id, pending)"
      />
      <ViewerPageComposer
        v-for="id in opened"
        v-show="id === thread"
        :key="id"
        :ref="(held) => holdComposer(id, held)"
        :thread-id="id"
        :thread-missing="!byId.has(id)"
        :deliver="sendInThread(id)"
        label="Reply in the thread"
        placeholder="Reply in the thread…"
        @sent="scroll()?.scrollToEnd()"
        @draft-change="(draftId, pending) => emit('draftChange', draftId, pending)"
      />
    </div>
  </div>
</template>

<style scoped>
.chat {
  --in: light-dark(oklch(0.96 0 0), oklch(0.225 0 0));
  --out: light-dark(oklch(0.93 0.035 255), oklch(0.33 0.06 255));
}
.message {
  position: relative;
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  gap: 0 8px;
  margin-top: 14px;
  touch-action: pan-y;
}
.message.same {
  margin-top: 4px;
}
.message.own {
  grid-template-columns: minmax(0, 1fr);
}
.message :deep([data-slot="bubble"]) {
  max-width: min(100%, 300px);
}
.own :deep([data-slot="bubble"]) {
  justify-self: end;
}
.message :deep(.wide[data-slot="bubble"]) {
  width: 100%;
  max-width: none;
}
.message :deep([data-slot="bubble-content"]) {
  position: relative;
  min-width: 76px;
  padding: 10px 12px 9px;
  border: 0;
  border-radius: 16px;
  border-end-start-radius: 5px;
  background: var(--in);
  font-size: 14.5px;
  line-height: 20px;
  overflow-wrap: anywhere;
}
.own :deep([data-slot="bubble-content"]) {
  border-end-start-radius: 16px;
  border-end-end-radius: 5px;
  background: var(--out);
}
.message :deep(.wide > [data-slot="bubble-content"]) {
  width: 100%;
  padding-inline: 0;
}
.message :deep(.big > [data-slot="bubble-content"]) {
  min-width: 0;
}
.message :deep(.bare > [data-slot="bubble-content"]) {
  padding-inline: 0;
  background: none;
}
.big .body {
  font-size: 30px;
  line-height: 38px;
}
.name {
  display: block;
  margin-bottom: 4px;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 16px;
}
.wide .name {
  padding-inline: 12px;
}
.ref {
  display: block;
  margin-bottom: 4px;
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 16px;
}
.place {
  display: block;
  width: calc(100% + 12px);
  margin: -3px -6px 8px;
  overflow: hidden;
  border-radius: 11px;
  background: var(--ui-bg);
  box-shadow: 0 0 0 1px var(--ui-border);
  text-align: start;
}
.place:hover {
  box-shadow: 0 0 0 1px var(--ui-border-accented);
}
.place > img {
  display: block;
  max-width: 100%;
  max-height: 270px;
  margin: 0 auto;
  object-fit: cover;
  object-position: 0 0;
}
.words {
  display: flex;
  gap: 7px;
  padding: 8px 10px;
  color: var(--ui-text-toned);
  font-size: 13px;
  line-height: 18px;
}
.words > span {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.words :deep(.iconify) {
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  color: var(--ui-text-muted);
}
.ref:is(:hover, :focus-visible) {
  text-decoration: underline;
}
.quoted {
  width: calc(100% + 8px);
  margin: 6px -4px 8px;
}
.quoted:first-child {
  margin-top: -2px;
}
.body :deep(.reply-markdown) {
  white-space: normal;
}
.body :deep(a) {
  text-decoration: underline;
}
.body :deep(pre) {
  white-space: pre-wrap;
}
.body :deep(ul),
.body :deep(ol) {
  list-style: revert;
  padding-inline-start: 1.5em;
}
.body {
  white-space: pre-wrap;
  text-wrap: pretty;
}
time {
  float: right;
  margin: 6px 0 0 10px;
  color: var(--ui-text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 14px;
}
.big time {
  margin-top: 22px;
}
.wide time {
  margin: 0 0 0 auto;
}
.resolve {
  font-size: 12px;
  font-weight: 500;
}
.tools {
  position: absolute;
  top: -15px;
  right: 8px;
  z-index: 2;
  display: flex;
  height: 26px;
  padding: 2px;
  border-radius: 9px;
  background: var(--ui-bg);
  box-shadow:
    0 0 0 1px var(--ui-border),
    0 1px 3px rgb(0 0 0 / 0.12);
  opacity: 0;
  pointer-events: none;
  transition: opacity 120ms;
}
.tools button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 22px;
  border-radius: 7px;
  color: var(--ui-text-toned);
  font-size: 14px;
}
.tools button:hover {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
}
.tools:has(:focus-visible) {
  opacity: 1;
  pointer-events: auto;
}
.chat button:focus-visible {
  outline: 2px solid var(--ui-border-inverted);
  outline-offset: 1px;
}
@media (hover: hover) {
  .message :deep([data-slot="bubble"]:hover) .tools {
    opacity: 1;
    pointer-events: auto;
  }
  .instead {
    display: none !important;
  }
}
.thread-head {
  display: flex;
  gap: 4px;
  align-items: center;
  height: 36px;
  padding: 0 10px 0 8px;
  font-size: 13px;
  font-weight: 600;
}
.thread-head button {
  position: relative;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  font-size: 16px;
}
.thread-head button:hover {
  background: var(--ui-bg-elevated);
}
.dot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ui-info);
}
.thread-line {
  position: relative;
  display: flex;
  grid-column: -2;
  gap: 7px;
  align-items: center;
  justify-self: start;
  height: 26px;
  margin-top: 4px;
  padding: 0 9px 0 5px;
  border-radius: 8px;
  color: var(--ui-text-toned);
  font-size: 12.5px;
  font-weight: 500;
}
.thread-line::after {
  content: "";
  position: absolute;
  inset: -3px 0;
}
.own .thread-line {
  justify-self: end;
}
.thread-line:hover {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
}
.thread-line time {
  float: none;
  margin: 0;
  font-size: 12px;
  font-weight: 400;
}
.faces {
  display: flex;
}
.faces > :deep(*) {
  width: 18px !important;
  height: 18px !important;
  margin-inline-start: -4px;
  box-shadow: 0 0 0 1.5px var(--ui-bg);
  font-size: 8px;
}
.faces > :deep(:first-child) {
  margin-inline-start: 0;
}
.badge {
  padding: 0 6px;
  border-radius: 9px;
  background: var(--ui-info);
  color: var(--ui-bg);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 17px;
}
.new {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 14px 0 -4px;
  color: var(--ui-info);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 16px;
}
.new::before,
.new::after {
  content: "";
  flex: 1;
  height: 1px;
  background: color-mix(in oklab, var(--ui-info) 35%, transparent);
}
.pull {
  position: absolute;
  top: 50%;
  left: 0;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--ui-bg-elevated);
  font-size: 16px;
  translate: -36px -50%;
}
.pull[data-ready] {
  background: var(--ui-text-highlighted);
  color: var(--ui-bg);
}
.chips {
  grid-column: 2;
  display: flex;
  gap: 6px;
  margin-top: 6px;
}
.chips button {
  position: relative;
  min-width: 38px;
  height: 26px;
  padding: 0 9px;
  border-radius: 13px;
  box-shadow: inset 0 0 0 1px var(--ui-border);
  font-size: 14px;
  line-height: 1;
}
.chips button:hover {
  background: var(--ui-bg-elevated);
}
.chips button:active {
  scale: 0.94;
}
.picked {
  display: flex;
  gap: 7px;
  align-items: flex-start;
  padding: 10px 8px 0 14px;
  color: var(--ui-text-toned);
  font-size: 13px;
  line-height: 18px;
}
.picked > span {
  display: -webkit-box;
  flex: 1;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  min-width: 0;
  overflow: hidden;
}
.picked > :deep(.iconify) {
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  color: var(--ui-text-muted);
}
.picked button {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  font-size: 12px;
}
.picked button:hover {
  background: var(--ui-bg-elevated);
}
.replying {
  --quote-lines: 1;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 7px 6px 0 9px;
}
.replying button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
}
.replying button:hover {
  background: var(--ui-bg-elevated);
}
@media (pointer: coarse) {
  .tools.editable {
    position: static;
    align-self: center;
    height: auto;
    opacity: 1;
    pointer-events: auto;
  }
  .tools.editable button {
    width: 36px;
    height: 36px;
  }
  .chips button::after {
    content: "";
    position: absolute;
    inset: -9px -3px;
  }
  .replying button {
    min-width: 44px;
    height: 44px;
    border-radius: 22px;
  }
  .resolve {
    min-height: 44px;
  }
  .thread-line::after {
    inset: -9px 0;
  }
  .thread-head button::after {
    content: "";
    position: absolute;
    inset: -8px;
  }
}
.message[data-flash] {
  isolation: isolate;
}
.message[data-flash]::before {
  content: "";
  position: absolute;
  inset: -3px -12px;
  z-index: -1;
  background: color-mix(in oklab, var(--ui-info) 26%, transparent);
  opacity: 0;
  animation: flash 2.2s ease-out;
}
@keyframes flash {
  0%,
  55% {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .message {
    transition: translate 160ms ease-out;
  }
}
</style>
