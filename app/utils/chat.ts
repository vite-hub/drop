import type { CommentAttachment, DropComment, DropDecision, DropPick, DropPickMessage } from "#shared/types"

type Decision = DropDecision & { pick: DropPick | null; thread: DropPickMessage[] }
type Variant = { id: string; label: string }

export type ChatMessage = {
  kind: "message"
  id: string
  at: number
  mine: boolean
  from: string
  body: string
  attachments: CommentAttachment[]
  pending?: boolean
  ref?: { label: string; comment: DropComment }
}

export type ChatQuestion = {
  kind: "question"
  id: string
  at: number
  question: string
  options: string[]
  picked: number[]
  index?: number
  multiple?: boolean
  replaced?: boolean
}

export type ChatItem = ChatMessage | ChatQuestion

/** The variant a comment sits in, when its selector starts inside a prototype's `#v-…` section. */
export function variantOf(selector: string, variants: readonly Variant[]) {
  return variants.find(({ id }) => selector.startsWith(`#${id}`) && !/[\w-]/.test(selector.charAt(id.length + 1)))
}

function commentRef(comment: DropComment, variants: readonly Variant[]) {
  if (comment.kind === "page") return undefined
  const variant = variantOf(comment.selector, variants)
  return { label: variant ? `Comment #${comment.n} · ${variant.label}` : `Comment #${comment.n}`, comment }
}

const answerText = (pick: DropPick) =>
  [pick.choices.map(({ title }) => title).join(", "), pick.text].filter(Boolean).join("\n")

const answer = (pick: DropPick, mine: boolean): ChatMessage => ({
  kind: "message",
  id: `answer:${pick.id}:${pick.at}`,
  at: pick.at,
  mine,
  from: pick.by ?? "Someone",
  body: answerText(pick),
  attachments: pick.images ?? [],
})

/**
 * Drop's chat, oldest first: every comment and reply, each question the agent asked with its answer right below, and
 * the talk under each question. Comments placed on the content keep a label that says which one they are.
 */
export function chatItems(input: {
  comments: readonly DropComment[]
  decisions: readonly Decision[]
  previous?: readonly DropPick[]
  askedAt: number
  owner: boolean
  variants?: readonly Variant[]
}): ChatItem[] {
  const variants = input.variants ?? []
  const items: ChatItem[] = []
  for (const comment of input.comments) {
    const ref = commentRef(comment, variants)
    items.push({
      kind: "message",
      id: comment.id,
      at: comment.createdAt,
      mine: comment.mine,
      from: comment.agent?.name ?? comment.authorName,
      body: comment.body,
      attachments: comment.attachments,
      pending: Boolean(comment.delivery),
      ref,
    })
    for (const reply of comment.replies)
      items.push({
        kind: "message",
        id: reply.id,
        at: reply.createdAt,
        mine: reply.mine,
        from: reply.agent?.name ?? reply.authorName,
        body: reply.body,
        attachments: reply.attachments,
        pending: Boolean(reply.delivery),
        ref,
      })
  }
  const replaced = (pick: DropPick, mine: boolean) => {
    items.push(
      {
        kind: "question",
        id: `replaced:${pick.id}:${pick.at}`,
        at: pick.at - 1,
        question: pick.question,
        options: pick.choices.map(({ title }) => title),
        picked: pick.choices.map((_, index) => index),
        replaced: true,
      },
      answer(pick, mine),
    )
  }
  for (const pick of input.previous ?? []) replaced(pick, Boolean(pick.mine))
  input.decisions.forEach((decision, index) => {
    const pick = decision.pick
    const mine = Boolean(pick?.mine) || Boolean(decision.decide && input.owner)
    if (pick?.beforeEdit) replaced(pick, mine)
    const current = pick && !pick.beforeEdit ? pick : null
    items.push({
      kind: "question",
      id: `question:${decision.id}`,
      at: input.askedAt,
      question: decision.question,
      options: decision.options.map(({ title }) => title),
      picked: current?.choices.map(({ option }) => option).filter((option) => option >= 0) ?? [],
      index,
      ...(decision.multiple ? { multiple: true } : {}),
    })
    if (current) items.push(answer(current, mine))
    for (const message of decision.thread)
      items.push({
        kind: "message",
        id: message.id,
        at: message.at,
        mine: message.mine,
        from: message.agent?.name ?? message.by ?? "Someone",
        body: message.body,
        attachments: message.images ?? [],
      })
  })
  return items.sort((a, b) => a.at - b.at)
}
