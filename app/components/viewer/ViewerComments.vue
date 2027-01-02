<script setup lang="ts">
import { CommentPanel } from "vite-hub/ui"
import type { CommentMessage } from "vite-hub/comments/client"
import type { CommentCan } from "vite-hub/ui/headless"
import { COMMENT_IMAGE_TYPES } from "#shared/schemas"
import type { DropComment, SiteReviewItem } from "#shared/types"
import { canOnGitHub, githubPlace } from "#shared/github-threads"

const props = defineProps<{
  comments: DropComment[]
  canComment: boolean
  outdated: Set<string>
  detached?: Set<string>
  screenshots?: Map<string, SiteReviewItem["screenshot"]>
  unsent: ReadonlyMap<string, string>
  recoveryCount: number
  unlistedHere: boolean
  scopeCount?: number
}>()
const status = defineModel<"open" | "resolved">("status", { required: true })
const emit = defineEmits<{ focus: [comment: DropComment]; locate: [comment: DropComment]; clearScope: [] }>()
const { comments: state, user, people, upload, attachmentUrl, can: dropCan } = injectDropComments()!
const github = injectGitHubComments()
const linked = computed(() => Boolean(github?.linked.value))
const root = useTemplateRef<HTMLElement>("root")
const siteFields = injectSiteCommentFields()
const suggestions = computed(() => {
  const rows = new Map<string, { quote: string; suggestion: string }>()
  for (const comment of props.comments) {
    const { quote, suggestion } = comment
    if (quote && suggestion !== null) rows.set(comment.id, { quote, suggestion })
  }
  return rows
})

const recovery = useCommentsRecovery().open
const NOT_SENT = "Not sent"
const EARLIER = "From earlier versions"
function group(thread: { id: string; status: string }) {
  if (thread.status !== "open") return undefined
  if (props.unsent.has(thread.id)) return NOT_SENT
  if (props.outdated.has(thread.id)) return EARLIER
  return props.unsent.size ? "Open" : undefined
}
const rank = (label: string | undefined) => (label === NOT_SENT ? 0 : label === EARLIER ? 2 : 1)
const SOURCES = [
  { id: "github", label: "GitHub", icon: "i-mingcute-github-line" },
  { id: "drop", label: "Drop", icon: "i-mingcute-document-2-line" },
]
const activeSources = ref(SOURCES.map(({ id }) => id))
defineExpose({
  showsDrop: computed(() => !linked.value || activeSources.value.includes("drop")),
  focusComposer: () => root.value?.querySelector<HTMLElement>("[data-slot='comment-panel-composer'] textarea")?.focus(),
  focusComment: (id: string) =>
    root.value?.querySelector<HTMLButtonElement>(`[data-thread-id="${CSS.escape(id)}"]`)?.focus(),
})

const dropComments = computed(() => {
  const rows = new Map<string, DropComment>()
  for (const comment of props.comments) {
    const { id } = comment
    if (!rows.has(id)) rows.set(id, comment)
  }
  return rows
})
const githubComments = computed(() => new Map((github?.comments.value ?? []).map((comment) => [comment.id, comment])))
const own = computed(() => state.threads.value.toSorted((left, right) => rank(group(left)) - rank(group(right))))
const positions = computed(() => {
  const ids = new Set([...props.outdated, ...(props.detached ?? [])])
  return new Map([...ids].map((id) => [id, { detached: true } as const]))
})
const alone = { ...state, threads: own, positions }
const merged = github && mergeComments(alone, own, github, activeSources)
const panelState = computed(() => (linked.value && merged ? merged : alone))
const can: CommentCan = (action, target) => {
  const comment = githubComments.value.get(target.thread.id)
  return comment ? canOnGitHub(action, comment, props.canComment) : dropCan(action, target)
}
const deliveryMessages = computed(() => {
  const messages = new Map<string, CommentMessage>()
  for (const thread of state.threads.value) {
    const requestId = props.unsent.get(thread.id)
    if (!requestId) continue
    const message = thread.messages.find((item) => item.delivery?.requestId === requestId)
    if (message) messages.set(thread.id, message)
  }
  return messages
})

const customPreview = computed(
  () =>
    githubComments.value.size > 0 ||
    props.unsent.size > 0 ||
    !!props.screenshots?.size ||
    suggestions.value.size > 0 ||
    props.comments.some((comment) => comment.attachments.length > 0),
)
const screenshotOf = (id: string) => props.screenshots?.get(id) ?? null
const shotOf = (id: string) =>
  dropComments.value
    .get(id)
    ?.attachments.find((file) => file.contentType.startsWith("image/") && file.filename.startsWith("screenshot."))

function select(thread: { id: string }) {
  const comment = dropComments.value.get(thread.id)
  if (!comment) return
  if (linked.value) emit("locate", comment)
  else emit("focus", comment)
}
</script>

<template>
  <div ref="root" class="flex min-h-0 flex-1 flex-col">
    <button
      v-if="recoveryCount"
      class="mx-2 mt-2 flex shrink-0 items-center gap-1.5 rounded-md bg-(--warning-surface) px-2.5 py-1.5 text-left text-xs text-(--warning) transition-colors hover:bg-(--warning-surface)/70"
      data-unsent-elsewhere
      type="button"
      @click="recovery = true"
    >
      <Icon name="i-mingcute-time-line" class="size-3.5 shrink-0" />
      <span class="min-w-0 flex-1 tabular-nums">
        {{ recoveryCount }} not sent {{ unlistedHere ? "and not shown here" : "outside this drop" }}
      </span>
      <span class="font-medium">Review</span>
    </button>
    <div
      v-if="scopeCount"
      class="mx-2 mt-2 flex shrink-0 items-center gap-2 rounded-md bg-elevated px-2.5 py-1.5 text-xs text-muted"
      data-activity-scope
    >
      <span class="min-w-0 flex-1 tabular-nums">{{ scopeCount }} threads from Activity</span>
      <button
        class="cursor-pointer font-medium text-default outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inverted"
        type="button"
        @click="emit('clearScope')"
      >
        Show all
      </button>
    </div>
    <CommentPanel
      v-model:status="status"
      :accept="COMMENT_IMAGE_TYPES.join(',')"
      :attachment-url="attachmentUrl"
      :can="can"
      :comments="panelState"
      v-model:active-sources="activeSources"
      :group="group"
      :inline="linked"
      :sources="linked ? SOURCES : undefined"
      :unnumbered="linked"
      :people="people"
      :read-only="!canComment"
      :thread="linked ? undefined : null"
      :upload="upload"
      variant="docked"
      @select="select"
    >
      <template v-if="!user" #mention-empty>Sign in to mention someone.</template>
      <template v-if="siteFields?.schema.value" #extra><LazyViewerCommentFields /></template>
      <template #list-actions><slot name="actions" /></template>
      <template #group-header="{ group: label, threads }">
        <span v-if="label === NOT_SENT" class="inline-flex items-center gap-1 text-(--warning) tabular-nums">
          <Icon name="i-mingcute-time-line" class="size-3.5" />{{ label }} · {{ threads.length }}
        </span>
        <template v-else>{{ label }}</template>
      </template>
      <template v-if="customPreview" #preview="{ thread, text }">
        <template v-if="githubComments.get(thread.id)">
          <span class="mb-0.5 flex items-center gap-1 text-xs text-muted">
            <Icon name="i-mingcute-github-line" class="size-3.5" />GitHub ·
            {{ githubPlace(githubComments.get(thread.id)!) }}
          </span>
          <span class="line-clamp-2">{{ text }}</span>
        </template>
        <ViewerSuggestion v-else-if="!text && suggestions.has(thread.id)" v-bind="suggestions.get(thread.id)!" inline />
        <template v-else-if="screenshotOf(thread.id)">
          <span v-if="text" class="line-clamp-2">{{ text }}</span>
          <ViewerScreenshotImage
            data-review-thumb
            class="mt-1.5 max-h-24 w-fit"
            :comment="dropComments.get(thread.id)!"
            :url="screenshotOf(thread.id)!.url"
          />
        </template>
        <template v-else-if="shotOf(thread.id)">
          <span v-if="text" class="line-clamp-2">{{ text }}</span>
          <img
            data-review-thumb
            :src="shotOf(thread.id)!.url"
            :alt="`Screenshot for comment ${thread.n}`"
            class="mt-1.5 block max-h-24 max-w-full rounded-sm object-contain outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
            loading="lazy"
          />
        </template>
        <template v-else>{{ text }}</template>
        <ViewerDeliveryStatus
          v-if="deliveryMessages.has(thread.id)"
          compact
          :delivery="deliveryMessages.get(thread.id)!.delivery!"
          :message="deliveryMessages.get(thread.id)!"
        />
      </template>
    </CommentPanel>
  </div>
</template>
