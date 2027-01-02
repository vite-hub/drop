import { commentAnchor } from "#shared/comment-anchor"
import type { DraftWrite } from "#shared/draft-blocks"
import { dropPath } from "#shared/links"
import type { CommentReply, DropComment, DropDetail, DropSummary, DropVersion } from "#shared/types"
import type { FetchContext } from "ofetch"
import * as v from "valibot"
import { commentRequestId, replyKey, replyMessageId } from "vite-hub/comments/client"
import type { CommentPlace, SiteCommentPlace } from "../utils/comment-outbox"

export type Sent<T> = { value: T } | { error?: string }

function useDrop(id: MaybeRefOrGetter<string>, version?: MaybeRefOrGetter<number | undefined>) {
  const notify = useNotify()
  const query = computed(() => (toValue(version) ? { v: toValue(version) } : {}))
  const route = useRoute()
  const inbox = route.path === "/inbox"
  const folder = () => (typeof route.query.in === "string" ? route.query.in : undefined)
  const prefetchedDrops = new WeakSet<object>()
  const dropKey = () => keys.drop(toValue(id), toValue(version))
  const commentsKey = () => keys.comments(toValue(id), toValue(version))
  const detailCache = import.meta.client
    ? prefetchedOptions(
        dropKey,
        (data) => {
          if (typeof data === "object" && data !== null) prefetchedDrops.add(toRaw(data))
        },
        (key) => prefetchedDropKey(key, folder()),
        inbox,
      )
    : {}
  const drop = useApi<DropDetail>(() => `/api/drops/${toValue(id)}`, {
    key: dropKey,
    query: computed(() => ({ ...query.value, in: folder(), omit: "content" })),
    ...detailCache,
  })
  let prefetchedComments = false
  let mounted = false
  const PRIMARY_WINDOW_MS = 2_000
  let primaryUntil = 0
  const primaryUsed = new Set<string>()
  const commentRead = (context: FetchContext) => {
    if (typeof context.request !== "string") return
    if (Date.now() > primaryUntil) {
      primaryUsed.clear()
      return
    }
    if (primaryUsed.has(context.request)) return
    primaryUsed.add(context.request)
    context.request += "/refresh"
    context.options.method = "POST"
  }
  const preferPrimaryComments = () => {
    primaryUntil = Date.now() + PRIMARY_WINDOW_MS
    primaryUsed.clear()
  }
  const commentCache = import.meta.client
    ? prefetchedOptions(commentsKey, () => (prefetchedComments = true), undefined, inbox)
    : {}
  const comments = useApi<DropComment[]>(() => `/api/drops/${toValue(id)}/comments`, {
    key: commentsKey,
    query,
    default: () => [],
    onRequest: commentRead,
    ...commentCache,
  })
  function refreshStaleComments() {
    if (!prefetchedComments) return
    prefetchedComments = false
    if (preparedCopy(commentsKey()) === toRaw(comments.data.value)) return
    void comments.refresh()
  }
  watch(comments.data, () => {
    if (mounted) refreshStaleComments()
  })
  let visited: string | undefined
  function visit() {
    const detail = drop.data.value
    if (!detail || detail.id === visited || document.visibilityState !== "visible") return
    visited = detail.id
    const prefetched = prefetchedDrops.delete(toRaw(detail))
    $fetch(`/api/drops/${detail.id}/visit`, {
      method: "POST",
      ...(prefetched ? { query: { prefetched: 1 } } : {}),
    }).catch((error: unknown) => reportClientError("visit", error, { drop: detail.id }))
  }
  onMounted(() => {
    mounted = true
    refreshStaleComments()
    useEventListener(document, "visibilitychange", visit)
    watch(() => drop.data.value?.id, visit, { immediate: true, flush: "post" })
  })

  const wrote = createEventHook<void>()
  let lastLocalWrite = -Infinity
  const markLocalWrite = () => {
    lastLocalWrite = Date.now()
  }
  const notifyWrote = () => {
    markLocalWrite()
    if (comments.status.value === "pending") {
      forgetPrefetched(commentsKey(), comments.data.value)
      preferPrimaryComments()
      void comments.refresh({ dedupe: "cancel" })
    }
    void wrote.trigger()
  }
  const wroteRecently = (windowMs = 3_000) => Date.now() - lastLocalWrite < windowMs

  function updateSavedComments(change: (before: DropComment[]) => DropComment[]) {
    const before = comments.data.value
    comments.data.value = carryPrefetched(before, change(before))
  }

  const subject = () => ({ kind: "drop", id: toValue(id) })
  const app = useCommentsOutbox()
  const disposed = ref(false)
  onScopeDispose(() => {
    disposed.value = true
  })
  app.attach({
    reading: () => !disposed.value && comments.status.value === "pending",
    drop: () => toValue(id),
    async created(_requestId, comment) {
      if (comment) {
        updateSavedComments((before) => {
          const list = !before.length && comments.status.value === "pending" ? offlineComments(commentsKey()) : before
          return [...list.filter((item) => item.id !== comment.id), comment]
        })
      } else await Promise.all([comments.refresh(), refreshNuxtData(keys.review(toValue(id)))])
      notifyWrote()
    },
    replied(_requestId, threadId, reply) {
      updateComment(threadId, (comment) => {
        const reopens = comment.resolved && !reply.agent && reply.createdAt > (comment.resolvedAt ?? 0)
        const replies = [...comment.replies.filter((item) => item.id !== reply.id), reply]
        return {
          ...comment,
          ...(reopens ? { resolved: false, resolvedAt: null, resolvedBy: null } : {}),
          threadedAt: comment.threadedAt ?? (reply.replyTo === threadId ? reply.createdAt : undefined),
          replies: replies.sort((a, b) => a.createdAt - b.createdAt),
        }
      })
      notifyWrote()
    },
    refresh: () => Promise.all([comments.refresh(), refreshNuxtData(keys.review(toValue(id)))]),
  })
  const view = () => ({
    drop: toValue(id),
    author: app.author,
    accepted: app.accepted,
  })
  const replyIds = shallowRef<ReadonlyMap<string, string>>(new Map())
  watch(
    () => waitingReplies(comments.data.value, app.entries.value, view()),
    async (replies) => {
      const missing = replies.filter(([thread, requestId]) => !replyIds.value.has(replyKey(thread, requestId)))
      if (!missing.length) return
      const found = await Promise.all(
        missing.map(async ([thread, requestId]) => {
          const message = await replyMessageId(thread, requestId).catch(() => undefined)
          return message ? [[replyKey(thread, requestId), message] as const] : []
        }),
      )
      if (found.flat().length) replyIds.value = new Map([...replyIds.value, ...found.flat()])
    },
    { immediate: true },
  )
  const imageUrls = fileUrls()
  watch(app.entries, (entries) => imageUrls.keep(fileKeys(entries)))
  onScopeDispose(() => imageUrls.clear())
  const list = computed(() =>
    withOutbox(comments.data.value, app.entries.value, {
      ...view(),
      replyIds: replyIds.value,
      fileUrl: (key, file) => imageUrls.urlOf(key, file),
    }),
  )
  const findComment = (commentId: string) => list.value.find((comment) => comment.id === commentId)

  async function addComment(
    input: CommentPlace,
    body: string,
    files: File[] = [],
    mentions: string[] = [],
    deferredFiles?: Promise<File[]>,
  ): Promise<Sent<DropComment>> {
    const requestId = commentRequestId()
    try {
      const displayed = drop.data.value
      const at = toValue(version)
      const revision = at ?? displayed?.version ?? 0
      const pinned = at ?? (displayed?.kind === "app" && !input.changes ? undefined : displayed?.version)
      const target = toValue(id)
      const inputSubject = subject()
      const client = app.ready() ?? (await app.writable())
      markLocalWrite()
      const thread = await client.create({
        subject: inputSubject,
        anchor: commentAnchor(input),
        body,
        mentions,
        files,
        deferredFiles,
        requestId,
        metadata: targetMetadata({
          route: "comment",
          drop: target,
          ...(pinned ? { v: pinned } : {}),
          version: revision,
          place: input,
        }),
      })
      const comment = list.value.find((item) => item.requestId === requestId || item.id === thread.id)
      if (!comment) throw new Error("The comment didn't stay in this browser. Try again.")
      return { value: comment }
    } catch (error) {
      return { error: notify.problem(error, "Couldn't keep the comment") }
    }
  }

  async function addSiteComment(origin: string, place: SiteCommentPlace, body: string, files: Blob[]) {
    try {
      const inputSubject = subject()
      const revision = drop.data.value?.version ?? 0
      const client = app.ready() ?? (await app.writable())
      markLocalWrite()
      await client.create({
        subject: inputSubject,
        anchor: commentAnchor({ ...place, kind: "image", selector: "body > img" }),
        body,
        files,
        requestId: commentRequestId(),
        metadata: targetMetadata({
          route: "review",
          drop: inputSubject.id,
          version: revision,
          origin,
          place,
        }),
      })
      return true
    } catch (error) {
      notify.fail("Couldn't keep the comment", error)
      return false
    }
  }

  const waiting = (commentId: string, messageId = commentId) => {
    const comment = findComment(commentId)
    const message =
      comment?.messageId === messageId ? comment : comment?.replies.find((reply) => reply.id === messageId)
    return message?.delivery?.requestId
  }
  async function discard(requestId: string, title: string) {
    if (await app.discard(requestId)) return
    notify.alert(title, "It's on its way to the server. Delete it once it's there.")
  }

  async function resolveComment(commentId: string, resolved: boolean) {
    if (waiting(commentId)) return
    const before = comments.data.value
    const resolvedAt = (comment: DropComment) =>
      resolved ? Math.max(Date.now(), ...comment.replies.map((reply) => reply.createdAt)) : null
    comments.data.value = before.map((comment) =>
      comment.id === commentId
        ? { ...comment, resolved, resolvedAt: resolvedAt(comment), resolvedBy: resolved ? comment.resolvedBy : null }
        : comment,
    )
    const optimistic = comments.data.value
    try {
      markLocalWrite()
      const saved = await $fetch<{ resolvedAt: number | null; resolvedBy: DropComment["resolvedBy"] }>(
        `/api/comments/${commentId}`,
        { method: "PATCH", body: { resolved } },
      )
      if (comments.data.value === optimistic) {
        comments.data.value = carryPrefetched(
          before,
          optimistic.map((comment) =>
            comment.id === commentId && resolved
              ? { ...comment, resolvedAt: saved.resolvedAt, resolvedBy: saved.resolvedBy }
              : comment,
          ),
        )
      }
      if (resolved) void refreshNuxtData([keys.inbox, keys.inboxDone])
      notifyWrote()
    } catch (error) {
      comments.data.value = before
      notify.fail("Couldn't update the comment", error)
    }
  }

  async function removeComment(commentId: string) {
    const requestId = waiting(commentId)
    if (requestId) return discard(requestId, "Couldn't delete the comment")
    try {
      markLocalWrite()
      await $fetch(`/api/comments/${commentId}`, { method: "DELETE" })
      updateSavedComments((before) => before.filter((comment) => comment.id !== commentId))
      notifyWrote()
    } catch (error) {
      notify.fail("Couldn't delete the comment", error)
    }
  }

  function updateComment(commentId: string, change: (comment: DropComment) => DropComment) {
    updateSavedComments((before) => before.map((comment) => (comment.id === commentId ? change(comment) : comment)))
  }

  async function addReply(
    commentId: string,
    body: string,
    files: File[] = [],
    mentions: string[] = [],
    replyTo?: string,
  ): Promise<Sent<CommentReply>> {
    const requestId = commentRequestId()
    try {
      const inputSubject = subject()
      const client = app.ready() ?? (await app.writable())
      if (!findComment(commentId)?.delivery)
        replyIds.value = new Map([
          ...replyIds.value,
          [replyKey(commentId, requestId), await replyMessageId(commentId, requestId)],
        ])
      markLocalWrite()
      await client.reply({
        threadId: commentId,
        body,
        mentions,
        files,
        requestId,
        subject: inputSubject,
        ...(replyTo ? { replyTo } : {}),
      })
      const reply = list.value.flatMap((comment) => comment.replies).find((item) => item.requestId === requestId)
      if (!reply) throw new Error("The reply didn't stay in this browser. Try again.")
      return { value: reply }
    } catch (error) {
      return { error: notify.problem(error, "Couldn't keep the reply") }
    }
  }

  async function editMessage(
    commentId: string,
    messageId: string,
    body: string,
    mentions: string[] = [],
  ): Promise<Sent<CommentReply>> {
    const requestId = waiting(commentId, messageId)
    if (requestId) {
      if (!(await app.edit(requestId, body, mentions)))
        return { error: "It's on its way to the server. Edit it once it's there." }
      const comment = findComment(commentId)
      const edited = comment?.replies.find((reply) => reply.id === messageId) ?? comment
      return edited ? { value: { ...edited, id: messageId } } : { error: "This comment is gone." }
    }
    try {
      markLocalWrite()
      const edited = await $fetch<CommentReply>(`/api/comments/${commentId}/messages/${messageId}`, {
        method: "PATCH",
        body: { body, mentions },
      })
      updateSavedComments((before) =>
        before.map((comment) => {
          if (comment.id !== commentId) return comment
          if (comment.messageId === messageId)
            return {
              ...comment,
              body: edited.body,
              mentions: edited.mentions,
              mentionNames: edited.mentionNames,
              editedAt: edited.editedAt,
            }
          return {
            ...comment,
            replies: comment.replies.map((reply) =>
              reply.id === messageId ? { ...edited, attachments: reply.attachments, replyTo: reply.replyTo } : reply,
            ),
          }
        }),
      )
      notifyWrote()
      return { value: edited }
    } catch (error) {
      return { error: notify.problem(error, "Couldn't edit the message") }
    }
  }

  async function removeReply(commentId: string, replyId: string) {
    const requestId = waiting(commentId, replyId)
    if (requestId) return discard(requestId, "Couldn't delete the reply")
    try {
      markLocalWrite()
      await $fetch(`/api/comments/${commentId}/replies/${replyId}`, { method: "DELETE" })
      updateComment(commentId, (comment) => ({
        ...comment,
        replies: comment.replies.filter((reply) => reply.id !== replyId),
      }))
      notifyWrote()
    } catch (error) {
      notify.fail("Couldn't delete the reply", error)
    }
  }

  const reloadVersion = () =>
    Promise.all([drop.refresh(), comments.refresh(), refreshNuxtData([keys.drops, keys.tree, keys.pinned, keys.usage])])

  async function acceptSuggestion(commentId: string) {
    try {
      const next = await $fetch<DropSummary & { resolved: boolean }>(`/api/comments/${commentId}/accept`, {
        method: "POST",
      })
      await reloadVersion()
      notify.say(`Published v${next.version}${next.resolved ? "" : "; the thread changed and stayed open"}`, {
        action: { label: "Undo", onClick: () => void undo(commentId) },
      })
      return true
    } catch (error) {
      await Promise.allSettled([
        drop.refresh(),
        comments.refresh(),
        refreshNuxtData([keys.drops, keys.tree, keys.pinned, keys.usage]),
      ])
      notify.fail("Couldn't accept the suggestion", error)
      return false
    }
  }
  async function writeDraft(input: DraftWrite) {
    try {
      const next = await $fetch<DropSummary & { draft: string; note?: string; unchanged?: boolean }>(
        `/api/drops/${toValue(id)}/drafts`,
        { method: "POST", body: { ...input, base: drop.data.value?.version, revision: drop.data.value?.revision } },
      )
      if (next.unchanged) return "unchanged" as const
      await reloadVersion()
      notify.say(next.note ? `Published v${next.version}: ${next.note}` : `Published v${next.version}`)
      return true
    } catch (error) {
      notify.fail(
        input.op === "promote"
          ? "Couldn't promote the text"
          : input.op === "discard"
            ? "Couldn't discard the suggestion"
            : "Couldn't save your text",
        error,
      )
      return false
    }
  }
  async function undo(commentId: string) {
    try {
      const next = await $fetch<DropSummary>(`/api/comments/${commentId}/accept`, { method: "DELETE" })
      await reloadVersion()
      notify.done(`Published v${next.version} without it`)
    } catch (error) {
      await Promise.allSettled([
        drop.refresh(),
        comments.refresh(),
        refreshNuxtData([keys.drops, keys.tree, keys.pinned, keys.usage]),
      ])
      notify.fail("Couldn't undo the suggestion", error)
    }
  }

  return {
    drop,
    comments,
    commentRead,
    preferPrimaryComments,
    wroteRecently,
    list,
    outboxEntries: app.entries,
    onWrote: wrote.on,
    findComment,
    addComment,
    addSiteComment,
    resolveComment,
    removeComment,
    addReply,
    editMessage,
    removeReply,
    acceptSuggestion,
    writeDraft,
  }
}

export const [provideDrop, injectDrop] = createInjectionState(useDrop)

export function useVersionTo() {
  const route = useRoute()
  const state = injectDrop()!
  return (version: Pick<DropVersion, "version">) =>
    route.path.startsWith("/d/") && state.drop.data.value
      ? dropPath(state.drop.data.value, version.version)
      : `/drops/${state.drop.data.value?.id}?v=${version.version}`
}

export const waitingForReview = (error: unknown) =>
  errorData(error, v.object({ shareReview: v.literal("pending") })) !== undefined

export function useHerePath() {
  const route = useRoute()
  const router = useRouter()
  return computed(() => router.resolve({ path: route.path, query: route.query }).fullPath)
}
