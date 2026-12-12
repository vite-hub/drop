import { and, asc, desc, gt, isNotNull } from "drizzle-orm"
import { db } from "vite-hub/database"
import { watchEvents } from "../databases/default/index"

type ActivityType = NonNullable<(typeof watchEvents.$inferSelect)["type"]>

export interface Activity {
  seq: number
  id: string
  type: ActivityType
  occurredAt: number
  dropId: string
  version?: number
  ownerId: string
  teamId: string | null
  folderIds: string[]
  messageId?: string
}

const ACTIVITY_PAGE = 500

export async function activityStart() {
  const [last] = await db.select({ seq: watchEvents.seq }).from(watchEvents).orderBy(desc(watchEvents.seq)).limit(1)
  return last?.seq ?? 0
}

export async function listActivity(afterSeq: number, limit = ACTIVITY_PAGE): Promise<Activity[]> {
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
    .where(and(gt(watchEvents.seq, afterSeq), isNotNull(watchEvents.type), isNotNull(watchEvents.ownerId)))
    .orderBy(asc(watchEvents.seq))
    .limit(Math.min(Math.max(Math.floor(limit), 1), ACTIVITY_PAGE))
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
