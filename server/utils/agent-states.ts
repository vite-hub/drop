import { and, eq, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import type { H3Event } from "vite-hub/server"
import { agentListening as listening } from "../databases/default/agent-mentions"
import { LEASE } from "./agent-deliveries"
import { notifyInbox } from "./inbox-notices"

interface AgentSessionState {
  id: string
  dropId: string
  name: string
  publisher: boolean
  state: "listening" | "working" | "closed"
  endsIn: number
}

const LISTENING_MS = 2 * 60_000

export async function startListening(event: H3Event, userId: string, keyHash: string) {
  const now = Date.now()
  const until = now + LISTENING_MS
  const [[was]] = await db.batch([
    db.select({ until: listening.until }).from(listening).where(eq(listening.keyHash, keyHash)),
    db
      .insert(listening)
      .values({ keyHash, userId, until })
      .onConflictDoUpdate({ target: listening.keyHash, set: { until } }),
  ])
  if (!was || was.until <= now) await notifyInbox([userId], event)
  return until
}

export async function stopListening(userId: string, keyHash: string, until: number) {
  const ended = await db
    .delete(listening)
    .where(and(eq(listening.keyHash, keyHash), eq(listening.until, until)))
    .returning({ until: listening.until })
  if (ended.length) await notifyInbox([userId])
}

export async function agentStates(userId: string, dropIds: string[]) {
  if (!dropIds.length) return []
  const now = Date.now()
  const rows = await db.all<{
    id: string
    dropId: string
    name: string
    publisher: number
    until: number | null
    claimedAt: number | null
  }>(sql`
    SELECT a.id, a.drop_id AS dropId, a.name, l.until,
      EXISTS (SELECT 1 FROM agent_publications p WHERE p.drop_id = d.id AND p.version = d.version AND p.agent_id = a.id) AS publisher,
      (SELECT max(r.claimed_at) FROM agent_deliveries r WHERE r.agent_id = a.id AND r.acknowledged_at IS NULL) AS claimedAt
    FROM agent_targets a JOIN drops d ON d.id = a.drop_id LEFT JOIN agent_listening l ON l.key_hash = a.key_hash
    WHERE a.user_id = ${userId} AND a.drop_id IN (SELECT value FROM json_each(${JSON.stringify(dropIds)}))`)
  return rows.map(({ until, claimedAt, publisher, ...session }): AgentSessionState => {
    const claimed = (claimedAt ?? 0) + LEASE - now
    const heard = (until ?? 0) - now
    const state = claimed > 0 ? "working" : heard > 0 ? "listening" : "closed"
    return { ...session, publisher: Boolean(publisher), state, endsIn: claimed > 0 ? claimed : Math.max(0, heard) }
  })
}
