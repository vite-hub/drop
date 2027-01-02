<script setup lang="ts">
import type { ComponentPublicInstance } from "vue"
import type { DraftRecord } from "vite-hub/sync/vue"
import type { InboxAction, InboxNav, InboxStep, InboxUndo } from "~/utils/inbox"
import type { FrameMessage } from "#shared/frame-messages"
import type { FrameBox } from "~/composables/useDropFrame"
import type { DocWidth } from "#shared/doc-width"
import type ViewerChat from "~/components/viewer/ViewerChat.vue"
import type ViewerDecision from "~/components/viewer/ViewerDecision.vue"
import type ViewerMoreMenu from "~/components/viewer/ViewerMoreMenu.vue"
import type ViewerPageComposer from "~/components/viewer/ViewerPageComposer.vue"
import type ViewerPageTab from "~/components/viewer/ViewerPageTab.vue"
import type { PdfPage } from "~/components/viewer/ViewerPdf.client.vue"
import type ViewerReviewDock from "~/components/viewer/ViewerReviewDock.vue"
import type ViewerReviewLayout from "~/components/viewer/ViewerReviewLayout.vue"
import type { VideoFrame } from "~/components/viewer/ViewerVideo.vue"
import { breakpointsTailwind, defaultWindow, promiseTimeout } from "@vueuse/core"
import type { EditPreviewTarget, ReadEditPoint, ViewerVariants } from "~/composables/useViewerFrame"
import type { ViewerTool } from "~/composables/useViewerAnnotations"
import { absoluteFileLinks } from "#shared/embedded-images"
import { expiryLabel } from "#shared/expiry"
import { dropPath } from "#shared/links"
import { isPdf, videoType } from "#shared/plans"
import { questionSeal } from "#shared/poll-results"
import { changeLines } from "#shared/move-changes"
import { highlightedScreenshot } from "#shared/review-image"
import { clock, startTime } from "#shared/video-time"
import type { DocHeader, DocHeaderFact, DocHeaderFolder, DocHeaderKindIcon, DocHeaderWho } from "#shared/doc-header"
import { knownAgent } from "#shared/agents"
import {
  commentPrompt,
  feedbackMarkdown,
  feedbackPrompt,
  feedbackUrl,
  markdownWithComments,
  openComments,
  printNotes,
  waitingForAnswer,
} from "#shared/feedback"
import { describeTime } from "comark-time"
import { sitePageUrl } from "#shared/review"
import { resourceLabel } from "#shared/resources"
import { SHARE_ICONS } from "#shared/share"
import type { UiControl } from "#shared/ui-usage"
import { MAX_COMMENT_IMAGES, MAX_MOVE_CHANGES } from "#shared/schemas"
import { MAX_DRAFT_NOTES } from "#shared/draft-blocks"
import type { DraftPlace, DraftTarget } from "~/composables/useViewerFrame"
import type { CommandPaletteItem, DropdownMenuItem } from "~/utils/controls"
import type {
  DropComment,
  DropDetail,
  DropKind,
  DropPick,
  DropPickMessage,
  DropRuntimeError,
  DropSummary,
  DropThreadResolution,
  DropVersion,
  RelatedDrop,
  SiteReviewItem,
} from "#shared/types"
import { createCommentVisibility } from "vite-hub/ui/headless"
import "vite-hub/ui/styles/review.css"
import type { CommentedText } from "~/composables/useViewerAnnotations"
import type { EditorTool } from "~/utils/editor-tools"

const {
  drop: currentDrop,
  publicView = false,
  inboxDropPath,
  inboxStep,
  inboxNav,
  inboxAction,
  inboxUndo,
  inboxAnswer,
} = defineProps<{
  drop: DropDetail
  publicView?: boolean
  inboxDropPath?: string
  inboxAction?: InboxAction
  inboxStep?: InboxStep
  inboxNav?: InboxNav
  inboxUndo?: InboxUndo
  inboxAnswer?: (key?: string) => void
}>()

const state = injectDrop()!
const drop = computed(() => currentDrop)
const site = drop.value.kind === "site" ? useSitePreview(drop, state.list) : undefined
const publishedComments = computed(() => site?.scoped(state.comments.data.value) ?? state.comments.data.value)
const comments = computed(() => site?.scoped(state.list.value) ?? state.list.value)
const githubReview = computed(() => {
  if (site) return site.githubReview.value
  const review = drop.value.githubReview
  return review && "previews" in review ? undefined : review
})

const pullTicket = useGitHubTicket(() => {
  const review = githubReview.value
  return review && { dropId: drop.value.id, review }
})
const ticket = computed(() => pullTicket.data.value?.ticket ?? undefined)
const siteReview =
  drop.value.kind === "site"
    ? useApi<SiteReviewItem[]>(() => `/api/drops/${drop.value.id}/review`, {
        key: () => keys.review(drop.value.id),
        default: () => [],
        onRequest: state.commentRead,
      })
    : undefined
const screenshots = computed(() => new Map((siteReview?.data.value ?? []).map((item) => [item.id, item.screenshot])))

const route = useRoute()
const inInbox = computed(() => route.path === "/inbox")
const notify = useNotify()
const toast = useToast()
const syncNotice = useId()
onScopeDispose(() => toast.remove(syncNotice))
const { copy, copyLoading, copied } = useCopy()
const { createBoard, createDoc, newSite, remove, restore, setPinned } = useDropActions()
const [DefineDetails, ReuseDetails] = createReusableTemplate()
const [DefineActivity, ReuseActivity] = createReusableTemplate()
const [DefineCommentTarget, ReuseCommentTarget] = createReusableTemplate()
const [DefineList, ReuseList] = createReusableTemplate<{ shown: boolean }>()
const [DefineComposer, ReuseComposer] = createReusableTemplate()
const [DefineChatTray, ReuseChatTray] = createReusableTemplate<{
  news?: { count: number; threads: number; open: () => void }
  thread?: string
}>()
const { width: windowWidth, height: windowHeight } = useWindowSize()

const isApp = computed(() => drop.value.kind === "app")
const video = computed(() => (drop.value.kind === "file" ? videoType(drop.value.filename) : undefined))
const pdf = computed(() => drop.value.kind === "file" && isPdf(drop.value.filename))
const owner = computed(() => drop.value.isOwner)
const { data: me } = useMe()
const realtimeEnabled = useRuntimeConfig().public.realtime
const showDescription = computed(() => owner.value || (Boolean(me.value) && !publicView))
const visitor = computed(() => publicView && !me.value)
const openCount = computed(() => comments.value.filter(needsLook).length)
const outbox = useCommentsOutbox()
const second = useIdleClock(() => outbox.entries.value.length > 0 || outbox.heldIds.value.length > 0)
const link = useShareUrl(drop)
const markdownOrigin = useRequestURL().origin
const now = useRelativeNow()
const trashed = computed(() => drop.value.trashedAt !== null)
const latest = computed(() => drop.value.versions[0] ?? drop.value)
const older = computed(() => latest.value.version !== drop.value.version)
const latestTo = computed(() => (publicView ? dropPath(drop.value) : `/drops/${drop.value.id}`))
const sentVersion = computed(() => {
  const version = Number(route.query.from)
  return publicView && !older.value && version > 0 && version < drop.value.version ? version : 0
})
const sentNotice = ref(true)
const restoring = ref(false)
async function restoreDrop() {
  restoring.value = true
  await restore(drop.value)
  restoring.value = false
}

const breakpoints = useBreakpoints(breakpointsTailwind, { ssrWidth: 1280 })
const wide = breakpoints.greaterOrEqual("lg")
const phone = breakpoints.smaller("sm")
const moreOpen = ref(false)
const detailsPop = ref(false)
function showDetails() {
  if (panelTools.value) void openSidebar("activity")
  else detailsPop.value = true
}
watch(
  detailsPop,
  (value) => {
    if (!value) return
    shareOpen.value = false
    if (commentsOpen.value) closeComments()
  },
  { flush: "sync" },
)
const hasComments = computed(() => drop.value.kind !== "folder")
const recovery = useCommentsRecovery()
onMounted(() => {
  if (!hasComments.value) return
  void import("~/components/CommentsRecovery.vue").catch((error: unknown) =>
    reportClientError("recovery-preload", error),
  )
})
const commentsOpen = ref(false)
const chatAvailable = computed(() => hasComments.value && drop.value.canComment)
type PanelTab = `thread:${string}` | "comments" | "chat" | "actions" | "activity" | "details" | "shortcuts" | "launcher"
const panelTab = ref<PanelTab>("comments")
const inboxPanel = computed(() => inInbox.value && chatAvailable.value && !trashed.value)
const chatOpened = ref(false)
onMounted(() => {
  if (!import.meta.client || !chatAvailable.value) return
  void import("~/components/viewer/ViewerChat.vue").catch((error: unknown) => reportClientError("chat-preload", error))
})
const listShown = computed(() => commentsOpen.value && panelTab.value === "comments")
const mountDockList = computed((previous?: boolean) => previous || listShown.value)
const threadTab = computed(() => (panelTab.value.startsWith("thread:") ? panelTab.value.slice(7) : undefined))
const inChat = (tab: PanelTab) => tab === "chat" || tab.startsWith("thread:")
const threadShown = computed(() => (reviewTab.value === panelTab.value ? threadTab.value : undefined))
const chatShown = computed(() => reviewTab.value === "chat" || Boolean(threadShown.value))
const unseen = ref(drop.value.unseen?.count ?? 0)
let unseenRequest = 0
const unreadMessages = ref(new Set(drop.value.unseen?.messages))
watch(
  () => state.drop.data.value,
  (detail) => {
    unseenRequest++
    unseen.value = detail?.unseen?.count ?? 0
    unreadMessages.value = new Set(detail?.unseen?.messages)
  },
  { flush: "sync" },
)
const commentsStatus = ref<"open" | "resolved">("open")
const activityScope = ref<string[] | null>(null)
watch(commentsOpen, (open) => open || (activityScope.value = null))
const siteRef = useTemplateRef<{
  canDraw: boolean
  capturing: boolean
  pending: boolean
  showPreview: () => void
}>("siteRef")
const commentsRef = useTemplateRef<{
  showsDrop: boolean
  focusComposer: () => void
  focusComment: (id: string) => void
}>("commentsRef")
const chatRef = useTemplateRef<InstanceType<typeof ViewerChat>>("chatRef")
const threadChats = shallowReactive(new Map<string, InstanceType<typeof ViewerChat>>())
const arrivingDrafts = new Map<string, NonNullable<ReturnType<InstanceType<typeof ViewerPageComposer>["take"]>>>()
function holdThread(id: string, chat: Element | ComponentPublicInstance | null) {
  // SAFETY: only ViewerChat's ref in this template calls this.
  if (chat) threadChats.set(id, chat as InstanceType<typeof ViewerChat>)
  else {
    const current = threadChats.get(id)
    if (current?.hasDraft) {
      const draft = current.snapshot()
      if (draft) arrivingDrafts.set(id, draft)
    }
    threadChats.delete(id)
  }
  if (chat && arrivingDrafts.has(id)) {
    void nextTick(() => {
      const draft = arrivingDrafts.get(id)
      const target = threadChats.get(id)
      if (!draft || !target) return
      arrivingDrafts.delete(id)
      target.restore(target.snapshot()?.body === draft.body ? { ...draft, body: "" } : draft)
      if (target.images && autoShot.value && draft.files.includes(autoShot.value)) shotImages.value = target.images
    })
  }
}
const startedThreads = ref(new Map<string, string | undefined>())
const threads = computed<ChatThread[]>((before) => {
  const listed = new Map(
    chatThreads(comments.value, unreadMessages.value).flatMap((thread) =>
      thread.replies || startedThreads.value.has(thread.id) ? [[thread.id, thread]] : [],
    ),
  )
  const kept = (before ?? []).flatMap(
    (thread) => listed.get(thread.id) ?? (startedThreads.value.get(thread.id) ? thread : []),
  )
  for (const { id } of kept) listed.delete(id)
  return [...kept, ...listed.values()]
})
const reviewDock = useTemplateRef<InstanceType<typeof ViewerReviewDock>>("reviewDock")
const moreMenu = useTemplateRef<InstanceType<typeof ViewerMoreMenu>>("moreMenu")
function restoreToolFocus(invoker?: HTMLElement) {
  const dock = reviewDock.value
  dock?.focusTool(invoker?.isConnected ? invoker : dock.toolbar?.querySelector<HTMLElement>('[data-usage="more"]'))
}
const reviewOpen = ref(false)
const reviewView = ref<"preview" | "review" | "ticket" | "diff" | "timeline">("review")
const tourHref = ref<string>()
const tourFrames = ref(0)
const diffOpened = ref(false)
async function showReview(view: "preview" | "review" | "ticket" | "diff" | "timeline" = "review") {
  if (!(await leaveText())) return
  if (popover.value) await dismissPopover()
  if (commentsOpen.value) hideComments()
  pageTab.value?.close("never")
  shareOpen.value = false
  detailsPop.value = false
  reviewView.value = view
  if (view === "diff") diffOpened.value = true
  reviewOpen.value = true
}
async function closeReview() {
  if (!reviewOpen.value) return closeComments()
  reviewOpen.value = false
  await nextTick()
  restoreToolFocus(reviewDock.value?.toolbar?.querySelector<HTMLElement>('[data-usage="github-review"]') ?? undefined)
}
function showPanel(tab: PanelTab) {
  reviewOpen.value = false
  pageTab.value?.close("never")
  shareOpen.value = false
  if (!inChat(tab) && chatBeside.value) commentMode.value = false
  if (!marking.value) tool.value = "browse"
  panelTab.value = tab
  if (inChat(tab)) chatOpened.value = true
  commentsOpen.value = true
  detailsPop.value = false
}
function showComments() {
  if (hasComments.value) showPanel("comments")
}
async function showChat(focus = true) {
  if (!(await finishTyping())) return
  if (!chatPick.value) popover.value = null
  lightbox.value = null
  commentMode.value = false
  await nextTick()
  showPanel("chat")
  await until(chatRef).toBeTruthy()
  if (focus) await focusChat()
}
async function showThread(id: string, focus = false) {
  if (!(await finishTyping())) return
  if (!chatPick.value || threadTab.value !== id) popover.value = null
  lightbox.value = null
  commentMode.value = false
  const root = comments.value.find((comment) => comment.id === id)
  if (root) startedThreads.value.set(id, root.delivery ? root.requestId : undefined)
  await nextTick()
  showPanel(`thread:${id}`)
  await until(() => threadChats.has(id)).toBe(true)
  if (focus) await focusChat()
}
async function focusChat() {
  await whenHeld()
  if (!coarse.value) (threadTab.value ? threadChats.get(threadTab.value) : chatRef.value)?.focus()
}
async function openChatThread(id: string, take?: InstanceType<typeof ViewerPageComposer>["take"]) {
  const started = !comments.value.find((comment) => comment.id === id)?.replies.length
  await showThread(id)
  const target = threadChats.get(id)
  if (!target || threadTab.value !== id) return
  const written = take?.(arrivingDrafts.get(id)?.files.length ?? target.fileCount)
  if (take && !written) return showChat()
  if (written) target.restore(written)
  if (started || written || !coarse.value) target.focus()
}
async function finishThread(id: string, done: boolean) {
  await state.resolveComment(id, done)
  if (!done || !comments.value.find((comment) => comment.id === id)?.resolved) return
  reviewLayout.value?.closeTab(`thread:${id}`)
  void showChat(false)
  notify.say("Thread marked as done", {
    action: { label: "Undo", onClick: () => void state.resolveComment(id, false).then(() => showThread(id)) },
  })
}
async function sendToThread(thread: string, body: string, files: File[], mentions: string[]) {
  return state.addReply(thread, body, files, mentions, thread)
}
const canCloseThread = (id: string) => {
  const comment = comments.value.find((item) => item.id === id)
  return comment &&
    !comment.delivery &&
    comment.replies.length + Number(comment.kind !== "page") &&
    canResolve(comment.authorId)
    ? { done: comment.resolved }
    : undefined
}
async function replyInThread(thread: string, body: string, files: File[], mentions: string[]) {
  const open = popover.value
  if (open?.type !== "new" || threadTab.value !== thread) return sendToThread(thread, body, files, mentions)
  const { pending, shot } = open
  const scope = draftScope.value
  const from = page.value
  const taken = files.find((file) => file === autoShot.value)
  const late = taken || files.length >= MAX_COMMENT_IMAGES ? null : annotations.shotFor(shot)
  popover.value = null
  send({ type: "clear-selection" })
  const picture = taken ?? (await late)
  const marked = picture && !open.frameShot ? await markedScreenshot(picture, pending) : null
  const screenshot = marked ? new File([marked], "screenshot.webp", { type: marked.type }) : picture
  const message = [pending.quote?.replace(/^/gm, "> "), body, changeLines(pending, "").trim()]
    .filter(Boolean)
    .join("\n\n")
  const deliver = () => {
    if (pending.kind === "area" && !screenshot && !pending.quote && !pending.changes)
      return { error: "Couldn’t attach the selected area. Leave room for a screenshot and select the area again." }
    const sending = sendToThread(
      thread,
      message,
      [...(screenshot ? [screenshot] : []), ...files.filter((file) => file !== taken)],
      mentions,
    )
    return pending.changes ? annotations.sendMoves(sending) : sending
  }
  const sent =
    message.trim().length > 4000
      ? { error: "Shorten the reply or selection to fit 4,000 characters including design changes." }
      : await deliver()
  if (
    !("value" in sent) &&
    !popover.value &&
    threadTab.value === thread &&
    draftScope.value === scope &&
    page.value === from
  ) {
    popover.value = open
    if (picture) annotations.attachShot(picture)
  }
  return taken && !("value" in sent) ? { ...sent, automaticShot: taken } : sent
}
async function openSidebar(tab: PanelTab) {
  if (!(await finishTyping())) return
  if (popover.value && !chatPick.value) await dismissPopover()
  commentMode.value = false
  await nextTick()
  showPanel(tab)
}
function toggleSidebar() {
  return reviewTab.value ? closeReview() : openSidebar(inboxPanel.value ? "chat" : "launcher")
}
function toggleChat() {
  if (chatShown.value) closeComments()
  else void showChat()
}
function hideComments(keepThread = false) {
  if (!keepThread && threadTab.value) panelTab.value = "chat"
  if (popover.value?.type === "thread") popover.value = null
  if (chatBeside.value) commentMode.value = false
  commentsOpen.value = false
  if (!marking.value) tool.value = "browse"
  annotations.beginFocus()
  selection.value = null
}
function closeComments() {
  hideComments()
  const fromChat = inChat(panelTab.value)
  void nextTick(() => {
    if (docked.value) document.querySelector<HTMLElement>("[data-phone-lip]")?.focus({ preventScroll: true })
    else if (hasComments.value && !fromChat) reviewDock.value?.focusTrigger()
    else restoreToolFocus()
  })
}
function toggleComments() {
  if (listShown.value) closeComments()
  else showComments()
}
const commentMode = ref(false)
const draftMode = ref(false)
const draftTools = ref(false)
const draftComments = ref(false)
const usage = useUiUsage({
  pill: () => reviewDock.value?.toolbar,
  menuPortal: () => moreMenu.value?.portal,
  kind: () => drop.value.kind,
  commenting: () => commentMode.value,
  view: () => drop.value.id,
  hidden: () => Boolean(siteRef.value?.capturing),
})
async function toggleCommentMode() {
  if (!hasComments.value || trashed.value) return
  if (!(await finishTyping())) return
  if (!chatAvailable.value) return canUseCommentMode.value ? pickWith("box") : toggleComments()
  if (!canUseCommentMode.value) return threadShown.value ? focusChat() : showChat()
  await pickWith("box")
  if (!commentMode.value || phone.value) return
  await until(() => Boolean(threadTab.value ? threadChats.has(threadTab.value) : chatRef.value)).toBe(true)
  await focusChat()
}
watch(commentMode, (on) => {
  if (on) {
    if (commentsOpen.value && !chatBeside.value) hideComments(true)
    shareOpen.value = false
    tool.value = "browse"
  }
})
const PICK_KEYS: Partial<Record<string, PickMode>> = { b: "draw", m: "design" }
const pickMode = computed<PickMode | undefined>(() =>
  commentMode.value ? "box" : marking.value ? "draw" : moving.value ? "design" : undefined,
)
const pickModes = computed<PickMode[]>(() => [
  ...(canUseCommentMode.value ? (["box"] as const) : []),
  ...(canMark.value ? (["draw"] as const) : []),
  ...(canMove.value && !prototypeCanvas.value ? (["design"] as const) : []),
])
async function pickWith(mode: PickMode) {
  if (!(await finishTyping())) return
  if (pickMode.value === mode) return mode === "design" ? stopPicking() : attachPick()
  if (!phone.value && !chatBeside.value) showPanel("chat")
  commentMode.value = mode === "box"
  if (mode === "draw") annotations.mark("pen")
  else if (mode === "design") annotations.move()
}
function attachPick() {
  if (marking.value && annotations.marks.value) finishMark()
  else if (moving.value && annotations.moves.undo) finishMove()
  else stopPicking()
}
function stopPicking() {
  commentMode.value = false
  tool.value = "browse"
}
function stopPickingFirst(event: KeyboardEvent) {
  if (!pickMode.value || !chatBeside.value) return
  event.preventDefault()
  event.stopPropagation()
  stopPicking()
}
const pageTab = useTemplateRef<InstanceType<typeof ViewerPageTab>>("pageTab")
const pageDrafts = reactive(new Set<string>())
function trackPageDraft(id: string, pending: boolean) {
  if (pending) pageDrafts.add(id)
  else pageDrafts.delete(id)
}
async function focusCommentsPanel(selected?: string) {
  const panel = commentsRef.value ?? (await until(commentsRef).toBeTruthy({ timeout: 5_000 }))
  if (!listShown.value || popover.value) return
  if (selected) panel?.focusComment(selected)
  else panel?.focusComposer()
}
async function commentOnPage() {
  if (!(await finishTyping())) return
  popover.value = null
  if (chatAvailable.value) {
    chatRef.value?.clearReply()
    return showChat()
  }
  showComments()
  await focusCommentsPanel()
}
async function backToComments() {
  const selected = popover.value?.type === "thread" ? popover.value.id : undefined
  popover.value = null
  await focusCommentsPanel(selected)
}
const app = useAppFiles(drop)
const { pages, page, location: appAt } = app
const reviewDraft = provideReviewDraft(
  () => (isApp.value ? JSON.stringify([drop.value.id, page.value]) : drop.value.id),
  () => (isApp.value ? drop.value.id : undefined),
)
watch(reviewDraft.scope, () => arrivingDrafts.clear(), { flush: "sync" })
useServerAppIsolation(() => Boolean(drop.value.serverOrigin))
const serverRuns = ref(0)
const serverStart = ref(appAt.value)
watch([() => drop.value.id, () => drop.value.version, serverRuns], () => (serverStart.value = appAt.value))
const serverFrame = computed(
  () =>
    drop.value.serverOrigin &&
    `${drop.value.serverOrigin}${serverStart.value}#${new URLSearchParams({ grant: drop.value.contentGrant ?? "" })}`,
)
const serverFrameRef = useTemplateRef<HTMLIFrameElement>("serverFrameRef")

const live = useLiveEditor(drop, {
  publicView,
  async waitForComments() {
    await until(state.comments.status).not.toBe("pending")
  },
  async refreshDetail() {
    await Promise.all([state.drop.refresh(), state.comments.refresh()])
  },
})
const editing = live.editing
const readerBusy = () =>
  Boolean(
    live.opening.value ||
    chatPick.value ||
    (commentsOpen.value && (!chatShown.value || pageDrafts.size > 0)) ||
    pageTab.value?.composing ||
    deciding.value ||
    decisionRef.value?.composing ||
    hasSelection.value ||
    lightbox.value ||
    shareOpen.value ||
    tool.value === "mark" ||
    annotations.designUnsent.value,
  )
const followsLatest = () => !route.query.v && !older.value && !trashed.value && !editing.value
const latestRoom = useLatestVersion(drop, {
  enabled: followsLatest,
  busy: readerBusy,
  lasting: () => annotations.designUnsent.value,
  onSeeChanges: openActivity,
})
const agentDraft = useAgentDraft(drop, {
  latest: () => latestRoom.value,
  enabled: () => followsLatest() && !shownVersion.value && !route.query.changes,
  busy: readerBusy,
})
const writing = agentDraft.shown
const annotationsEnabled = computed(() => !route.query.changes && !trashed.value && !writing.value)
const variants = shallowRef<ViewerVariants | null>(null)
const prototypeCanvas = computed(() => Boolean(variants.value?.canvas))
const autoShot = shallowRef<File | null>(null)
const shotImages = shallowRef(reviewDraft.images)
const annotations = useViewerAnnotations({
  drop,
  comments,
  editing,
  enabled: annotationsEnabled,
  canvas: prototypeCanvas,
  onShortcut: (key, action, control) => {
    const mode = PICK_KEYS[key]
    usage.key(
      key,
      mode && pickModes.value.includes(mode) && !marking.value ? () => runShortcut(() => pickWith(mode)) : action,
      control,
    )
  },
  reviewOpen: computed({
    get: () => commentMode.value || listShown.value,
    set: (value: boolean) => {
      if (value) return
      commentMode.value = false
      if (!chatBeside.value) commentsOpen.value = false
    },
  }),
  shot: (file) => {
    const before = shotImages.value.picks.value.find((pick) => pick.file === autoShot.value)
    if (before) shotImages.value.remove(before)
    autoShot.value = file
    shotImages.value = (threadTab.value && threadChats.get(threadTab.value)?.images) || reviewDraft.images
    if (autoShot.value) shotImages.value.add([autoShot.value])
  },
  onMoveOver: () =>
    notify.say(
      `Undo changes until at most ${MAX_MOVE_CHANGES} elements differ. After sending, reset the design to start another batch.`,
    ),
  onPageClick: () => {
    if (pinThread.value) popover.value = null
  },
})
const {
  selection,
  hasSelection,
  lightbox,
  popover,
  draftPlace,
  threadPlace,
  tool,
  overlays,
  areaMode,
  canDrawArea,
  imageDraft,
  setTool,
  toggleOverlay,
  pressSelectionBar,
  commentOnSelection,
  commentOn,
  pickImage,
  pen,
} = annotations
const coarse = useMediaQuery("(pointer: coarse)")
const selectionBarShown = computed(
  () =>
    annotationsEnabled.value && Boolean(selection.value) && (!commentsOpen.value || !popover.value || chatPick.value),
)
const selectionBarRef = useTemplateRef<HTMLElement>("selectionBarRef")
const { width: selectionBarWidth } = useElementSize(selectionBarRef, undefined, { box: "border-box" })
const selectionBarStyle = computed(() => {
  if (!selection.value) return {}
  const { rect } = selection.value
  const half = (selectionBarWidth.value || 180) / 2 + 8
  const center = Math.max(half, Math.min((rect.left + rect.right) / 2, windowWidth.value - half))
  return { left: `${center}px`, top: `${Math.max(56, rect.top - 8)}px` }
})
const commentsShown = useCommentsShown()
overlays.pins = commentsShown.value
watch(
  () => overlays.pins,
  (pins) => (commentsShown.value = pins),
)
const framed = computed(
  () =>
    !editing.value &&
    !["folder", "site", "board", "link"].includes(drop.value.kind) &&
    !video.value &&
    !(drop.value.kind === "file" && !drop.value.html),
)
watch(framed, (value) => !value && (tool.value = "browse"))
const sizable = computed(() => framed.value && !prototypeCanvas.value && ["html", "app"].includes(drop.value.kind))
const dockClearance = computed(
  () =>
    !editing.value &&
    !trashed.value &&
    !video.value &&
    !pdf.value &&
    ["board", "file", "folder"].includes(drop.value.kind),
)
function closeLightbox() {
  lightbox.value = null
  popover.value = null
}
const popoverRef = useTemplateRef<{ fail: (reason?: string, text?: string) => Promise<void> }>("popoverRef")
const shareOpen = ref(false)
const shareLink = ref("")
const shareLoaded = ref(false)
const shareInvoker = shallowRef<HTMLElement>()
watch(shareOpen, (open) => {
  if (!open) return
  shareLoaded.value = true
  detailsPop.value = false
  if (commentsOpen.value) closeComments()
})

const presence = usePresence(drop, {
  comments: () => comments.value,
  at: () => {
    if (drop.value.kind === "site") return null
    const path = isApp.value ? (drop.value.contentOrigin ? app.location.value : app.page.value) : ""
    return `v${drop.value.version}${path}`
  },
  enabled: () => !visitor.value && !trashed.value,
})
state.onWrote(() => presence.commented())
async function refreshUnseen() {
  const detail = state.drop.data.value
  if (!detail || !me.value || !hasComments.value) return
  const { id, version } = detail
  const request = ++unseenRequest
  const unread = await $fetch<{ count: number; messages: string[] }>(`/api/drops/${id}/seen`, {
    query: { v: version },
  }).catch(() => null)
  if (unread && unseenRequest === request) {
    unseen.value = unread.count
    unreadMessages.value = new Set(unread.messages)
  }
}
function refreshComments() {
  void state.comments.refresh()
  void siteReview?.refresh()
  void refreshUnseen()
}
const FOCUS_REFRESH_REALTIME_MS = 30_000
const FOCUS_REFRESH_MS = 10_000
let lastCommentsSync = Date.now()
function syncComments(primary = false) {
  lastCommentsSync = Date.now()
  if (primary) state.preferPrimaryComments()
  refreshComments()
}
state.onWrote(() => (lastCommentsSync = Date.now()))
watch(
  () => drop.value.id,
  () => (lastCommentsSync = Date.now()),
)
const remoteSync = useTimeoutFn(() => syncComments(true), 250, { immediate: false })
function syncSoon() {
  if (!remoteSync.isPending.value) remoteSync.start()
}
watch(presence.commentsChange, syncSoon)
watch(presence.notices, () => {
  if (!state.wroteRecently()) syncSoon()
})
useEventListener("focus", () => {
  const livePresence = Boolean(realtimeEnabled && me.value && !visitor.value && !trashed.value)
  if (Date.now() - lastCommentsSync < (livePresence ? FOCUS_REFRESH_REALTIME_MS : FOCUS_REFRESH_MS)) return
  syncComments()
})
const detailRefreshPending = ref(false)
watch(presence.approvalNotices, () => {
  if (drop.value.decisions?.length) detailRefreshPending.value = true
})
watch([() => drop.value.id, () => drop.value.version], () => (detailRefreshPending.value = false))

function stopTyping() {
  presence.type(null)
}
useEventListener(
  "input",
  (event: Event) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || !field.closest("[data-slot='comment-composer']")) return
    const open = popover.value
    const thread = open?.type === "thread" ? open.id : threadShown.value
    if (!field.value.trim()) return stopTyping()
    if (thread) {
      const comment = comments.value.find((item) => item.id === thread)
      if (comment) presence.type({ thread: comment.n })
    } else if (open?.type === "new" && open.pending.selector) {
      const { selector, ox, oy } = open.pending
      presence.type({ spot: { selector, x: ox, y: oy } })
    }
  },
  { capture: true },
)
useEventListener("focusout", stopTyping)
useEventListener("blur", stopTyping)
watch(popover, stopTyping)
state.onWrote(stopTyping)

function preloadEditor() {
  if (import.meta.server || !drop.value.canEdit) return
  void Promise.all([import("~/composables/live-room"), import("~/components/viewer/ViewerEditor.client.vue")]).catch(
    (error: unknown) => reportClientError("editor-preload", error),
  )
}
const shownVersion = computed(() => {
  const n = Number(route.query.changes)
  return (n && drop.value.versions.find((item) => item.version === n)) || null
})
const canEditDocument = computed(
  () =>
    drop.value.kind === "markdown" &&
    Boolean(drop.value.canEdit) &&
    !trashed.value &&
    !older.value &&
    !shownVersion.value &&
    !editing.value &&
    !lightbox.value,
)
onNuxtReady(() => {
  if (canEditDocument.value) preloadEditor()
})
const chatBeside = computed(() => chatShown.value && !phone.value)
const clickToEdit = computed(
  () =>
    canEditDocument.value &&
    !live.opening.value &&
    !route.query.v &&
    !writing.value &&
    !draftMode.value &&
    !commentMode.value &&
    !popover.value &&
    (!commentsOpen.value || chatBeside.value) &&
    tool.value === "browse",
)
const editPoint = shallowRef<ReadEditPoint>()
const clickedSource = shallowRef<string>()
const firstKeys = useTemplateRef("firstKeys")
const composingKeys = ref(false)
const handoff = createEditorHandoff(
  () => firstKeys.value,
  (key) => {
    const prefix = handoff.prefix()
    editPreview?.(prefix, prefix.length, key)
    if (clickToEdit.value && editPoint.value) startEdit(editPoint.value)
  },
)
function onFirstKey(event: KeyboardEvent) {
  if (editPoint.value && !hasSelection.value && !composingKeys.value) handoff.keydown(event)
}
const editorReady = ref(false)
const card = useTemplateRef<HTMLElement>("card")
const { y: editorScroll } = useScroll(card)
const headerHeight = ref(0)
const editorColumn = ref<{ marginLeft: string; width: string }>()
let clickedTop: number | undefined
let editPreview: EditPreviewTarget | undefined
function syncEditPreview() {
  const input = firstKeys.value
  if (!input) return
  const prefix = handoff.prefix()
  const head = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
  editPreview?.(prefix + input.value, input.matches(":focus") ? prefix.length + head : undefined)
}
function onFirstKeysInput(event: Event) {
  syncEditPreview()
  if (event.type === "compositionend") composingKeys.value = false
  if (composingKeys.value || (event instanceof InputEvent && event.isComposing)) return
  if (clickToEdit.value && !hasSelection.value && editPoint.value && firstKeys.value?.value) startEdit(editPoint.value)
}
async function editAt(point: ReadEditPoint, preview: EditPreviewTarget) {
  if (live.opening.value || editing.value) return
  if (editPoint.value) finishEditAt()
  clickedSource.value = drop.value.content ?? undefined
  editPoint.value = point
  editPreview = preview
  preloadEditor()
  if (clickedSource.value === undefined && drop.value.kind === "markdown") {
    void rawMarkdown().then(
      (source) => {
        if (editPoint.value === point) clickedSource.value = source
        return undefined
      },
      () => undefined,
    )
  }
  await nextTick()
  if (editPoint.value !== point) return
  firstKeys.value?.focus({ preventScroll: true })
}
watch(hasSelection, (selected) => {
  if (selected && editPoint.value && !live.opening.value && !editing.value) {
    finishEditAt()
    docFrames.element.value?.focus()
  }
})
function finishEditAt(inserted = false) {
  toast.remove(syncNotice)
  editPreview?.()
  editPreview = undefined
  const text = handoff.finish(inserted)
  if (text && !inserted) {
    toast.add({
      title: "Your text wasn’t saved",
      icon: "i-mingcute-warning-line",
      position: "top",
      duration: 0,
      actions: [{ label: "Copy text", onClick: () => void copy(text) }],
    })
  }
  editPoint.value = undefined
  composingKeys.value = false
  clickedTop = undefined
  clickedSource.value = undefined
}
async function showEditor() {
  const top = clickedTop
  editorReady.value = true
  if (top === undefined) return
  await nextTick()
  const editor = live.editor.value
  if (!editor || !card.value) return
  const block = editor.view.nodeDOM(editor.state.selection.$head.before())
  if (block instanceof Element) {
    editorScroll.value += block.getBoundingClientRect().top - card.value.getBoundingClientRect().top - top
  }
}
function onEditorFocused(inserted: boolean) {
  editorReady.value = true
  format.value = undefined
  finishEditAt(inserted)
}
function cancelEditAt() {
  if (!editSourceStarting && !live.opening.value && !editing.value) finishEditAt()
  else syncEditPreview()
}
watch([editing, live.opening, live.writable], ([active, opening, writable]) => {
  if (!active) editorReady.value = false
  if (!active && !opening) format.value = undefined
  if (editPoint.value && (!writable || (!active && !opening))) finishEditAt()
})
watch([() => drop.value.id, () => drop.value.version], () => {
  if (editPoint.value) finishEditAt()
})
function offerCancelTyping() {
  const point = editPoint.value
  if (!point) return
  toast.add({
    id: syncNotice,
    title: "Your typing hasn’t synced yet",
    icon: "i-mingcute-warning-line",
    position: "top",
    duration: 0,
    actions: [
      {
        label: "Cancel edit",
        onClick() {
          if (editPoint.value !== point) return
          finishEditAt()
          live.cancelOpen()
        },
      },
    ],
  })
}
async function finishTyping() {
  if (!handoff.pending()) {
    if (live.opening.value || (editing.value && !editorReady.value)) live.cancelOpen()
    return true
  }
  const placed = await Promise.race([handoff.wait(), promiseTimeout(5000)])
  if (placed === undefined) offerCancelTyping()
  return placed === true
}
const format = shallowRef<{ text: CommentedText; tool: EditorTool }>()
const canFormat = computed(() => canEditDocument.value && !route.query.v && (selection.value?.quote.length ?? 0) < 490)
function formatSelection(item: EditorTool) {
  if (!selection.value) return
  format.value = { text: selection.value, tool: item }
  send({ type: "edit-layout" })
  void startEdit(undefined, true)
}
const editorUnplaced = shallowRef(new Set<string>())
const editorRef = useTemplateRef<{
  reveal: (id: string) => void
  draftText: () => CommentedText | undefined
}>("editorRef")
function escapeEditor() {
  if (popover.value) popover.value = null
  else if (commentsOpen.value) hideComments()
  else void live.leave()
}
function openEditorThread(comment?: DropComment) {
  if (comment) void focusComment(comment, { keepFocus: true })
  else if (pinThread.value) popover.value = null
}
function updateEditorAnchors(ids: Set<string>) {
  editorUnplaced.value = ids
  if (threadPlace.value && ids.has(threadPlace.value.id)) threadPlace.value = null
}
function placeInEditor({ left, top, right, bottom }: DOMRect, id?: string) {
  const place = { rail: false, rect: { left, top, right, bottom } }
  if (id) threadPlace.value = { id, ...place }
  else draftPlace.value = place
}
async function leaveText() {
  return (await finishTyping()) && (!editing.value || live.leave())
}
async function beforeChangingDocument() {
  return (await finishTyping()) && live.flush()
}
onBeforeRouteLeave(beforeChangingDocument)
onBeforeRouteUpdate((to, from) => {
  if (
    to.path !== from.path ||
    to.query.v !== from.query.v ||
    to.query.drop !== from.query.drop ||
    to.query.item !== from.query.item
  )
    return beforeChangingDocument()
})
useEventListener("beforeunload", (event) => {
  if (live.atRisk.value || handoff.pending()) event.preventDefault()
})
let editSourceStarting = false
async function startEdit(point?: ReadEditPoint, formatting = false) {
  if (!canEditDocument.value || live.opening.value || editSourceStarting || writing.value) return
  commentMode.value = false
  annotations.clearSelection()
  if (!chatBeside.value) {
    if (point) hideComments()
    else closeComments()
  }
  popover.value = null
  closeChanges()
  detailsPop.value = false
  editPoint.value = point
  preloadEditor()
  if ((point || formatting) && clickedSource.value === undefined) {
    editSourceStarting = true
    try {
      const source = await rawMarkdown().catch(() => undefined)
      if (source !== undefined && editPoint.value === point) clickedSource.value = source
    } finally {
      editSourceStarting = false
    }
    if (editPoint.value !== point || live.opening.value) return
    if (!canEditDocument.value || writing.value) return finishEditAt()
  }
  void live.open()
}
const openedPath = route.path
onMounted(() =>
  watch(
    () => route.query.edit === "1" && route.path === openedPath && drop.value.canEdit,
    (requested) => {
      if (!requested) return
      void setQuery({ edit: undefined })
      startEdit()
    },
    { immediate: true },
  ),
)
onMounted(async () => {
  if (route.query.share !== "1") return
  void setQuery({ share: undefined })
  if (site) await nextTick()
  openShare()
})

const originalComments = computed(() =>
  isApp.value
    ? comments.value.filter(
        (comment) => comment.page === page.value || (!comment.page && page.value === pages.value[0]),
      )
    : comments.value,
)

const pageComments = computed(() => originalComments.value.filter((comment) => !comment.detached))

const replaced = (comment: DropComment) => drop.value.kind === "image" && comment.version < drop.value.version
const located = ref<string>()
const endLocation = useTimeoutFn(() => (located.value = undefined), 3000, { immediate: false })
const onPage = (comment: DropComment) =>
  located.value === comment.id ||
  needsLook(comment) ||
  (popover.value?.type === "thread" && popover.value.id === comment.id)
const pinned = computed(() =>
  writing.value
    ? []
    : pageComments.value.filter((comment) => onPage(comment) && !replaced(comment) && comment.kind !== "page"),
)

let listBefore = false
async function toggleAllComments() {
  if (!(await finishTyping())) return
  if (!popover.value || chatPick.value) return toggleComments()
  listBefore = true
  popover.value = null
  showComments()
}
function startComment() {
  listBefore = commentsOpen.value
  showComments()
}
const chatPick = computed(
  () =>
    popover.value?.type === "new" &&
    popover.value.pending.suggestion === undefined &&
    chatAvailable.value &&
    !site &&
    !trashed.value,
)
watch(page, () => {
  if (isApp.value && chatPick.value) popover.value = null
})
watch(
  threadTab,
  (thread, left) => {
    if (left && !thread && chatPick.value && popover.value?.type === "new" && !popover.value.start) popover.value = null
  },
  { flush: "sync" },
)
const pickNote = computed(() => {
  if (!chatPick.value || popover.value?.type !== "new") return undefined
  const { kind, quote, changes, label } = popover.value.pending
  if (kind === "text") return { quote }
  if (changes) return { label: changes.length === 1 ? "1 change" : `${changes.length} changes` }
  return shotImages.value.picks.value.some((pick) => pick.file === autoShot.value) ? {} : { label }
})
watch(
  () => shotImages.value.picks.value.map((pick) => pick.file),
  (files, before) => {
    if (!autoShot.value || files.includes(autoShot.value)) return
    if (threadTab.value && arrivingDrafts.get(threadTab.value)?.files.includes(autoShot.value)) return
    const index = before.indexOf(autoShot.value)
    if (index < 0) return
    if (files.length === before.length) autoShot.value = files[index]!
    else if (chatPick.value && files.length < before.length) popover.value = null
  },
)
async function showMessage(id: string) {
  activityScope.value = null
  const thread = comments.value.find((comment) => comment.id === id || comment.replies.some((reply) => reply.id === id))
  if (!thread) return
  const inThread = chatItems({ comments: [thread], decisions: [], askedAt: 0, asker: { name: "" }, owner: false }).some(
    (item) => item.id === id && item.kind === "message" && (item.thread || (id === thread.id && item.threaded)),
  )
  if (inThread) await showThread(thread.id)
  else await showChat(false)
  await (inThread ? threadChats.get(thread.id) : chatRef.value)?.show(id)
}
const opensInChat = (id: string) => {
  const comment = comments.value.find((item) => item.id === id)
  return (
    chatAvailable.value &&
    !site &&
    !trashed.value &&
    !lightbox.value &&
    comment &&
    comment.at === null &&
    comment.pdfPage === null &&
    comment.suggestion === null
  )
}
watch(popover, (value, before) => {
  if (chatPick.value) {
    commentMode.value = false
    if (value?.type === "new" && value.start && threadTab.value) panelTab.value = "chat"
    void (threadTab.value ? showThread(threadTab.value, true) : showChat())
  } else if (value?.type === "thread" && opensInChat(value.id)) {
    popover.value = null
    void showMessage(value.id)
  } else if (!before && value) startComment()
  else if (value) showComments()
})
const visibility = createCommentVisibility({ visibility: overlays.pins ? "all" : "hidden" })
const shownWhileHidden = shallowRef<readonly string[]>(visibility.only)
const stopVisibility = visibility.subscribe(() => (shownWhileHidden.value = visibility.only))
onScopeDispose(() => {
  stopVisibility()
  visibility.stop()
})
watch(
  () => overlays.pins,
  (pins) => visibility.set(pins ? "all" : "hidden"),
)
const activeThread = computed(() => {
  if (!commentsOpen.value) return null
  return threadShown.value ?? (popover.value?.type === "thread" ? popover.value.id : null)
})
const activeComment = computed(() => comments.value.find((item) => item.id === activeThread.value))
watch(activeThread, (id) => visibility.open(id), { immediate: true })
const showSent = (id: string) => visibility.flash(id)
watch(areaMode, (active) => active && showComments())
watch(
  () => siteRef.value?.pending,
  (pending) => pending && startComment(),
)
const dockedThread = ref<string | null>(null)
const threadSpot = computed(() => {
  const open = popover.value
  if (open?.type !== "thread" || trashed.value) return undefined
  if (lightbox.value)
    return open.x || open.y
      ? { rail: false, rect: { left: open.x - 12, top: open.y - 12, right: open.x + 12, bottom: open.y + 12 } }
      : undefined
  if (dockedThread.value === open.id) return undefined
  return commentsOpen.value && threadPlace.value?.id === open.id ? threadPlace.value : undefined
})
const pinThread = computed(() => Boolean(threadSpot.value))
function hasUnsentDraft() {
  if (popover.value?.type !== "new") return false
  const thread = threadTab.value
  if (thread) return Boolean(threadChats.get(thread)?.hasDraft || arrivingDrafts.has(thread))
  return Boolean(reviewDraft.body.value.trim() || reviewDraft.images.picks.value.length)
}
const THREAD_WIDTH = 340
const pinRef = useTemplateRef<HTMLElement>("pinRef")
const { height: bubbleHeight } = useElementSize(pinRef, undefined, { box: "border-box" })
const pinBubbleStyle = computed(() => {
  const spot = threadSpot.value
  const rect = spot?.rect
  if (!rect) return undefined
  const height = bubbleHeight.value || Math.min(448, windowHeight.value * 0.6)
  const inWindow = (top: number) => Math.max(56, Math.min(top, windowHeight.value - 12 - height))
  if (spot?.rail) {
    const width = Math.min(rect.right - rect.left, windowWidth.value - 24)
    const left = Math.max(12, Math.min(rect.left, windowWidth.value - 12 - width))
    return { width: `${width}px`, left: `${left}px`, top: `${inWindow(rect.top)}px`, transformOrigin: "100% 0" }
  }
  const width = Math.min(THREAD_WIDTH, windowWidth.value - 24)
  let left = rect.right + 8
  let top = inWindow(rect.top)
  let origin = "0 14px"
  if (left + width > windowWidth.value - 12) {
    left = Math.max(12, windowWidth.value - 12 - width)
    const below = rect.bottom + 8
    const above = rect.top - 8 - height
    top = below + height <= windowHeight.value - 12 ? below : above >= 56 ? above : inWindow(below)
    origin = top === below ? `${rect.left + 14 - left}px -8px` : `${rect.left + 14 - left}px ${height + 8}px`
  }
  return { width: `${width}px`, left: `${left}px`, top: `${top}px`, transformOrigin: origin }
})

const floating = computed(
  () =>
    pinThread.value ||
    (!chatPick.value &&
      wide.value &&
      commentsOpen.value &&
      !trashed.value &&
      !siteRef.value?.pending &&
      popover.value?.type === "new"),
)
const floatShown = computed(
  () =>
    !pinThread.value &&
    floating.value &&
    (popover.value?.type !== "new" || popover.value.pending.kind !== "text" || editing.value || !!draftPlace.value),
)
const FLOAT_WIDTH = 288
const floatStyle = computed(() => {
  const place = draftPlace.value
  const width = place?.rail ? place.rect.right - place.rect.left : FLOAT_WIDTH
  const left = place ? place.rect.left : (popover.value?.x ?? 0)
  const top = place ? (place.rail ? place.rect.top : place.rect.bottom + 8) : (popover.value?.y ?? 0) + 8
  return {
    width: `${width}px`,
    left: `${Math.min(Math.max(8, left), windowWidth.value - width - 8)}px`,
    top: `${Math.min(Math.max(56, top), windowHeight.value - 160)}px`,
  }
})
const floatRef = useTemplateRef<HTMLElement>("floatRef")
async function dismissPopover() {
  const focusWasInside = floatRef.value?.contains(document.activeElement)
  popover.value = null
  if (!focusWasInside) return
  await nextTick()
  if (document.activeElement === document.body) restoreToolFocus()
}
watch(
  () => floatShown.value && popoverRef.value,
  async (open) => {
    if (!open) return
    await nextTick()
    await whenHeld()
    if (floatShown.value && !keepThreadFocus.value)
      floatRef.value?.querySelector<HTMLElement>("[data-comment-editor] textarea")?.focus()
  },
)
watch(
  () => pinThread.value && popoverRef.value,
  async (open) => {
    if (!open) return
    await nextTick()
    await whenHeld()
    const box = pinRef.value?.getBoundingClientRect()
    if (!box) return
    const over = box.bottom - (windowHeight.value - 88)
    if (over > 0) send({ type: "scroll-by", y: Math.min(over, Math.max(0, box.top - 64)) })
  },
)
watch(floating, (open, was) => {
  if (!open && was && commentsOpen.value && !popover.value && !listBefore) hideComments()
})
watch(
  () => (popover.value?.type === "new" && popover.value.pending.kind === "text" ? popover.value.pending : null),
  (pending, before) => (pending || before) && send({ type: pending ? "hold-selection" : "clear-selection" }),
)
function toggleCommentArea() {
  if (!canMarkArea.value || editing.value) return
  if (canUseCommentMode.value && !trashed.value) {
    if (!commentMode.value) void pickWith("box")
    return !commentMode.value
  }
  const wasOpen = commentsOpen.value
  showComments()
  return !wasOpen && commentsOpen.value
}
onMounted(() => route.query.changes && openActivity(Number(route.query.changes)))

const docWidth = useDocWidth()
const widths: { value: DocWidth; label: string }[] = [
  { value: "readable", label: "Readable" },
  { value: "wide", label: "Wide" },
  { value: "full", label: "Widest" },
]
const widens = computed(() => drop.value.kind === "markdown" && !phone.value)
function nextWidth() {
  const at = widths.findIndex((item) => item.value === docWidth.value)
  docWidth.value = widths[(at + 1) % widths.length]!.value
}
const zen = useZen()
const zenOn = computed(() => zen.value && !phone.value)
const peek = ref(false)
const toggleZen = () => (zen.value = !zen.value)
watch(zen, (on) => on && (moreOpen.value = false))

const gallery = useGallery(drop, publicView)
const { items: galleryItems, at: galleryAt, prev: prevImage, next: nextImage } = gallery
const menuOffered = computed(() => inboxPanel.value && !phone.value && !coarse.value && !lightbox.value)
const customizeOpen = ref(false)
const pillAway = computed(
  () =>
    menuOffered.value &&
    !customizeOpen.value &&
    !editing.value &&
    !writing.value &&
    !shownVersion.value &&
    !variants.value &&
    !["board", "site"].includes(drop.value.kind) &&
    !galleryItems.value.length &&
    (tool.value === "browse" || chatBeside.value),
)
const router = useRouter()
const inboxOrigin = ref<string>()
onMounted(() => {
  const back = router.options.history.state.back
  if (typeof back === "string" && /^\/inbox(?:[?#]|$)/.test(back)) inboxOrigin.value = back
})
function backToInbox() {
  if (!inboxOrigin.value) return
  if (router.options.history.state.back === inboxOrigin.value) router.back()
  else void router.push(inboxOrigin.value)
}
const inFolder = useFolderReview(drop, {
  publicView,
  available: () =>
    !inboxStep && !editing.value && !live.opening.value && !trashed.value && !older.value && !shownVersion.value,
})
const { items: folderItems, at: folderAt, listOpen: folderListOpen, shown: folderShown } = inFolder
const folderList = computed(() => {
  const folder = drop.value.folderReview?.folder
  return folder && { to: inFolder.to(folder), folder, items: folderItems.value, link: inFolder.to }
})
async function addToFolder(create: (parent: { id: string }) => Promise<{ id: string } | undefined>, query = "") {
  const folder = drop.value.folderReview?.folder
  const added = folder && (await create(folder))
  if (added) await navigateTo(`/drops/${added.id}${query}`)
}

const pageErrors = ref<DropRuntimeError[]>([])
watch(
  () => drop.value.errors,
  (errors) => (pageErrors.value = errors ?? []),
  { immediate: true },
)
const shownDrop = computed<DropDetail>((shown) => {
  if (editorReady.value && shown?.id === drop.value.id) return shown
  return writing.value ? { ...drop.value, content: writing.value.content, html: writing.value.html } : drop.value
})
const inboxNeighbours = inject(inboxNeighboursKey, undefined)
const {
  docFrames,
  contentOrigin,
  frameScheme,
  pageScheme,
  isPrototype,
  imageFailed,
  authoredVisible,
  ready,
  send,
  unplaced,
  openPath,
  picker,
  whenHeld,
} = useViewerFrame({
  drop: shownDrop,
  frame: serverFrameRef,
  app,
  pinned,
  inset: ref(0),
  bottom: computed(() => {
    const top = reviewDock.value?.top
    if (prototypeCanvas.value && top && !lightbox.value) return Math.max(0, Math.ceil(frameBottom.value - top))
    return hasComments.value && !trashed.value && !dockClearance.value && !pillAway.value ? 72 : 0
  }),
  width: docWidth,
  zen: zenOn,
  annotations,
  draft: () => Boolean(writing.value),
  clickComments: commentMode,
  activeThread,
  threadOverCard: computed(() => Boolean(threadSpot.value?.rail)),
  comments: computed(() => ({
    style: "card" as const,
    me: me.value ? { name: me.value.name, image: me.value.image ?? null } : null,
    only: [...shownWhileHidden.value],
  })),
  variantBar: true,
  variants,
  arrow: (key) => galleryShown.value && gallery.step(key === "ArrowLeft" ? -1 : 1),
  swipe: computed(() => swipeable.value),
  touch: (message, box) => cardSwipe.touch(message, box),
  menu: computed(() => menuOffered.value),
  menuAt: (x, y, at) => {
    menuSpot.value = at
    contextMenu.value?.openAt(x, y)
  },
  pull: computed(() => pullZone.value),
  pulled: (message, box) => pullSheet(message, box),
  shortcut: frameShortcut,
  skipLegacyShortcut: (key, under) =>
    !(key === "c" && under === undefined) &&
    key !== "e" &&
    !(under === "mark" && key === "b") &&
    overridesPillDefault(key === "D" ? "Shift+D" : key.toUpperCase()),
  viewerShortcuts: framePillKeys,
  viewerShortcut: framePillShortcut,
  presence,
  unreadMessages,
  neighbours: () => inboxNeighbours?.value ?? inFolder.neighbours.value,
  question: openQuestion,
  tour: startTour,
  questions: (placed, shown) => (docQuestions.value = { placed, shown }),
  editable: clickToEdit,
  editLayout({ top, left, width, blockTop }) {
    headerHeight.value = top
    editorColumn.value = { marginLeft: left + "px", width: width + "px" }
    clickedTop = blockTop
  },
  editAt,
  draftPrompt: (id) =>
    void copy(`Write a suggestion in Human only block #${id} of ${link.value}`, { announce: "Prompt copied" }),
  draftMode,
  draftOpen: (open) => openDraftNotes(open),
  draftMove: (place) => draftNotes.value && (draftNotes.value = { ...draftNotes.value, place }),
  draftAct: (act, id) => void runDraftAct(act, id),
  draftTools,
  draftComments,
  heading: (id, copySection) => {
    const here = new URL(route.fullPath, link.value)
    here.hash = id
    history.replaceState(history.state, "", `${here.pathname}${here.search}${here.hash}`)
    if (!copySection) return
    const shared = new URL(link.value)
    shared.hash = id
    void copy(shared.href, { announce: "Link to the section copied" })
  },
  docAction: (action) => {
    if (action === "markdown") void copyMarkdown()
    else if (action === "download") download()
    else if (action === "comments") includeComments.value = !includeComments.value
    else if (printsPdf.value) exportPdf()
  },
  docIntent: (what) => (what === "markdown" ? sendMarkdown() : void sendFolder()),
  docCopied: (ok, error) => {
    if (!ok) reportClientError("copy", new Error(`The doc header's Copy: ${error ?? "refused"}`))
  },
  openDrop: (id) => void router.push(`/drops/${id}`),
  palette: usePaletteOpener(),
  toggleZen: zenShortcut,
  escape: () => {
    if (shortcutsPanel.close() || leaveZen()) return true
    if (popover.value || pickMode.value || draftMode.value || !threadShown.value) return false
    void showChat(false)
    return true
  },
  errors: pageErrors,
})
const { bottom: frameBottom } = useElementBounding(() => (prototypeCanvas.value ? docFrames.element.value : null))
watch(
  [() => drop.value.id, () => drop.value.version],
  ([id, version], [oldId, oldVersion]) => {
    const hash = id === oldId && import.meta.client ? canvasViewMoved(location.hash, oldVersion, version) : null
    if (hash) history.replaceState(history.state, "", hash)
  },
  { flush: "sync" },
)
const loadingFrame = computed(
  () =>
    !drop.value.server &&
    ["markdown", "html", "app", "image"].includes(drop.value.kind) &&
    (imageFailed.value || !ready.value) &&
    !authoredVisible.value &&
    docFrames.top.value === docFrames.shown.value &&
    !editing.value &&
    !shownVersion.value,
)
const { ready: slowFrame, start: restartFrameTimer } = useTimeout(10000, { controls: true })
watch(loadingFrame, (loading) => {
  if (loading) restartFrameTimer()
})
const canvasShown = computed(() => prototypeCanvas.value && !editing.value && !lightbox.value && !shownVersion.value)
function canvasTool(command: "move" | "hand") {
  if (command === "hand") {
    commentMode.value = false
    if (tool.value !== "browse") tool.value = "browse"
  }
  picker(command)
}
watch(
  () => commentMode.value || tool.value !== "browse",
  (busy) => busy && variants.value?.tool === "hand" && picker("move"),
)
watchEffect(
  () => {
    const item = drop.value
    if (inboxNav && (item.kind !== "markdown" || (ready.value && docFrames.top.value === docFrames.shown.value)))
      inboxNav.swipe.painted(item.id, item.version)
  },
  { flush: "post" },
)
watch([ready, editorReady], ([loaded, inline]) => {
  if (loaded && drop.value.kind === "markdown") send({ type: "inline", on: inline, scroll: editorScroll.value })
  if (!inline) {
    headerHeight.value = 0
    editorColumn.value = undefined
  }
})
watch(ready, (loaded) => {
  if (!loaded || drop.value.kind !== "markdown") return
  send({ type: "page-link", href: link.value })
  const id = decodeURIComponent(route.hash.slice(1))
  if (id) send({ type: "heading", id })
})

const detached = computed(() => {
  const ids = new Set(editing.value ? editorUnplaced.value : unplaced.value)
  if (!editing.value) {
    for (const comment of originalComments.value) if (comment.detached) ids.add(comment.id)
    return ids
  }
  for (const comment of pageComments.value) {
    if (comment.kind !== "text" && unplaced.value.has(comment.id)) ids.add(comment.id)
  }
  return ids
})
const outdated = computed(
  () =>
    new Set(
      comments.value
        .filter(
          (comment) => comment.version < drop.value.version && (replaced(comment) || detached.value.has(comment.id)),
        )
        .map((comment) => comment.id),
    ),
)
const setQuery = useSetQuery()
const previousVersion = computed(() =>
  shownVersion.value
    ? (drop.value.versions[drop.value.versions.findIndex((item) => item.version === shownVersion.value!.version) + 1] ??
      null)
    : null,
)
const galleryShown = computed(() => galleryItems.value.length > 0 && !lightbox.value && !shownVersion.value)
const folderSwipe = computed(() => folderShown.value && folderItems.value.length > 1)
const inboxSwipe = computed(() =>
  inboxStep && inboxNav && inboxNav.at >= 0 && (inboxNav.count > 1 || inboxNav.hasMore)
    ? { previous: inboxNav.at > 0, next: inboxNav.at + 1 < inboxNav.count || inboxNav.hasMore, step: inboxStep }
    : undefined,
)
const swipeable = computed(
  () =>
    (folderSwipe.value || inboxSwipe.value || (galleryShown.value && galleryItems.value.length > 1)) &&
    tool.value === "browse" &&
    !editing.value &&
    !lightbox.value &&
    !canvasShown.value &&
    drop.value.kind !== "board" &&
    drop.value.kind !== "site",
)
const cardSwipe = useCardSwipe({
  inbox: () => inboxNav?.swipe,
  card,
  enabled: () => swipeable.value,
  can: (by) => {
    if (inboxSwipe.value) return by < 0 ? inboxSwipe.value.previous : inboxSwipe.value.next
    return folderSwipe.value
      ? Boolean(folderItems.value[folderAt.value + by])
      : Boolean(galleryItems.value[galleryAt.value + by])
  },
  step: (by) => {
    if (inboxSwipe.value) return inboxSwipe.value.step(by)
    return folderSwipe.value ? inFolder.step(by) : galleryShown.value && gallery.step(by)
  },
  moving: () =>
    !inboxSwipe.value &&
    (folderSwipe.value
      ? folderAt.value !== drop.value.folderReview?.at
      : galleryAt.value !== galleryItems.value.findIndex((item) => item.id === drop.value.id)),
})
let pushedChanges = false
watch(shownVersion, (value) => !value && (pushedChanges = false))
async function showVersion(version: DropVersion) {
  if (!(await leaveText())) return
  if (shownVersion.value?.version === version.version) return closeChanges()
  const opening = !shownVersion.value
  void setQuery({ changes: version.version }, { push: opening })
  if (opening) pushedChanges = true
  if (phone.value) detailsPop.value = false
}
function closeChanges() {
  if (!shownVersion.value) return
  if (pushedChanges) return router.back()
  void setQuery({ changes: undefined })
}

const presents = computed(() => (isApp.value && !drop.value.server) || drop.value.kind === "html")
const appLaunchActions = computed(() => {
  if (older.value || trashed.value) return []
  const launch = (mode: "app" | "isolated" | "server") => {
    const params = new URLSearchParams({ mode, path: appAt.value })
    window.open(`/api/drops/${encodeURIComponent(drop.value.link)}/open?${params}`, "_blank", "noopener,noreferrer")
  }
  if (drop.value.serverOrigin)
    return [
      ...(drop.value.standaloneApp
        ? [{ label: "Open app in new tab", icon: "i-mingcute-external-link-line", onSelect: () => launch("server") }]
        : []),
      { label: "Restart server", icon: "i-mingcute-refresh-2-line", onSelect: () => serverRuns.value++ },
    ]
  if (!drop.value.standaloneApp || drop.value.server) return []
  return [
    {
      label: "Open app in new tab",
      icon: "i-mingcute-external-link-line",
      onSelect: () => launch("app"),
    },
    {
      label: "Open with cross-origin isolation",
      icon: "i-mingcute-shield-line",
      onSelect: () => launch("isolated"),
    },
  ]
})
function openWindow() {
  const query = new URLSearchParams({ present: "" })
  if (older.value) query.set("v", String(drop.value.version))
  if (isApp.value && appAt.value !== "/") query.set("path", appAt.value)
  window.open(`${dropPath(drop.value)}?${query}`, "_blank", "popup")
}
const slidev = computed(
  () => isApp.value && Boolean(drop.value.paths?.some((path) => path.startsWith("assets/slidev/"))),
)
function present() {
  openWindow()
  openPath("/presenter/1")
}

function runShortcut(action: () => unknown) {
  action()
  return true
}
function zenShortcut() {
  usage.key("z", () => !phone.value && runShortcut(toggleZen))
}
const viewerShortcuts: Record<string, () => unknown> = {
  c: () => {
    if (selection.value) return commentOnSelection()
    usage.key("c", () => hasComments.value && !trashed.value && runShortcut(toggleCommentMode))
  },
  e: () => selection.value && commentOnSelection(true),
  d: () => usage.key("d", () => canEditDocument.value && runShortcut(toggleDraftMode)),
  h: () => {
    if (canvasShown.value) return canvasTool("hand")
    usage.key("h", () => runShortcut(showDetails))
  },
  i: () =>
    usage.key("i", () =>
      runShortcut(() => (panelTools.value ? openSidebar("details") : (moreOpen.value = !moreOpen.value))),
    ),
  r: () => usage.key("r", toggleCommentArea),
  v: () => {
    if (listShown.value) closeComments()
    stopPicking()
    if (canvasShown.value) canvasTool("move")
  },
  s: () => usage.key("s", () => framed.value && setTool("measure")),
  b: () =>
    usage.key("b", () =>
      pickModes.value.includes("draw") && !marking.value
        ? runShortcut(() => pickWith("draw"))
        : canMark.value && annotations.mark("marker"),
    ),
  p: () => usage.key("p", () => canMark.value && annotations.mark("pen")),
  a: () => inFolder.press("a", marking.value) || usage.key("a", () => canMark.value && annotations.mark("arrow")),
  j: () => usage.key("j", () => folderKey("j")),
  k: () => usage.key("k", () => folderKey("k")),
  t: () => usage.key("t", () => canMark.value && annotations.mark("text")),
  u: () => usage.key("u", () => framed.value && toggleOverlay("rulers")),
  x: () => usage.key("x", () => framed.value && toggleOverlay("xray")),
  l: () => copyLink("Link copied"),
  m: () =>
    canMove.value
      ? usage.key(
          "m",
          () => (prototypeCanvas.value ? annotations.move() : runShortcut(() => pickWith("design"))),
          "rearrange",
        )
      : usage.key("m", () => copiesMarkdown.value && runShortcut(() => copyMarkdown("Markdown copied"))),
  w: () => usage.key("w", () => widens.value && runShortcut(nextWidth)),
  z: zenShortcut,
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), () => decisionKey(String(i + 1))])),
}

const fromWidget = (event: KeyboardEvent) => {
  const origin = event.composedPath()[0]
  return origin instanceof Element && origin.getRootNode() !== document
}
const typing = (event: KeyboardEvent) =>
  event.target instanceof HTMLElement &&
  (event.target.isContentEditable || /^(input|textarea|select)$/i.test(event.target.tagName))
const inPhoneQuestion = (event: KeyboardEvent) =>
  event.target instanceof Element && Boolean(event.target.closest(".phone-question-modal"))
onKeyStroke(true, (event) => {
  if (event.defaultPrevented || event.isComposing || fromWidget(event) || event.altKey) return
  const key = event.key.toLowerCase()
  if (inPhoneQuestion(event) && (event.ctrlKey || event.metaKey || !/^[1-9]$/.test(key))) return
  if (event.ctrlKey || event.metaKey) {
    if (event.shiftKey && !(moving.value && key === "z")) return
    if (usesCommandKey() ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return
    if (key === "s") {
      event.preventDefault()
      if (editing.value) void live.save()
    } else if (key === "z" && !typing(event)) {
      event.preventDefault()
      if (moving.value) stepMove(event.shiftKey ? "redo" : "undo")
      else undoMark()
    } else if (key === "enter" && moving.value && !typing(event)) {
      event.preventDefault()
      finishMove()
    }
    return
  }
  if (typing(event) || customizeOpen.value) return
  const bindings = pillLayout.value.shortcuts
  const shortcut = pillShortcut(event)
  if (bindings && shortcut && pillKeysAllowed()) {
    if (runPillKey(shortcut, event.repeat)) return event.preventDefault()
    if (overridesPillDefault(shortcut) && !(selection.value && (key === "c" || key === "e"))) return
  }
  if (event.shiftKey && key === "d") {
    event.preventDefault()
    return usage.key("D", () => Boolean(drop.value.url) && runShortcut(download))
  }
  if (event.shiftKey || !Object.hasOwn(viewerShortcuts, key)) return
  event.preventDefault()
  if (event.repeat && /^[1-9]$/.test(key)) return
  viewerShortcuts[key]?.()
})
onKeyStroke(["[", "]", "Enter"], (event) => {
  if (
    event.defaultPrevented ||
    inPhoneQuestion(event) ||
    fromWidget(event) ||
    typing(event) ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  )
    return
  if (!marking.value) {
    if (event.key !== "[") return
    usage.key("[", () => {
      const done = folderKey("[")
      if (done) event.preventDefault()
      return done
    })
    return
  }
  if (event.key === "Enter") {
    if (event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    return finishMark()
  }
  annotations.resize(event.key === "[" ? -1 : 1)
})
const inLayer = (event: KeyboardEvent) =>
  event.target instanceof Element &&
  Boolean(event.target.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-reka-popper-content-wrapper]'))
onKeyStroke("Escape", (event) => {
  if (
    event.defaultPrevented ||
    inPhoneQuestion(event) ||
    fromWidget(event) ||
    recovery.open.value ||
    shareOpen.value ||
    lightbox.value
  )
    return
  if (event.target instanceof Element && event.target.closest('[role="menu"]')) return
  if (detailsPop.value) {
    detailsPop.value = false
    return
  }
  if (!inLayer(event) && leaveZen()) return
  closeChanges()
  if (chatPick.value && commentsOpen.value && !inChat(panelTab.value)) return closeComments()
  if (popover.value) void dismissPopover()
  else if (pickMode.value && chatBeside.value) stopPicking()
  else if (threadShown.value && !draftMode.value) void showChat(false)
  else if (reviewOpen.value) void closeReview()
  else if (commentsOpen.value) return closeComments()
  else if (commentMode.value) commentMode.value = false
  else if (draftNotes.value) discardDraftNotes()
  else if (draftMode.value) draftMode.value = false
  else if (editPoint.value && !editing.value && !live.opening.value) finishEditAt()
  else if (editPoint.value && !inLayer(event)) offerCancelTyping()
  else if (editing.value && !inLayer(event)) void live.leave()
  annotations.dismiss()
})

async function download() {
  const { url, filename } = drop.value
  if (!url) return
  const anchor = document.createElement("a")
  const commented = withComments.value
    ? (clipboardMarkdown.value ?? (await rawMarkdown().then(formatClipboardMarkdown.value, () => null)))
    : null
  const blobUrl = commented === null ? null : URL.createObjectURL(new Blob([commented], { type: "text/markdown" }))
  anchor.href = blobUrl ?? url
  anchor.download = filename
  anchor.click()
  if (blobUrl) void promiseTimeout(1_000).then(() => URL.revokeObjectURL(blobUrl))
}

const printsPdf = computed(() => drop.value.kind === "markdown" && !editing.value && ready.value)
const exportPdf = () =>
  send({
    type: "print",
    title: drop.value.title,
    comments: withComments.value ? printNotes(exportedComments.value, markdownOrigin, drop.value.version) : [],
  })

const copiesMarkdown = computed(() => drop.value.kind === "markdown")

const includeComments = ref(false)
watch(
  () => drop.value.id,
  () => (includeComments.value = false),
)
const exportedComments = computed(() => (copiesMarkdown.value ? openComments(publishedComments.value) : []))
const withComments = computed(() => includeComments.value && exportedComments.value.length > 0)

const relatesTo = computed(() =>
  drop.value.kind === "site" || drop.value.resources?.length ? drop.value.id : undefined,
)
const related = ref<RelatedDrop[]>([])
watch(
  [relatesTo, () => JSON.stringify([drop.value.siteUrl, drop.value.resources?.map(({ url }) => url)])],
  async ([id], _, onCleanup) => {
    related.value = []
    if (!id) return
    let stale = false
    onCleanup(() => {
      stale = true
    })
    const found = await $fetch<RelatedDrop[]>(`/api/drops/${id}/related`).catch((error: unknown) => {
      reportClientError("related", error, { drop: id })
      return []
    })
    if (!stale && relatesTo.value === id) related.value = found
  },
  { immediate: true },
)

const showTabs = computed(
  () =>
    !phone.value &&
    !inInbox.value &&
    !zenOn.value &&
    !trashed.value &&
    !editing.value &&
    !lightbox.value &&
    !shownVersion.value,
)
const canvasTabs = computed(() => {
  const prototype = variants.value
  return showTabs.value && prototype && !prototype.immersive && prototype.variants.length > 1 ? prototype : null
})
const relatedTabs = computed(() => {
  if (!showTabs.value || !related.value.length || canvasTabs.value) return []
  const { id, title, kind } = drop.value
  return [{ id, title, kind }, ...related.value].sort(
    (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  )
})

function viewsFact(views: { person: number; anonymous: number; agent: number }): DocHeaderFact {
  const total = views.person + views.anonymous + views.agent
  const parts = [
    { icon: "person" as const, n: views.person, tip: `${views.person} by people signed in` },
    { icon: "anonymous" as const, n: views.anonymous, tip: `${views.anonymous} by visitors not signed in` },
    { icon: "agent" as const, n: views.agent, tip: `${views.agent} by agents reading it, yours included` },
  ]
  return {
    icon: "views",
    label: "Views",
    value: String(total),
    parts: parts.filter((part) => part.n > 0),
  }
}

const droppedBy = computed<DocHeaderWho>(() => {
  const d = drop.value
  const agent = d.versions.find((version) => version.version === d.version)?.agent ?? null
  const harness = agent?.harness ? knownAgent(agent.harness) : null
  const client = d.actorKind === "agent" ? knownAgent(d.actorName) : null
  const shown = harness ?? client
  const origin = import.meta.client ? location.origin : ""
  const label = agent?.harness ?? (client ? d.actorName : undefined)
  const via = d.actorKind === "agent" && label !== d.actorName ? `via ${d.actorName}` : `via ${VIA_LABELS[d.actorKind]}`
  const tip = [via, agent?.model, agent?.reasoningLevel && `${agent.reasoningLevel} reasoning`]
    .filter(Boolean)
    .join(" · ")
  const person = d.owner ?? { name: d.actorName, image: null }
  return {
    name: person.name,
    image: person.image,
    ...(label ? { agent: { label, logo: `${origin}${shown?.logo ?? "/agents/executor.png"}` } } : {}),
    tip,
  }
})

const FOLDER_ROWS = 8
const KIND_ICON: Record<DropKind, DocHeaderKindIcon> = {
  markdown: "doc",
  html: "code",
  app: "code",
  image: "image",
  file: "file",
  board: "file",
  folder: "folder",
  site: "link",
  link: "link",
}
const docFolder = computed(() => {
  const crumb = drop.value.ancestors.at(-1)
  return crumb?.kind === "folder" && me.value ? crumb : null
})
async function sendFolder() {
  const folder = docFolder.value
  if (!folder) return
  const d = drop.value
  const listed = await $fetch<DropSummary[]>("/api/drops", {
    query: { folder: folder.id, limit: FOLDER_ROWS },
  }).catch(() => null)
  if (!listed) return send({ type: "doc-folder-items", folder: null })
  const rows = listed.filter((item) => item.id !== d.id).slice(0, FOLDER_ROWS - 1)
  const items = [...rows, d]
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map((item) => {
      const time = describeTime(item.updatedAt, { now: now.value, locale: "en-US", style: "short" })
      return {
        id: item.id,
        title: item.title,
        icon: KIND_ICON[item.kind],
        at: time?.label ?? "",
        tip: time?.tip ?? "",
        current: item.id === d.id,
      }
    })
  send({
    type: "doc-folder-items",
    folder: { id: folder.id, title: folder.title, items } satisfies DocHeaderFolder,
  })
}

const linkedIn = computed(() => {
  const review = drop.value.folderReview
  return review && review.folder.id !== drop.value.parentId ? review.folder.title : null
})
const docFacts = computed<DocHeaderFact[]>(() => {
  const d = drop.value
  const views = d.views
  const folder = d.ancestors.map((crumb) => crumb.title).join(" / ")
  return [
    ...(views ? [viewsFact(views)] : []),
    d.kind === "site"
      ? { icon: "file", label: "Site", value: d.siteUrl ?? d.title }
      : { icon: "file", label: "File", value: d.filename, detail: `${KIND_LABELS[d.kind]} · ${formatBytes(d.size)}` },
    { icon: "person", label: "Dropped by", value: droppedBy.value.name, who: droppedBy.value },
    ...(folder
      ? [
          {
            icon: "folder" as const,
            label: "Folder",
            value: linkedIn.value ? `${folder} · linked in ${linkedIn.value}` : folder,
            folder: docFolder.value?.id,
          },
        ]
      : []),
  ]
})
const docHeader = computed<DocHeader | null>(() => {
  const d = drop.value
  if (d.kind !== "markdown") return null
  const origin = import.meta.client ? location.origin : ""
  return {
    inbox: inboxPanel.value,
    ...(exportedComments.value.length ? { includeComments: includeComments.value } : {}),
    actions: [
      ...(copiesMarkdown.value ? [{ id: "markdown" as const, label: "Copy as Markdown", kbd: "M" }] : []),
      ...(d.url ? [{ id: "download" as const, label: "Download original", kbd: "Shift+D" }] : []),
      ...(printsPdf.value ? [{ id: "pdf" as const, label: "Export as PDF" }] : []),
    ],
    label: d.label
      ? {
          id: d.label.id,
          name: d.label.name,
          color: d.label.color,
          icon: d.label.icon,
          description: d.label.description,
        }
      : null,
    facts: docFacts.value,
    related: related.value.map((item) => ({
      id: item.id,
      title: item.title,
      href: `${origin}/drops/${item.id}`,
      icon: `${origin}/favicon.ico`,
    })),
  }
})
watch(
  [ready, docHeader],
  ([loaded, header]) => loaded && header && send({ type: "doc-header", ...JSON.parse(JSON.stringify(header)) }),
  { immediate: true },
)

const canPin = computed(() => Boolean(me.value) && !trashed.value)
const togglePin = (quiet = false) => void setPinned(drop.value, !drop.value.pinned, { quiet })
const toolsShown = computed(
  () => hasComments.value && !trashed.value && !marking.value && !lightbox.value && !shownVersion.value,
)
const lifetimeItem = computed<DropdownMenuItem[]>(() => {
  if (!drop.value.isOwner) return []
  const icon = "i-mingcute-time-line"
  if (lifetime.fixed.value) return [{ label: "Lifetime", icon, slot: "value", value: "Forever", disabled: true }]
  if (lifetime.days.value <= 0) return []
  const folder = lifetime.folder.value
  const reset = lifetime.reset.value
  return [
    {
      label: "Lifetime",
      icon,
      slot: "value",
      value: lifetime.span.value ? `${lifetime.span.value} d` : "Forever",
      children: [
        [
          {
            type: "label",
            ui: { label: "font-normal text-muted", itemLabel: "whitespace-normal text-pretty" },
            label: folder ? `Set on its folder, ${folder.title}` : "Goes to the Trash when nobody opens it for",
          },
          ...lifetime.choices.value.map((choice) => ({
            type: "checkbox" as const,
            label: choice.label,
            checked: choice.on,
            disabled: choice.disabled,
            onSelect: choice.select,
          })),
        ],
        ...(reset
          ? [
              [
                {
                  label: reset.label,
                  icon: "i-mingcute-refresh-2-line",
                  disabled: reset.disabled,
                  onSelect: reset.select,
                },
              ],
            ]
          : []),
      ],
    },
  ]
})
const { layout: pillLayout, defaults: pillDefaults } = usePillLayout(inInbox.value)
const customizeRequested = ref(false)
const pillKeysAllowed = () =>
  import.meta.client && !customizeOpen.value && !marking.value && !document.querySelector('[aria-modal="true"], :modal')
function overridesPillDefault(key: string) {
  const bindings = pillLayout.value.shortcuts
  return Boolean(
    bindings && pillActions.value.actions.some(({ id, defaultKey }) => defaultKey === key && id in bindings),
  )
}
function runPillKey(shortcut: string, repeat = false) {
  const match = pillActions.value.actions.find(({ id }) => pillLayout.value.shortcuts?.[id] === shortcut)
  if (!match?.item.run) return false
  if (!repeat) match.item.run()
  return true
}
function framePillKeys() {
  const bindings = pillLayout.value.shortcuts
  return {
    keys:
      bindings && !editing.value && !customizeOpen.value
        ? pillActions.value.actions.flatMap(({ id, item }) => (bindings[id] && item.run ? [bindings[id]] : []))
        : [],
    undo: Boolean(inboxUndo?.available && !customizeOpen.value && !editing.value),
  }
}
function framePillShortcut(shortcut: string) {
  if (!pillKeysAllowed()) return
  if (shortcut === "undo") inboxUndo?.run()
  else runPillKey(shortcut)
}
const menuAction = (control: UiControl, select: () => unknown) => ({ ...usage.menu(control, select), run: select })
const completion = computed(() => {
  if (!inboxAction) return
  const selected = activeThread.value ?? comments.value.find((item) => item.n === Number(route.query.comment))?.id
  return inboxAction(selected)
})
const pillActions = computed(() => {
  const d = drop.value
  const pick = menuAction
  const share: DropdownMenuItem[] = [
    { label: "Share", icon: SHARE_ICONS[d.share], ...pick("share", () => openShare()) },
  ]
  const about: DropdownMenuItem[] = [
    {
      label: "Activity",
      icon: "i-mingcute-history-line",
      kbds: canvasShown.value ? undefined : ["H"],
      ...pick("details", showDetails),
    },
    ...(d.url && d.kind !== "markdown"
      ? [
          {
            label: "Download original",
            icon: "i-mingcute-download-2-line",
            kbds: ["Shift+D"],
            ...pick("download", download),
          },
        ]
      : []),
    ...(copiesMarkdown.value && !docHeader.value
      ? [
          {
            label: "Copy as Markdown",
            icon: "i-mingcute-markdown-line",
            kbds: ["M"],
            ...pick("markdown", () => void copyMarkdown("Markdown copied")),
          },
        ]
      : []),
    ...(visitor.value && presents.value && !slidev.value
      ? [
          {
            label: "Open in new window",
            icon: "i-mingcute-external-link-line",
            ...pick("window", openWindow),
          },
        ]
      : []),
    ...(canPin.value
      ? [
          {
            type: "checkbox" as const,
            label: "Pin",
            icon: d.pinned ? "i-mingcute-pin-fill" : "i-mingcute-pin-line",
            checked: Boolean(d.pinned),
            ...pick("pin", () => togglePin(true)),
          },
        ]
      : []),
    ...(owner.value && !trashed.value
      ? [
          {
            label: "Move to folder",
            icon: "i-mingcute-new-folder-line",
            action: "move",
            onSelect: () => void moveTo({ drop: d }),
            run: () => void moveTo({ drop: d }),
          },
        ]
      : []),
    ...lifetimeItem.value.map((item) => ({ ...item, action: "lifetime" })),
  ]
  const view: DropdownMenuItem[] = [
    ...(widens.value
      ? [
          {
            label: "Width",
            icon: "i-mingcute-text-line",
            slot: "value",
            usageControl: "width",
            value: widths.find((width) => width.value === docWidth.value)?.label,
            kbds: ["W"],
            children: widths.map((width) => ({
              type: "checkbox" as const,
              label: width.label,
              checked: docWidth.value === width.value,
              ...pick("width", () => (docWidth.value = width.value)),
            })),
          },
        ]
      : []),
    ...(toolsShown.value && canMark.value
      ? [
          {
            label: "Marker",
            icon: "i-mingcute-mark-pen-line",
            kbds: ["B"],
            ...pick("mark", () => setTool("mark")),
          },
        ]
      : []),
    ...(toolsShown.value && previewViews.value.includes("rulers")
      ? [
          {
            type: "checkbox" as const,
            label: "Rulers and guides",
            icon: "i-mingcute-ruler-line",
            kbds: ["U"],
            checked: overlays.rulers,
            ...pick("rulers", () => toggleOverlay("rulers")),
          },
        ]
      : []),
    ...(toolsShown.value && previewTools.value.length
      ? [
          {
            type: "checkbox" as const,
            label: "Measure",
            icon: "i-mingcute-aiming-2-line",
            kbds: ["S"],
            checked: tool.value === "measure",
            ...pick("measure", () => setTool("measure")),
          },
        ]
      : []),
    ...(toolsShown.value && canMove.value
      ? [
          {
            type: "checkbox" as const,
            label: "Design mode",
            icon: "i-mingcute-pencil-ruler-line",
            kbds: ["M"],
            checked: moving.value,
            ...pick("rearrange", () => setTool("move")),
          },
        ]
      : []),
    ...(toolsShown.value && previewViews.value.includes("xray")
      ? [
          {
            type: "checkbox" as const,
            label: "X-ray",
            icon: "i-mingcute-layout-grid-line",
            kbds: ["X"],
            checked: overlays.xray,
            ...pick("xray", () => toggleOverlay("xray")),
          },
        ]
      : []),
    ...(toolsShown.value && (sizable.value || siteRef.value?.canDraw)
      ? [
          {
            type: "checkbox" as const,
            label: "Device mode",
            icon: "i-mingcute-device-line",
            checked: deviceSize.value.on,
            ...pick("device", () => (deviceSize.value = { ...deviceSize.value, on: !deviceSize.value.on })),
          },
        ]
      : []),
    ...(d.editNote && !d.canEdit && !trashed.value && !marking.value && !lightbox.value && !shownVersion.value
      ? [
          {
            label: "Why can't I edit?",
            icon: "i-mingcute-pencil-line",
            ...pick("edit", () => (editNoteOpen.value = true)),
          },
        ]
      : []),
    ...(canEditDocument.value && !live.opening.value && !writing.value
      ? [
          {
            label: "Edit document",
            icon: "i-mingcute-pencil-line",
            ...pick("edit", () => startEdit()),
          },
        ]
      : []),
    ...(canEditDocument.value
      ? [
          {
            type: "checkbox" as const,
            label: "Human only",
            icon: "i-mingcute-body-line",
            kbds: ["D"],
            checked: draftMode.value,
            ...pick("draft", toggleDraftMode),
          },
        ]
      : []),
    ...(phone.value
      ? []
      : [
          {
            type: "checkbox" as const,
            label: "Zen mode",
            icon: "i-mingcute-zazen-line",
            kbds: ["Z"],
            checked: zen.value,
            ...pick("zen", toggleZen),
          },
        ]),
  ]
  const review: DropdownMenuItem[] =
    hasComments.value && !trashed.value
      ? [
          {
            type: "checkbox" as const,
            label: "All comments",
            icon: "i-mingcute-list-check-line",
            checked: listShown.value && !popover.value,
            ...pick("list", toggleAllComments),
          },
        ]
      : []
  if (chatAvailable.value && !trashed.value)
    review.push({
      type: "checkbox",
      label: "Sidebar",
      icon: "i-mingcute-layout-right-line",
      checked: !!reviewTab.value,
      ...pick("agent", toggleSidebar),
    })
  const danger: DropdownMenuItem[] = [
    ...(visitor.value
      ? [
          {
            label: "Report",
            icon: "i-mingcute-flag-1-line",
            to: { path: "/report", query: { target: `/d/${d.link}?v=${d.version}` } },
            ...pick("report", () => {}),
          },
        ]
      : []),
    ...(d.canTrash && !trashed.value
      ? [
          {
            label: "Move to Trash",
            icon: "i-mingcute-delete-2-line",
            color: "error" as const,
            ...pick("trash", () => void deleteDrop()),
          },
        ]
      : []),
  ]
  if (commentTrack.value)
    review.unshift(
      chatAvailable.value
        ? { label: "Chat", icon: "i-mingcute-chat-1-line", kbds: ["C"], ...pick("comments", toggleChat) }
        : { label: "Comments", icon: COMMENT_ICON, kbds: ["C"], ...pick("comments", toggleCommentMode) },
    )
  if (commentTrack.value && showCopyPrompt.value)
    review.unshift({
      label: "Copy prompt",
      icon: "i-mingcute-copy-2-line",
      ...pick("copy-prompt", () => copy(prompt(), { announce: "Prompt copied" })),
    })
  const target = completion.value
  if (target) {
    const run = () => target.finish(target.item)
    review.push({
      action: "done",
      label: target.restore ? "Restore" : "Done",
      icon: target.restore ? "i-mingcute-back-line" : "i-mingcute-check-line",
      run,
      onSelect: () => void run(),
    })
  }
  const actions = Object.entries({ share, about, view, review }).flatMap(([group, items]) =>
    items.map((item) => {
      const id = String(item.action ?? item.usageControl)
      const defaultKey = item.kbds?.[0]?.toString()
      const shortcut = pillLayout.value.shortcuts?.[id]
      if (shortcut !== undefined) item.kbds = shortcut ? [shortcut] : undefined
      return { id, group, item, defaultKey }
    }),
  )
  return { actions: arrangePill(actions, pillLayout.value.order), danger }
})
type PillAction = (typeof pillActions.value.actions)[number]
const inBar = (action: PillAction) =>
  !docked.value && !MENU_ONLY.includes(action.id) && pillLayout.value.bar.includes(action.id)
const panelTools = computed(() => inboxPanel.value && (!popover.value || chatPick.value))
const barActions = computed(() =>
  pillActions.value.actions.filter((action) => action.id === "comments" || inBar(action)),
)
const showPinToggle = computed(
  () =>
    hasPageComments.value ||
    (!lightbox.value &&
      !shownVersion.value &&
      (framed.value || pdf.value) &&
      pinned.value.length > 0 &&
      (commentMode.value || commentsOpen.value || !overlays.pins)),
)
const showCopyPrompt = computed(() => waiting.value.length && !lightbox.value)
const showPresent = computed(
  () => commentTrack.value && slidev.value && contentOrigin.value && !lightbox.value && !shownVersion.value,
)
const moreItems = computed<DropdownMenuItem[][]>(() => {
  const { actions, danger } = pillActions.value
  const groups: DropdownMenuItem[][] = []
  if (inInbox.value || docked.value || chatAvailable.value) {
    const review: DropdownMenuItem[] = []
    if (phone.value && decisions.value && (!docked.value || answered.value))
      review.push({
        label: answered.value ? "View answer" : "Answer the question",
        icon: answered.value ? "i-mingcute-check-line" : "i-mingcute-question-line",
        ...usage.menu("answer", () => answerQuestion()),
      })
    if (showPinToggle.value)
      review.push({
        label: overlays.pins ? "Hide comments" : "Show comments",
        icon: overlays.pins ? "i-mingcute-eye-line" : "i-mingcute-eye-close-line",
        ...usage.menu("pins", () => toggleOverlay("pins")),
      })
    if (showPresent.value)
      review.push({ label: "Present", icon: "i-mingcute-presentation-2-line", ...usage.menu("present", present) })
    groups.push(review)
  }
  if (inboxDropPath)
    groups.push([{ label: "Open drop", icon: "i-mingcute-arrow-right-line", action: "open", to: inboxDropPath }])
  let group = ""
  for (const action of actions) {
    if (inBar(action)) continue
    if (action.group !== group) groups.push([])
    groups.at(-1)?.push(action.item)
    group = action.group
  }
  const customize = {
    label: "Customize pill…",
    icon: "i-mingcute-settings-6-line",
    onSelect: () => {
      customizeRequested.value = true
      customizeOpen.value = true
    },
  }
  return [...groups, appLaunchActions.value, [customize], danger].filter((items) => items.length)
})
const customizeRows = computed(() =>
  pillActions.value.actions.map(({ id, item, defaultKey }) => ({
    id,
    defaultKey,
    label: String(item.label),
    icon: item.icon,
    kbd: item.kbds?.[0]?.toString(),
  })),
)
const hereLabel = computed(() => {
  const people = presence.people.value.map((person) => presenceLabel(person, drop.value.kind === "site"))
  return people.length ? `Here now: ${people.join(", ")}` : ""
})
const shareButton = computed(() => ({
  "aria-label": ["Share drop", hereLabel.value].filter(Boolean).join(". "),
  "aria-haspopup": "dialog" as const,
  "aria-expanded": shareOpen.value,
  "data-usage": "share",
}))
function pillButton({ id, item }: PillAction) {
  const named = pillLayout.value.named.includes(id)
  const faces = id === "share" && presence.people.value.length > 0
  return {
    "aria-keyshortcuts": item.kbds?.[0]?.toString(),
    "aria-label": item.label,
    "aria-pressed": item.type === "checkbox" ? Boolean(item.checked) : undefined,
    ...(id === "share" && shareButton.value),
    "data-usage": id,
    "data-pill-icon": named || faces ? undefined : "",
    icon: faces ? undefined : item.icon,
    label: named ? item.label : undefined,
    loading: item.loading,
  }
}
const pressPill = ({ id, item }: PillAction, event: MouseEvent) => (id === "share" ? openShare(event) : item.run?.())
let markdownLoad: { key: string; text: Promise<string> } | null = null
const loadedMarkdown = ref<{ key: string; content: string } | null>(null)
const markdownKey = (d: Pick<DropDetail, "id" | "version" | "revision">) => `${d.id}@${d.version}:${d.revision}`
function rawMarkdown() {
  const d = drop.value
  if (d.kind !== "markdown") return Promise.reject(new Error("Not a markdown drop"))
  if (d.content != null) return Promise.resolve(d.content)
  const key = markdownKey(d)
  if (loadedMarkdown.value?.key === key) return Promise.resolve(loadedMarkdown.value.content)
  if (markdownLoad?.key !== key) {
    const url = d.url ?? `${dropPath(d)}.md`
    const text = $fetch<string>(url, {
      ...(d.url ? {} : { query: { v: d.version } }),
      responseType: "text",
    }).then((source) => {
      if (markdownKey(drop.value) === key) loadedMarkdown.value = { key, content: source }
      return source
    })
    markdownLoad = { key, text }
    text.catch(() => {
      if (markdownLoad?.text === text) markdownLoad = null
    })
  }
  return markdownLoad.text
}
const formatClipboardMarkdown = computed(() => {
  const version = drop.value.version
  const notes = withComments.value ? exportedComments.value : null
  return (content: string) => {
    const source = absoluteFileLinks(content, markdownOrigin)
    return notes ? markdownWithComments(source, notes, markdownOrigin, version) : source
  }
})
const clipboardMarkdown = computed(() => {
  const d = drop.value
  if (d.kind !== "markdown") return null
  const content = d.content ?? (loadedMarkdown.value?.key === markdownKey(d) ? loadedMarkdown.value.content : undefined)
  return content != null ? formatClipboardMarkdown.value(content) : null
})
const sendMarkdown = () => {
  const cached = clipboardMarkdown.value
  if (cached !== null) {
    send({ type: "doc-markdown", text: cached })
    return
  }
  if (drop.value.kind !== "markdown") {
    send({ type: "doc-markdown", text: null })
    return
  }
  const key = markdownKey(drop.value)
  return rawMarkdown().then(
    (source) => {
      if (markdownKey(drop.value) === key) send({ type: "doc-markdown", text: formatClipboardMarkdown.value(source) })
      return undefined
    },
    () => {
      if (markdownKey(drop.value) === key) send({ type: "doc-markdown", text: null })
      return undefined
    },
  )
}
const copyMarkdown = (announce?: string) => {
  const text = clipboardMarkdown.value
  if (text !== null) return copy(text, { key: "markdown", announce })
  if (drop.value.kind !== "markdown") return notify.alert("Couldn't copy")
  return copyLoading(rawMarkdown().then(formatClipboardMarkdown.value), { key: "markdown", announce })
}
watch(
  () => copied("markdown"),
  (on) => on && docHeader.value && send({ type: "doc-copied" }),
)
watch(
  [withComments, exportedComments],
  () => ready.value && docHeader.value && clipboardMarkdown.value !== null && sendMarkdown(),
)
const feedbackBase = useShareUrl(drop, () =>
  pageErrors.value.length && drop.value.kind === "html" ? drop.value.version : undefined,
)
const feedbackLink = computed(() => site?.link(feedbackBase.value) ?? feedbackBase.value)
const feedback = () =>
  feedbackMarkdown(
    drop.value.title,
    feedbackLink.value,
    comments.value,
    drop.value.version,
    drop.value.kind,
    pageErrors.value,
  )
const readerId = computed(
  () =>
    me.value?.id ??
    publishedComments.value.flatMap((comment) => [comment, ...comment.replies]).find((item) => item.mine)?.authorId ??
    "",
)
const waiting = computed(() => waitingForAnswer(publishedComments.value, { me: readerId.value }))
const prompt = () => feedbackPrompt(feedbackUrl(drop.value, feedbackLink.value), waiting.value)
const currentLink = computed(() => {
  if (!site) return link.value
  const comment = activeComment.value
  const url = new URL(site.link(link.value, comment))
  const reply = textValue(route.query.reply)
  if (reply && comment?.n === Number(route.query.comment)) url.searchParams.set("reply", reply)
  return url.href
})
function openShare(event?: MouseEvent) {
  shareLink.value = currentLink.value
  const control = event?.currentTarget
  shareInvoker.value = control instanceof HTMLElement ? control : undefined
  shareOpen.value = true
}
function copyLink(announce?: string, sharesHere = false) {
  if (!sharesHere && owner.value && drop.value.share === "private") return openShare()
  const url = new URL(currentLink.value)
  if (isApp.value && appAt.value !== "/") url.searchParams.set("path", appAt.value)
  const shown = variants.value && !editing.value && !lightbox.value && !shownVersion.value ? variants.value : null
  if (shown)
    url.hash = shown.canvas
      ? canvasViewHash(shown.view ?? "", drop.value.version)
      : (shown.variants[shown.current]?.id ?? "")
  void copy(url.href, { key: "link", announce })
}
const canMarkArea = computed(
  () =>
    annotationsEnabled.value &&
    !lightbox.value &&
    (canDrawArea.value || (drop.value.canComment && siteRef.value?.canDraw && !siteRef.value.pending)),
)
const canUseCommentMode = computed(() => framed.value && canDrawArea.value && !shownVersion.value)
const canCommentOnPage = computed(
  () =>
    hasComments.value &&
    drop.value.canComment &&
    (!site || Boolean(site.address.value)) &&
    annotationsEnabled.value &&
    !lightbox.value,
)
useHead(() => ({ htmlAttrs: { "data-drop-comment": canCommentOnPage.value ? "viewer" : undefined } }))
useEventListener(defaultWindow, "drop-review:comment", (event) => {
  if (!canCommentOnPage.value) return
  event.preventDefault()
  if (!commentMode.value && !popover.value) void commentOnPage()
})
watch(canUseCommentMode, (available) => !available && (commentMode.value = false))
const canDock = computed(() =>
  phoneBar({
    phone: true,
    canComment: canCommentOnPage.value,
    signedIn: Boolean(me.value),
    pillOnly:
      drop.value.kind === "board" ||
      Boolean(writing.value) ||
      commentMode.value ||
      tool.value === "mark" ||
      tool.value === "move" ||
      Boolean(shownVersion.value) ||
      Boolean(variants.value) ||
      galleryShown.value,
  }),
)
const docked = computed(() => phone.value && canDock.value)
const reviewLayout = useTemplateRef<InstanceType<typeof ViewerReviewLayout>>("reviewLayout")
function pickAction(run: () => unknown) {
  closeComments()
  void nextTick(run)
}
const pullZone = computed(() =>
  docked.value && coarse.value && !reviewTab.value
    ? Math.max(0, Math.round(windowHeight.value * 0.15 - (reviewDock.value?.barHeight ?? 0)))
    : 0,
)
function pullSheet({ phase, y, at }: Extract<FrameMessage, { type: "pull" }>, box: FrameBox) {
  const sheet = reviewLayout.value?.sheet
  if (!sheet || !docked.value) return
  const point = box.top + y * box.scale
  if (phase === "start") sheet.grab(point, at)
  else if (phase === "move") sheet.drag(point, at)
  else if (phase === "end") sheet.release(at)
  else sheet.cancel()
}
const hasLinks = computed(
  () => drop.value.kind !== "markdown" && Boolean(relatesTo.value || drop.value.resources?.length),
)
const editTrouble = computed(
  () =>
    editing.value &&
    !editorReady.value &&
    (Boolean(live.refused.value) ||
      !live.writable.value ||
      Boolean(live.saveError.value) ||
      live.status.value !== "connected"),
)
const dockTools = computed(
  () => editTrouble.value || presence.people.value.length > 0 || Boolean(drop.value.githubReview) || hasLinks.value,
)
const sheetItems = computed<DropdownMenuItem[][]>(() => {
  const inbox: DropdownMenuItem = inboxOrigin.value
    ? { label: "Back to Inbox", icon: "i-mingcute-arrow-left-line", onSelect: backToInbox }
    : { label: "Inbox", icon: "i-mingcute-inbox-line", to: "/inbox" }
  const groups = moreItems.value.map((group) =>
    group.flatMap((item) => {
      if (item.action === "done" && (docked.value || pillLayout.value.bar.includes("done"))) return []
      if (inboxPanel.value && item.usageControl === "agent") return []
      if (item.usageControl !== "comments") return [item]
      return canUseCommentMode.value ? [{ ...item, label: "Comment on a spot", onSelect: () => pickWith("box") }] : []
    }),
  )
  const linkRow: DropdownMenuItem = {
    label: "Copy link",
    icon: "i-mingcute-link-line",
    action: "link",
    onSelect: () => copyLink("Link copied"),
  }
  return [[...(inInbox.value ? [] : [inbox]), linkRow], ...groups].filter((group) => group.length)
})
const detailItems = computed(() =>
  sheetItems.value
    .map((group) => group.filter((item) => showDetailRow(String(item.action ?? item.usageControl), menuOffered.value)))
    .filter((group) => group.length),
)
const detailIcons = computed(() => {
  const icons: { label: string; icon: string; pressed?: boolean; to?: string; run?: () => unknown }[] = []
  if (owner.value)
    icons.push({
      label: "Move to folder",
      icon: "i-mingcute-folder-line",
      run: () => void moveTo({ drop: drop.value }),
    })
  if (canPin.value)
    icons.push({
      label: "Pin",
      icon: drop.value.pinned ? "i-mingcute-pin-fill" : "i-mingcute-pin-line",
      pressed: Boolean(drop.value.pinned),
      run: () => togglePin(true),
    })
  icons.push({ label: "Copy link", icon: "i-mingcute-link-line", run: () => copyLink("Link copied", true) })
  if (inboxDropPath) icons.push({ label: "Open drop", icon: "i-mingcute-arrow-right-line", to: inboxDropPath })
  return icons
})
const pickDetail = (run: () => unknown) => (phone.value ? pickAction(run) : void run())

const contextMenu = useTemplateRef<{ openAt: (x: number, y: number) => void }>("contextMenu")
const menuSpot = shallowRef<{ x: number; y: number }>()
const menuBefore = computed<DropdownMenuItem[]>(() => [
  ...(menuSpot.value && canUseCommentMode.value
    ? [
        {
          label: "Comment here",
          icon: "i-mingcute-scan-line",
          onSelect: () => void send({ type: "pick-at", ...menuSpot.value }),
        },
      ]
    : []),
  ...(menuSpot.value && canEditDocument.value
    ? [
        {
          label: "Human only block here",
          icon: "i-mingcute-body-line",
          onSelect: () => {
            draftSpot = true
            void send({ type: "draft-at", ...menuSpot.value })
          },
        },
      ]
    : []),
  ...(chatShown.value
    ? []
    : [{ label: "Open Chat", icon: "i-mingcute-chat-1-line", onSelect: () => void showChat(false) }]),
  ...(reviewTab.value === "details"
    ? []
    : [{ label: "Open Details", icon: "i-mingcute-information-line", onSelect: () => void openSidebar("details") }]),
])
const menuTools = computed(() =>
  pillActions.value.actions.filter(({ id }) => MENU_TOOLS.has(id)).map(({ item }) => item),
)
const menuAfter = computed<DropdownMenuItem[][]>(() =>
  [
    [{ label: "Copy link", icon: "i-mingcute-link-line", onSelect: () => copyLink("Link copied", true) }],
    menuTools.value,
    [
      {
        label: reviewTab.value === "shortcuts" ? "Close Shortcuts" : "Shortcuts",
        icon: "i-mingcute-keyboard-line",
        kbds: ["?"],
        onSelect: () => (shortcutsOpen.value = !shortcutsOpen.value),
      },
    ],
  ].filter((group) => group.length),
)
const selectedAtPress = ref<boolean | null>(null)
function pressedDocument(event: PointerEvent) {
  selectedAtPress.value = event.button === 2 || event.ctrlKey ? !getSelection()?.isCollapsed : null
}
function openContextMenu(event: MouseEvent) {
  const selected = selectedAtPress.value ?? !getSelection()?.isCollapsed
  selectedAtPress.value = null
  if (!menuOffered.value || selected || event.defaultPrevented) return
  if (!(event.target instanceof Element) || event.target.closest(OWN_MENU)) return
  event.preventDefault()
  getSelection()?.removeAllRanges()
  menuSpot.value = undefined
  contextMenu.value?.openAt(event.clientX, event.clientY)
}
const sheetDone = computed(() => {
  const target = completion.value
  return (
    target && {
      label: target.restore ? "Restore" : "Done",
      icon: target.restore ? "i-mingcute-back-line" : "i-mingcute-check-line",
      restore: target.restore,
      run: (until?: number) => target.finish(target.item, until),
    }
  )
})
const inspectable = computed(
  () => framed.value && annotationsEnabled.value && !lightbox.value && ["html", "app"].includes(drop.value.kind),
)
const canMark = computed(() => framed.value && canDrawArea.value && !shownVersion.value)
const marking = computed(() => tool.value === "mark")
const measurable = computed(() => framed.value && annotationsEnabled.value && !lightbox.value)
const inspectsPage = computed(() => inspectable.value && !prototypeCanvas.value)
const previewTools = computed(() => (inspectsPage.value ? (["measure"] as const) : []))
const previewViews = computed(() => [
  ...(measurable.value ? (["rulers"] as const) : []),
  ...(inspectsPage.value ? (["xray"] as const) : []),
])
const canMove = computed(() => canMark.value && annotations.canMove.value)
const moving = computed(() => tool.value === "move")
const toolOn = computed(() => tool.value !== "browse" && tool.value !== "comment")
const pinnedViews = computed(() =>
  previewViews.value.filter((view) => overlays[view] && !barActions.value.some((action) => action.id === view)),
)
function finishMark() {
  if (!marking.value || !annotations.marks.value || annotations.finishing.value) return
  annotations.finishing.value = true
  send({ type: "mark", do: "done" })
}
const undoMark = () => marking.value && send({ type: "mark", do: "undo" })
function finishMove() {
  if (!moving.value || !annotations.moves.undo || annotations.finishing.value) return
  annotations.finishing.value = true
  send({ type: "move", do: "done" })
}
watch(annotations.moveCommentRequests, finishMove)
const stepMove = (step: "undo" | "redo") => moving.value && send({ type: "move", do: step })
const confirm = useConfirm()
async function resetDesign() {
  const ok = await confirm({
    title: "Reset the design?",
    description: "Every change you made in Design mode goes away, and the page goes back to how it was published.",
    confirmLabel: "Reset design",
    destructive: true,
  })
  if (!ok) return
  if (popover.value?.type === "new" && popover.value.pending.changes) popover.value = null
  send({ type: "move", do: "reset" })
}
function colorMark(color: MarkColor) {
  pen.color = color
  send({ type: "pen", tool: pen.tip, color: MARK_COLORS[color] })
}
function sizeMark(index: number) {
  pen.sizes[pen.tip] = index
  send({ type: "pen", tool: pen.tip, width: MARK_TIPS[pen.tip].sizes[index]! })
}
const editNoteOpen = ref(false)
function toggleDraftMode() {
  if (!canEditDocument.value) return false
  draftMode.value = !draftMode.value
  return true
}
watch(canEditDocument, (available) => !available && (draftMode.value = false))
watch(canEditDocument, (available) => (draftTools.value = available), { immediate: true })
watch(canUseCommentMode, (available) => (draftComments.value = available), { immediate: true })
watch(draftMode, (on) => {
  if (!on) return
  commentMode.value = false
  tool.value = "browse"
})
watch(commentMode, (on) => on && (draftMode.value = false))
watch(tool, (picked) => picked !== "browse" && (draftMode.value = false))
type DraftNotes = { write: DraftTarget; source: string; place: DraftPlace; key: string; saving: boolean }
const draftNotes = shallowRef<DraftNotes>()
let draftSpot = false
const forgetDraftNotes = (key: string) => {
  try {
    localStorage.removeItem(key)
  } catch {}
}
function openDraftNotes({ write, source, place }: Omit<DraftNotes, "key" | "saving">) {
  const asked = draftMode.value || draftSpot
  draftSpot = false
  if ((write.op === "add" && !asked) || !canEditDocument.value || draftNotes.value || draftActing.value)
    return send({ type: "draft-close" })
  draftNotes.value = { write, source, place, key: draftNotesKey(drop.value.id, write), saving: false }
}
const draftActing = ref(false)
async function runDraftAct(op: "promote" | "discard", id: string) {
  if (!canEditDocument.value || draftActing.value) return
  draftActing.value = true
  try {
    const hasText = await draftNotesEditor.value?.commit()
    if (op === "promote" && hasText === false) return
    await until(() => draftNotes.value?.saving).not.toBe(true)
    if (!draftNotes.value) await state.writeDraft({ op, id })
  } finally {
    draftActing.value = false
  }
}
function closeDraftNotes() {
  draftNotes.value = undefined
  send({ type: "draft-close" })
}
function discardDraftNotes() {
  const open = draftNotes.value
  if (!open || open.saving) return
  forgetDraftNotes(open.key)
  closeDraftNotes()
}
async function commitDraftNotes(markdown: string) {
  const open = draftNotes.value
  if (!open || open.saving) return
  if (!markdown && open.write.op === "add") return discardDraftNotes()
  if (open.write.op === "edit" && markdown === open.source.trim()) {
    forgetDraftNotes(open.key)
    return closeDraftNotes()
  }
  if (markdown.length > MAX_DRAFT_NOTES)
    return notify.alert("Your text is too long", `A Human only block holds up to ${MAX_DRAFT_NOTES} characters.`)
  draftNotes.value = { ...open, saving: true }
  const saved = await state.writeDraft(
    open.write.op === "edit"
      ? { op: "edit", id: open.write.id, notes: markdown }
      : { op: "add", anchor: open.write.anchor, notes: markdown },
  )
  if (draftNotes.value?.key !== open.key) return
  if (!saved) {
    draftNotes.value = { ...draftNotes.value, saving: false }
    return
  }
  forgetDraftNotes(open.key)
  closeDraftNotes()
}
const draftNotesEditor = useTemplateRef<{ commit: () => Promise<boolean> }>("draftNotesEditor")
watch(draftMode, (on) => !on && void draftNotesEditor.value?.commit())
watch(
  () => drop.value.version,
  () => draftNotes.value && !draftNotes.value.saving && closeDraftNotes(),
)
watch(shownVersion, (version) => {
  if (version) {
    tool.value = "browse"
    annotations.dismiss()
    if (phone.value || panelTab.value !== "activity") hideComments()
  }
})

async function saveForComment() {
  if (live.status.value !== "connected" || !(await live.save()))
    throw new Error("Save your edits before posting this comment.")
}

const { submit } = usePinSubmit({
  popover,
  draft: reviewDraft,
  page: () => (isApp.value ? page.value : undefined),
  shown: () => autoShot.value,
  restoreShot: annotations.attachShot,
  shotFor: (id) => annotations.shotFor(id),
  ready: () => !editing.value && Boolean(outbox.ready()),
  async prepare() {
    const open = popover.value
    if (!outbox.ready()) await outbox.writable()
    if (!editing.value || open !== popover.value) return
    await saveForComment()
    if (open !== popover.value || open?.type !== "new" || open.pending.kind !== "text") return
    const text = editorRef.value?.draftText()
    if (!text) throw new Error("The selected text is gone. Select it again before posting.")
    open.pending.selector = text.selector
    open.pending.quote = text.quote
    open.pending.quoteContext = text.quoteContext
  },
  addComment: (place, ...rest) => {
    const sending = state.addComment(place, ...rest)
    return place.changes ? annotations.sendMoves(sending) : sending
  },
  closed: () => send({ type: "clear-selection" }),
  sent: showSent,
  fail: async (reason) => {
    if (chatPick.value) return chatRef.value?.fail(reason)
    const box = popoverRef.value ?? (popover.value ? await until(popoverRef).toBeTruthy({ timeout: 5_000 }) : null)
    await box?.fail(reason)
  },
})

async function keepFocus() {
  await nextTick()
  if (document.activeElement && document.activeElement !== document.body) return
  if (listShown.value) {
    const panel = commentsRef.value ?? (await until(commentsRef).toBeTruthy({ timeout: 5_000 }))
    if (listShown.value && (!document.activeElement || document.activeElement === document.body)) panel?.focusComposer()
  } else reviewDock.value?.focusTrigger()
}

async function resolve(id: string, resolved: boolean) {
  popover.value = null
  await state.resolveComment(id, resolved)
  await keepFocus()
}

const canAccept = computed(() => drop.value.kind === "markdown" && drop.value.canEdit && !shownVersion.value)
const accepting = ref<string | null>(null)
async function accept(id: string) {
  if (accepting.value || detached.value.has(id)) return
  accepting.value = id
  try {
    if (!(await leaveText())) return
    if (await state.acceptSuggestion(id)) popover.value = null
  } finally {
    accepting.value = null
  }
  await keepFocus()
}

async function deleteRoot(id: string) {
  await state.removeComment(id)
  if (startedThreads.value.get(id) && !state.findComment(id)) {
    startedThreads.value.delete(id)
    if (threadTab.value === id) panelTab.value = "chat"
  }
}

async function removeComment(id: string) {
  popover.value = null
  await deleteRoot(id)
  await keepFocus()
}

function copyCommentLink(comment: DropComment) {
  const url = site ? site.link(link.value, comment) : `${link.value}?comment=${comment.n}`
  void copy(url, { announce: "Link to the comment copied" })
}
function copyCommentPrompt(comment: DropComment) {
  const item = waiting.value.find((thread) => thread.id === comment.id)
  if (!item) return notify.alert("This comment isn't waiting for an answer.")
  const url = site?.link(link.value, item) ?? feedbackUrl(drop.value, link.value, item)
  void copy(commentPrompt(url, item), { announce: "Prompt copied" })
}
async function copyCommentImage(comment: DropComment, url: string) {
  try {
    const png = $fetch<Blob>(url, { responseType: "blob" })
      .then((blob) => createImageBitmap(blob))
      .then((image) => highlightedScreenshot(image, comment))
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
    notify.done("Image copied")
  } catch (error) {
    reportClientError("copy", error)
    notify.alert("Couldn't copy the image")
  }
}
function changesLink(version: DropVersion) {
  const url = new URL(link.value)
  url.searchParams.set("changes", String(version.version))
  return url.href
}

const activityAt = ref<number>()
function openActivity(version?: number) {
  activityAt.value = version
  showDetails()
  const published = drop.value.versions.find((item) => item.version === version)
  if (published && shownVersion.value?.version !== published.version) void showVersion(published)
}
async function showThreads(ids: string[]) {
  const found = comments.value.filter((item) => ids.includes(item.id))
  if (found.length < 2) {
    if (found[0]) await focusComment(found[0])
    else showComments()
    return
  }
  popover.value = null
  activityScope.value = found.map((item) => item.id)
  commentsStatus.value = found.some((item) => !item.resolved) ? "open" : "resolved"
  showComments()
}
defineExpose({ openActivity })

function navigateSite(url?: URL, initial?: boolean) {
  if (initial && url) {
    site?.followInitialLocation(url)
    return
  }
  if (threadComment.value || url?.origin !== site?.address.value?.origin) hideComments()
  site?.select(url)
}

async function focusComment(
  comment: DropComment,
  { keepFocus: preserveFocus = false, inline = false, linkedReply = "" } = {},
) {
  if (editing.value && (comment.kind === "image" || comment.kind === "area") && !(await leaveText())) return
  if (site) {
    const target = sitePageUrl(drop.value.siteUrl, comment.page)
    if (target) {
      siteRef.value?.showPreview()
      site.select(target, comment)
    }
  }
  if (!inline && opensInChat(comment.id)) {
    const reply = comment.replies.find(({ id }) => id === linkedReply)
    void showMessage(reply?.id ?? comment.id)
  } else if (!inline) {
    popover.value = {
      type: "thread",
      id: comment.id,
      requestId: comment.requestId,
      x: 0,
      y: 0,
      keepFocus: preserveFocus,
    }
    showComments()
  }
  const opened = popover.value
  if (isApp.value && comment.page && comment.page !== page.value) {
    page.value = comment.page
    await nextTick()
    spotWait.stop()
    await until(ready)
      .toBe(true, { timeout: 5000 })
      .catch(() => {})
    if (awaitingSpot.value) spotWait.start()
  }
  if (comment.kind === "page") return
  if (editing.value) {
    await nextTick()
    if (!preserveFocus && popover.value === opened) editorRef.value?.reveal(comment.id)
    return
  }
  if (comment.at !== null && video.value) {
    await until(videoRef)
      .toBeTruthy({ timeout: 5000 })
      .catch(() => {})
    const still = await videoRef.value?.frameAt(comment.at).catch((error: unknown) => {
      reportClientError("video-frame", error, { drop: drop.value.id })
      return null
    })
    if (!still || popover.value !== opened) return
    showFrame(still)
    if (opened) popover.value = { ...opened }
    return
  }
  if (comment.pdfPage !== null && pdf.value) {
    await until(pdfRef)
      .toBeTruthy({ timeout: 5000 })
      .catch(() => {})
    const still = await pdfRef.value?.pageAt(comment.pdfPage).catch((error: unknown) => {
      reportClientError("pdf-page", error, { drop: drop.value.id })
      return null
    })
    if (!still || popover.value !== opened) return
    showPage(still)
    if (opened) popover.value = { ...opened }
    return
  }
  await nextTick()
  if (inline || opensInChat(comment.id)) {
    located.value = comment.id
    endLocation.start()
    visibility.flash(comment.id)
    await nextTick()
  }
  send({ type: "focus", id: comment.id, open: false })
}

function showPlace(comment: DropComment) {
  const shown = pinned.value.some(({ id }) => id === comment.id)
  if (shown && phone.value) closeComments()
  void focusComment(comment, { inline: shown })
}
const keepThreadFocus = computed(() => popover.value?.type === "thread" && popover.value.keepFocus)
async function openLinkedComment() {
  const n = Number(route.query.comment)
  if (!n || !hasComments.value) return
  if (activeComment.value?.n === n && (!inInbox.value || !textValue(route.query.reply))) return
  if (["markdown", "image", "html", "app"].includes(drop.value.kind))
    await until(ready)
      .toBe(true, { timeout: 10000 })
      .catch(() => {})
  const reply = textValue(route.query.reply) ?? ""
  const linked = () => comments.value.find((item) => item.n === n)
  await nextTick()
  if (!linked() || (reply && !linked()?.replies.some(({ id }) => id === reply))) {
    state.preferPrimaryComments()
    await state.comments.refresh({ dedupe: "cancel" })
  }
  if (Number(route.query.comment) !== n || (textValue(route.query.reply) ?? "") !== reply) return
  const comment = linked()
  if (!comment || (site && route.query.preview !== undefined && !site.address.value))
    return notify.say(`Comment #${n} isn't on this version`, { icon: COMMENT_ICON })
  if (!site) activityScope.value = [comment.id]
  commentsStatus.value = comment.resolved ? "resolved" : "open"
  void focusComment(comment, {
    keepFocus: inInbox.value,
    linkedReply: reply,
  })
}
onMounted(openLinkedComment)
watch(
  [() => (site || inInbox.value) && route.query.comment, () => inInbox.value && route.query.reply],
  openLinkedComment,
)
if (site)
  watch(comments, (current, previous) => {
    const n = Number(route.query.comment)
    if (n && current.some((item) => item.n === n) && !previous.some((item) => item.n === n)) void openLinkedComment()
  })

async function deleteDrop() {
  if (await remove(drop.value)) await navigateTo("/drops")
}

const moveTo = useMoveDialog()

const lifetime = useLifetime(() => drop.value)
const INK_CLASSES: Record<MarkColor, string> = {
  pink: "text-pink-500",
  amber: "text-amber-500",
  blue: "text-blue-600",
  green: "text-green-600",
}
const deviceSize = useDeviceSize()
const shownAt = computed(() => {
  const version = shownVersion.value?.version ?? drop.value.version
  return drop.value.versions.find((item) => item.version === version)?.createdAt ?? drop.value.updatedAt
})
usePaletteOffer("drop", dropPalette)
function dropPalette() {
  if (visitor.value) return null
  const title = drop.value.title
  if (trashed.value)
    return {
      groups: [
        {
          id: "actions",
          label: title,
          items: owner.value
            ? [{ label: "Restore", icon: "i-mingcute-back-2-line", onSelect: () => void restoreDrop() }]
            : [],
        },
      ],
    }
  const actions: CommandPaletteItem[] = [
    {
      label: "Share…",
      icon: SHARE_ICONS[drop.value.share],
      onSelect: usage.palette("share", () => openShare()),
    },
    { label: "Copy link", icon: "i-mingcute-link-line", kbds: ["L"], onSelect: () => copyLink("Link copied") },
    ...(canPin.value
      ? [
          drop.value.pinned
            ? { label: "Unpin", icon: "i-mingcute-pin-fill", onSelect: usage.palette("pin", () => togglePin()) }
            : { label: "Pin", icon: "i-mingcute-pin-line", onSelect: usage.palette("pin", () => togglePin()) },
        ]
      : []),
    ...(drop.value.url
      ? [
          {
            label: withComments.value ? "Download Markdown" : "Download original",
            icon: "i-mingcute-download-2-line",
            kbds: ["Shift+D"],
            onSelect: usage.palette("download", download),
          },
        ]
      : []),
    ...(copiesMarkdown.value
      ? [
          {
            label: "Copy as Markdown",
            icon: "i-mingcute-markdown-line",
            kbds: ["M"],
            onSelect: usage.palette("markdown", () => void copyMarkdown("Markdown copied")),
          },
        ]
      : []),
    ...(printsPdf.value ? [{ label: "Export as PDF", icon: "i-mingcute-pdf-line", onSelect: exportPdf }] : []),
    ...(slidev.value && contentOrigin.value && !lightbox.value && !shownVersion.value
      ? [{ label: "Present", icon: "i-mingcute-presentation-2-line", onSelect: usage.palette("present", present) }]
      : []),
    ...appLaunchActions.value,
    ...(presents.value && !slidev.value
      ? [
          {
            label: "Open in new window",
            icon: "i-mingcute-external-link-line",
            onSelect: usage.palette("window", openWindow),
          },
        ]
      : []),
    ...(owner.value
      ? [
          {
            label: "Move to folder",
            icon: "i-mingcute-new-folder-line",
            onSelect: () => void moveTo({ drop: drop.value }),
          },
        ]
      : []),
    ...(drop.value.canTrash
      ? [
          {
            label: "Move to Trash",
            icon: "i-mingcute-delete-2-line",
            onSelect: usage.palette("trash", () => void deleteDrop()),
          },
        ]
      : []),
  ]

  const reviewing = hasComments.value && !marking.value
  const listOpen = listShown.value && !popover.value
  const commenting: CommandPaletteItem[] = reviewing
    ? [
        ...(canUseCommentMode.value
          ? [
              {
                label: "Comment mode",
                description: "Click or drag on the page to comment there",
                icon: COMMENT_ICON,
                kbds: ["C"],
                active: commentMode.value,
                onSelect: usage.palette("comments", toggleCommentMode),
              },
            ]
          : []),
        {
          label: "All comments",
          icon: "i-mingcute-list-check-line",
          kbds: canUseCommentMode.value ? undefined : ["C"],
          active: listOpen,
          onSelect: usage.palette("list", toggleAllComments),
        },
        ...(canCommentOnPage.value
          ? [
              {
                label: "Comment on this item",
                icon: "i-mingcute-file-line",
                onSelect: usage.palette("page", () => void commentOnPage()),
              },
            ]
          : []),
        ...(canMarkArea.value
          ? [
              {
                label: "Comment on an area",
                icon: "i-mingcute-focus-square-line",
                kbds: ["R"],
                onSelect: usage.palette("area", toggleCommentArea),
              },
            ]
          : []),
        ...(hasPageComments.value || (!lightbox.value && !shownVersion.value && framed.value && pinned.value.length > 0)
          ? [
              {
                label: "Hide comments",
                icon: overlays.pins ? "i-mingcute-eye-line" : "i-mingcute-eye-close-line",
                active: !overlays.pins,
                onSelect: usage.palette("pins", () => toggleOverlay("pins")),
              },
            ]
          : []),
      ]
    : []

  const chat: CommandPaletteItem[] =
    chatAvailable.value && !trashed.value
      ? [
          {
            label: "Chat",
            icon: "i-mingcute-chat-1-line",
            active: chatShown.value,
            onSelect: usage.palette("agent", toggleChat),
          },
        ]
      : []

  const marker: CommandPaletteItem[] =
    hasComments.value && canMark.value && !lightbox.value
      ? [
          // SAFETY: MARK_TIPS is a literal object whose keys are MarkTip; Object.entries widens them to string.
          ...(Object.entries(MARK_TIPS) as [MarkTip, (typeof MARK_TIPS)[MarkTip]][]).map(([id, tip]) => ({
            label: tip.label,
            icon: tip.icon,
            kbds: [tip.key],
            active: marking.value && pen.tip === id,
            onSelect: usage.palette("mark", () => annotations.mark(id)),
          })),
          ...(marking.value
            ? [
                ...Object.entries(INK_CLASSES).map(([name, ink]) => ({
                  label: `${name.charAt(0).toUpperCase()}${name.slice(1)} ink`,
                  icon: "i-mingcute-round-fill",
                  ui: { itemLeadingIcon: ink },
                  active: pen.color === name,
                  // SAFETY: INK_CLASSES is keyed by MarkColor; Object.entries widens its keys to string.
                  onSelect: () => colorMark(name as MarkColor),
                })),
                {
                  label: "Smaller",
                  icon: "i-mingcute-minimize-line",
                  kbds: ["["],
                  onSelect: () => annotations.resize(-1),
                },
                {
                  label: "Larger",
                  icon: "i-mingcute-fullscreen-line",
                  kbds: ["]"],
                  onSelect: () => annotations.resize(1),
                },
                { label: "Undo", icon: "i-mingcute-back-line", kbds: ["meta", "z"], onSelect: undoMark },
                {
                  label: "Done",
                  description: "Send the snapshot and its strokes as a comment",
                  icon: "i-mingcute-check-line",
                  kbds: ["enter"],
                  disabled: !annotations.marks.value || annotations.finishing.value,
                  onSelect: finishMark,
                },
              ]
            : []),
        ]
      : []

  const tooled = hasComments.value && !marking.value && !lightbox.value && !shownVersion.value
  const views: CommandPaletteItem[] = [
    ...(tool.value !== "browse"
      ? [{ label: "Browse", icon: "i-mingcute-cursor-3-line", kbds: ["V"], onSelect: () => (tool.value = "browse") }]
      : []),
    ...(tooled && previewTools.value.length
      ? [
          {
            label: "Measure",
            icon: "i-mingcute-aiming-2-line",
            kbds: ["S"],
            active: tool.value === "measure",
            onSelect: usage.palette("measure", () => setTool("measure")),
          },
        ]
      : []),
    ...(tooled && canMove.value
      ? [
          {
            label: "Design mode",
            description: "Move, restyle and reword the page, then send that as a comment",
            icon: "i-mingcute-pencil-ruler-line",
            kbds: ["M"],
            active: moving.value,
            onSelect: usage.palette("rearrange", () => setTool("move")),
          },
          ...(moving.value
            ? [
                {
                  label: "Undo",
                  icon: "i-mingcute-back-line",
                  kbds: ["meta", "z"],
                  disabled: !annotations.moves.undo,
                  onSelect: () => stepMove("undo"),
                },
                {
                  label: "Redo",
                  icon: "i-mingcute-forward-line",
                  kbds: ["meta", "shift", "z"],
                  disabled: !annotations.moves.redo,
                  onSelect: () => stepMove("redo"),
                },
                {
                  label: "Send design",
                  description: "Send the before and after as a comment",
                  icon: "i-mingcute-comment-line",
                  kbds: ["meta", "enter"],
                  disabled: !annotations.moves.undo || annotations.finishing.value,
                  onSelect: finishMove,
                },
              ]
            : []),
          ...(annotations.moves.undo
            ? [
                {
                  label: "Reset design",
                  description: "Put the page back as published",
                  icon: "i-mingcute-refresh-anticlockwise-1-line",
                  disabled: annotations.finishing.value,
                  onSelect: () => void resetDesign(),
                },
              ]
            : []),
        ]
      : []),
    ...(tooled && measurable.value
      ? [
          {
            label: "Rulers and guides",
            icon: "i-mingcute-ruler-line",
            kbds: ["U"],
            active: overlays.rulers,
            onSelect: usage.palette("rulers", () => toggleOverlay("rulers")),
          },
        ]
      : []),
    ...(tooled && inspectsPage.value
      ? [
          {
            label: "X-ray",
            icon: "i-mingcute-layout-grid-line",
            kbds: ["X"],
            active: overlays.xray,
            onSelect: usage.palette("xray", () => toggleOverlay("xray")),
          },
        ]
      : []),
    ...(tooled && (sizable.value || siteRef.value?.canDraw)
      ? [
          {
            label: "Device mode",
            icon: "i-mingcute-device-line",
            active: deviceSize.value.on,
            onSelect: usage.palette(
              "device",
              () => (deviceSize.value = { ...deviceSize.value, on: !deviceSize.value.on }),
            ),
          },
        ]
      : []),
    ...(phone.value
      ? []
      : [
          {
            label: "Zen mode",
            description: "Hide the outline and fold the pill to a handle",
            icon: "i-mingcute-zazen-line",
            kbds: ["Z"],
            active: zen.value,
            onSelect: usage.palette("zen", toggleZen),
          },
        ]),
    ...(widens.value
      ? widths.map((width) => ({
          label: width.label,
          suffix: "Reading width",
          icon: "i-mingcute-text-line",
          kbds: ["W"],
          active: docWidth.value === width.value,
          onSelect: usage.palette("width", () => (docWidth.value = width.value)),
        }))
      : []),
    ...(presence.people.value.length
      ? [
          {
            label: "Show cursors",
            icon: "i-mingcute-cursor-2-line",
            active: presence.showCursors.value,
            onSelect: () => (presence.showCursors.value = !presence.showCursors.value),
          },
        ]
      : []),
    {
      label: "Activity",
      suffix: `v${shownVersion.value?.version ?? drop.value.version} · ${timeAgo(shownAt.value, now.value)}`,
      icon: "i-mingcute-history-line",
      kbds: canvasShown.value ? undefined : ["H"],
      onSelect: usage.palette("details", showDetails),
    },
    {
      label: "Details",
      suffix: `dropped ${timeAgo(drop.value.createdAt, now.value)}`,
      icon: "i-mingcute-information-line",
      onSelect: usage.palette("details", () => (panelTools.value ? openSidebar("details") : showDetails())),
    },
  ]

  const folder = lifetime.folder.value
  const lifetimes: CommandPaletteItem[] =
    owner.value && lifetime.choosable.value
      ? [
          ...lifetime.choices.value.map((choice) => ({
            label: choice.label,
            suffix: folder ? `Lifetime of ${folder.title}` : "Lifetime",
            icon: "i-mingcute-time-line",
            active: choice.on,
            disabled: choice.disabled,
            onSelect: choice.select,
          })),
          ...(lifetime.reset.value
            ? [
                {
                  label: lifetime.reset.value.label,
                  suffix: folder ? `Lifetime of ${folder.title}` : "Lifetime",
                  icon: "i-mingcute-refresh-2-line",
                  disabled: lifetime.reset.value.disabled,
                  onSelect: lifetime.reset.value.select,
                },
              ]
            : []),
        ]
      : []

  const prototype = variants.value && !lightbox.value && !shownVersion.value ? variants.value : null
  const camera: CommandPaletteItem[] = prototype
    ? prototype.canvas
      ? [
          {
            label: "Move",
            icon: "i-mingcute-cursor-3-line",
            kbds: ["V"],
            active: (prototype.tool ?? "move") === "move",
            onSelect: () => canvasTool("move"),
          },
          {
            label: "Hand",
            icon: "i-mingcute-hand-line",
            kbds: ["H"],
            active: prototype.tool === "hand",
            onSelect: () => canvasTool("hand"),
          },
          { label: "Zoom out", icon: "i-mingcute-zoom-out-line", kbds: ["−"], onSelect: () => picker("zoom-out") },
          { label: "Zoom in", icon: "i-mingcute-zoom-in-line", kbds: ["+"], onSelect: () => picker("zoom-in") },
          { label: "Fit", icon: "i-mingcute-fullscreen-2-line", kbds: ["shift", "1"], onSelect: () => picker("fit") },
          { label: "Reset zoom", icon: "i-mingcute-refresh-2-line", kbds: ["0"], onSelect: () => picker("reset") },
          { label: "Reset layout", icon: "i-mingcute-layout-grid-line", onSelect: () => picker("layout") },
        ]
      : [
          { label: "Previous item", icon: "i-mingcute-left-line", kbds: ["←"], onSelect: () => picker("prev") },
          { label: "Next item", icon: "i-mingcute-right-line", kbds: ["→"], onSelect: () => picker("next") },
          { label: "Canvas", icon: "i-mingcute-grid-line", kbds: ["Esc"], onSelect: () => picker("canvas") },
        ]
    : []
  const prototypeItems: CommandPaletteItem[] = (prototype?.variants ?? []).map((variant, index) => ({
    label: variant.label || variant.id || `Item ${index + 1}`,
    suffix: variant.note || undefined,
    icon: "i-mingcute-layout-line",
    kbds: index < 9 ? [String(index + 1)] : undefined,
    active: !prototype?.canvas && prototype?.current === index,
    onSelect: () => picker("show", index),
  }))
  const images: CommandPaletteItem[] = galleryShown.value
    ? [
        {
          label: "Previous image",
          icon: "i-mingcute-left-line",
          kbds: ["←"],
          disabled: galleryAt.value <= 0,
          onSelect: () => gallery.step(-1),
        },
        {
          label: "Next image",
          icon: "i-mingcute-right-line",
          kbds: ["→"],
          disabled: galleryAt.value >= galleryItems.value.length - 1,
          onSelect: () => gallery.step(1),
        },
      ]
    : []
  const links: CommandPaletteItem[] = (drop.value.resources ?? []).map((resource) => ({
    label: `Open ${resourceLabel(resource)}`,
    icon: "i-mingcute-arrow-right-up-line",
    to: resource.url,
    target: "_blank",
  }))

  return {
    groups: [
      { id: "actions", label: title, items: actions },
      { id: "comments", label: "Comments", items: [...commenting, ...chat] },
      { id: "marker", label: "Marker", items: marker },
      { id: "view", label: "View", items: views },
      { id: "lifetime", label: "Lifetime", items: lifetimes },
      { id: "prototype", label: "Prototype", items: camera },
      { id: "prototype-items", label: "Prototype items", items: prototypeItems },
      { id: "images", label: "Images in this folder", items: images },
      { id: "links", label: "Links", items: links },
    ],
  }
}

const sameFrame = (comment: DropComment, at: number | undefined, pdfPage: number | undefined) =>
  (at === undefined ? comment.at === null : comment.at !== null && Math.abs(comment.at - at) < 0.05) &&
  (comment.pdfPage ?? undefined) === pdfPage
const imageComments = computed(() =>
  lightbox.value
    ? pageComments.value.filter(
        (comment) =>
          comment.kind !== "text" &&
          comment.selector === lightbox.value!.selector &&
          (!comment.imageKey || comment.imageKey === lightbox.value!.imageKey) &&
          sameFrame(comment, lightbox.value!.at, lightbox.value!.pdfPage) &&
          !outdated.value.has(comment.id),
      )
    : [],
)

const videoRef = useTemplateRef<{ frameAt: (at?: number) => Promise<VideoFrame | null> }>("videoRef")
const frameComments = computed(() => (video.value ? pageComments.value.filter((comment) => comment.at !== null) : []))
watchSyncEffect((onCleanup) => {
  const frame = lightbox.value
  if (frame?.at !== undefined) onCleanup(() => URL.revokeObjectURL(frame.src))
})
function showFrame(still: VideoFrame) {
  lightbox.value = {
    src: URL.createObjectURL(still.file),
    alt: `Frame at ${clock(still.at)}`,
    selector: "video",
    label: `the frame at ${clock(still.at)}`,
    at: still.at,
    file: still.file,
    from: still.rect,
  }
}
const pdfRef = useTemplateRef<{ pageAt: (page?: number) => Promise<PdfPage | null> }>("pdfRef")
const pdfComments = computed(() =>
  pdf.value
    ? pinned.value.filter(
        (comment) => comment.pdfPage !== null && (overlays.pins || shownWhileHidden.value.includes(comment.id)),
      )
    : [],
)
function showPage(still: PdfPage) {
  lightbox.value = {
    src: still.src,
    alt: `Page ${still.page}`,
    selector: "pdf",
    label: `page ${still.page}`,
    pdfPage: still.page,
    file: still.file,
    from: still.rect,
  }
}
const panelComments = computed(() => (lightbox.value ? imageComments.value : comments.value))
const seenList = computed(() => {
  if (!me.value || (popover.value?.type === "new" && !chatPick.value)) return null
  const selected = popover.value?.type === "thread" ? popover.value.id : null
  if (lightbox.value) {
    if (!selected || !pinThread.value || !imageComments.value.some((comment) => comment.id === selected)) return null
  } else if (!listShown.value && !(commentsRef.value && reviewLayout.value?.commentsPlaced)) return null
  if (!selected && commentsRef.value?.showsDrop === false) return null
  return messagesToMark(selected)
})
function messagesToMark(selected: string | null) {
  return publishedComments.value.flatMap((comment) => {
    if (selected ? comment.id !== selected : activityScope.value && !activityScope.value.includes(comment.id)) return []
    if (!selected && comment.resolved !== (commentsStatus.value === "resolved")) return []
    if (drop.value.kind !== "site" && comment.version > drop.value.version) return []
    return [
      ...(comment.mine && !comment.agent ? [] : [comment.messageId]),
      ...(selected
        ? comment.replies.flatMap((reply) => {
            return reply.mine && !reply.agent ? [] : [reply.id]
          })
        : []),
    ]
  })
}
watch(seenList, (messages, previous) => {
  if (!messages || JSON.stringify(messages) === JSON.stringify(previous)) return
  markSeen(messages)
})
function markSeen(messages: string[]) {
  if (!messages.length) return
  const { id, version } = drop.value
  const removed = messages.filter((message) => unreadMessages.value.has(message))
  unreadMessages.value = new Set([...unreadMessages.value].filter((message) => !messages.includes(message)))
  void $fetch(`/api/drops/${id}/seen`, { method: "PUT", body: { messages } })
    .then(() => {
      const current = state.drop.data.value
      return current?.id === id && current.version === version ? refreshUnseen() : undefined
    })
    .catch(() => {
      const current = state.drop.data.value
      if (current?.id === id && current.version === version && removed.length)
        unreadMessages.value = new Set([...unreadMessages.value, ...removed])
    })
}
const visibleUnseen = computed(() => {
  if (!site?.address.value || !unreadMessages.value.size) return unseen.value
  const messages = publishedComments.value.flatMap((item) => [item.messageId, ...item.replies.map((reply) => reply.id)])
  return messages.filter((id) => unreadMessages.value.has(id)).length
})
const delivery = computed(() =>
  panelDelivery(panelComments.value, outbox.entries.value, outbox.clock(second.value.getTime())),
)
const deliveryCount = computed(() =>
  delivery.value.count || outbox.heldIds.value.length || recovery.open.value
    ? outbox.entries.value.length + outbox.heldIds.value.length
    : 0,
)
const recoveryCount = computed(() => delivery.value.unlisted.length + outbox.heldIds.value.length)
const unlistedHere = computed(() => delivery.value.unlisted.some((entry) => dropOf(entry) === drop.value.id))
const siteFields = provideSiteCommentFields(
  () => drop.value,
  () => site?.address.value?.origin,
)
provideGitHubComments({
  dropId: () => drop.value.id,
  linked: () => Boolean(githubReview.value) && !trashed.value,
  preview: () => {
    const review = githubReview.value
    return review && "preview" in review && typeof review.preview === "string" ? review.preview : undefined
  },
  subject: () => commentSubject(drop.value),
})
const { canResolve } = provideDropComments({
  removeComment: deleteRoot,
  prepareComment: () => (editing.value ? saveForComment() : undefined),
  fields: siteFields,
  source: () => panelComments.value,
  scope: () => activityScope.value,
  page: () => (isApp.value ? page.value : site?.page.value),
  currentBuild: site?.currentBuild,
})
const threadComment = computed(() => {
  const open = popover.value
  return open?.type === "thread" ? comments.value.find((comment) => comment.id === open.id) : undefined
})
watch(comments, (listed) => {
  const shown = threadTab.value
  for (const [id, requestId] of startedThreads.value) {
    if (!requestId) continue
    const landed = landedId(id, requestId, listed)
    if (!landed) continue
    reviewDraft.moveThread(id, landed)
    const draft = threadChats.get(id)?.snapshot() ?? arrivingDrafts.get(id)
    threadChats.delete(id)
    arrivingDrafts.delete(id)
    startedThreads.value.delete(id)
    startedThreads.value.set(landed, undefined)
    if (shown === id) panelTab.value = `thread:${landed}`
    if (draft) arrivingDrafts.set(landed, draft)
  }
  if (
    shown &&
    threadTab.value === shown &&
    !startedThreads.value.get(shown) &&
    !listed.some((comment) => comment.id === shown)
  )
    panelTab.value = "chat"
  const open = popover.value
  if (open?.type !== "thread") return
  const id = landedId(open.id, open.requestId, listed)
  if (!id) return
  if (threadPlace.value?.id === open.id) threadPlace.value = { ...threadPlace.value, id }
  popover.value = { ...open, id }
})
const awaitingSpot = ref(false)
const spotWait = useTimeoutFn(
  () => {
    awaitingSpot.value = false
    if (!pinThread.value && popover.value?.type === "thread") dockedThread.value = popover.value.id
  },
  300,
  { immediate: false },
)
watch(
  () => (popover.value?.type === "thread" ? popover.value.id : null),
  (id) => {
    spotWait.stop()
    dockedThread.value = null
    awaitingSpot.value = Boolean(id && !lightbox.value && !siteRef.value && threadComment.value?.kind !== "page")
    if (awaitingSpot.value) spotWait.start()
  },
)
watch(pinThread, (shown) => shown && (awaitingSpot.value = false))

const reviewing = computed(
  () =>
    editing.value ||
    tool.value !== "browse" ||
    commentMode.value ||
    reviewOpen.value ||
    commentsOpen.value ||
    Boolean(popover.value) ||
    awaitingSpot.value ||
    Boolean(siteRef.value?.pending) ||
    shareOpen.value ||
    (recovery.open.value && recovery.docked.value) ||
    moreOpen.value ||
    detailsPop.value ||
    editNoteOpen.value ||
    Boolean(shownVersion.value) ||
    Boolean(lightbox.value),
)
const dockOpen = computed(() => commentsOpen.value && !trashed.value && !floating.value && !awaitingSpot.value)
const sideReview = computed(() => !trashed.value && !lightbox.value && githubReview.value)
const sidePanel = computed(
  () => Boolean(sideReview.value) || (chatAvailable.value && !trashed.value && !lightbox.value),
)
const reviewTab = computed(() => {
  if (!sidePanel.value) return null
  if (reviewOpen.value) return reviewView.value
  return dockOpen.value && (!popover.value || chatPick.value) && !siteRef.value?.pending ? panelTab.value : null
})
const shortcutsOpen = useShortcutsOpen()
const shortcutsPanel = useShortcutsPanel({
  available: () => sidePanel.value && !phone.value && !marking.value && !moving.value,
  shown: () => reviewTab.value === "shortcuts",
  show: () => openSidebar("shortcuts"),
  remember: () => {
    const view = reviewOpen.value ? reviewView.value : null
    const tab = dockOpen.value ? panelTab.value : null
    return async () => {
      if (marking.value || moving.value) {
        if (panelTab.value === "shortcuts") commentsOpen.value = false
        return
      }
      if (view) await showReview(view)
      else if (tab) showPanel(tab)
      else closeComments()
      await nextTick()
      reviewLayout.value?.closeTab("shortcuts")
    }
  },
})
const shortcutOwners = computed(() => {
  const owners = new Map<string, string>()
  for (const { id, item } of pillActions.value.actions) {
    const key = pillLayout.value.shortcuts?.[id]
    if (key && item.run && !owners.has(key)) owners.set(key, id)
  }
  return owners
})
function pillKey(id: string, fallback = false) {
  return effectivePillKeys(pillActions.value.actions, id, fallback, shortcutOwners.value)
}
const shortcutGroups = computed(() =>
  dropShortcuts(
    {
      always: true,
      signedIn: Boolean(me.value),
      inbox: Boolean(inboxStep),
      comments: pillKey("comments"),
      area: canMarkArea.value && !editing.value,
      mark: pillKey("mark"),
      chat: chatAvailable.value,
      mention: chatAvailable.value && Boolean(me.value),
      details: pillKey("details"),
      panelDetails: panelTools.value,
      more: !panelTools.value,
      width: pillKey("width"),
      rulers: pillKey("rulers"),
      measure: pillKey("measure"),
      xray: pillKey("xray"),
      rearrange: pillKey("rearrange"),
      draft: pillKey("draft"),
      markdown: pillKey("markdown", copiesMarkdown.value && !canMove.value),
      download: pillKey("download", Boolean(drop.value.url)),
      folder: folderShown.value && folderItems.value.length > 1,
      folderList: folderShown.value,
      zen: pillKey("zen"),
      editing: editing.value,
    },
    [...shortcutOwners.value.keys()],
    customizeRows.value.flatMap(({ id, label, kbd }) =>
      kbd && shortcutOwners.value.get(kbd) === id ? [{ label, keys: [kbd] }] : [],
    ),
  ),
)
watch(sideReview, (available) => {
  if (!available) reviewOpen.value = false
})
onMounted(() =>
  watch(
    () => route.query.review === "1" && route.path === dropPath(drop.value) && !!sideReview.value,
    (requested) => {
      if (!requested) return
      void setQuery({ review: undefined })
      void showReview()
    },
    { immediate: true },
  ),
)
const wholePage = computed(() => pageComments.value.filter((comment) => comment.kind === "page" && needsLook(comment)))
const pageTabShown = computed(
  () =>
    hasComments.value &&
    drop.value.kind !== "board" &&
    annotationsEnabled.value &&
    !lightbox.value &&
    !shownVersion.value,
)
const hasPageComments = computed(() => pageTabShown.value && wholePage.value.length > 0)
const pillNeeded = computed(() => reviewing.value || Boolean(variants.value && !lightbox.value && !shownVersion.value))
const pillFolded = computed(() => zenOn.value && !pillNeeded.value)
const commentTrack = computed(() => hasComments.value && !trashed.value && !marking.value)
watchEffect(() => {
  recovery.docked.value = Boolean(
    commentTrack.value &&
    !pillAway.value &&
    deliveryCount.value &&
    (!pillFolded.value || peek.value) &&
    !siteRef.value?.capturing,
  )
})
onScopeDispose(() => (recovery.docked.value = false))
const boardRevision = ref<number>()
const boardReadyToDecide = ref(false)
function applyBoardRevision(revision: number | null) {
  boardReadyToDecide.value = revision !== null
  if (revision !== null) boardRevision.value = revision
}
watch(
  [() => drop.value.id, () => drop.value.version],
  () => {
    boardRevision.value = undefined
    boardReadyToDecide.value = false
  },
  { flush: "sync" },
)
const decisions = computed(() =>
  drop.value.decisions?.length && !writing.value && !trashed.value && !older.value ? drop.value.decisions : null,
)
const decisionsAskedAt = computed(
  () =>
    drop.value.decisionsRevisedAt ??
    drop.value.versions.find(({ version }) => version === drop.value.version)?.createdAt ??
    drop.value.updatedAt,
)
const decisionsRevision = computed(() =>
  drop.value.kind === "board" && boardRevision.value !== undefined
    ? boardRevision.value
    : drop.value.decisionsRevisedAt,
)
const currentPicks = computed(() =>
  (drop.value.decisions ?? []).map((decision) => {
    const pick = standingPick(decision, drop.value.version)
    if (drop.value.kind !== "board" || !pick) return pick
    if (pick.version !== drop.value.version || !boardReadyToDecide.value || pick.at < (boardRevision.value ?? 0))
      return null
    return pick
  }),
)
const currentThreads = computed(() => (drop.value.decisions ?? []).map((decision) => decision.thread ?? []))
const currentVotes = computed(() => (drop.value.decisions ?? []).map((decision) => decision.votes))
const currentResolutions = computed(() => (drop.value.decisions ?? []).map((decision) => decision.resolved))
const decisionCollapsed = ref(false)
watch(decisionCollapsed, (folded) => !folded && pageTab.value?.close())
watch(phone, (small) => small && (decisionCollapsed.value = true))
const answered = computed(() => currentPicks.value.every(Boolean))
function expandPageTab() {
  if (commentsOpen.value) hideComments()
  decisionCollapsed.value = true
}
const shownQuestion = ref(0)
const questionOpened = ref(false)
watch([decisionCollapsed, shownQuestion], () => (questionOpened.value = true), { flush: "sync" })
watch(
  () => drop.value.id,
  () => {
    decisionCollapsed.value = phone.value
    shownQuestion.value = currentPicks.value.indexOf(null)
    questionOpened.value = false
  },
  { immediate: true },
)
const deciding = ref(false)
watch([detailRefreshPending, deciding, annotations.designUnsent], ([pending, saving, unsent]) => {
  if (!pending || saving || unsent) return
  detailRefreshPending.value = false
  void state.drop.refresh()
})
const inlineQuestion = ref<string | null>(null)
watch(
  decisionCollapsed,
  (folded) => {
    if (!folded) inlineQuestion.value = null
  },
  { flush: "sync" },
)
function nextOpen(from: number) {
  const picks = currentPicks.value
  for (let step = 1; step <= picks.length; step++)
    if (!picks[(from + step) % picks.length]) return (from + step) % picks.length
  return -1
}
type SeenAnswer = {
  pick: DropPick | null
  votes?: DropPick[]
  thread: DropPickMessage[]
  resolved?: DropThreadResolution | null
}

function setAnswer(
  current: typeof drop.value,
  revision: number | undefined,
  id: string,
  answer: SeenAnswer,
  settled?: { optimistic: typeof drop.value | undefined },
) {
  const shown = state.drop.data.value
  if (
    shown?.id !== current.id ||
    shown.version !== current.version ||
    decisionsRevision.value !== revision ||
    !shown.decisions
  )
    return
  const next = {
    ...shown,
    decisions: shown.decisions.map((item) =>
      item.id === id
        ? {
            ...item,
            ...answer,
            votes: answer.votes,
            resolved: answer.resolved === undefined ? item.resolved : (answer.resolved ?? undefined),
          }
        : item,
    ),
  }
  state.drop.data.value = settled ? carryPrefetched(shown === settled.optimistic ? current : shown, next) : next
  return state.drop.data.value
}

const inboxDelivery = useInboxDelivery()
function deferLatest(id: string) {
  if (drop.value.id !== id || !annotations.designUnsent.value || route.query.v) return false
  detailRefreshPending.value = true
  return true
}
inboxDelivery.deferLatest.add(deferLatest)
onScopeDispose(() => inboxDelivery.deferLatest.delete(deferLatest))
const draftScope = computed(() =>
  me.value && inboxStep ? `decision:${drop.value.id}:${drop.value.version}:${decisionsRevision.value ?? 0}` : undefined,
)
const pendingImages = new Map<string, string[]>()
function releaseImages(id: string) {
  for (const url of pendingImages.get(id) ?? []) URL.revokeObjectURL(url)
  pendingImages.delete(id)
}
inboxDelivery.onHeldDecision(async ({ dropId, v, revision, question }) => {
  const current = drop.value
  const previous = current.decisions?.find((item) => item.id === question)
  if (!previous || current.id !== dropId || current.version !== v || decisionsRevision.value !== revision) return
  try {
    const saved = await $fetch<DropDetail>(`/api/drops/${dropId}`, {
      query: { v, prefetch: 1, omit: "content,html" },
    })
    const answer = saved.decisions?.find((item) => item.id === question)
    if (!answer || saved.version !== v || !state.drop.data.value?.decisions?.includes(previous)) return
    const { pick, votes, thread, resolved } = answer
    setAnswer(current, revision, question, { pick, votes, thread, resolved: resolved ?? null }, { optimistic: current })
  } catch {
    detailRefreshPending.value = true
  }
})
watch(
  () => drop.value.decisions,
  (items) => {
    const used = new Set(
      items?.flatMap(({ pick, thread, votes }) =>
        [pick, ...thread, ...(votes ?? [])].flatMap((entry) => entry?.images?.map((image) => image.url) ?? []),
      ),
    )
    for (const [id, urls] of pendingImages) if (!urls.some((url) => used.has(url))) releaseImages(id)
  },
  { flush: "post" },
)
onScopeDispose(() => {
  for (const id of pendingImages.keys()) releaseImages(id)
})

async function decide(
  index: number,
  value: DecisionAnswer | null,
  onSaved?: (saved: boolean) => void,
  draft?: DraftRecord,
) {
  const current = drop.value
  const made = decisions.value?.[index]
  if (!made || !canDecide.value || deciding.value) return onSaved?.(false)
  deciding.value = true
  const before = currentPicks.value[index] ?? null
  const report = inboxAnswer
  const revision = decisionsRevision.value
  const query = { v: current.version, revision }
  const threadBefore = made.thread ?? []
  let optimisticDetail: typeof drop.value | undefined
  const set = (answer: SeenAnswer, settled = false) => {
    const next = setAnswer(current, revision, made.id, answer, settled ? { optimistic: optimisticDetail } : undefined)
    if (!settled) optimisticDetail = next
  }
  const pending: DropPickMessage | null =
    value?.message && (value.text || value.files?.length)
      ? {
          id: `pending-${Date.now()}`,
          body: value.text ?? "",
          ...(value.files?.length
            ? {
                images: value.files.map((file, at) => ({
                  id: `pending-${at}`,
                  filename: file.name,
                  contentType: file.type,
                  size: file.size,
                  url: URL.createObjectURL(file),
                })),
              }
            : {}),
          by: me.value?.name ?? null,
          agent: null,
          version: current.version,
          at: Date.now(),
          editedAt: null,
          mine: true,
          replyTo: value.replyTo,
        }
      : null
  const inline = inlineQuestion.value === made.id
  const picked = value?.options.some((option) => !before?.choices.some((choice) => choice.option === option))
  const submitted =
    value &&
    !made.multiple &&
    (value.message ? !before && value.text?.trim() : picked || (inline && value.text?.trim()))
  let advanced: number | undefined
  const typed = decisionRef.value?.draftOf(index)
  try {
    if (value === null) {
      const cleared = optimisticAnswer(made, null, current.isOwner)
      set({
        ...cleared,
        resolved:
          !made.resolved || made.decide || current.isOwner
            ? (made.resolved ?? null)
            : cleared.thread.length
              ? { at: made.resolved.at, by: null, agent: null }
              : null,
      })
      if (draftScope.value) {
        await inboxDelivery.enqueue(`decision:${current.id}:${made.id}`, {
          kind: "decision",
          dropId: current.id,
          v: current.version,
          revision,
          question: made.id,
          answer: null,
        })
        report?.()
        return onSaved?.(true)
      }
      const { pick, votes, thread, resolved } = await $fetch<SeenAnswer>(`/api/drops/${current.id}/decision`, {
        method: "DELETE",
        query: { ...query, question: made.id },
      })
      set({ pick, votes, thread, resolved }, true)
    } else {
      const kept = value.message ? { ...value, text: value.text ?? before?.text, files: undefined } : value
      const optimistic =
        kept.options.length || kept.text || kept.images?.length || kept.files?.length
          ? pickFrom(made, kept, current.version, me.value?.name ?? null, before)
          : null
      if (optimistic && current.kind === "board") optimistic.at = revision ?? 0
      const reopened = pending ? { resolved: null } : {}
      set({
        ...optimisticAnswer(
          made,
          optimistic ?? made.pick,
          current.isOwner,
          pending ? [...threadBefore, pending] : threadBefore,
        ),
        ...reopened,
      })
      if (submitted && (inline || shownQuestion.value === index || decisions.value?.length === 1)) {
        if (inline) decisionRef.value?.setDraft(index, "")
        const next = nextOpen(index)
        advanced = next === index ? -1 : next
        shownQuestion.value = advanced
        if (inline) inlineQuestion.value = decisions.value?.[advanced]?.id ?? null
        else if (advanced < 0 && decisions.value?.length === 1 && !inboxStep) decisionCollapsed.value = true
      }
      if (draftScope.value) {
        const id = await inboxDelivery.enqueue(
          `decision:${current.id}:${made.id}`,
          {
            kind: "decision",
            dropId: current.id,
            v: current.version,
            revision,
            seen: await questionSeal(made),
            question: made.id,
            answer: {
              ...value,
              options: [...value.options],
              mentions: value.mentions && [...value.mentions],
              images: value.images && [...value.images],
              files: value.files && [...value.files],
            },
          },
          draft,
        )
        pendingImages.set(
          id,
          [...(optimistic?.images ?? []), ...(pending?.images ?? [])]
            .filter((image) => image.id.startsWith("pending-"))
            .map((image) => image.url),
        )
        report?.(optimistic ? id : undefined)
        return onSaved?.(true)
      }
      const { files = [], ...fields } = value
      const data = { question: made.id, ...fields }
      let body: FormData | typeof data = data
      if (files.length) {
        body = new FormData()
        body.set("data", JSON.stringify(data))
        for (const file of files) body.append("image", file)
      }
      try {
        const { message, pick, votes, thread, resolved, ...saved } = await $fetch<
          DropPick & { message?: DropPickMessage } & Partial<SeenAnswer>
        >(`/api/drops/${current.id}/decision`, {
          method: "PUT",
          query: { ...query, seen: await questionSeal(made) },
          body,
        })
        set(
          {
            pick: pick === undefined ? saved : pick,
            votes,
            thread: thread ?? (message ? [...threadBefore, message] : threadBefore),
            ...reopened,
            ...(resolved !== undefined ? { resolved } : {}),
          },
          true,
        )
      } finally {
        for (const image of [...(optimistic?.images ?? []), ...(pending?.images ?? [])])
          if (image.id.startsWith("pending-")) URL.revokeObjectURL(image.url)
      }
    }
  } catch (error) {
    set({ pick: made.pick, votes: made.votes, thread: threadBefore, resolved: made.resolved ?? null }, true)
    if (
      advanced !== undefined &&
      drop.value.id === current.id &&
      drop.value.version === current.version &&
      decisionsRevision.value === revision
    ) {
      if (inline && typed && !decisionRef.value?.draftOf(index)) decisionRef.value?.setDraft(index, typed)
      if (shownQuestion.value === advanced) {
        shownQuestion.value = index
        if (inline) inlineQuestion.value = made.id
        decisionCollapsed.value = inline
      }
    }
    notify.fail(value === null ? "Couldn't clear your answer" : "Couldn't save your answer", error)
    if (httpStatus(error) === 409) detailRefreshPending.value = true
    return onSaved?.(false)
  } finally {
    deciding.value = false
  }
  onSaved?.(true)
}
async function editAnswerMessage(index: number, id: string, body: string, mentions: string[] = []) {
  const report = inboxAnswer
  const current = drop.value
  const made = current.decisions?.[index]
  const before = made?.thread?.find((message) => message.id === id)
  if (!made || !before || !canDecide.value || deciding.value) return
  deciding.value = true
  const revision = decisionsRevision.value
  const threadBefore = made.thread ?? []
  const words = body.trim()
  const thread = words
    ? threadBefore.map((message) =>
        message.id === id ? { ...message, body: words, mentions, editedAt: Date.now() } : message,
      )
    : threadBefore.filter((message) => message.id !== id)
  const pick = !before.body || words || made.pick?.choices.length || made.pick?.images?.length ? made.pick : null
  const optimistic = setAnswer(current, revision, made.id, optimisticAnswer(made, pick, current.isOwner, thread))
  try {
    const saved = await $fetch<Partial<SeenAnswer>>(`/api/drops/${current.id}/decision/${id}`, {
      method: "PATCH",
      body: { body: words, mentions },
    })
    if (saved.pick === null) report?.()
    if (saved.thread && saved.pick !== undefined)
      setAnswer(
        current,
        revision,
        made.id,
        { pick: saved.pick, votes: saved.votes, thread: saved.thread, resolved: saved.resolved },
        { optimistic },
      )
  } catch (error) {
    setAnswer(current, revision, made.id, { pick: made.pick, votes: made.votes, thread: threadBefore }, { optimistic })
    notify.fail(words ? "Couldn't edit your message" : "Couldn't remove your message", error)
  } finally {
    deciding.value = false
  }
}
async function resolveQuestionThread(index: number, resolved: boolean) {
  const current = drop.value
  const made = current.decisions?.[index]
  if (!made || !canDecide.value || deciding.value) return
  deciding.value = true
  const revision = decisionsRevision.value
  const seen = { pick: made.pick, votes: made.votes, thread: made.thread ?? [] }
  const reveal = made.decide || current.isOwner || Boolean(made.pick)
  const optimistic = setAnswer(current, revision, made.id, {
    ...seen,
    resolved: resolved ? { at: Date.now(), by: reveal ? (me.value?.name ?? null) : null, agent: null } : null,
  })
  try {
    const saved = await $fetch<{ resolved: DropThreadResolution | null }>(`/api/drops/${current.id}/decision-thread`, {
      method: "PATCH",
      query: { v: current.version, revision: revision ?? 0 },
      body: { question: made.id, resolved },
    })
    setAnswer(current, revision, made.id, { ...seen, resolved: saved.resolved }, { optimistic })
  } catch (error) {
    setAnswer(current, revision, made.id, { ...seen, resolved: made.resolved ?? null }, { optimistic })
    notify.fail(resolved ? "Couldn't resolve the thread" : "Couldn't reopen the thread", error)
  } finally {
    deciding.value = false
  }
}
const canDecide = computed(
  () => drop.value.canComment && Boolean(me.value) && (drop.value.kind !== "board" || boardReadyToDecide.value),
)
const shownDecision = computed(() => {
  const questions = decisions.value
  if (commentMode.value || !questions) return
  return questions.length === 1 ? questions[0] : questions[Math.min(shownQuestion.value, questions.length - 1)]
})
function decisionKey(key: string) {
  const shown = shownDecision.value
  const number = /^[1-9]$/.test(key) ? Number(key) : 0
  if (!shown || !number || number > shown.options.length || !canDecide.value) return false
  const index = decisions.value!.indexOf(shown)
  if (threadShown.value) return false
  if (chatShown.value && chatRef.value) return chatRef.value.choose(index, number - 1)
  void decide(index, toggleOption(shown, currentPicks.value[index] ?? null, number - 1))
  return true
}
const decisionPanel = useTemplateRef<InstanceType<typeof ViewerDecision>>("decisionPanel")
const decisionRef = computed(() => (questionsInChat.value ? chatRef.value : decisionPanel.value))
let pendingQuestion: { questions: typeof decisions.value; index: number; option?: number; reply?: string } | undefined
const questionsInChat = computed(() => chatAvailable.value && !trashed.value)
onMounted(() => {
  watch(
    () => drop.value.id,
    (_, __, onCleanup) => {
      if (!inInbox.value || route.query.comment || route.query.question) return
      const stop = watchEffect(
        () => {
          if (!questionsInChat.value || (phone.value && !comments.value.length && !decisions.value?.length)) return
          stop()
          if (!reviewTab.value && !popover.value && !commentMode.value) showPanel("chat")
        },
        { flush: "post" },
      )
      onCleanup(stop)
    },
    { immediate: true, flush: "post" },
  )
})
function showQuestion(index: number, option?: number, reply?: string) {
  questionOpened.value = true
  if (questionsInChat.value) void showChat(false)
  if (decisionRef.value) decisionRef.value.open(index, option, reply)
  else if (decisions.value) pendingQuestion = { questions: decisions.value, index, option, reply }
}
watch(decisionRef, (panel) => {
  if (!panel || !pendingQuestion) return
  const { questions, index, option, reply } = pendingQuestion
  pendingQuestion = undefined
  if (questions === decisions.value) panel.open(index, option, reply)
})
function openLinkedQuestion() {
  const id = textValue(route.query.question)
  if (!id || !decisions.value) return
  const index = decisions.value.findIndex((question) => question.id === id)
  if (index >= 0) showQuestion(index, undefined, textValue(route.query.reply))
}
onMounted(openLinkedQuestion)
watch(
  [() => route.query.question, () => route.query.reply, () => drop.value.id, () => drop.value.version],
  openLinkedQuestion,
  { flush: "post" },
)
function answerQuestion(event?: MouseEvent) {
  commentMode.value = false
  if (questionsInChat.value && threadShown.value && shownDecision.value)
    return showQuestion(decisions.value!.indexOf(shownDecision.value))
  if (questionsInChat.value) return void showChat(false)
  if (!event) restoreToolFocus()
  if (event && decisionPanel.value) decisionPanel.value.answerFrom(event)
  else decisionCollapsed.value = false
}
const docQuestions = shallowRef<{ placed: string[]; shown: string[] }>({ placed: [], shown: [] })
watch(
  () => drop.value.id,
  () => (docQuestions.value = { placed: [], shown: [] }),
  { flush: "sync" },
)
const questionsLeft = computed(() =>
  decisions.value && canDecide.value ? decisions.value.filter((_, index) => !currentPicks.value[index]) : [],
)
async function startTour(href: string) {
  if (!/^https?:$/.test(URL.parse(href)?.protocol ?? "")) return
  if (sideReview.value) {
    tourHref.value = href
    tourFrames.value++
    return showReview("preview")
  }
  const opened = await openReview({ tour: href }).catch(() => null)
  await (opened ? navigateTo(opened.to) : navigateTo(href, { external: true, open: { target: "_blank" } }))
}

let clickedInline = false
function openQuestion(message: Extract<FrameMessage, { type: "question" | "question-input" }>) {
  const { id } = message
  const index = decisions.value?.findIndex((decision) => decision.id === id) ?? -1
  const decision = decisions.value?.[index]
  if (!decision) return
  if (message.type === "question-input") {
    if (
      inlineQuestion.value !== id ||
      message.version !== drop.value.version ||
      !canDecide.value ||
      deciding.value ||
      decision.multiple
    )
      return
    const { value } = message
    if (message.action === "draft") {
      if (typeof value === "string") decisionRef.value?.setDraft(index, value)
      return
    }
    if (typeof value === "number" ? !decision.options[value] : !value.trim()) return
    const images = currentPicks.value[index]?.images?.map((image) => image.id)
    void decide(
      index,
      typeof value === "number" ? { options: [value], images } : { options: [], text: value.trim(), images },
    )
    return
  }
  commentMode.value = false
  if (message.inline && !decision.multiple) {
    clickedInline = true
    decisionCollapsed.value = true
    shownQuestion.value = index
    inlineQuestion.value = message.close ? null : id
    return
  }
  inlineQuestion.value = null
  if (pillFolded.value) peek.value = true
  void nextTick(() => showQuestion(index))
}
const contextQuestion = computed(() => {
  if (editing.value || drop.value.kind !== "markdown" || !decisions.value) return null
  if (inlineQuestion.value) return inlineQuestion.value
  if (!questionOpened.value) return null
  return decisionCollapsed.value || (pillFolded.value && !peek.value) ? null : (shownDecision.value?.id ?? null)
})
watch(
  [contextQuestion, inlineQuestion, () => drop.value.id + ":" + drop.value.version, ready],
  ([id, inline, shown, loaded], [, , before, wasLoaded]) => {
    const scroll = Boolean(id) && shown === before && wasLoaded && !clickedInline
    clickedInline = false
    if (loaded && drop.value.kind === "markdown")
      send({ type: "question-context", id, inline: Boolean(inline), scroll })
  },
  { flush: "post" },
)
watchEffect(() => {
  if (!ready.value || drop.value.kind !== "markdown" || !decisions.value) return
  const items = decisions.value.map(({ id }, index) => {
    const pick = currentPicks.value[index]
    return {
      id,
      answered: Boolean(pick),
      choice: pick?.choices[0]?.option,
      summary: pick?.choices.map((choice) => choice.title).join(", ") || pick?.text,
      draft: decisionRef.value?.draftOf(index),
    }
  })
  send({ type: "question-state", version: drop.value.version, items, writable: canDecide.value && !deciding.value })
})
function focusOption(key: string) {
  if (threadShown.value) return false
  const shown = shownDecision.value
  const number = Number(key)
  if (!shown || number > shown.options.length || !canDecide.value) return false
  const index = decisions.value!.indexOf(shown)
  showQuestion(index, number - 1)
  return true
}
function folderKey(key: string) {
  return inFolder.press(key, marking.value)
}
function frameShortcut(key: string, under?: ViewerTool) {
  if (key === "Escape" && commentsOpen.value && !inChat(panelTab.value) && (marking.value || chatPick.value)) {
    closeComments()
    return true
  }
  if (isApp.value && (under ?? "browse") === "browse") return false
  if (key === "v" || key === "r" || (key === "c" && under !== undefined)) {
    viewerShortcuts[key]?.()
    return true
  }
  if (key === "Escape" && draftMode.value) {
    draftMode.value = false
    return true
  }
  if (/^[1-9]$/.test(key)) return focusOption(key)
  if (key === "d") {
    usage.key("d", () => canEditDocument.value && runShortcut(toggleDraftMode))
    return true
  }
  if (key === "D") {
    usage.key("D", () => Boolean(drop.value.url) && runShortcut(download))
    return true
  }
  if (inboxStep && (key === "j" || key === "k")) {
    inboxStep(key === "j" ? 1 : -1)
    return true
  }
  if (key === "?") {
    shortcutsOpen.value = !shortcutsOpen.value
    return true
  }
  if (key !== "l") return folderKey(key)
  copyLink("Link copied")
  return true
}
function leaveZen() {
  if (reviewing.value || selection.value) return false
  if (peek.value) peek.value = false
  else if (zenOn.value) zen.value = false
  else return false
  return true
}
const handleLabel = computed(() => {
  const people = presence.people.value.length
  return [
    "Show tools",
    openCount.value ? `${openCount.value} open ${openCount.value === 1 ? "comment" : "comments"}` : "",
    people ? `${people} ${people === 1 ? "person" : "people"} here` : "",
  ]
    .filter(Boolean)
    .join(", ")
})
watch(
  () => activeComment.value?.n,
  (n) => {
    if (!n && inInbox.value) return
    if (textValue(route.query.comment) !== (n ? String(n) : undefined)) void setQuery({ comment: n, reply: undefined })
  },
)
watch(
  () => drop.value.id,
  () => {
    annotations.dismiss()
    annotations.marks.value = 0
    annotations.finishing.value = false
    popover.value = selection.value = lightbox.value = null
    tool.value = "browse"
    commentsOpen.value = commentMode.value = chatOpened.value = false
    reviewOpen.value = diffOpened.value = false
    reviewView.value = "review"
    panelTab.value = "comments"
    startedThreads.value.clear()
    commentsStatus.value = "open"
    moreOpen.value = detailsPop.value = shareOpen.value = editNoteOpen.value = peek.value = false
    shareInvoker.value = undefined
    sentNotice.value = true
    restoring.value = deciding.value = awaitingSpot.value = false
    inlineQuestion.value = null
    spotWait.stop()
    dockedThread.value = accepting.value = null
    stopTyping()
    variants.value = null
    pageErrors.value = drop.value.errors ?? []
    pageDrafts.clear()
    autoShot.value = null
    shotImages.value = reviewDraft.images
    listBefore = pushedChanges = false
  },
  { flush: "sync" },
)
watch(
  () => drop.value.version,
  () => {
    inlineQuestion.value = null
    const keepEditorPopover = editing.value && live.refused.value === undefined && popover.value
    if (!keepEditorPopover && !hasUnsentDraft()) annotations.dismiss()
    annotations.marks.value = 0
    annotations.finishing.value = false
    lightbox.value = null
    tool.value = "browse"
  },
  { flush: "sync" },
)
</script>

<template>
  <DefineDetails>
    <LazyViewerOverview :drop="drop" :facts-in-doc="drop.kind === 'markdown'" :show-description="showDescription" />
  </DefineDetails>
  <DefineActivity>
    <LazyViewerActivity
      :comments="comments"
      :drop="drop"
      :focus="activityAt"
      :selected="shownVersion?.version"
      @open="showVersion"
      @threads="showThreads"
    />
  </DefineActivity>
  <DefineCommentTarget>
    <p v-if="inInbox" class="flex shrink-0 items-center gap-1.5 px-3 pt-2 text-xs text-muted">
      <Icon class="size-3.5 shrink-0" name="i-mingcute-document-2-line" />
      <span class="shrink-0 font-medium text-highlighted">Drop</span>
      <span class="truncate">{{ drop.title }}</span>
    </p>
  </DefineCommentTarget>
  <DefineList v-slot="{ shown }">
    <LazyViewerComments
      v-if="(!popover || chatPick) && !siteRef?.pending"
      v-show="shown"
      ref="commentsRef"
      :class="sidePanel && '[&_[data-slot=comment-panel-title]]:sr-only'"
      v-model:status="commentsStatus"
      :can-comment="canCommentOnPage"
      :comments="panelComments"
      :outdated="outdated"
      :detached="detached"
      :screenshots="screenshots"
      :unsent="delivery.reasonByThread"
      :recovery-count="recoveryCount"
      :scope-count="activityScope?.length"
      :unlisted-here="unlistedHere"
      @clear-scope="activityScope = null"
      @focus="focusComment"
      @locate="(comment) => focusComment(comment, { inline: true })"
    >
      <template #actions>
        <UiTooltip v-if="(comments.length || pageErrors.length) && !popover" text="Copy feedback for your agent">
          <DropCopyButton aria-label="Copy feedback for your agent" size="sm" :value="feedback" />
        </UiTooltip>
        <UiButton
          v-if="!sidePanel"
          aria-label="Collapse comments"
          icon="i-mingcute-down-line"
          size="sm"
          variant="ghost"
          @click="closeComments"
        />
      </template>
    </LazyViewerComments>
  </DefineList>
  <DefineComposer>
    <div id="drop-site-composer" v-show="siteRef?.pending" class="flex min-h-0 flex-1 flex-col" />
    <LazyViewerCommentThread
      v-if="popover && !siteRef?.pending"
      :key="popover.type === 'thread' ? popover.id : 'new'"
      ref="popoverRef"
      :comment="threadComment"
      :linked-reply="textValue(route.query.reply)"
      :activity="threadComment && presence.threads.value.get(threadComment.n)"
      :unplaced="drop.kind === 'markdown' && Boolean(threadComment && detached.has(threadComment.id))"
      :screenshot="threadComment ? screenshots.get(threadComment.id) : undefined"
      :pending="popover.type === 'new' ? popover.pending : undefined"
      :draft="popover.type === 'new' ? popover.body : undefined"
      :draft-error="popover.type === 'new' ? popover.error : undefined"
      :floating="pinThread"
      :keep-focus="keepThreadFocus"
      :can-accept="canAccept && !!threadComment && !detached.has(threadComment.id)"
      :accepting="Boolean(accepting) && accepting === threadComment?.id"
      :version="drop.version"
      @accept="accept"
      @cancel="backToComments"
      @copy-image="copyCommentImage"
      @copy-link="copyCommentLink"
      @copy-prompt="copyCommentPrompt"
      @delete="removeComment"
      @delete-reply="(id, replyId) => state.removeReply(id, replyId)"
      @resolve="resolve"
      @submit="submit"
      @suggest="(text) => popover?.type === 'new' && (popover.pending.suggestion = text)"
    />
  </DefineComposer>
  <DefineChatTray v-slot="{ news, thread }">
    <ViewerChatTray
      v-if="pickModes.length || news?.count || (thread && canCloseThread(thread))"
      :finishing="annotations.finishing.value"
      :marks="annotations.marks.value"
      :mode="pickMode"
      :moves="annotations.moves"
      :news="news"
      :pen="pen"
      :thread="thread ? canCloseThread(thread) : undefined"
      :tools="pickModes"
      @color="colorMark"
      @done="attachPick"
      @finish="(done) => thread && finishThread(thread, done)"
      @mode="pickWith"
      @redo="stepMove('redo')"
      @reset="resetDesign"
      @undo="marking ? undoMark() : stepMove('undo')"
    />
  </DefineChatTray>

  <ViewerReviewLayout
    ref="reviewLayout"
    :phone-sheet="phone"
    :actions="docked && !inboxPanel"
    :inbox="panelTools"
    :details="inboxPanel"
    :shortcuts="!phone"
    :tab="reviewTab"
    :review="!!githubReview && !trashed"
    :ticket="!!ticket && !trashed"
    :has-comments="hasComments"
    :chat="chatAvailable && !trashed"
    :preview="!!tourHref"
    :home="drop.githubReview ? drop.kind : undefined"
    @preview="showReview('preview')"
    @review="showReview()"
    @ticket="showReview('ticket')"
    @diff="showReview('diff')"
    @timeline="showReview('timeline')"
    @comments="showComments"
    :threads="threads"
    @chat="showChat(false)"
    @thread="showThread"
    @launcher="showPanel('launcher')"
    @actions="showPanel('actions')"
    @activity="showPanel('activity')"
    @details="showPanel('details')"
    @shortcuts="shortcutsOpen = true"
    @peek="chatOpened = true"
    @close="closeReview"
    @keydown.esc.capture="stopPickingFirst"
  >
    <WorkspacePanel
      id="drop-main"
      :inert="phone && !!reviewTab"
      :ui="{ body: 'p-0 sm:p-0 gap-0 sm:gap-0 overflow-hidden' }"
      @contextmenu="openContextMenu"
      @pointerdown.capture="pressedDocument"
      @keydown.capture="selectedAtPress = null"
    >
      <template #body>
        <UiTooltip v-if="inboxPanel && !phone && !lightbox" :text="reviewTab ? 'Hide panel' : 'Show panel'">
          <UiButton
            aria-controls="drop-review"
            :aria-expanded="!!reviewTab"
            :aria-label="reviewTab ? 'Hide panel' : unseen ? `Show panel, ${unseen} unread` : 'Show panel'"
            class="absolute top-2 right-2 z-20"
            data-panel-toggle
            icon="i-mingcute-layout-right-line"
            size="sm"
            variant="ghost"
            @click="toggleSidebar"
          >
            <template v-if="unseen && !reviewTab" #trailing>
              <span class="absolute top-1 right-1 size-1.5 rounded-full bg-info ring-2 ring-(--ui-bg)" />
            </template>
          </UiButton>
        </UiTooltip>
        <ViewerTabs v-if="canvasTabs" :canvas="canvasTabs" @command="picker" />
        <ViewerTabs v-else-if="relatedTabs.length" :drops="relatedTabs" :current="drop.id" />
        <LazyUiAlert
          v-if="owner && trashed"
          :actions="[
            {
              label: 'Restore',
              color: 'error',
              variant: 'outline',
              size: 'sm',
              loading: restoring,
              onClick: restoreDrop,
            },
          ]"
          class="rounded-none border-0 border-b border-default"
          color="error"
          :description="
            drop.trashReason === 'expired'
              ? 'Nobody opened it for a while, so its link stopped working. Only you and admins can see it until you restore it.'
              : 'Its link stopped working. Only you and admins can see it until you restore it.'
          "
          icon="i-mingcute-delete-2-line"
          :title="expiryLabel(drop, now)"
        />
        <LazyUiAlert
          v-else-if="older"
          :actions="[
            { label: `Open v${latest.version}`, color: 'neutral', variant: 'outline', size: 'sm', to: latestTo },
          ]"
          class="rounded-none border-0 border-b border-default"
          color="neutral"
          :description="`v${latest.version} is the latest version.`"
          icon="i-mingcute-history-line"
          :title="`You're reading v${drop.version}`"
        />
        <LazyUiAlert
          v-else-if="sentVersion && sentNotice"
          :actions="[
            {
              label: `View v${sentVersion}`,
              color: 'neutral',
              variant: 'outline',
              size: 'sm',
              to: dropPath(drop, sentVersion),
            },
          ]"
          class="rounded-none border-0 border-b border-default"
          close
          color="neutral"
          :description="`The link you opened pointed at v${sentVersion}. This is v${drop.version}, the latest.`"
          icon="i-mingcute-history-line"
          title="Updated since this link was shared"
          @update:open="sentNotice = $event"
        />
        <div v-if="isApp" class="flex h-9 shrink-0 items-center gap-2 border-b border-default px-3">
          <span
            class="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-elevated px-2.5 py-1 font-mono text-xs text-muted"
          >
            <Icon :name="SHARE_ICONS[drop.share]" class="size-3.5 shrink-0" />
            <span class="truncate">{{ drop.slug || drop.link }}{{ appAt }}</span>
          </span>
          <select
            v-if="pages.length > 1"
            v-model="page"
            v-memo="[pages, page]"
            aria-label="App page"
            class="h-7 w-40 cursor-pointer truncate rounded-md bg-default px-2 font-mono text-xs ring ring-accented"
          >
            <option v-for="path in pages" :key="path" :value="path">{{ path }}</option>
          </select>
        </div>

        <LazyViewerTopNav
          v-if="!inInbox && folderShown && drop.folderReview"
          class="sm:hidden"
          :open="phone && folderListOpen"
          :at="folderAt"
          :back="`Back to ${drop.folderReview.folder.title}`"
          :items="folderItems"
          :list="folderList"
          :name="drop.folderReview.folder.title"
          :to="inFolder.to"
          @update:open="folderListOpen = $event"
          @back="navigateTo(inFolder.to(drop.folderReview.folder))"
          @show="inFolder.show"
          @step="inFolder.step"
        />
        <div
          class="relative flex min-h-0 flex-1 flex-col"
          :class="[
            dockClearance && drop.kind !== 'folder' ? 'pb-28 sm:pb-20' : '',
            canDock ? 'max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))]' : '',
          ]"
          :style="docked && reviewDock?.barHeight ? { paddingBottom: `${reviewDock.barHeight}px` } : undefined"
        >
          <div ref="card" class="relative flex min-h-0 flex-1 flex-col" :class="{ 'overflow-y-auto': editorReady }">
            <textarea
              v-if="editPoint"
              ref="firstKeys"
              class="sr-only"
              tabindex="-1"
              aria-label="Document text"
              @focus="syncEditPreview"
              @blur="cancelEditAt"
              @keydown="onFirstKey"
              @keyup="handoff.keyup"
              @paste="!hasSelection && !composingKeys && handoff.paste($event)"
              @input="onFirstKeysInput"
              @compositionstart="composingKeys = true"
              @compositionend="onFirstKeysInput"
              @selectionchange="syncEditPreview"
            />
            <LazyViewerEditor
              v-if="editing"
              v-show="editorReady"
              ref="editorRef"
              class="order-last"
              :drop-id="drop.id"
              :editor="live.editor.value"
              :point="editPoint"
              :source="clickedSource"
              :first-keys="firstKeys"
              :commands="handoff.commands"
              @reveal="showEditor"
              @focused="onEditorFocused"
              @escape="escapeEditor"
              :can-comment="drop.canComment"
              :comments="originalComments"
              :popover="popover"
              :marked="overlays.pins"
              :shown-while-hidden="shownWhileHidden"
              :format="format"
              @scroll="(by) => card?.scrollBy(0, by)"
              @anchors="live.rememberSelectors"
              @unplaced="updateEditorAnchors"
              @comment="commentOn"
              @thread="openEditorThread"
              @place="placeInEditor"
              :refused="live.refused.value !== undefined"
              :synced="live.synced.value && !composingKeys"
              :column="editorColumn"
              :filename="drop.filename"
              :markdown="drop.content"
              :header-height="headerHeight"
            >
              <template #actions><LazyViewerEditActions :live="live" /></template>
            </LazyViewerEditor>
            <LazyViewerFolder
              v-if="drop.kind === 'folder'"
              :key="drop.id"
              :dock-clearance="dockClearance"
              :drop="drop"
              :public-view="publicView"
              :show-description="showDescription"
            />
            <LazyViewerSite
              v-else-if="drop.kind === 'site'"
              :key="drop.id"
              ref="siteRef"
              :address="site?.address.value?.href"
              :build="site?.build.value"
              :comments="comments"
              :dock-top="reviewDock?.top"
              :drop="drop"
              :reviewing="listShown && !threadComment && canCommentOnPage"
              :screenshots="screenshots"
              @copy-image="copyCommentImage"
              @browse="hideComments()"
              @commit="site?.identify($event)"
              @comment="commentOnPage"
              @navigate="navigateSite"
              @copy-link="copyCommentLink"
              @copy-prompt="copyCommentPrompt"
              @focus="focusComment"
              @resolve="resolve"
            />
            <LazyViewerBoard
              v-else-if="drop.kind === 'board'"
              :key="drop.id"
              :drop="drop"
              :notice="presence.boardNotice.value"
              :live="presence.live.value"
              @revision="applyBoardRevision"
            />
            <LazyViewerLink v-else-if="drop.kind === 'link'" :key="drop.id" :drop="drop" />
            <LazyViewerVideo
              v-else-if="video && drop.url"
              :key="drop.id"
              ref="videoRef"
              :can-comment="drop.canComment && annotationsEnabled && !trashed"
              :comments="frameComments"
              :link="link"
              :src="drop.url"
              :resume="drop.id"
              :start="startTime(textValue(route.query.t))"
              :title="drop.title"
              :type="video"
              @frame="showFrame"
              @open="focusComment"
            />
            <LazyViewerPdf
              v-else-if="pdf && drop.url"
              :key="drop.id"
              ref="pdfRef"
              :can-comment="drop.canComment && annotationsEnabled && !trashed"
              :comments="pdfComments"
              :src="drop.url"
              :title="drop.title"
              @open="focusComment"
              @page="showPage"
            />
            <div
              v-else-if="drop.kind === 'file' && !drop.html"
              :key="drop.id"
              class="grid flex-1 place-items-center p-10 text-center"
            >
              <div>
                <Icon name="i-mingcute-file-line" class="size-6 text-dimmed" />
                <p class="mt-3 font-mono text-sm">{{ drop.filename }}</p>
                <p class="mt-1 text-sm text-muted">No preview for this file type.</p>
                <UiButton
                  v-if="drop.url"
                  class="mt-4"
                  icon="i-mingcute-download-2-line"
                  label="Download"
                  variant="outline"
                  @click="download"
                />
              </div>
            </div>
            <template v-else-if="serverFrame">
              <LazyViewerConnections />
              <ViewerDevice :on="sizable" :bottom="dockClearance ? 16 : undefined">
                <iframe
                  :key="`${drop.version}-${serverRuns}`"
                  ref="serverFrameRef"
                  data-drop-design="runner"
                  class="block min-h-0 w-full flex-1 bg-default"
                  :src="serverFrame"
                  allow="cross-origin-isolated; fullscreen; clipboard-write"
                  :sandbox="CONTENT_SANDBOX"
                  :title="drop.title"
                />
              </ViewerDevice>
            </template>
            <div v-else-if="drop.server" :key="drop.id" class="grid flex-1 place-items-center p-10 text-center">
              <div class="max-w-sm">
                <Icon name="i-mingcute-server-line" class="size-6 text-dimmed" />
                <p v-if="older" class="mt-3 text-sm text-muted">Only the latest version of this app runs.</p>
                <p v-else class="mt-3 text-sm text-muted">
                  This app runs its server in your browser, on an origin of its own. This Drop needs
                  <NuxtLink class="text-highlighted underline" to="/docs/self-host#content-origin"
                    >app origins</NuxtLink
                  >
                  for that.
                </p>
              </div>
            </div>
            <ViewerDevice
              v-else-if="contentOrigin || docFrames.shown.value !== undefined"
              :class="{ 'invisible absolute inset-x-0 top-0': editorReady }"
              :style="editorReady ? { height: headerHeight + 'px' } : undefined"
              :on="sizable"
              :bottom="dockClearance ? 16 : undefined"
            >
              <div class="relative flex min-h-0 w-full flex-1 flex-col">
                <iframe
                  v-for="doc in docFrames.frames.value"
                  :key="doc.key"
                  :ref="(element) => docFrames.bind(doc.key, element)"
                  class="block min-h-0 w-full flex-1 bg-default transition-opacity duration-150 motion-reduce:transition-none"
                  :class="[
                    doc.key === docFrames.shown.value ? 'relative' : 'absolute inset-0 h-full',
                    { 'pointer-events-none opacity-0': doc.key === docFrames.fading.value },
                  ]"
                  :style="{
                    colorScheme:
                      doc.key === docFrames.shown.value
                        ? frameScheme
                        : doc.key === docFrames.top.value
                          ? pageScheme
                          : undefined,
                    zIndex: doc.key === docFrames.top.value ? 1 : undefined,
                  }"
                  data-allow-mismatch="attribute"
                  :data-drop-design="drop.kind === 'html' || drop.kind === 'app' ? '' : undefined"
                  :inert="doc.key !== docFrames.shown.value || doc.key !== docFrames.top.value"
                  :allow="frameAllow(drop.kind)"
                  :sandbox="doc.src ? CONTENT_SANDBOX : previewSandbox(drop.kind)"
                  v-bind="doc.src ? { src: doc.src } : { srcdoc: doc.srcdoc }"
                  :title="drop.title"
                />
              </div>
            </ViewerDevice>

            <div
              v-if="loadingFrame"
              role="status"
              class="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-default text-sm text-muted"
            >
              <Icon
                v-if="!imageFailed"
                name="i-mingcute-loading-line"
                class="size-4 motion-safe:animate-spin"
                aria-hidden="true"
              />
              <template v-if="imageFailed">Couldn't load this image.</template>
              <template v-else>{{ isPrototype ? "Loading canvas…" : "Loading Drop…" }}</template>
              <UiButton v-if="imageFailed || slowFrame" label="Reload" variant="outline" @click="reloadNuxtApp()" />
            </div>

            <template v-if="galleryShown">
              <UiTooltip v-if="prevImage" :kbds="['←']" :text="prevImage.title">
                <UiButton
                  aria-label="Previous image"
                  data-gallery
                  class="absolute top-1/2 left-3 z-10 -translate-y-1/2 rounded-full shadow-sm pointer-coarse:size-11 pointer-coarse:justify-center"
                  icon="i-mingcute-left-line"
                  variant="outline"
                  @click="gallery.step(-1)"
                />
              </UiTooltip>
              <UiTooltip v-if="nextImage" :kbds="['→']" :text="nextImage.title">
                <UiButton
                  aria-label="Next image"
                  data-gallery
                  class="absolute top-1/2 right-3 z-10 -translate-y-1/2 rounded-full shadow-sm pointer-coarse:size-11 pointer-coarse:justify-center"
                  icon="i-mingcute-right-line"
                  variant="outline"
                  @click="gallery.step(1)"
                />
              </UiTooltip>
            </template>

            <LazyViewerDiff
              v-if="shownVersion && !editing"
              :key="shownVersion.version"
              :previous="previousVersion"
              :link="changesLink(shownVersion)"
              :version="shownVersion"
              @close="closeChanges"
            />
          </div>
          <ViewerReviewDock
            ref="reviewDock"
            :away="pillAway"
            :data-inbox="(inInbox && !pillAway) || undefined"
            :docked="docked"
            :phone-bar="canDock"
            :bare="!dockTools"
            :class="{
              invisible: loadingFrame || siteRef?.capturing || (variants?.immersive && !variants.canvas && !reviewing),
            }"
            :editing="editing || !!editPoint"
            :open="dockOpen && !reviewTab && (panelTab === 'comments' || !!popover || !!siteRef?.pending)"
            :label="panelTab === 'chat' ? 'Chat' : 'Comments'"
            :keep-focus="keepThreadFocus || panelTab === 'chat'"
            :overlay="Boolean(lightbox)"
            :settle="whenHeld"
            :heading="popover?.type === 'new' || siteRef?.pending ? 'row' : 'none'"
            v-model:peek="peek"
            :folded="pillFolded"
            :handle-label="handleLabel"
            :title="inInbox ? `Comment on drop · ${drop.title}` : 'New comment'"
            @close="closeComments"
          >
            <template #handle>
              <DropMark class="h-3.5 w-5" />
              <span v-if="openCount" aria-hidden="true" class="inline-flex items-center gap-0.5">
                <Icon :name="COMMENT_ICON" class="size-3.5" />{{ openCount }}
              </span>
              <span v-if="presence.people.value.length" aria-hidden="true" class="flex -space-x-0.5">
                <span
                  v-for="person in presence.people.value.slice(0, 3)"
                  :key="person.id"
                  class="size-1.5 rounded-full ring-1 ring-(--ui-bg)"
                  :style="{ backgroundColor: person.color }"
                />
              </span>
            </template>
            <template #decision>
              <LazyViewerDecision
                v-if="!editing && decisions && !questionsInChat"
                :key="`${drop.id}:${drop.version}:${decisionsRevision ?? 0}`"
                ref="decisionPanel"
                v-model:collapsed="decisionCollapsed"
                v-model:shown="shownQuestion"
                :draft-scope="draftScope"
                :busy="deciding"
                :hidden="commentMode || (docked && decisionCollapsed)"
                full-screen-on-phone
                :decisions="decisions"
                :picks="currentPicks"
                :readonly="!canDecide"
                :manage="drop.isOwner"
                :resolutions="currentResolutions"
                :threads="currentThreads"
                :version="drop.version"
                :votes="currentVotes"
                @answer="decide"
                @edit="editAnswerMessage"
                @resolve="resolveQuestionThread"
              />
              <ViewerPageTab
                ref="pageTab"
                :key="`${drop.id}:${drop.version}`"
                :class="canDock && 'max-sm:hidden'"
                :can-comment="canCommentOnPage && !marking && !canUseCommentMode"
                :comments="overlays.pins ? wholePage : []"
                :draft-key="isApp ? page : undefined"
                :visible="pageTabShown && !docked && !commentMode && !inInbox"
                @draft-change="trackPageDraft"
                @expand="expandPageTab"
                @open="focusComment"
              >
                <ReuseCommentTarget />
              </ViewerPageTab>
              <Teleport v-if="draftNotes" to="body">
                <LazyViewerDraftNotes
                  ref="draftNotesEditor"
                  :key="draftNotes.key"
                  :source="draftNotes.source"
                  :place="draftNotes.place"
                  :storage-key="draftNotes.key"
                  :saving="draftNotes.saving"
                  @commit="commitDraftNotes"
                  @discard="discardDraftNotes"
                  @size="(height) => send({ type: 'draft-size', height })"
                />
              </Teleport>
              <LazyViewerDraftTab v-if="writing" :draft="writing" @back="agentDraft.leave" />
              <LazyViewerUnpublishedTab
                v-else-if="drop.unpublishedEdits && drop.canEdit && !editing && !shownVersion"
                :opening="live.opening.value"
                @edit="startEdit()"
              />
              <ViewerItemsTab
                v-if="variants && !canvasTabs && !variants.canvas && !editing && !lightbox && !shownVersion"
                :state="variants"
                @command="picker"
              />
            </template>
            <template v-if="folderShown && drop.folderReview" #below>
              <div class="max-sm:hidden">
                <LazyViewerFolderNav
                  :open="!phone && folderListOpen"
                  :at="folderAt"
                  :folder="drop.folderReview.folder.title"
                  :list="folderList"
                  :items="folderItems"
                  :to="inFolder.to"
                  :owner="owner"
                  variant="counter"
                  @update:open="folderListOpen = $event"
                  @show="inFolder.show"
                  @step="inFolder.step"
                >
                  <template v-if="drop.folderReview.adds" #add>
                    <LazyNewMenu
                      compact
                      :folder="false"
                      @board="addToFolder(createBoard)"
                      @doc="addToFolder(createDoc, '?edit=1')"
                      @site="newSite(drop.folderReview.folder)"
                    />
                  </template>
                </LazyViewerFolderNav>
              </div>
            </template>
            <template #panel>
              <ReuseCommentTarget v-if="!popover || popover.type === 'thread'" />
              <ReuseComposer v-if="!floating" />
              <ReuseList v-if="!sidePanel && mountDockList" :shown="panelTab === 'comments'" />
            </template>
            <template v-if="coarse && selectionBarShown" #float>
              <div
                class="pointer-events-auto touch-manipulation"
                :class="docked && 'mb-1'"
                @pointerdown.prevent="pressSelectionBar"
              >
                <ViewerSelectionBar
                  :can-edit="canFormat"
                  @comment="commentOnSelection()"
                  @suggest="commentOnSelection(true)"
                  @format="formatSelection"
                />
              </div>
            </template>
            <template v-if="canDock" #bar>
              <button
                aria-haspopup="dialog"
                :aria-label="
                  questionsLeft.length
                    ? `Open the chat, ${questionsLeft.length} ${questionsLeft.length === 1 ? 'question' : 'questions'} to answer`
                    : 'Open the chat'
                "
                class="grid h-6 w-full touch-none place-items-center rounded-t-2xl border-t border-default bg-default outline-none focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
                data-phone-lip
                data-usage="chat"
                type="button"
                v-on="reviewLayout?.sheet.opener ?? {}"
              >
                <span
                  class="h-1 w-9 rounded-full"
                  :class="questionsLeft.length || unseen ? 'bg-inverted' : 'bg-accented'"
                />
              </button>
            </template>
            <template #toolbar>
              <template v-if="!editing && !inInbox && decisions && !canDock">
                <UiButton
                  :aria-label="answered ? 'Answered, show the question' : 'Answer the question'"
                  class="shrink-0 sm:hidden"
                  :data-review-primary="!answered || undefined"
                  data-usage="answer"
                  :icon="answered ? 'i-mingcute-check-line' : 'i-mingcute-question-line'"
                  :label="answered ? 'Answered' : 'Answer'"
                  size="xs"
                  variant="ghost"
                  aria-haspopup="dialog"
                  @click="answerQuestion"
                />
                <span aria-hidden="true" class="w-1 shrink-0 sm:hidden" />
              </template>
              <template v-if="galleryShown">
                <LazyViewerGallery
                  :at="galleryAt"
                  :items="galleryItems"
                  :to="gallery.to"
                  @show="gallery.show"
                  @step="gallery.step"
                />
                <span aria-hidden="true" class="w-1 shrink-0" />
              </template>
              <template v-if="variants && !editing && !lightbox && !shownVersion">
                <LazyViewerVariants
                  :state="variants"
                  :version="drop.version"
                  @command="
                    (command, index) =>
                      command === 'move' || command === 'hand' ? canvasTool(command) : picker(command, index)
                  "
                  @view="(hash) => send({ type: 'picker', do: 'view', hash })"
                />
                <span v-if="prototypeCanvas" aria-hidden="true" class="w-1 shrink-0 max-sm:hidden" />
              </template>
              <template v-if="hasComments && !trashed && marking && !chatBeside">
                <LazyViewerMarkTools
                  :finishing="annotations.finishing.value"
                  :marks="annotations.marks.value"
                  :pen="pen"
                  @cancel="setTool('browse')"
                  @color="colorMark"
                  @done="finishMark"
                  @size="sizeMark"
                  @tip="annotations.mark($event)"
                  @undo="undoMark"
                />
              </template>
              <UiButton
                v-if="hasComments && !trashed && annotations.moves.undo && !chatBeside"
                :disabled="annotations.finishing.value"
                label="Reset design"
                size="xs"
                variant="ghost"
                @click="resetDesign"
              />
              <LazyViewerMoveTools
                v-if="hasComments && !trashed && moving && !chatBeside"
                :finishing="annotations.finishing.value"
                :redo="annotations.moves.redo"
                :undo="annotations.moves.undo"
                @close="setTool('browse')"
                @done="finishMove"
                @redo="stepMove('redo')"
                @undo="stepMove('undo')"
              />
              <UiButton
                size="xs"
                v-else-if="!inInbox && showPresent && !docked"
                data-usage="present"
                icon="i-mingcute-presentation-2-line"
                label="Present"
                variant="ghost"
                @click="present"
              />
              <span
                v-if="hasComments && !trashed"
                aria-hidden="true"
                class="w-1 shrink-0"
                :class="prototypeCanvas && 'max-sm:hidden'"
              />
              <LazyViewerEditActions v-if="editing && !editorReady" :live="live" />
              <UiTooltip
                v-if="presence.people.value.length && !barActions.some((action) => action.id === 'share')"
                :content="{ side: 'top', sideOffset: 8 }"
                :text="hereLabel"
              >
                <UiButton v-bind="shareButton" class="shrink-0" size="xs" variant="ghost" @click="openShare">
                  <ViewerPresence :people="presence.people.value" />
                </UiButton>
              </UiTooltip>
              <LazyViewerResources v-if="hasLinks" :related="related" :resources="drop.resources ?? []" />
              <UiButton
                v-if="sideReview"
                aria-controls="drop-review"
                :aria-expanded="reviewTab === 'review'"
                data-usage="github-review"
                icon="i-mingcute-github-line"
                label="Review"
                size="xs"
                variant="ghost"
                @click="reviewTab === 'review' ? closeReview() : showReview()"
              />
              <template v-for="action in barActions" :key="action.id">
                <ViewerCopyPrompt
                  v-if="action.id === 'copy-prompt'"
                  :count="waiting.length"
                  :errors="pageErrors.length"
                  :value="prompt"
                  :named="pillLayout.named.includes(action.id)"
                  :shortcut="action.item.kbds?.[0]?.toString()"
                />
                <ViewerCommentsSegment
                  v-else-if="action.id === 'comments'"
                  :chat="chatAvailable ? chatShown : undefined"
                  :hide-trigger="!inBar(action)"
                  :icon-only="!pillLayout.named.includes('comments')"
                  :shortcut="action.item.kbds?.[0]?.toString()"
                  v-model:on="commentMode"
                  :can-use-mode="canUseCommentMode"
                  :count="openCount"
                  :unseen="visibleUnseen"
                  :waiting="recovery.docked.value ? deliveryCount : 0"
                  :reference="reviewDock?.toolbar ?? undefined"
                  :list-open="listShown && !popover"
                  :list-id="sidePanel ? 'drop-review' : 'drop-comments'"
                  :pins="commentMode && inBar(action)"
                  :pins-shown="overlays.pins"
                  @toggle="chatAvailable ? toggleChat() : toggleCommentMode()"
                  @pins="toggleOverlay('pins')"
                />
                <InboxDone
                  v-else-if="action.id === 'done' && completion"
                  v-bind="completion"
                  :icon-only="!pillLayout.named.includes('done')"
                  :aria-keyshortcuts="action.item.kbds?.[0]?.toString()"
                />
                <UiTooltip
                  v-else
                  :content="{ side: 'top', sideOffset: 8 }"
                  :kbds="action.item.kbds"
                  :text="(action.id === 'share' && hereLabel) || action.item.label"
                >
                  <UiButton
                    v-bind="pillButton(action)"
                    class="shrink-0"
                    size="xs"
                    variant="ghost"
                    @click="pressPill(action, $event)"
                  >
                    <template v-if="action.id === 'share' && presence.people.value.length" #leading>
                      <ViewerPresence :people="presence.people.value" />
                    </template>
                  </UiButton>
                </UiTooltip>
              </template>
              <LazyInboxPopover
                v-if="!inInbox && me && !marking && !docked"
                :drop-id="drop.id"
                :thread-id="popover?.type === 'thread' ? popover.id : undefined"
                :reference="reviewDock?.toolbar ?? undefined"
              />
              <UiTooltip v-if="inboxOrigin && !inInbox && !docked" text="Back to Inbox">
                <UiButton
                  aria-label="Back to Inbox"
                  class="shrink-0"
                  data-review-primary
                  icon="i-mingcute-arrow-left-line"
                  size="xs"
                  @click="backToInbox"
                />
              </UiTooltip>
              <LazyViewerShare
                v-if="shareLoaded"
                :key="drop.id"
                v-model:open="shareOpen"
                :url="shareLink"
                :drop="drop"
                :invoker="shareInvoker"
                :reference="reviewDock?.toolbar ?? undefined"
                @restore-focus="restoreToolFocus"
              />
              <ViewerToolbar
                v-if="!inInbox && pinnedViews.length && !docked"
                :overlays="overlays"
                :sizable="false"
                :tool="tool"
                :tools="[]"
                :views="pinnedViews"
                @toggle="toggleOverlay"
                @tool="setTool"
              />
              <ViewerMoreMenu
                ref="moreMenu"
                :bare="docked || panelTools"
                v-model:open="moreOpen"
                v-model:pop="detailsPop"
                :active="toolOn"
                :details="drop.kind !== 'markdown'"
                :handoff="shareOpen || detailsPop || editNoteOpen || customizeOpen"
                :items="moreItems"
                :reference="reviewDock?.toolbar ?? undefined"
                @restore-focus="restoreToolFocus()"
              >
                <template #details><ReuseDetails /></template>
                <template #activity><ReuseActivity /></template>
              </ViewerMoreMenu>
              <LazyViewerPillCustomize
                v-if="customizeRequested"
                v-model:layout="pillLayout"
                v-model:open="customizeOpen"
                :actions="customizeRows"
                :defaults="pillDefaults"
                :reserved="Object.keys(viewerShortcuts)"
                :reference="reviewDock?.toolbar ?? undefined"
                @restore-focus="restoreToolFocus()"
              />
              <LazyViewerEditNote
                v-if="drop.editNote && !drop.canEdit"
                v-model:open="editNoteOpen"
                :can-comment="drop.canComment"
                :note="drop.editNote"
                :reference="reviewDock?.toolbar ?? undefined"
                @restore-focus="restoreToolFocus()"
                @copy="copyMarkdown('Markdown copied')"
              />
            </template>
          </ViewerReviewDock>
        </div>
      </template>
    </WorkspacePanel>
    <template #preview>
      <iframe
        v-if="tourHref"
        :key="tourFrames"
        class="size-full border-0"
        :src="tourHref"
        title="Preview"
        allow="clipboard-write"
      />
    </template>
    <template #review="{ placed }">
      <LazyViewerPullRequest
        v-if="githubReview && !trashed"
        :key="drop.id"
        :drop-id="drop.id"
        :review="githubReview"
        :open="placed || reviewTab === 'review'"
        :refresh-target="() => state.drop.refresh()"
        @diff="showReview('diff')"
        @sent="reviewTab === 'review' && closeReview()"
      />
    </template>
    <template #diff="{ placed }">
      <LazyViewerPullDiff
        v-if="githubReview && !trashed && (diffOpened || placed)"
        :key="drop.id"
        :comments="comments"
        :drop-id="drop.id"
        :review="githubReview"
        :shown="placed || reviewTab === 'diff'"
      >
        <template #comment="{ comment }">
          <LazyViewerCommentThread
            :comment="comment"
            keep-focus
            :version="drop.version"
            @cancel="showComments"
            @copy-link="copyCommentLink"
            @copy-prompt="copyCommentPrompt"
            @delete="removeComment"
            @delete-reply="(id, replyId) => state.removeReply(id, replyId)"
            @resolve="resolve"
          />
        </template>
      </LazyViewerPullDiff>
    </template>
    <template #ticket>
      <LazyViewerTicket
        v-if="ticket && githubReview"
        :ticket="ticket"
        :pull-url="githubReview.url"
        @pull="showReview()"
      />
    </template>
    <template #timeline="{ placed }">
      <LazyViewerTimeline
        v-if="githubReview && !trashed"
        :key="drop.id"
        :comments="comments"
        :drop-id="drop.id"
        :open="placed || reviewTab === 'timeline'"
        :review="githubReview"
        @select="focusComment"
      />
    </template>
    <template #comments="{ shown }"><ReuseList v-if="sidePanel" :shown="shown" /></template>
    <template #activity="{ placed }">
      <div v-if="placed || reviewTab === 'activity'" class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ReuseActivity />
      </div>
    </template>
    <template #details="{ placed }">
      <LazyViewerDetails
        v-if="placed || reviewTab === 'details'"
        v-model:width="docWidth"
        :done="docked ? sheetDone : undefined"
        :drop="drop"
        :facts="docFacts"
        :icons="detailIcons"
        :items="detailItems"
        :tools="menuOffered ? menuTools : []"
        :lifetime="drop.isOwner && (lifetime.fixed.value || lifetime.days.value > 0) ? lifetime : undefined"
        :related="related"
        :trash="drop.canTrash ? deleteDrop : undefined"
        :widths="widens ? widths : undefined"
        @pick="pickDetail"
      />
    </template>
    <template #shortcuts="{ placed }">
      <LazyShortcutList
        v-if="placed || reviewTab === 'shortcuts'"
        class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4"
        :groups="shortcutGroups"
      />
    </template>
    <template #actions>
      <LazyViewerPhoneActions
        v-if="reviewTab === 'actions'"
        :done="docked ? sheetDone : undefined"
        :items="sheetItems"
        @pick="pickAction"
      />
    </template>
    <template #chat>
      <ClientOnly>
        <LazyViewerChat
          v-if="chatOpened"
          v-show="!phone || chatShown || !reviewTab"
          :key="drop.id"
          ref="chatRef"
          v-model:shown="shownQuestion"
          :asked-at="decisionsAskedAt"
          :asker="droppedBy"
          :busy="deciding"
          :comments="comments"
          :decisions="decisions ?? []"
          :draft-scope="draftScope"
          :owner="drop.isOwner"
          :picks="currentPicks"
          :readonly="!canDecide"
          :reply-in="replyInThread"
          :peeking="phone && !chatShown"
          :unread="unreadMessages"
          :variants="variants?.variants"
          :version="drop.version"
          @answer="decide"
          @draft-change="trackPageDraft"
          @edit="editAnswerMessage"
          :pick="threadTab ? undefined : pickNote"
          :pin="chatPick && !threadTab ? submit : undefined"
          @open-comment="showPlace"
          @read="markSeen"
          @resolve="resolveQuestionThread"
          @unpick="popover = null"
          @open-thread="openChatThread"
          @show="showMessage"
        >
          <template #tray="{ news }"><ReuseChatTray :news="news" /></template>
          <template #agent-mentions="{ activity }">
            <LazyViewerAgentMentions
              v-if="me && reviewTab === 'chat'"
              :key="me.id"
              :user-id="me.id"
              :drop-id="drop.id"
              :version="drop.version"
              :activity="activity"
            />
          </template>
        </LazyViewerChat>
      </ClientOnly>
    </template>
    <template #thread="{ id }">
      <ClientOnly>
        <LazyViewerChat
          v-if="chatOpened"
          :key="`${drop.id}:${id}`"
          :ref="(chat) => holdThread(id, chat)"
          :asked-at="decisionsAskedAt"
          :asker="droppedBy"
          :comments="comments"
          :decisions="[]"
          :owner="drop.isOwner"
          :pick="threadTab === id ? pickNote : undefined"
          :picks="[]"
          :peeking="phone && threadShown !== id"
          :readonly="!canDecide"
          :reply-in="replyInThread"
          :thread="id"
          :unread="unreadMessages"
          :variants="variants?.variants"
          :version="drop.version"
          @draft-change="trackPageDraft"
          @open-comment="showPlace"
          @read="markSeen"
          @show="showMessage"
          @unpick="popover = null"
        >
          <template #tray><ReuseChatTray :thread="id" /></template>
          <template #agent-mentions="{ activity }">
            <LazyViewerAgentMentions
              v-if="me && threadShown === id"
              :key="me.id"
              :user-id="me.id"
              :drop-id="drop.id"
              :version="drop.version"
              :activity="activity"
            />
          </template>
        </LazyViewerChat>
      </ClientOnly>
    </template>
  </ViewerReviewLayout>

  <LazyViewerContextMenu
    v-if="menuOffered"
    ref="contextMenu"
    :key="drop.id"
    :after="menuAfter"
    :before="menuBefore"
    :drop="drop"
  />
  <Teleport to="body">
    <section
      v-if="floatShown"
      ref="floatRef"
      aria-label="New comment"
      class="fixed z-40 flex max-h-[min(24rem,60dvh)] origin-top-left flex-col overflow-y-auto overscroll-contain rounded-lg border border-default bg-default shadow-lg motion-safe:[animation:pop-in_150ms_var(--ease-out)]"
      :style="floatStyle"
    >
      <ReuseCommentTarget />
      <ReuseComposer />
    </section>
    <Transition
      enter-active-class="motion-safe:transition-[opacity,scale] motion-safe:duration-180 motion-safe:ease-[cubic-bezier(.23,1,.32,1)]"
      enter-from-class="scale-96 opacity-0"
      leave-active-class="motion-safe:transition-[opacity,scale] motion-safe:duration-120 motion-safe:ease-out"
      leave-to-class="scale-98 opacity-0"
    >
      <section
        v-if="pinThread"
        ref="pinRef"
        aria-label="Comment thread"
        class="fixed z-40 flex max-h-[min(28rem,60dvh)] flex-col overflow-hidden overscroll-contain border border-default bg-default shadow-lg"
        :class="threadSpot?.rail ? 'rounded-xl' : 'rounded-[6px_16px_16px_16px]'"
        role="dialog"
        :style="pinBubbleStyle"
        @keydown.esc="popover = null"
      >
        <ReuseCommentTarget />
        <ReuseComposer />
      </section>
    </Transition>
    <div
      v-if="selectionBarShown && !coarse"
      ref="selectionBarRef"
      class="fixed z-30 w-max -translate-x-1/2 -translate-y-full"
      :style="selectionBarStyle"
    >
      <ViewerSelectionBar
        :can-edit="canFormat"
        @comment="commentOnSelection()"
        @suggest="commentOnSelection(true)"
        @format="formatSelection"
      />
    </div>
    <p aria-live="polite" class="sr-only">
      {{ selection ? "Text selected. Press C to comment on it, or E to suggest new words." : "" }}
    </p>

    <LazyViewerLightbox
      v-if="lightbox"
      :alt="lightbox.alt"
      :can-comment="drop.canComment"
      :comments="imageComments.filter(onPage)"
      :draft="imageDraft"
      :from="lightbox.from"
      :src="lightbox.src"
      @close="closeLightbox"
      @pick="pickImage"
      @thread="(id, x, y) => (popover = { type: 'thread', id, x, y })"
    />
  </Teleport>
</template>

<style>
/*
 * The live editor (ViewerEditor.client.vue) renders Markdown with the reader's typeset, outside the reader's iframe. It reads
 * the same shadcn tokens as the app (shared/theme.css), and its size matches the iframe's 15px root (THEME_CSS). Like
 * the reader (shared/document-shell.css), it keeps the system font and paints the grain on the whole surface, not again
 * behind the text, so entering edit mode doesn't change the page's color or face.
 */
.drop-doc {
  --font-heading: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --comark-font: var(--font-heading);
  --comark-grain: none;
  background: var(--background) var(--surface-grain);
  background-size: var(--surface-grain-size);
  color: var(--foreground);
  font-size: 15px;
  line-height: 1.6;

  & .ProseMirror {
    outline: none;
    min-height: 60vh;
  }
  & .ProseMirror > :first-child {
    margin-block-start: 0;
  }
  /* An upload's card sits in the empty line it goes to, over the hint. */
  & .ProseMirror .is-empty:not(:has(.cue-upload))::before {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    pointer-events: none;
    color: var(--ui-text-dimmed);
  }
  & .ProseMirror-selectednode {
    outline: 2px solid var(--ui-border-accented);
    outline-offset: 2px;
    border-radius: 4px;
  }
}

/* Room above the code for its language select (ViewerCodeLanguages.vue). */
.drop-doc .ProseMirror pre {
  padding-top: 2.5em;
}

/* Code blocks carry Shiki's light colors inline and its dark ones as --shiki-dark (app/utils/code-highlight.ts). */
.dark .drop-doc .shiki-token {
  color: var(--shiki-dark) !important;
  font-style: var(--shiki-dark-font-style) !important;
  font-weight: var(--shiki-dark-font-weight) !important;
}

/* The bar over selected text comes from vite-hub/ui (CommentSelectionBar), which leaves the focus ring to the app. On
   the bar's ink surface, the ring is the page color. */
[data-slot="comment-selection-bar-action"]:focus-visible {
  outline: 2px solid var(--ui-text-inverted);
  outline-offset: 1px;
}
/* The editor's bar is the same surface, with a row of icon buttons that scrolls on a phone. */
.selection-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100vw - 26px);
  padding: 0;
  border: 0;
  background: none;
  box-shadow: none;
  font-family: var(--font-sans);
  overflow: auto hidden;
  scrollbar-width: none;
}
.selection-tools > [role="group"] {
  display: flex;
  flex: none;
  gap: 2px;
}
.selection-tools > [role="separator"] {
  flex: none;
  width: 1px;
  height: 16px;
  background: color-mix(in oklab, var(--ui-text-inverted) 18%, transparent);
}
.selection-tools [data-slot="comment-selection-bar"] {
  padding: 0;
  border: 0;
  background: none;
  box-shadow: none;
}
.selection-tools button {
  color: var(--vh-selection-bar-text);
}
.selection-tools button:hover {
  color: var(--ui-text-inverted);
}
.selection-tools button:disabled {
  opacity: 0.4;
}
.selection-tools button[aria-label] {
  flex: none;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  font-size: 16px;
}
.selection-tools button[aria-pressed="true"] {
  background: color-mix(in oklab, var(--ui-text-inverted) 18%, transparent);
  color: var(--ui-text-inverted);
}
</style>
