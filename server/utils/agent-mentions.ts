import { and, eq, inArray } from "drizzle-orm"
import type { CommentUser } from "vite-hub/comments"
import { foldName, rankMentionName } from "vite-hub/comments/client"
import { db } from "vite-hub/database"
import { HTTPError } from "vite-hub/server"
import { declaredAgent } from "#shared/agents"
import { agentPublications, agentTargets as targets } from "../databases/default/agent-mentions"
import { deliveryHash } from "./delivery"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"

export const agentPerson = ({ id, name }: typeof targets.$inferSelect) => ({
  id,
  kind: "agent" as const,
  name,
  username: `agent.${id.slice(6, 16)}`,
})

const own = (dropId: string, userId: string) => and(eq(targets.dropId, dropId), eq(targets.userId, userId))

export async function searchAgents(dropId: string, userId: string, query: string, limit: number) {
  const people = (await db.select().from(targets).where(own(dropId, userId))).map(agentPerson)
  const needle = foldName(query).trim()
  return people
    .filter(({ name, username }) => !needle || rankMentionName(name, needle) >= 0 || username.includes(needle))
    .slice(0, limit)
}

export async function agentsByIds(ids: readonly string[]): Promise<CommentUser[]> {
  const requested = ids.filter((id) => id.startsWith("agent:"))
  if (!requested.length) return []
  return (await db.select().from(targets).where(inArray(targets.id, requested))).map(agentPerson)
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
    return
  }
  await db.batch([
    insert,
    db.insert(agentPublications).values({ dropId: drop.id, version: drop.version, agentId: id }).onConflictDoNothing(),
  ])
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
