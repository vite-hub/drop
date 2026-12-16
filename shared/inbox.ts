export type InboxKind =
  | "task"
  | "mention"
  | "reply"
  | "comment"
  | "message"
  | "share"
  | "review"
  | "invitation"
  | "comment_request"

export type AccessRole = "view" | "comment"
export type AccessState = "pending" | "accepted" | "ignored" | "revoked"
export type AccessPerson = { id: string; name: string; image?: string | null; role?: AccessRole; pending?: boolean }

export type InboxItem = {
  access?: { role: AccessRole; state: AccessState; actionable: boolean }
  id: string
  kind: InboxKind
  createdAt: number
  read: boolean
  done?: boolean
  doneBy?: string
  author: {
    id: string
    name: string
    image?: string | null
    agent?: string | null
    via?: string | null
    model?: string | null
  }
  recipientName?: string
  subject: string
  body: string
  drop?: { id: string; title: string; url: string; label?: string | null }
  folder?: { id: string; title: string }
  threadId?: string
  comment?: number
  conversationId?: string
  link?: string
  snoozedUntil?: number
}

export type InboxListView = "pending" | "done" | "queue" | "snoozed"

export type InboxFolder = { queue?: boolean; id: string; title: string; updatedAt: number }

export type InboxPage = {
  items: InboxItem[]
  following: string[]
  followedFolders: InboxFolder[]
  nextWakeIn?: number
  next?: string
}

export type InboxSend = {
  to?: string
  subject?: string
  body: string
  conversationId?: string
  dropId?: string
  link?: string
  kind?: "message" | "share" | "review"
}

export const INBOX_PAGE = 30
export const INBOX_MAX_IDS = 100
export const INBOX_MAX_BODY = 8000
export const INBOX_MAX_SUBJECT = 160
export const INBOX_MAX_SNOOZE = 8 * 86_400_000

export const INBOX_COPY = "inbox-text-v1"

export function inboxVersion(url: string | URL) {
  const version = Number((typeof url === "string" ? new URL(url, "https://drop.invalid") : url).searchParams.get("v"))
  return version > 0 ? version : undefined
}
