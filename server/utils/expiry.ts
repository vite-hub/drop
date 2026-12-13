import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm"
import type { H3Event } from "vite-hub/server"
import { isbot } from "isbot"
import { db } from "vite-hub/database"
import { useServerEnv } from "vite-hub/env"
import { DAY_MS, DEFAULT_EXPIRY_DAYS, expiresAt, lifetimeDays } from "#shared/expiry"
import { drops } from "../databases/default/index"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { logError } from "./logs"

interface ExpiryPolicy {
  days: number
  custom: boolean
}

export function expiryPolicy(event?: H3Event): ExpiryPolicy {
  const { expiryDays, customExpiry } = useServerEnv(event).drop
  return { days: expiryDays >= 0 ? Math.floor(expiryDays) : DEFAULT_EXPIRY_DAYS, custom: customExpiry }
}

type ExpiryFields = Pick<typeof drops.$inferSelect, "createdAt" | "lastAccessedAt" | "lifetime">

export function isExpired(row: ExpiryFields, now: number, days: number) {
  const at = expiresAt(row, days)
  return at !== null && at <= now
}

export function inTrash(days: number, now = Date.now()) {
  if (!days) return isNotNull(drops.trashedAt)
  const deadline = sql`coalesce(${drops.lastAccessedAt}, ${drops.createdAt}) + CASE ${drops.lifetime}
    WHEN 'temporary' THEN ${lifetimeDays("temporary", days) * DAY_MS} WHEN 'review' THEN ${lifetimeDays("review", days) * DAY_MS} END`
  return or(isNotNull(drops.trashedAt), and(isNull(drops.parentId), sql`ifnull(${deadline} <= ${now}, 0)`))!
}

export function isHumanVisit(headers: Headers, kind: "beacon" | "document") {
  const agent = headers.get("user-agent")?.trim()
  if (!agent || isbot(agent)) return false
  if (kind === "beacon") return headers.get("sec-fetch-site") === "same-origin"
  return headers.get("sec-fetch-mode") === "navigate" && headers.get("sec-fetch-dest") === "document"
}

export async function recordVisit(event: H3Event, row: DropRow, who: Identity | null, kind: "beacon" | "document") {
  if (who?.actorKind === "agent" || !isHumanVisit(event.req.headers, kind)) return
  const now = Date.now()
  const { days } = expiryPolicy(event)
  if (row.trashedAt || row.quarantinedAt || isExpired(row, now, days)) return
  try {
    if (who?.userId === row.ownerId && (row.ownerLastOpenedAt === null || row.ownerLastOpenedAt <= now - DAY_MS)) {
      await db
        .update(drops)
        .set({
          ownerFirstOpenedAt: sql`coalesce(${drops.ownerFirstOpenedAt}, ${now})`,
          ownerLastOpenedAt: sql`max(coalesce(${drops.ownerLastOpenedAt}, 0), ${now})`,
        })
        .where(and(eq(drops.id, row.id), eq(drops.ownerId, who.userId)))
    }
    if (!days || row.lifetime === "keep" || (row.lastAccessedAt ?? row.createdAt) > now - DAY_MS) return
    await renewDrop(
      row.ancestors?.at(-1) ?? row,
      now,
      sql`coalesce(${drops.lastAccessedAt}, ${drops.createdAt}) <= ${now - DAY_MS}`,
    )
  } catch (error) {
    logError(event, error, { action: "drop-visit" })
  }
}

export const renewDrop = (row: { id: string }, now = Date.now(), when = sql`1`) =>
  db
    .update(drops)
    .set({ lastAccessedAt: now })
    .where(and(eq(drops.id, row.id), when))
