import type { AgentConversation, AgentMessage, AgentMessageStatus } from "#shared/agent-thread"

type Status = AgentMessageStatus["status"]

const LINES: Record<Status, string> = {
  sent: "Sent",
  delivered: "Delivered",
  queued: "Queued while the session is busy",
  working: "Working",
  replied: "Replied",
  failed: "Not delivered",
  gone: "The session is gone",
  cancelled: "Cancelled",
  ended: "The session ended without replying",
}

export function agentStatusLine(status: Status, online: boolean, signIn = false) {
  if (status !== "sent") return LINES[status]
  if (signIn) return "Not delivered: reconnect Everyplace"
  return online ? LINES.sent : "Waiting for your computer"
}

export const answerStatusLine = (status: Status, online: boolean, signIn: boolean) =>
  status === "ended" ? "Read by the session" : agentStatusLine(status, online, signIn)

export const isFailing = (status: Status, signIn: boolean) =>
  status === "failed" || status === "gone" || (status === "sent" && signIn)

export const isFinalStatus = (status: Status) => ["replied", "failed", "gone", "cancelled", "ended"].includes(status)

export const canSuggest = (body: string, suggested: string) => !body || body === suggested

export const isPendingStart = (status: Status) => ["sent", "queued", "working"].includes(status)

export type PromptSlot = { kind: "copy" } | { kind: "start" } | { kind: "status"; status: Status | "starting" | null }

export function promptSlot(agent?: Pick<AgentConversation, "machine" | "start" | "notice">): PromptSlot {
  if (!agent?.machine.online) return { kind: "copy" }
  if (agent.start.last && isPendingStart(agent.start.last.status)) return { kind: "status", status: "starting" }
  if (!agent.start.allowed) return { kind: "status", status: agent.notice?.status ?? null }
  return agent.machine.canStart ? { kind: "start" } : { kind: "copy" }
}

export function shortSession(session: string) {
  const id = session.split(/[/:]|%3A/i).at(-1)!
  return id.length > 12 ? id.slice(0, 8) : id
}

export function activeMessageSession(statuses: Record<string, AgentMessageStatus>) {
  const messages = Object.values(statuses)
  return (
    messages.findLast(({ status, session }) => session && status === "working")?.session ??
    messages.findLast(({ status, session }) => session && (status === "delivered" || status === "queued"))?.session
  )
}

export async function sendAgainInput(message: Pick<AgentMessage, "body" | "comments" | "attachments">) {
  const files = await Promise.all(
    message.attachments.map(
      async (file) =>
        new File([await $fetch<Blob>(file.url, { responseType: "blob" })], file.filename, { type: file.contentType }),
    ),
  )
  return [{ body: message.body, comments: message.comments ?? [], requestId: crypto.randomUUID() }, files] as const
}
