import type { CommentAttachment, DropComment, DropDecision, DropPick, DropPickMessage } from "#shared/types"
import { mentionedIn, type MentionedName } from "../components/viewer/mention-text"

type Decision = DropDecision & { pick: DropPick | null; thread: DropPickMessage[] }
type Variant = { id: string; label: string }

export type PickMode = "box" | "draw" | "design"
export type ChatSpeaker = { name: string; image?: string | null; agent?: boolean }
export type ChatReplyTarget = { comment: string; message?: string } | { question: number; message?: string }

type ChatMessage = {
  kind: "message"
  id: string
  messageId?: string
  at: number
  mine: boolean
  from: ChatSpeaker
  body: string
  mentioned?: MentionedName[]
  attachments: CommentAttachment[]
  pending?: boolean
  ref?: { label: string; comment: DropComment }
  reply?: ChatReplyTarget
  quotes?: string
  thread?: string
  threaded?: boolean
  quickReplies?: string[]
  edit?: DropPickMessage
}

type ChatQuestion = {
  kind: "question"
  id: string
  at: number
  mine: false
  from: ChatSpeaker
  question: string
  options: string[]
  index?: number
  reply?: ChatReplyTarget
}

export type ChatItem = ChatMessage | ChatQuestion

export function variantOf(selector: string, variants: readonly Variant[]) {
  return variants.find(({ id }) => selector.startsWith(`#${id}`) && !/[\w-]/.test(selector.charAt(id.length + 1)))
}

function commentRef(comment: DropComment, variants: readonly Variant[]) {
  if (comment.kind === "page") return undefined
  const variant = variantOf(comment.selector, variants)
  return { label: variant ? `Comment #${comment.n} · ${variant.label}` : `Comment #${comment.n}`, comment }
}

const speakerOf = (message: Pick<DropComment, "agent" | "authorName" | "authorImage">): ChatSpeaker =>
  message.agent ? { name: message.agent.name, agent: true } : { name: message.authorName, image: message.authorImage }

const answer = (pick: DropPick, mine: boolean, body: string): ChatMessage => ({
  kind: "message",
  id: `answer:${pick.id}:${pick.at}`,
  at: pick.at,
  mine,
  from: { name: pick.by ?? "Someone", image: pick.image },
  body,
  attachments: pick.images ?? [],
})

function threadOf(comment: DropComment) {
  const placed = comment.kind !== "page"
  const started = comment.threadedAt ?? comment.replies.find((reply) => reply.replyTo === comment.id)?.createdAt
  return {
    threaded: placed || started !== undefined,
    holds: (reply: DropComment["replies"][number]) =>
      placed || reply.replyTo === comment.id || (started !== undefined && reply.createdAt >= started),
  }
}

export type ChatThread = { id: string; title: string; replies: number; unread: number; done: boolean; at: number }
export function chatThreads(comments: readonly DropComment[], unread: ReadonlySet<string>): ChatThread[] {
  return comments.map((comment) => {
    const replies = comment.replies.filter(threadOf(comment).holds)
    return {
      id: comment.id,
      title: comment.body.trim().split("\n")[0] || comment.quote || `Comment #${comment.n}`,
      replies: replies.length,
      unread: replies.filter((reply) => unread.has(reply.id)).length,
      done: comment.resolved,
      at: replies.at(-1)?.createdAt ?? comment.createdAt,
    }
  })
}

export const chatText = (item: ChatItem) =>
  item.kind === "question" ? item.question : item.body || item.ref?.label || item.attachments[0]?.filename || ""

export function chatItems(input: {
  comments: readonly DropComment[]
  decisions: readonly Decision[]
  askedAt: number
  asker: ChatSpeaker
  owner: boolean
  variants?: readonly Variant[]
}): ChatItem[] {
  const variants = input.variants ?? []
  const items: ChatItem[] = []
  for (const comment of input.comments) {
    const { threaded, holds } = threadOf(comment)
    items.push({
      kind: "message",
      id: comment.id,
      messageId: comment.messageId,
      at: comment.createdAt,
      mine: comment.mine && !comment.agent,
      from: speakerOf(comment),
      body: comment.body,
      mentioned: mentionedIn(comment, comment.people),
      attachments: comment.attachments,
      pending: Boolean(comment.delivery),
      ref: commentRef(comment, variants),
      reply: { comment: comment.id },
      threaded,
      quickReplies: comment.agent ? comment.quickReplies : undefined,
    })
    for (const reply of comment.replies) {
      const inThread = holds(reply)
      items.push({
        kind: "message",
        id: reply.id,
        at: reply.createdAt,
        mine: reply.mine && !reply.agent,
        from: speakerOf(reply),
        body: reply.body,
        mentioned: mentionedIn(reply, comment.people),
        attachments: reply.attachments,
        pending: Boolean(reply.delivery),
        reply: { comment: comment.id, message: reply.id },
        quotes: reply.replyTo === comment.id ? undefined : (reply.replyTo ?? (inThread ? undefined : comment.id)),
        thread: inThread ? comment.id : undefined,
        threaded,
      })
    }
  }
  input.decisions.forEach((decision, index) => {
    const { pick } = decision
    const mine = Boolean(pick?.mine) || Boolean(decision.decide && input.owner)
    if (pick?.beforeEdit)
      items.push(
        {
          kind: "question",
          id: `replaced:${pick.id}:${pick.at}`,
          at: pick.at - 1,
          mine: false,
          from: input.asker,
          question: pick.question,
          options: pick.choices.map(({ title }) => title),
        },
        answer(pick, mine, [pick.choices.map(({ title }) => title).join(", "), pick.text].filter(Boolean).join("\n")),
      )
    const id = `question:${decision.id}`
    items.push({
      kind: "question",
      id,
      at: input.askedAt,
      mine: false,
      from: input.asker,
      question: decision.question,
      options: decision.options.map(({ title }) => title),
      index,
      reply: { question: index },
    })
    if (pick && !pick.beforeEdit) {
      const told = decision.thread.some((message) => !message.agent && message.body === pick.text)
      const text = told ? "" : (pick.text ?? "")
      if (text || pick.images?.length)
        items.push({ ...answer(pick, mine, text), reply: { question: index }, quotes: id })
    }
    for (const message of decision.thread)
      items.push({
        kind: "message",
        id: message.id,
        at: message.at,
        mine: message.mine,
        from: message.agent
          ? { name: message.agent.name, agent: true }
          : { name: message.by ?? "Someone", image: message.image },
        body: message.body,
        mentioned: mentionedIn(message),
        attachments: message.images ?? [],
        pending: message.id.startsWith("pending-"),
        reply: { question: index, message: message.id },
        quotes: message.replyTo ?? id,
        edit: message.mine && !message.id.startsWith("pending-") ? message : undefined,
      })
  })
  return items.sort((a, b) => a.at - b.at)
}
