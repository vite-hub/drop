import * as v from "valibot"
import type { AGENT_FEED_STATUSES } from "./agent-feed"
import type { CommentReply } from "./types"

export const AGENT_PICKERS = ["owner", "agent"] as const
export const AgentSessionId = v.pipe(v.string(), v.minLength(1), v.maxLength(320))

const commentNumber = v.pipe(v.number(), v.integer(), v.minValue(1))
const CommentNumbers = v.pipe(v.array(commentNumber), v.maxLength(50))
export const StoredCommentNumbers = v.pipe(v.string(), v.parseJson(), CommentNumbers)
export const AgentMessageSchema = v.object({
  body: v.pipe(v.string(), v.trim(), v.maxLength(4000)),
  comments: v.optional(CommentNumbers, []),
  requestId: v.pipe(v.string(), v.uuid()),
})

export interface AgentMessage extends CommentReply {
  comments?: number[]
}

export interface AgentMessageStatus {
  status: (typeof AGENT_FEED_STATUSES)[number]
  via?: string
  at: number
}

export interface ResponsibleSession {
  session: string
  harness?: string
  pickedBy: (typeof AGENT_PICKERS)[number] | "publish"
  at: number
}

export interface AgentConversation {
  thread: AgentMessage[]
  statuses: Record<string, AgentMessageStatus>
  responsible: ResponsibleSession | null
  sessions: { session: string; harness?: string; lastPublishedAt: number }[]
  machine: { label: string | null; online: boolean }
  pageActions: never[]
}
