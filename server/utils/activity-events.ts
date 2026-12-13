import { and, eq, isNotNull, min, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { emit } from "vite-hub/events"
import { activityCursor, webhooks } from "../databases/default/index"
import { type ActivityEvent, activityEventName, type WebhookEvent } from "#shared/webhooks"
import { listActivity } from "./activity"

type DropActivityEvents = { [Type in WebhookEvent as `drop.${Type}`]: ActivityEvent }

declare module "vite-hub/events" {
  interface HubEvents extends DropActivityEvents {}
}

const PAGE = 500
const CURSOR = "events"

let running: Promise<number> | undefined
let again = false

async function listenersStart() {
  const [row] = await db
    .select({ cursor: min(webhooks.cursor) })
    .from(webhooks)
    .where(and(eq(webhooks.state, "active"), isNotNull(webhooks.cursor)))
  return row?.cursor ?? null
}

async function emitted() {
  const [row] = await db.select({ seq: activityCursor.seq }).from(activityCursor).where(eq(activityCursor.name, CURSOR))
  return row?.seq ?? 0
}

async function advance(seq: number) {
  await db
    .insert(activityCursor)
    .values({ name: CURSOR, seq, updatedAt: Date.now() })
    .onConflictDoUpdate({
      target: activityCursor.name,
      set: { seq: sql`max(${activityCursor.seq}, excluded.seq)`, updatedAt: Date.now() },
    })
}

async function publish() {
  const start = await listenersStart()
  if (start === null) return 0
  let after = Math.max(start, await emitted())
  let sent = 0
  for (;;) {
    const page = await listActivity(after, PAGE)
    if (!page.length) break
    let last = after
    try {
      for (const activity of page) {
        await emit(activityEventName(activity.type), activity, { key: activity.id })
        last = activity.seq
        sent++
      }
    } finally {
      if (last > after) await advance(last)
    }
    after = last
    if (page.length < PAGE) break
  }
  return sent
}

export function publishActivity() {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      let sent = await publish()
      while (again) {
        again = false
        sent += await publish()
      }
      return sent
    } finally {
      running = undefined
      again = false
    }
  })()
  return running
}
