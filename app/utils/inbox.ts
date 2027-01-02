import type { InboxSwipe } from "~/composables/useInboxSwipe"
import { inboxSummary, inboxVersion, type InboxItem } from "../../shared/inbox"

export type InboxGroup = {
  key: string
  head: InboxItem
  items: InboxItem[]
  unread: number
}

const VERBS: Record<InboxItem["kind"], string> = {
  mention: "mentioned you",
  reply: "replied",
  comment: "commented",
  message: "wrote to you",
  share: "shared a drop",
  review: "sent a review",
  task: "",
}

export const inboxVerb = (item: InboxItem) => VERBS[item.kind]

export function inboxPreviewBodies(items: InboxItem[]) {
  const bodies: string[] = []
  let remaining = 3000
  for (const { body } of items.slice(-3)) {
    if (remaining <= 0) break
    bodies.push(body.slice(0, remaining))
    remaining -= body.length + "\n\n".length
  }
  return bodies
}

export function inboxSwipeBodies(item: InboxItem, excerpt?: string[]) {
  if (excerpt?.some(Boolean)) {
    if (
      item.kind === "task" &&
      excerpt.length === 1 &&
      normalizedLine(excerpt[0]!) === normalizedLine(previewTitle(item))
    ) {
      return []
    }
    return excerpt
  }
  const body = item.kind === "task" ? inboxPreview(item).excerpt : item.body
  return body ? [body] : []
}

const normalizedLine = (text: string) => text.replace(/\s+/g, " ").trim()
const previewTitle = (item: InboxItem) => (item.conversationId ? item.subject : (item.drop?.title ?? item.subject))

export function inboxPreview(item: InboxItem) {
  const title = previewTitle(item)
  const heading = normalizedLine(title)
  const repeated = heading === inboxSummary(item.body).trim() || heading === normalizedLine(item.body)
  return { title, excerpt: repeated ? "" : item.body }
}

export function inboxSource(item: InboxItem, userId: string | undefined) {
  if (item.kind !== "task" || item.author.id !== userId) return {}
  const title = item.subject
  const handle = /^X: @([a-zA-Z0-9_]{1,15})(?=\s|$)/.exec(title)?.[1]
  const project = /^(?:Q-\d+ · )?(ViteHub|Drop|Discord|Nuxt|T3)(?=[: ]|$)/.exec(title)?.[1]
  return { handle, project }
}

export function conversationNeedsRefresh(items: InboxItem[], feed: InboxItem[]) {
  if (!items.length || !feed.length) return false
  return !items.some((item) => item.id === feed[0]!.id)
}

const groupKey = (item: InboxItem) =>
  item.question && item.drop
    ? `question:${item.drop.id}:${inboxVersion(item.drop.url)}:${item.question}`
    : item.kind === "task"
      ? item.id
      : item.kind === "message" || item.conversationId
        ? `conversation:${item.conversationId ?? item.id}`
        : item.threadId
          ? `thread:${item.threadId}`
          : item.drop
            ? `drop:${item.drop.id}`
            : `item:${item.id}`

export function inboxGroups(items: InboxItem[]): InboxGroup[] {
  const groups = new Map<string, InboxGroup>()
  for (const item of items) {
    const key = groupKey(item)
    const group = groups.get(key)
    if (group) {
      group.items.push(item)
      group.unread += item.read ? 0 : 1
    } else groups.set(key, { key, head: item, items: [item], unread: item.read ? 0 : 1 })
  }
  return [...groups.values()]
}

export type InboxEntry = { key: string; row: InboxItem; items: InboxItem[] }

export function inboxTrail(listed: InboxEntry[], before: InboxEntry[], open: string | undefined, keepAll: boolean) {
  const trail = [...listed]
  let place = 0
  for (const was of before) {
    const at = trail.findIndex((entry) => entry.key === was.key)
    const entry = trail[at]
    if (entry) {
      if (was.row.id === open && entry.row.id !== open) trail[at] = { ...was, items: [was.row, ...entry.items] }
      place = at + 1
    } else if (keepAll || was.row.id === open) trail.splice(place++, 0, was)
  }
  return trail
}

export const inboxRowUpdates = (items: InboxItem[]) => (items[0]?.conversationId ? undefined : items)

export const phoneBar = (reader: { phone: boolean; canComment: boolean; signedIn: boolean; pillOnly: boolean }) =>
  reader.phone && reader.canComment && reader.signedIn && !reader.pillOnly

export function inboxDayLabel(now: Date) {
  const year = now.getFullYear()
  const today = new Date(year, now.getMonth(), now.getDate()).getTime()
  const options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }
  let sameYear: Intl.DateTimeFormat | undefined
  let otherYear: Intl.DateTimeFormat | undefined
  return (at: number) => {
    const day = new Date(at)
    const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
    const days = Math.round((today - midnight) / 86_400_000)
    if (days <= 0) return "Today"
    if (days === 1) return "Yesterday"
    if (day.getFullYear() === year) return (sameYear ??= new Intl.DateTimeFormat(undefined, options)).format(day)
    return (otherYear ??= new Intl.DateTimeFormat(undefined, { ...options, year: "numeric" })).format(day)
  }
}

export function inboxThread(items: InboxItem[], item: InboxItem) {
  if (item.question) return items.filter((other) => groupKey(other) === groupKey(item))
  if (!item.threadId && !item.conversationId) return [item]
  return items.filter(
    (other) =>
      other.id === item.id ||
      (item.threadId && other.threadId === item.threadId) ||
      (item.conversationId && other.conversationId === item.conversationId),
  )
}

export function inboxDoneTargets(items: InboxItem[], done: boolean) {
  const now = Date.now()
  return items.filter((item) => !item.recipientName && Boolean(item.done) !== done && (item.snoozedUntil ?? 0) <= now)
}

export function inboxFinishTargets(items: InboxItem[], done: boolean) {
  if (done && items.some((item) => !item.recipientName)) {
    const incoming = inboxDoneTargets(items, true)
    if (incoming.length) return incoming
    return items.filter((item) => item.recipientName && item.done === false)
  }
  const now = Date.now()
  return items.filter((item) => Boolean(item.done) !== done && (item.snoozedUntil ?? 0) <= now)
}

export type InboxAction = (threadId?: string) =>
  | {
      item: InboxItem
      restore: boolean
      finish: (item: InboxItem, snoozeUntil?: number) => Promise<boolean>
    }
  | undefined

export type InboxUndo = { available: boolean; run: () => boolean }

export type InboxNav = { swipe: InboxSwipe; at: number; count: number; hasMore: boolean }
export type InboxStep = (by: number) => Promise<boolean>

export type InboxView = "messages" | "done"

export function inboxDropTarget(items: InboxItem[], selected: InboxItem | undefined, threadId?: string) {
  if (!threadId) return selected?.threadId ? undefined : selected
  return selected?.threadId === threadId ? selected : items.find((item) => item.threadId === threadId)
}

export function inboxQuery(item: InboxItem): Record<string, string> {
  if ((item.kind === "message" || item.conversationId) && !(item.kind === "review" && item.drop))
    return { conversation: item.conversationId ?? item.id, item: item.id }
  if (!item.drop) return { item: item.id }
  const url = new URL(item.drop.url, "https://drop.invalid")
  const comment = item.comment ?? Number(url.searchParams.get("comment"))
  const reply = url.searchParams.get("reply")
  const version = inboxVersion(url)
  return {
    drop: item.drop.id,
    ...(comment > 0 ? { comment: String(comment) } : {}),
    ...(item.question ? { question: item.question } : {}),
    ...(reply ? { reply } : {}),
    ...(version ? { v: String(version) } : {}),
    item: item.id,
  }
}

export const followable = (folder: { kind: string; share: string; role?: string | null; trashedAt: number | null }) =>
  folder.kind === "folder" && folder.role !== "notes-folder" && folder.trashedAt === null && folder.share !== "private"
