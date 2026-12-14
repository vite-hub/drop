import { and, eq, inArray } from "drizzle-orm"
import { db } from "vite-hub/database"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import type { H3Event } from "vite-hub/server"
import { inboxFollows } from "../databases/default/index"
import { afterResponse } from "./logs"

async function send(users: string[]) {
  if (!users.length) return
  const [error] = await useRealtime("inbox").room("items").notify({ type: "inbox" }, { users })
  if (error) throw error
}

export function notifyInbox(users: string[], event?: H3Event) {
  if (isRealtimeAvailable()) return afterResponse(event, send(users), "inbox-notify")
}

export function notifyQueues(event: H3Event | undefined, ...folders: (string | null)[]) {
  const ids = folders.filter((id) => id !== null)
  if (!ids.length || !isRealtimeAvailable()) return
  const work = db
    .select({ userId: inboxFollows.userId })
    .from(inboxFollows)
    .where(and(eq(inboxFollows.queue, true), inArray(inboxFollows.dropId, ids)))
    .then((rows) => send(rows.map(({ userId }) => userId)))
  return afterResponse(event, work, "inbox-notify")
}
