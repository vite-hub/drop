import {
  commentNeedsAttention,
  indexCommentDeliveries,
  type CommentDelivery,
  type CommentDeliveryClock,
  type CommentsOutboxEntry,
} from "vite-hub/comments/client"
import type { DropComment } from "#shared/types"

export const WAITING_NOTICE_MS = 2000

export const waitingLabel = (delivery: CommentDelivery) =>
  delivery.status === "failed" ? "Not sent" : "Waiting to send"

type DeliveryAction = "sign-in" | "retry" | "copy" | "edit" | "discard"

interface DeliveryLine {
  state: "waiting" | "sign-in" | "plan" | "gone" | "refused"
  text: string
  actions: readonly DeliveryAction[]
}

export function deliveryLine(delivery: CommentDelivery, since: number, now: number): DeliveryLine | undefined {
  const status = delivery.error?.status ?? 0
  const why = delivery.error?.why
  if (status === 402) return { state: "plan", text: why || "Plan limit reached", actions: ["retry"] }
  if (delivery.status === "failed") {
    if (status === 0)
      return { state: "refused", text: why || "The browser didn't save this comment", actions: ["retry", "discard"] }
    if (status === 403 || status === 404)
      return { state: "gone", text: "This drop no longer takes comments", actions: ["copy", "discard"] }
    return {
      state: "refused",
      text: why || "The server didn't take this comment",
      actions: ["edit", "discard"],
    }
  }
  if (status === 401) return { state: "sign-in", text: "Sign in to send", actions: ["sign-in", "discard"] }
  if (now - since < WAITING_NOTICE_MS) return undefined
  return { state: "waiting", text: "Waiting to send", actions: [] }
}

export const troubleCount = (entries: readonly CommentsOutboxEntry[], clock: CommentDeliveryClock) =>
  entries.filter((entry) => commentNeedsAttention(entry, clock)).length

export function panelDelivery(
  comments: readonly DropComment[],
  entries: readonly CommentsOutboxEntry[],
  clock: CommentDeliveryClock,
) {
  const open = comments.filter((comment) => !comment.resolved)
  return indexCommentDeliveries(
    open.map((comment) => ({ id: comment.id, messages: [comment, ...comment.replies] })),
    entries,
    clock,
  )
}
