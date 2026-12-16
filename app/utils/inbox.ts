import type { InboxSwipe } from "~/composables/useInboxSwipe"
import { inboxVersion, type InboxItem } from "../../shared/inbox"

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
  invitation: "invited you",
  comment_request: "asked to comment",
  review: "sent a review",
  task: "",
}

export const inboxVerb = (item: InboxItem) => VERBS[item.kind]

export function conversationNeedsRefresh(items: InboxItem[], feed: InboxItem[]) {
  if (!items.length || !feed.length) return false
  const loaded = new Map(items.map((item) => [item.id, item]))
  if (!loaded.has(feed[0]!.id)) return true
  return feed.some(({ id, access }) => {
    const previous = loaded.get(id)
    return (
      previous &&
      (access?.state !== previous.access?.state ||
        access?.role !== previous.access?.role ||
        access?.actionable !== previous.access?.actionable)
    )
  })
}

const groupKey = (item: InboxItem) =>
  item.kind === "task"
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

export function inboxDay(at: number, now: Date) {
  const day = new Date(at)
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()) /
      86_400_000,
  )
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  return day.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(day.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

export function inboxThread(items: InboxItem[], item: InboxItem) {
  if (!item.threadId && !item.conversationId) return [item]
  return items.filter(
    (other) =>
      other.id === item.id ||
      (item.threadId && other.threadId === item.threadId) ||
      (item.conversationId && other.conversationId === item.conversationId),
  )
}

export function inboxDoneTargets(items: InboxItem[], done: boolean) {
  return items.filter((item) => !item.recipientName && Boolean(item.done) !== done)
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
  const version = inboxVersion(url)
  return {
    drop: item.drop.id,
    ...(comment > 0 ? { comment: String(comment) } : {}),
    ...(version ? { v: String(version) } : {}),
    item: item.id,
  }
}

export const followable = (folder: { kind: string; share: string; role?: string | null; trashedAt: number | null }) =>
  folder.kind === "folder" && folder.role !== "notes-folder" && folder.trashedAt === null && folder.share !== "private"
