import { and, eq, isNull, lt, or, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { HTTPError, type H3Event } from "vite-hub/server"
import { agentDeliveries as deliveries, agentTargets as targets } from "../databases/default/agent-mentions"
import { agentPerson } from "./agent-mentions"
import { deliveryHash } from "./delivery"
import { findDrops, permissions, privateNote } from "./drops"
import type { Identity } from "./identity"

const LEASE = 15 * 60_000
const conflict = () =>
  new HTTPError({ status: 409, message: "This delivery has changed. List pending mentions again." })

interface Source {
  dropId: string
  recipient: string
  agentId: string
  messageId: string
  version: number
  at: number
  comment: number | null
  question: string | null
  shared: number | null
  claimedAt: number | null
}

// Derive work from committed messages, including ones written while no listener was running.
// Only a human reply inherits a session. An explicit @agent replaces the implicit destination.
function sources(dropIds: string[], userId: string) {
  return db.all<Source>(sql`
    WITH scope AS (SELECT value AS id FROM json_each(${JSON.stringify(dropIds)})),
    messages AS (
      SELECT t.subject_id AS dropId, m.id AS messageId, t.revision AS version, m.created_at AS at,
        t.n AS comment, NULL AS question, NULL AS shared,
        coalesce(json_extract(m.mentions, '$.mentions'),m.mentions) AS mentions,
        (SELECT json_extract(prior.actor,'$.id') FROM vitehub_comment_messages prior
          WHERE prior.thread_id = t.id AND prior.actor IS NOT NULL AND prior.rowid < m.rowid
          ORDER BY prior.rowid DESC LIMIT 1) AS previous
      FROM scope JOIN vitehub_comment_threads t ON t.subject_id = scope.id AND t.subject_kind IN ('drop','site')
        JOIN vitehub_comment_messages m ON m.thread_id = t.id
      WHERE m.actor IS NULL AND m.author_id NOT LIKE 'guest:%'
      UNION ALL
      SELECT m.drop_id, m.id, m.version, m.at, NULL, m.question_id, m.shared, m.mentions,
        (SELECT json_extract(prior.agent,'$.id') FROM drop_pick_messages prior
          WHERE prior.drop_id = m.drop_id AND prior.version = m.version AND prior.question_id = m.question_id
          AND prior.shared = m.shared AND prior.agent IS NOT NULL AND prior.rowid < m.rowid
          ORDER BY prior.rowid DESC LIMIT 1)
      FROM scope JOIN drop_pick_messages m ON m.drop_id = scope.id
      WHERE m.agent IS NULL AND m.user_id IS NOT NULL
      UNION ALL
      SELECT p.drop_id, 'vote:' || p.rowid || ':' || p.at, p.version, p.at, NULL, p.question_id, p.voter = '', NULL,
        (SELECT json_extract(prior.agent,'$.id') FROM drop_pick_messages prior
          WHERE prior.drop_id = p.drop_id AND prior.version = p.version AND prior.question_id = p.question_id
          AND prior.shared = (p.voter = '') AND prior.agent IS NOT NULL AND prior.at <= p.at
          ORDER BY prior.at DESC, prior.rowid DESC LIMIT 1)
      FROM scope JOIN drop_picks p ON p.drop_id = scope.id
      WHERE p.user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM drop_pick_messages m WHERE m.drop_id=p.drop_id AND m.question_id=p.question_id
          AND m.user_id=p.user_id AND m.at=p.at AND m.version=p.version AND m.agent IS NULL)
    )
    SELECT m.dropId, a.id AS recipient, coalesce(r.agent_id,a.id) AS agentId, m.messageId,
      m.version, m.at, m.comment, m.question, m.shared, r.claimed_at AS claimedAt
    FROM messages m
      JOIN drops d ON d.id = m.dropId
      LEFT JOIN agent_publications pub ON pub.drop_id=m.dropId AND pub.version=m.version AND m.question IS NOT NULL
      JOIN agent_targets a ON a.drop_id = m.dropId AND a.user_id = ${userId}
        AND CASE WHEN EXISTS (SELECT 1 FROM json_each(m.mentions) WHERE value LIKE 'agent:%')
          THEN a.id IN (SELECT value FROM json_each(m.mentions))
          ELSE a.id = coalesce(m.previous,pub.agent_id) END
      LEFT JOIN agent_deliveries r ON r.recipient = a.id AND r.message_id = m.messageId
    WHERE r.acknowledged_at IS NULL AND (m.question IS NULL OR d.owner_id=a.user_id OR m.shared=1 OR EXISTS (
      SELECT 1 FROM drop_picks v WHERE v.drop_id=m.dropId AND v.question_id=m.question AND v.voter=a.user_id))
    ORDER BY m.at, m.messageId`)
}

export async function pendingMentions(event: H3Event, who: Identity, dropId?: string, keyHash?: string) {
  if (!keyHash && who.actorKind !== "browser")
    throw new HTTPError({ status: 403, message: "Open this drop in your browser." })
  const rows = await db
    .select()
    .from(targets)
    .where(
      and(
        eq(targets.userId, who.userId),
        keyHash ? eq(targets.keyHash, keyHash) : undefined,
        dropId ? eq(targets.dropId, dropId) : undefined,
      ),
    )
  const ids = [...new Set([...rows.map((row) => row.dropId), ...(dropId ? [dropId] : [])])]
  const drops = await findDrops(ids, event)
  const allowed = ids.filter((id) => {
    const drop = drops.get(id)
    return drop && !drop.trashedAt && !drop.expired && !privateNote(drop) && permissions(drop, who).comment
  })
  if (dropId && !allowed.length) throw new HTTPError({ status: 404, message: "No drop you can comment on." })
  const agents = rows
    .filter((row) => allowed.includes(row.dropId))
    .map((row) => ({ ...agentPerson(row), dropId: row.dropId }))
  const mine = new Set(agents.map((agent) => agent.id))
  const candidates = agents.length ? await sources(allowed, who.userId) : []
  const pending = await Promise.all(
    candidates
      .filter((row) => mine.has(row.agentId))
      .map(async (row) => ({
        ...row,
        id: await deliveryHash([row.recipient, row.messageId]),
        claimed: row.claimedAt !== null && row.claimedAt > Date.now() - LEASE,
      })),
  )
  return { agents, pending }
}

type Delivery = Awaited<ReturnType<typeof pendingMentions>>["pending"][number]

export function publicDelivery({ id, agentId, dropId, messageId, version, at, comment, question, claimed }: Delivery) {
  return {
    id,
    agentId,
    dropId,
    messageId,
    version,
    at,
    ...(comment ? { comment } : {}),
    ...(question ? { question } : {}),
    claimed,
  }
}

// The first claim or reassignment inserts a receipt. A competing writer can only replace an
// expired lease for the same recipient. Acknowledged receipts permanently suppress retries.
export async function takeDelivery(item: Delivery | undefined, to?: string) {
  if (!item || item.claimed) throw conflict()
  const { id, recipient, messageId, version, comment, question, shared, at } = item
  const now = Date.now()
  const set = { agentId: to ?? item.agentId, receipt: to ? null : crypto.randomUUID(), claimedAt: to ? null : now }
  const [written] = await db
    .insert(deliveries)
    .values({
      id,
      recipient,
      messageId,
      version,
      comment,
      question,
      shared: shared === null ? null : Boolean(shared),
      at,
      ...set,
    })
    .onConflictDoUpdate({
      target: deliveries.id,
      set,
      setWhere: and(
        eq(deliveries.agentId, item.agentId),
        isNull(deliveries.acknowledgedAt),
        or(isNull(deliveries.claimedAt), lt(deliveries.claimedAt, now - LEASE)),
      ),
    })
    .returning({ receipt: deliveries.receipt })
  if (!written) throw conflict()
  return { receipt: written.receipt, item: publicDelivery({ ...item, agentId: set.agentId, claimed: !to }) }
}

export async function acknowledgeDelivery(item: Delivery | undefined, receipt?: string) {
  if (!item || !receipt) throw conflict()
  const [acked] = await db
    .update(deliveries)
    .set({ acknowledgedAt: Date.now() })
    .where(
      and(
        eq(deliveries.id, item.id),
        eq(deliveries.agentId, item.agentId),
        eq(deliveries.receipt, receipt),
        isNull(deliveries.acknowledgedAt),
      ),
    )
    .returning({ id: deliveries.id })
  if (!acked) throw conflict()
  return { acknowledged: true }
}
