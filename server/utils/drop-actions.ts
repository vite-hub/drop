import { and, desc, eq, sql, type SQL } from "drizzle-orm"
import type { BatchItem, BatchResponse } from "drizzle-orm/batch"
import { db } from "vite-hub/database"
import { defineActions } from "whoacted"
import type { AgentMetadata } from "#shared/agent"
import { actionLabels, type DropAction } from "#shared/types"
import { dropActions, drops, user } from "../databases/default/index"
import { actorOf, agentOf } from "./comments"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { afterSave } from "./logs"

const actions = defineActions(actionLabels)

export const recordAction = (...action: Parameters<typeof actionRow>) =>
  afterSave(actionRow(...action), "record-action", action[0].id)

export type Writes = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]
export type Save = <T extends Writes>(changes: SQL | undefined, ...writes: T) => Promise<BatchResponse<T>>
export const inBatch: Save = (_changes, ...writes) => db.batch(writes)

export function actionRecorder(drop: Pick<DropRow, "id" | "version">, who: Identity, declared?: AgentMetadata) {
  let recorded = false
  return async <T extends Writes>(
    kind: DropAction["kind"],
    changes: SQL | undefined,
    ...writes: T
  ): Promise<BatchResponse<T>> => {
    if (recorded) return db.batch(writes)
    const line = actionRow(drop, who, kind, declared, Date.now(), changes).returning({ id: dropActions.id })
    const [lines, ...results] = await db.batch([line, ...writes])
    recorded = lines.length > 0
    // SAFETY: a batch answers its statements in order, so what follows the history line is the writes' results.
    return results as BatchResponse<T>
  }
}

export function actionRow(
  drop: Pick<DropRow, "id" | "version">,
  who: Identity,
  kind: DropAction["kind"],
  declared?: AgentMetadata,
  at = Date.now(),
  when?: SQL,
) {
  const event = actions[kind]({
    principal: { id: who.userId },
    subject: drop.id,
    at,
    ...(who.actorKind === "agent" && { client: who.actorName, agent: declared ?? {} }),
  })
  const agent = agentOf(actorOf(who, declared), declared?.session?.thread)
  return db.insert(dropActions).select(
    sql`select null, ${drops.id}, ${event.principal.id}, ${drop.version}, ${event.action},
      ${agent && sql.param(agent, dropActions.agent)}, ${event.at} from ${drops} where ${and(eq(drops.id, drop.id), when)}`,
  )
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
