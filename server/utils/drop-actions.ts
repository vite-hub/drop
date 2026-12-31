import { desc, eq } from "drizzle-orm"
import { db } from "vite-hub/database"
import { defineActions } from "whoacted"
import type { AgentMetadata } from "#shared/agent"
import { actionLabels, type DropAction } from "#shared/types"
import { dropActions, user } from "../databases/default/index"
import { actorOf, agentOf } from "./comments"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { afterSave } from "./logs"

const actions = defineActions(actionLabels)

export const recordAction = (...action: Parameters<typeof actionRow>) =>
  afterSave(actionRow(...action), "record-action", action[0].id)

export function actionRow(
  drop: Pick<DropRow, "id" | "version">,
  who: Identity,
  kind: DropAction["kind"],
  declared?: AgentMetadata,
  at = Date.now(),
) {
  const event = actions[kind]({
    principal: { id: who.userId },
    subject: drop.id,
    at,
    ...(who.actorKind === "agent" && { client: who.actorName, agent: declared ?? {} }),
  })
  return db.insert(dropActions).values({
    dropId: event.subject,
    version: drop.version,
    kind: event.action,
    userId: event.principal.id,
    agent: agentOf(actorOf(who, declared), declared?.session?.thread),
    at: event.at,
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
