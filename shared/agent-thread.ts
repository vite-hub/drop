import * as v from "valibot"
import type { NoticeStatus } from "everyplace-connect/protocol"
import type { PageAction } from "./page-actions"
import type { CommentReply } from "./types"

const commentNumber = v.pipe(v.number(), v.integer(), v.minValue(1))
const CommentNumbers = v.pipe(v.array(commentNumber), v.maxLength(50))
export const StoredMessageContext = v.object({
  comments: v.pipe(v.string(), v.parseJson(), CommentNumbers),
  action: v.optional(v.pipe(v.string(), v.parseJson(), v.object({ id: v.string(), label: v.string() }))),
})
const RequestId = v.pipe(v.string(), v.uuid())
export const AgentMessageSchema = v.object({
  body: v.pipe(v.string(), v.trim(), v.maxLength(4000)),
  comments: v.optional(CommentNumbers, []),
  requestId: RequestId,
})
export const AgentProject = v.pipe(v.string(), v.maxLength(200, "Keep the project under 200 characters."))
export const AgentStartSchema = v.object({
  project: v.pipe(AgentProject, v.trim(), v.minLength(1)),
  requestId: RequestId,
})
export const AgentActionSchema = v.object({ requestId: RequestId, version: v.pipe(v.number(), v.integer()) })

export interface AgentMessage extends CommentReply {
  comments?: number[]
  action?: Pick<PageAction, "id" | "label">
}

export interface AgentMessageStatus {
  status: NoticeStatus
  session?: string
  via?: string
  at: number
}

export interface AgentAnswerStatus extends AgentMessageStatus {
  questionId: string
  question: string | null
  sentAt: number
}

export interface ResponsibleSession {
  session: string
  harness?: string
  pickedBy: "owner" | "agent" | "publish"
  at: number
}

export interface AgentStart {
  project: string | null
  projects: string[]
  last: { status: AgentMessageStatus["status"]; at: number; session?: string } | null
}

export interface AgentConversation {
  thread: AgentMessage[]
  statuses: Record<string, AgentMessageStatus>
  answers: AgentAnswerStatus[]
  notice: AgentMessageStatus | null
  responsible: ResponsibleSession | null
  sessions: { session: string; harness?: string; lastPublishedAt: number }[]
  machine: { online: boolean; canStart: boolean; signIn: boolean }
  version: number
  pageActions: PageAction[]
  start: AgentStart & { allowed: boolean }
}
