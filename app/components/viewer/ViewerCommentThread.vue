<script setup lang="ts">
import { CommentComposer, type CommentComposerSubmit, CommentThread } from "vite-hub/ui"
import { type CommentCan, commentPlaceholder } from "vite-hub/ui/headless"
import type { DropdownMenuItem } from "~/utils/controls"
import { awaitsAgent } from "#shared/feedback"
import { COMMENT_IMAGE_TYPES, type CommentInput } from "#shared/schemas"
import type { DropComment, SiteReviewItem } from "#shared/types"

type PendingComment = Omit<CommentInput, "body" | "mentions">

const props = defineProps<{
  screenshot?: SiteReviewItem["screenshot"]
  pending?: PendingComment
  comment?: DropComment
  linkedReply?: string
  activity?: { name: string; label: string; image?: string }
  unplaced?: boolean
  canAccept?: boolean
  accepting?: boolean
  version?: number
  draft?: string
  draftError?: string
  floating?: boolean
  keepFocus?: boolean
}>()
const emit = defineEmits<{
  submit: [body: string, files: File[], mentions: string[]]
  cancel: []
  resolve: [id: string, resolved: boolean]
  delete: [id: string]
  deleteReply: [id: string, replyId: string]
  copyLink: [comment: DropComment]
  copyPrompt: [comment: DropComment]
  copyImage: [comment: DropComment, url: string]
  suggest: [text: string]
  accept: [id: string]
}>()
const state = injectDrop()!
const dropComments = injectDropComments()!
const { user, people, attachmentUrl } = dropComments
const can: CommentCan = (action, context) =>
  !(action === "delete" && props.comment && context.message?.id === props.comment.messageId) &&
  dropComments.can(action, context)
const accept = COMMENT_IMAGE_TYPES.join(",")
const sendAfterPaste = usePasteSend()

const agentOf = (id: string) =>
  (props.comment?.messageId === id ? props.comment : props.comment?.replies.find((item) => item.id === id))?.agent
const draft = props.pending ? injectReviewDraft()! : undefined
const body = draft?.body ?? ref("")
if (props.draft && !body.value) body.value = props.draft
const mentions = draft?.mentions ?? ref<string[]>([])
const composerPeople = computed(() => [...people.value, ...(draft?.people.value ?? [])])
const lookup = async (query: string) => {
  const found = await dropComments.users(query)
  return draft ? draft.rememberPeople(found) : found
}
const error = ref<string | undefined>(props.draftError)
watch(body, () => (error.value = undefined))
const files = draft?.images.files ?? ref<File[]>([])
const problem = computed(() => draft?.images.problem.value)

const suggesting = computed(() => props.pending?.suggestion !== undefined)
const suggestion = computed({
  get: () => props.pending?.suggestion ?? "",
  set: (text: string) => emit("suggest", text),
})
const card = useTemplateRef<HTMLElement>("card")
const linked = useTemplateRef<HTMLElement>("linked")
watch(linked, (marker) => marker?.closest('[data-slot="comment-reply"]')?.scrollIntoView({ block: "center" }), {
  flush: "post",
})
onMounted(() => {
  if (props.keepFocus) return
  const field = card.value?.querySelector<HTMLTextAreaElement>(
    suggesting.value ? "[data-suggestion] textarea" : "textarea",
  )
  field?.focus({ preventScroll: true })
  if (suggesting.value) field?.select()
})

function send(submit?: CommentComposerSubmit) {
  const text = submit?.body ?? body.value
  const changed = suggesting.value && suggestion.value !== props.pending?.quote
  if (!text.trim() && !files.value.length && !changed) return
  emit("submit", text, submit?.files ?? files.value, submit?.mentions ?? mentions.value)
}
function pasted(event: ClipboardEvent) {
  sendAfterPaste(event, { write: (text) => (body.value = text) }, send)
}
function escapeSuggestion(event: KeyboardEvent) {
  if (!body.value.trim() && suggestion.value === props.pending?.quote) return emit("cancel")
  if (event.target instanceof HTMLElement) event.target.blur()
}
defineExpose({
  fail: async (reason?: string, text?: string) => {
    if (text && !body.value) body.value = text
    error.value = reason
  },
})

const thread = computed(() => (props.comment ? dropComments.thread(props.comment) : undefined))
const confirm = useConfirm()
const menu = computed<DropdownMenuItem[][]>(() => {
  const comment = props.comment
  const current = thread.value
  if (!comment || !current) return []
  const first = current.messages.find((message) => message.id === comment.messageId)
  const groups: DropdownMenuItem[][] = []
  if (!comment.delivery) {
    const actions: DropdownMenuItem[] = [
      { label: "Copy link", icon: "i-mingcute-link-line", onSelect: () => emit("copyLink", comment) },
    ]
    if (awaitsAgent(comment))
      actions.push({
        label: "Copy prompt",
        icon: "i-mingcute-copy-2-line",
        onSelect: () => emit("copyPrompt", comment),
      })
    const drop = state.drop.data.value
    const url = props.screenshot?.url ?? (drop?.siteScreenshot ? drop.url : null)
    if (url)
      actions.push({
        label: "Copy full screenshot",
        icon: "i-mingcute-pic-line",
        onSelect: () => emit("copyImage", comment, url),
      })
    groups.push(actions)
  }
  if (first && dropComments.can("delete", { thread: current, message: first }))
    groups.push([
      {
        label: "Delete thread",
        icon: "i-mingcute-delete-2-line",
        color: "error",
        onSelect: async () => {
          const ok = await confirm({
            title: "Delete this thread?",
            description: "The comment and every reply to it go away for everyone.",
            confirmLabel: "Delete thread",
            destructive: true,
          })
          if (ok) emit("delete", comment.id)
        },
      },
    ])
  return groups
})
const versionTo = useVersionTo()
const earlier = computed(() =>
  props.comment && props.version && props.comment.version < props.version
    ? state.drop.data.value?.versions.find((item) => item.version === props.comment!.version)
    : undefined,
)
function remove(messageId: string) {
  const comment = props.comment
  if (!comment) return
  if (messageId === comment.messageId) emit("delete", comment.id)
  else return state.removeReply(comment.id, messageId)
}
// Workaround: vite-hub/vitehub#6172
let pastedReply = false
const savingPastedReply = ref(false)
function writeReply(field: HTMLTextAreaElement, text: string) {
  field.value = text
  field.dispatchEvent(new Event("input", { bubbles: true }))
}
function replyPasted(event: ClipboardEvent) {
  const field = event.target
  if (!(field instanceof HTMLTextAreaElement)) return
  if (field.readOnly || savingPastedReply.value || !field.closest('[data-variant="reply"]')) return
  sendAfterPaste(event, { write: (text) => writeReply(field, text) }, async () => {
    await nextTick()
    pastedReply = true
    field.form?.requestSubmit()
    pastedReply = false
  })
}
function reply(text: string, ids: string[], attached: File[]) {
  const commentId = props.comment?.id
  if (!commentId) return
  error.value = undefined
  const sent = dropComments.reply(commentId, text, ids, attached)
  if (!pastedReply) return sent
  savingPastedReply.value = true
  void sent
    .catch((cause: Error) => {
      if (props.comment?.id !== commentId) return
      const field = card.value?.querySelector<HTMLTextAreaElement>('[data-variant="reply"] textarea')
      if (field && !field.value) writeReply(field, text)
      error.value = cause.message
    })
    .finally(() => (savingPastedReply.value = false))
}
const edit = (messageId: string, text: string, ids: string[]) =>
  props.comment && dropComments.edit(props.comment.id, messageId, text, ids)
</script>

<template>
  <div
    ref="card"
    data-comment-editor
    class="drop-comment-card flex min-h-0 flex-1 flex-col overflow-hidden bg-default text-default"
    :class="pending && 'p-2 in-[#drop-comments]:p-3'"
    :data-floating="floating || undefined"
  >
    <template v-if="pending">
      <div class="mb-3 hidden items-center justify-between gap-2 in-[#drop-comments]:flex">
        <span class="text-sm text-muted">{{
          pending.quote
            ? pending.kind === "area"
              ? "Marked"
              : "Selected text"
            : pending.kind === "image"
              ? "Selected image area"
              : "Selected area"
        }}</span>
        <UiButton label="Remove selection" size="sm" variant="ghost" @click="emit('cancel')" />
      </div>
      <p
        v-if="pending.quote && !suggesting"
        class="mb-3 line-clamp-3 hidden border-l-2 border-default pl-3 text-sm text-muted in-[#drop-comments]:[display:-webkit-box]"
      >
        {{ pending.quote }}
      </p>
      <CommentComposer
        v-model="body"
        v-model:files="files"
        v-model:mentions="mentions"
        :accept="accept"
        allow-empty
        :autofocus="false"
        :error="error || problem"
        :guard="false"
        layout="row"
        size="sm"
        :placeholder="
          commentPlaceholder({
            files: files.length,
            suggesting,
            quote: Boolean(pending.quote),
            area: Boolean(pending.ow),
          })
        "
        :user="user"
        :users="lookup"
        :people="composerPeople"
        @cancel="emit('cancel')"
        @paste.capture="pasted"
        @submit="send"
      >
        <template v-if="!user" #mention-empty>Sign in to mention someone.</template>
        <template v-if="suggesting" #extra>
          <div data-suggestion class="space-y-1 pt-0.5">
            <p class="line-clamp-3 text-sm leading-relaxed">
              <span class="sr-only">Replace </span><del class="redline-del px-1">{{ pending.quote }}</del>
            </p>
            <div class="flex items-end gap-1">
              <UiTextarea
                v-model="suggestion"
                aria-label="Suggested text"
                class="min-w-0 flex-1"
                placeholder="Leave empty to delete it"
                :rows="1"
                :ui="{
                  base: 'redline-ins field-sizing-content min-h-[calc(1lh+--spacing(2))] max-h-[calc(6lh+--spacing(2))] rounded-sm px-1 py-1 text-base leading-relaxed placeholder:text-muted sm:text-sm',
                }"
                variant="none"
                @keydown.enter.exact.prevent="send()"
                @keydown.esc.stop="escapeSuggestion"
              />
              <UiButton
                aria-label="Send suggestion"
                :disabled="suggestion === pending.quote && !body.trim()"
                icon="i-mingcute-arrow-up-line"
                size="sm"
                variant="ghost"
                @click="send()"
              />
            </div>
          </div>
        </template>
      </CommentComposer>
    </template>
    <CommentThread
      v-else-if="comment && thread"
      :accept="accept"
      :attachment-url="attachmentUrl"
      :busy="savingPastedReply"
      :can="can"
      :dismissible="false"
      :error="error"
      :navigation="floating ? 'close' : 'back'"
      :people="people"
      :on-delete="remove"
      :on-edit="edit"
      :on-reopen="() => emit('resolve', comment!.id, false)"
      :on-reply="reply"
      :on-resolve="() => emit('resolve', comment!.id, true)"
      size="sm"
      :thread="thread"
      :user="user"
      :users="dropComments.users"
      @close="emit('cancel')"
      @paste.capture="replyPasted"
    >
      <template v-if="!user" #mention-empty>Sign in to mention someone.</template>
      <template #actions>
        <UiTooltip
          v-if="canAccept && !comment.delivery && comment.suggestion !== null && !comment.resolved"
          text="Publish a new version with this change"
        >
          <UiButton
            icon="i-mingcute-check-line"
            label="Accept"
            :loading="accepting"
            size="xs"
            variant="soft"
            @click="emit('accept', comment.id)"
          />
        </UiTooltip>
        <UiDropdownMenu v-if="menu.length" :content="{ align: 'end' }" :items="menu">
          <UiButton aria-label="More actions" icon="i-mingcute-more-1-fill" size="xs" variant="ghost" />
        </UiDropdownMenu>
      </template>
      <template #footer="{ message }">
        <span v-if="message.id === linkedReply" ref="linked" data-linked-reply hidden />
        <p
          v-if="agentOf(message.id)?.model || agentOf(message.id)?.via || agentOf(message.id)?.thread"
          class="flex flex-wrap items-center gap-x-1.5 text-xs text-dimmed"
        >
          <span v-if="agentOf(message.id)?.model">{{ agentOf(message.id)?.model }}</span>
          <span v-if="agentOf(message.id)?.via">via {{ agentOf(message.id)?.via }}</span>
          <AgentThreadLink :thread="agentOf(message.id)?.thread" />
        </p>
        <span
          v-if="activity && message.id === comment.messageId"
          class="inline-flex items-center gap-1"
          :title="activity.name"
        >
          <UiAvatar :alt="activity.name" :src="activity.image" size="3xs" />
          <ViewerTyping :label="activity.label" />
        </span>
      </template>
      <template #anchor>
        <div class="space-y-2 px-3 pt-3 empty:hidden">
          <p v-if="earlier" class="text-xs text-muted">
            Written on
            <NuxtLink class="underline hover:text-highlighted" :to="versionTo(earlier)">v{{ earlier.version }}</NuxtLink
            >. What it points at may have changed since.
          </p>
          <p v-if="unplaced" class="text-xs text-muted">This comment’s anchor can’t be placed on the document.</p>
          <p v-if="comment.kind === 'page'" class="flex items-center gap-1.5 text-xs text-muted">
            <Icon :name="COMMENT_ICON" class="size-3.5" />Page
          </p>
          <ViewerSuggestion
            v-else-if="comment.quote && comment.suggestion !== null"
            :quote="comment.quote"
            :suggestion="comment.suggestion"
          />
          <p
            v-else-if="comment.quote && !floating"
            class="line-clamp-3 border-l-2 border-default pl-2.5 text-sm text-muted"
          >
            {{ comment.quote }}
          </p>
        </div>
      </template>
      <template #status="{ message, delivery }">
        <ViewerDeliveryStatus :delivery="delivery" :message="message" />
      </template>
      <template v-if="screenshot" #after>
        <ViewerReviewScreenshot :comment="comment" :screenshot="screenshot" />
      </template>
    </CommentThread>
  </div>
</template>

<style scoped>
/* The thread fills the dock or the card: its messages scroll, its reply box stays at the bottom. vite-hub/ui's sm size
   sets the rest: 14px text, the replies' rows, and the soft reply field. */
.drop-comment-card :deep([data-slot="comment-thread"]) {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.drop-comment-card :deep([data-slot="comment-thread-messages"]) {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  padding-block: 0.25rem;
}

.drop-comment-card :deep([data-slot="comment-thread-header"]) {
  min-height: 2.75rem;
}

.drop-comment-card :deep([data-slot="comment-reply"]:has([data-linked-reply])) {
  background: var(--ui-bg-muted);
  box-shadow: inset 2px 0 var(--ui-primary);
}

.drop-comment-card :deep([data-slot="comment-thread-title"]) {
  font-size: var(--text-sm);
}

/* Opened from a margin card, the thread keeps that card's look: 13px text on a 1.5 line, an 18px avatar beside a bold
   name, the text under it without an indent, a hairline between messages, and a slim bar for its number and buttons. */
.drop-comment-card[data-floating] :deep([data-slot="comment-thread"]) {
  font-size: 0.8125rem;
  line-height: 1.5;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-thread-header"]) {
  min-height: 0;
  border-block-end: 0;
  padding: 0.25rem 0.25rem 0 0.75rem;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-thread-title"]) {
  color: var(--ui-text-muted);
  font-size: var(--text-xs);
  font-weight: 500;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-thread-messages"]) {
  padding-block: 0;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-reply"]) {
  padding: 0.5rem 0.75rem;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-reply"] + [data-slot="comment-reply"]) {
  border-block-start: 1px solid var(--ui-border);
}

.drop-comment-card[data-floating] :deep([data-slot="comment-reply-header"]) {
  min-height: 1.25rem;
  gap: 0.375rem;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-reply-header"] [data-slot="avatar-stack-item"]) {
  width: 1.125rem;
  height: 1.125rem;
  font-size: 0.5625rem;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-reply-author"]) {
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.25rem;
}

.drop-comment-card[data-floating]
  :deep([data-slot="comment-reply-content"] > :not([data-slot="comment-reply-header"])) {
  margin-inline-start: 0;
}

.drop-comment-card[data-floating] :deep([data-slot="comment-reply"] [data-slot="markdown"]) {
  font-size: 0.8125rem;
  margin-top: 0.125rem;
}

/* Edit and Delete stay a hover away, as small icons that sit on the time's line instead of over the text. */
@media not (any-pointer: coarse) {
  .drop-comment-card[data-floating] :deep([data-slot="comment-reply-actions"]) {
    top: 0.375rem;
    right: 0.375rem;
  }

  .drop-comment-card[data-floating] :deep([data-slot="comment-reply-actions"] > :is(button, a)) {
    min-width: 1.5rem;
    min-height: 1.5rem;
    padding: 0.25rem;
    color: var(--ui-text-dimmed);
  }
}

@media (pointer: fine) {
  .drop-comment-card[data-floating] :deep([data-slot="comment-thread-header"] > :is(button, a)),
  .drop-comment-card[data-floating] :deep([data-slot="comment-thread-actions"] :is(button, a)) {
    min-width: 1.75rem;
    min-height: 1.75rem;
  }
}
</style>
