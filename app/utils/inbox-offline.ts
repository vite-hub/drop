import { INBOX_COPY, inboxVersion, type InboxItem, type InboxPage } from "#shared/inbox"
import { inboxCache, rememberOwner } from "../lib/inbox-storage.client"

function offlineItem(item: InboxItem): InboxItem {
  const { id, kind, createdAt, read, done, subject, body, conversationId, comment, threadId, folder, recipientName } =
    item
  const v = item.drop && inboxVersion(item.drop.url)
  return {
    id,
    kind,
    createdAt,
    read,
    done,
    snoozedUntil: item.snoozedUntil,
    subject,
    body,
    conversationId,
    comment,
    ...(item.question ? { question: item.question } : {}),
    threadId,
    folder,
    recipientName,
    author: { id: item.author.id, name: item.author.name, agent: item.author.agent },
    drop: item.drop && { id: item.drop.id, title: item.drop.title, url: `/drops/${item.drop.id}${v ? `?v=${v}` : ""}` },
  }
}

export function offlinePage(page: InboxPage) {
  return { items: page.items.map(offlineItem), next: page.next, following: [], followedFolders: [] }
}

export function rememberInbox(owner: string | undefined, key: string, response: Response, page: InboxPage) {
  if (!owner || !response.ok || response.headers.get("x-drop-offline") !== `${INBOX_COPY}/${owner}`) return
  const current = prefetchedSession()
  void inboxCache(owner)
    .put(key, offlinePage(page))
    .then(() => current() && rememberOwner(owner))
    .catch(() => undefined)
}

export async function savedInbox(owner: string | undefined, key: string, error?: unknown) {
  if (!owner) return
  const cache = inboxCache(owner)
  if (error instanceof Error && "status" in error && error.status && Number(error.status) < 500) {
    if ([401, 403, 404, 410].includes(Number(error.status))) await cache.clear().catch(() => undefined)
    return
  }
  return cache.get(key).catch(() => undefined)
}
