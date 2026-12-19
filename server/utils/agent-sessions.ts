import { and, desc, eq, isNotNull, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { HTTPError } from "vite-hub/server"
import type { ResponsibleSession } from "#shared/agent-thread"
import { dropAgentSessions } from "../databases/default/index"
import { notifyAgent } from "./agent-notices"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"

type Owned = Pick<DropRow, "id" | "ownerId">

const ofOwner = (drop: Owned) => and(eq(dropAgentSessions.dropId, drop.id), eq(dropAgentSessions.ownerId, drop.ownerId))

export async function agentSessions(drop: Owned) {
  const rows = await db
    .select()
    .from(dropAgentSessions)
    .where(and(ofOwner(drop), isNotNull(dropAgentSessions.lastPublishedAt)))
    .orderBy(desc(dropAgentSessions.lastPublishedAt))
  return rows.map(({ session, harness, lastPublishedAt }) => ({
    session,
    ...(harness ? { harness } : {}),
    lastPublishedAt: lastPublishedAt!,
  }))
}

export async function responsibleSession(drop: Owned): Promise<ResponsibleSession | null> {
  const [row] = await db
    .select()
    .from(dropAgentSessions)
    .where(ofOwner(drop))
    .orderBy(desc(dropAgentSessions.pickedAt), desc(dropAgentSessions.lastPublishedAt))
    .limit(1)
  if (!row) return null
  return {
    session: row.session,
    ...(row.harness ? { harness: row.harness } : {}),
    pickedBy: row.pickedBy ?? "publish",
    at: (row.pickedAt ?? row.lastPublishedAt)!,
  }
}

export async function pickAgentSession(drop: Owned, who: Pick<Identity, "actorKind">, session: string) {
  const pick = { pickedBy: who.actorKind === "agent" ? ("agent" as const) : ("owner" as const), pickedAt: Date.now() }
  await db.batch([
    db.update(dropAgentSessions).set({ pickedBy: null, pickedAt: null }).where(ofOwner(drop)),
    db
      .update(dropAgentSessions)
      .set(pick)
      .where(and(ofOwner(drop), eq(dropAgentSessions.session, session))),
    db
      .insert(dropAgentSessions)
      .values({ dropId: drop.id, ownerId: drop.ownerId, session, ...pick })
      .onConflictDoNothing(),
    db
      .delete(dropAgentSessions)
      .where(
        and(ofOwner(drop), sql`${dropAgentSessions.pickedAt} IS NULL AND ${dropAgentSessions.lastPublishedAt} IS NULL`),
      ),
  ])
  const responsible = await responsibleSession(drop)
  if (responsible?.session !== session)
    throw new HTTPError({ status: 409, statusText: "Another admin's session has that id on this drop." })
  await notifyAgent(drop)
  return responsible
}
