import { and, desc, eq, or, sql, type SQL } from "drizzle-orm"
import type { BatchItem } from "drizzle-orm/batch"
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
export type Save = (changes: SQL, ...writes: Writes) => Promise<void>
export const inBatch: Save = async (_changes, ...writes) => {
  await db.batch(writes)
}

export function actionRecorder(drop: Pick<DropRow, "id" | "version">, who: Identity, declared?: AgentMetadata) {
  const conditions: SQL[] = []
  const pending: BatchItem<"sqlite">[] = []
  const save: Save = async (changes, ...writes) => {
    conditions.push(changes)
    pending.push(...writes)
  }
  async function commit(kind: DropAction["kind"], resources?: { changes: SQL; write: BatchItem<"sqlite"> }) {
    const changed = or(...conditions)
    if (!changed && !resources) return
    const now = Date.now()
    const lines = changed ? [actionRow(drop, who, kind, declared, now, changed)] : []
    if (resources) {
      // Only label the request as a resource edit when nothing else changed.
      const onlyLinks = changed ? and(resources.changes, sql`not (${changed})`) : resources.changes
      lines.push(actionRow(drop, who, "resources", declared, now, onlyLinks))
      pending.push(resources.write)
    }
    const [first, ...rest] = lines
    await db.batch([first!, ...rest, ...pending])
  }
  return { save, commit }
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
    sql`select null, ${drops.id}, ${event.principal.id}, ${when ? drops.version : drop.version}, ${event.action},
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
