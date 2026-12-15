import { desc, eq } from "drizzle-orm"
import { db } from "vite-hub/database"
import type { AgentMetadata } from "#shared/agent"
import type { DropAction } from "#shared/types"
import { dropActions, user } from "../databases/default/index"
import { actorOf, agentOf, sessionThreadOf } from "./comments"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"

export function recordAction(
  drop: Pick<DropRow, "id" | "version">,
  who: Identity,
  kind: DropAction["kind"],
  declared?: AgentMetadata,
  at = Date.now(),
) {
  return db.insert(dropActions).values({
    dropId: drop.id,
    version: drop.version,
    kind,
    userId: who.userId,
    agent: agentOf(actorOf(who, declared), sessionThreadOf(declared)),
    at,
  })
}

export async function recentActions(id: string, reader: string): Promise<DropAction[]> {
  const rows = await db
    .select({
      id: dropActions.id,
      version: dropActions.version,
      kind: dropActions.kind,
      at: dropActions.at,
      authorName: user.name,
      userId: user.id,
      agent: dropActions.agent,
    })
    .from(dropActions)
    .innerJoin(user, eq(user.id, dropActions.userId))
    .where(eq(dropActions.dropId, id))
    .orderBy(desc(dropActions.id))
    .limit(100)
  return rows.map(({ userId, agent, ...row }) => ({
    ...row,
    agent: agent && userId !== reader ? { ...agent, thread: undefined } : agent,
  }))
}
