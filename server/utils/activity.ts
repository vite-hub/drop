import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, type SQL } from "drizzle-orm"
import { commentsSchema } from "vite-hub/comments/database"
import { db } from "vite-hub/database"
import { TEAM_DROP } from "#shared/share"
import type { ActivityEvent, WebhookEvent } from "#shared/webhooks"
import { watchEvents } from "../databases/default/index"

const ACTIVITY_PAGE = 500
const messages = commentsSchema.vitehubCommentMessages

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
      threadId: messages.threadId,
    })
    .from(watchEvents)
    .leftJoin(messages, eq(messages.id, watchEvents.messageId))
    .where(and(isNotNull(watchEvents.type), isNotNull(watchEvents.ownerId), where))
    .orderBy(asc(watchEvents.seq))
    .limit(limit)
  return rows.map(({ type, occurredAt, dropId, version, ownerId, folderIds, messageId, threadId, ...row }) => ({
    ...row,
    type: type!,
    occurredAt: occurredAt!,
    dropId: dropId!,
    ...(type === "approval.granted" && version !== null ? { version } : {}),
    ownerId: ownerId!,
    folderIds: folderIds ?? [],
    ...(messageId ? { messageId } : {}),
    ...(threadId ? { threadId } : {}),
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
        ? owner.id === TEAM_DROP
          ? undefined
          : eq(watchEvents.teamId, owner.id)
        : and(isNull(watchEvents.teamId), eq(watchEvents.ownerId, owner.id)),
      inArray(watchEvents.type, [...types]),
      gte(watchEvents.occurredAt, since),
    ),
    limit,
  )
}
