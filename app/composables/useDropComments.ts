import {
  compareCommentActivity,
  type CommentsTransport,
  type CommentThread,
  type CommentUser,
  createCommentsClient,
  createRestTransport,
  matchesCommentQuery,
} from "vite-hub/comments/client"
import { type CommentCan, useComments } from "vite-hub/ui/headless"
import type { DropComment } from "#shared/types"
import type { Sent } from "~/composables/useDrop"
import type { CommentPlace } from "~/utils/comment-outbox"

async function settled<T>(sent: Promise<Sent<T>>) {
  const result = await sent
  if (!("value" in result)) throw new Error(result.error ?? "That didn't go through. Try again.")
  return result.value
}

function useDropComments(options: {
  source: () => DropComment[]
  removeComment?: (id: string) => Promise<void>
  page: () => string | undefined
  prepareComment?: () => Promise<void> | undefined
  currentBuild?: () => DropComment["build"]
  scope?: () => readonly string[] | null
  fields?: { missing: Ref<string[]>; take: () => Pick<CommentPlace, "fields"> }
}) {
  const state = injectDrop()!
  const { data: me } = useMe()
  const rest = createRestTransport()
  const drop = () => state.drop.data.value
  const subject = computed(() => commentSubject(drop()))
  const user = computed<CommentUser | undefined>(() =>
    me.value
      ? { id: me.value.id, name: me.value.name, ...(me.value.image ? { image: me.value.image } : {}) }
      : undefined,
  )

  const files = new Map<string, File>()
  let next = 0
  const stash = (list: File[]) =>
    list.map((file) => {
      const key = `file:${++next}`
      files.set(key, file)
      return key
    })
  const take = (keys: readonly string[] | undefined) =>
    (keys ?? []).flatMap((key) => {
      const file = files.get(key)
      files.delete(key)
      return file ? [file] : []
    })

  const threadOf = (id: string) => {
    const comment = state.findComment(id)
    if (!comment) throw new Error("This comment is gone.")
    return toThread(comment, subject.value)
  }

  async function addPageComment(
    body: string,
    attached: File[] | (() => File[]) = [],
    mentions: string[] = [],
  ): Promise<Sent<DropComment>> {
    const id = drop()?.id
    try {
      const ready = options.prepareComment?.()
      if (ready) await ready
    } catch (error) {
      return { error: error instanceof Error ? error.message : undefined }
    }
    if (drop()?.id !== id) return { error: "The document changed." }
    return state.addComment(
      {
        kind: "page",
        selector: "",
        ox: 0,
        oy: 0,
        ow: 0,
        oh: 0,
        ...(options.page() ? { page: options.page() } : {}),
        build: options.currentBuild?.(),
        ...options.fields?.take(),
      },
      body,
      typeof attached === "function" ? attached() : attached,
      mentions,
    )
  }

  const threads = computed(() => {
    const scope = options.scope?.()
    const ids = scope && new Set(scope)
    const source = options.source()
    return (ids ? source.filter((comment) => ids.has(comment.id)) : source)
      .map((comment) => toThread(comment, subject.value))
      .sort(compareCommentActivity)
  })

  const transport: CommentsTransport = {
    list: async (query) =>
      threads.value.filter((thread) => matchesCommentQuery(thread, query, user.value)).slice(0, query.limit ?? 200),
    get: async (input) => {
      const found = options
        .source()
        .find((comment) => ("threadId" in input ? comment.id === input.threadId : comment.n === input.n))
      return found ? toThread(found, subject.value) : null
    },
    async create(input) {
      const missing = options.fields?.missing.value
      if (missing?.length) throw new Error(`Fill in ${missing.join(", ")}.`)
      const comment = await settled(addPageComment(input.body, () => take(input.attachments), input.mentions))
      return toThread(comment, subject.value)
    },
    async reply(input) {
      await settled(state.addReply(input.threadId, input.body, take(input.attachments), input.mentions))
      return threadOf(input.threadId)
    },
    async edit(input) {
      await settled(state.editMessage(input.threadId, input.messageId, input.body, input.mentions))
      return threadOf(input.threadId)
    },
    async delete({ threadId, messageId }) {
      if (!messageId || state.findComment(threadId)?.messageId === messageId) {
        await (options.removeComment ?? state.removeComment)(threadId)
        return null
      }
      await state.removeReply(threadId, messageId)
      return threadOf(threadId)
    },
    async resolve({ threadId }) {
      await state.resolveComment(threadId, true)
      return threadOf(threadId)
    },
    async reopen({ threadId }) {
      await state.resolveComment(threadId, false)
      return threadOf(threadId)
    },
    users: (input) => (user.value ? rest.users({ ...input, subject: subject.value }) : Promise.resolve([])),
  }

  const mine = (author: CommentUser) => Boolean(user.value && author.id === user.value.id)
  const canResolve = (authorId: string) => {
    const shown = drop()
    if (!shown || !user.value) return false
    return shown.isOwner || user.value.id === authorId || (subject.value.kind === "site" && shown.canComment)
  }
  const can: CommentCan = (action, { thread, message }) => {
    const shown = drop()
    if (!shown) return false
    if (action === "reply") return shown.canComment && (!thread.delivery || thread.delivery.error?.status !== 401)
    if (action === "resolve") return !thread.delivery && canResolve(thread.author.id)
    if (!message || message.delivery) return false
    if (action === "edit") return mine(message.author)
    return shown.isOwner || mine(message.author)
  }

  const client = createCommentsClient({ transport, user: user.value })
  watch(
    [options.source, () => options.scope?.(), subject],
    () => void client.refresh().catch((error: unknown) => reportClientError("comments-refresh", error)),
    { flush: "post" },
  )
  const comments = useComments({ client, subject, user, can, hotkey: false })
  watch(
    () => drop()?.id,
    () => files.clear(),
  )
  onScopeDispose(() => files.clear())

  const images = computed(() => attachmentsOf(options.source()))
  const people = computed(() => {
    const named = new Map<string, CommentUser>()
    for (const comment of options.source())
      for (const { image, ...person } of comment.people)
        named.set(person.id, { ...person, ...(image ? { image } : {}) })
    return [...named.values()]
  })
  return {
    comments,
    user,
    people,
    can,
    canResolve,
    upload: async (list: File[]) => stash(list),
    attachmentUrl: (key: string) => {
      const file = images.value.get(key)
      const url = key.startsWith(LOCAL_ATTACHMENT) && file ? file.url : rest.attachmentUrl(key)
      return { url, ...(file ? { name: file.filename, type: file.contentType } : {}) }
    },
    thread: (comment: DropComment): CommentThread => toThread(comment, subject.value),
    addPageComment,
    currentBuild: options.currentBuild,
    reply: async (id: string, body: string, mentions: string[], attached: File[]) => {
      await transport.reply({ threadId: id, body, mentions, attachments: stash(attached) })
    },
    edit: (id: string, messageId: string, body: string, mentions: string[]) =>
      transport.edit({ threadId: id, messageId, body, mentions }),
    users: (query: string) => transport.users({ query }),
  }
}

export const [provideDropComments, injectDropComments] = createInjectionState(useDropComments)
