import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { useSchedule } from "vite-hub/schedule"
import type { H3Event } from "vite-hub/server"
import { inboxFollows } from "../databases/default/index"
import { afterResponse, logError } from "./logs"

export async function sendInboxNotice(users: string[]) {
  if (!users.length) return
  const [error] = await useRealtime("inbox").room("items").notify({ type: "inbox" }, { users })
  if (error) throw error
}

export function notifyInbox(users: string[], event?: H3Event) {
  if (isRealtimeAvailable()) return afterResponse(event, sendInboxNotice(users), "inbox-notify")
}

export async function nextInboxWake(userId: string, from: number) {
  const [wake] = await db.all<{ at: number | null }>(sql`
    SELECT min(at) AS at FROM (
      SELECT min(snoozed_until) AS at FROM inbox_task_receipts WHERE user_id = ${userId} AND snoozed_until >= ${from}
      UNION ALL
      SELECT min(snoozed_until) FROM inbox_deliveries WHERE user_id = ${userId} AND snoozed_until >= ${from}
      UNION ALL
      SELECT min(snoozed_until) FROM inbox_pick_mentions WHERE user_id = ${userId} AND snoozed_until >= ${from}
      UNION ALL
      SELECT min(snoozed_until) FROM inbox_messages WHERE recipient_id = ${userId} AND snoozed_until >= ${from}
    )`)
  return wake!.at
}

export async function scheduleInboxWake(event: H3Event, userId: string, until: number) {
  if (!isRealtimeAvailable()) return
  const [error] = await useSchedule("inbox-snooze").start({ at: new Date(until), payload: { userId } })
  if (error) logError(event, error, { action: "inbox-snooze" })
}

export function notifyQueues(event: H3Event | undefined, ...folders: (string | null)[]) {
  const ids = folders.filter((id) => id !== null)
  if (!ids.length || !isRealtimeAvailable()) return
  const work = db
    .select({ userId: inboxFollows.userId })
    .from(inboxFollows)
    .where(and(eq(inboxFollows.queue, true), inArray(inboxFollows.dropId, ids)))
    .then((rows) => sendInboxNotice(rows.map(({ userId }) => userId)))
  return afterResponse(event, work, "inbox-notify")
}
