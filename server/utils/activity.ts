import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, type SQL } from "drizzle-orm"
import { db } from "vite-hub/database"
import type { ActivityEvent, WebhookEvent } from "#shared/webhooks"
import { watchEvents } from "../databases/default/index"

const ACTIVITY_PAGE = 500

export async function activityStart() {
  const [last] = await db.select({ seq: watchEvents.seq }).from(watchEvents).orderBy(desc(watchEvents.seq)).limit(1)
  return last?.seq ?? 0
}

async function readActivity(where: SQL | undefined, limit: number): Promise<ActivityEvent[]> {
  const rows = await db
    .select({
      seq: watchEvents.seq,
      id: watchEvents.id,
      type: watchEvents.type,
      occurredAt: watchEvents.occurredAt,
      dropId: watchEvents.activityDropId,
      version: watchEvents.version,
      ownerId: watchEvents.ownerId,
      teamId: watchEvents.teamId,
      folderIds: watchEvents.folderIds,
      messageId: watchEvents.messageId,
    })
    .from(watchEvents)
    .where(and(isNotNull(watchEvents.type), isNotNull(watchEvents.ownerId), where))
    .orderBy(asc(watchEvents.seq))
    .limit(limit)
  return rows.map(({ type, occurredAt, dropId, version, ownerId, folderIds, messageId, ...row }) => ({
    ...row,
    type: type!,
    occurredAt: occurredAt!,
    dropId: dropId!,
    ...(type === "approval.granted" && version !== null ? { version } : {}),
    ownerId: ownerId!,
    folderIds: folderIds ?? [],
    ...(messageId ? { messageId } : {}),
  }))
}

export function listActivity(afterSeq: number, limit = ACTIVITY_PAGE) {
  return readActivity(gt(watchEvents.seq, afterSeq), Math.min(Math.max(Math.floor(limit), 1), ACTIVITY_PAGE))
}

export function ownerActivitySince(
  owner: { kind: "user" | "team"; id: string },
  types: readonly WebhookEvent[],
  since: number,
  limit: number,
) {
  return readActivity(
    and(
      owner.kind === "team"
        ? eq(watchEvents.teamId, owner.id)
        : and(isNull(watchEvents.teamId), eq(watchEvents.ownerId, owner.id)),
      inArray(watchEvents.type, [...types]),
      gte(watchEvents.occurredAt, since),
    ),
    limit,
  )
}
