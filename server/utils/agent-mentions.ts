import { and, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm"
import type { CommentUser } from "vite-hub/comments"
import { foldName, rankMentionName } from "vite-hub/comments/client"
import { db } from "vite-hub/database"
import { HTTPError } from "vite-hub/server"
import { declaredAgent, knownAgent } from "#shared/agents"
import { agentPublications, agentTargets as targets } from "../databases/default/agent-mentions"
import { deliveryHash } from "./delivery"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"

export const agentColumns = {
  ...getTableColumns(targets),
  place: sql<number>`(SELECT count(*) FROM agent_targets s WHERE s.drop_id = agent_targets.drop_id
    AND s.user_id = agent_targets.user_id AND s.name = agent_targets.name AND s.rowid <= agent_targets.rowid)`,
}

export function agentPerson({ id, name, place }: typeof targets.$inferSelect & { place: number }) {
  const image = knownAgent(name)?.logo
  return { id, kind: "agent" as const, name: place > 1 ? `${name} ${place}` : name, ...(image ? { image } : {}) }
}

const own = (dropId: string, userId: string) => and(eq(targets.dropId, dropId), eq(targets.userId, userId))

export async function searchAgents(dropId: string, userId: string, query: string, limit: number) {
  const publisher = sql`(SELECT agent_id FROM agent_publications WHERE drop_id = ${dropId} ORDER BY version DESC LIMIT 1)`
  const rows = await db
    .select(agentColumns)
    .from(targets)
    .where(own(dropId, userId))
    .orderBy(desc(sql`agent_targets.id IS ${publisher}`), desc(sql`agent_targets.rowid`))
  const needle = foldName(query).trim()
  return rows
    .map(agentPerson)
    .filter(({ name }) => !needle || rankMentionName(name, needle) >= 0)
    .slice(0, limit)
}

export async function agentsByIds(ids: readonly string[]): Promise<CommentUser[]> {
  const requested = ids.filter((id) => id.startsWith("agent:"))
  if (!requested.length) return []
  return (await db.select(agentColumns).from(targets).where(inArray(targets.id, requested))).map(agentPerson)
}

const formerName = (id: string) => `agent.${id.slice(6, 16)}`

export async function nameAgents<
  T extends { body: string; mentions?: string[] | null; mentionNames?: Record<string, string> | null },
>(messages: T[]): Promise<T[]> {
  const old = messages.flatMap(({ body, mentions }) =>
    (mentions ?? []).filter((id) => body.includes(`@${formerName(id)}`)),
  )
  if (!old.length) return messages
  const agents = await agentsByIds([...new Set(old)])
  return messages.map((message) => {
    let { body } = message
    const mentionNames = { ...message.mentionNames }
    for (const { id, name = id } of agents) {
      if (!message.mentions?.includes(id) || !body.includes(`@${formerName(id)}`)) continue
      body = body.replaceAll(`@${formerName(id)}`, `@${name}`)
      mentionNames[id] = name
    }
    return body === message.body ? message : { ...message, body, mentionNames }
  })
}

export async function canMentionAgent(dropId: string, userId: string, id: string) {
  const [target] = await db
    .select({ id: targets.id })
    .from(targets)
    .where(and(own(dropId, userId), eq(targets.id, id)))
  return Boolean(target)
}

export function sessionHash(who: Identity, key: string) {
  if (who.actorKind !== "agent")
    throw new HTTPError({ status: 403, message: "Use a connected agent to receive mentions." })
  return deliveryHash([who.userId, key])
}

async function registration(who: Identity, dropId: string, keyHash: string, harness?: string) {
  const id = `agent:${await deliveryHash([dropId, keyHash])}`
  const name = declaredAgent(who.actorName, harness).label
  const insert = db.insert(targets).values({ id, userId: who.userId, dropId, keyHash, name }).onConflictDoNothing()
  return { id, insert }
}

export async function registerWriter(who: Identity, dropId: string, key?: string, harness?: string): Promise<Identity> {
  if (!key) return who
  const { id, insert } = await registration(who, dropId, await sessionHash(who, key), harness)
  await insert
  return { ...who, agentTarget: id }
}

export async function connectSession(who: Identity, drop: DropRow, keyHash: string, harness?: string) {
  const { id, insert } = await registration(who, drop.id, keyHash, harness)
  if (drop.actorKind !== "browser" || drop.publisherId !== who.userId || drop.ownerId !== who.userId) {
    await insert
    return false
  }
  const [, publications] = await db.batch([
    insert,
    db
      .insert(agentPublications)
      .values({ dropId: drop.id, version: drop.version, agentId: id })
      .onConflictDoNothing()
      .returning({ id: agentPublications.agentId }),
  ])
  return publications.length > 0
}

export async function publicationSession(
  who: Identity,
  row: { id: string; version: number },
  keyHash?: string,
  harness?: string,
) {
  if (!keyHash) return []
  const { id, insert } = await registration(who, row.id, keyHash, harness)
  return [insert, db.insert(agentPublications).values({ dropId: row.id, version: row.version, agentId: id })]
}
