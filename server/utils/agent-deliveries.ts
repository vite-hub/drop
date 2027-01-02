import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { HTTPError, type H3Event } from "vite-hub/server"
import {
  agentDeliveries as deliveries,
  agentEvents,
  agentTargets as targets,
} from "../databases/default/agent-mentions"
import { agentColumns, agentPerson } from "./agent-mentions"
import { findDrops, permissions, privateNote } from "./drops"
import type { Identity } from "./identity"
import { isTeamDrop, onTeam, teamsOfPeople } from "./teams"

export const LEASE = 15 * 60_000
const conflict = () =>
  new HTTPError({ status: 409, message: "This delivery has changed. List pending mentions again." })

export const eventId = (delivery: string, seq: number) => `${delivery}:${seq}`

interface Source {
  dropId: string
  id: string
  agentId: string
  messageId: string
  version: number
  at: number
  comment: number | null
  question: string | null
  claimedAt: number | null
  seq: number | null
  superseded: number
  author: string | null
}

function sources(agentIds: string[], deliveryIds?: string[]) {
  return db.all<Source>(sql`
    SELECT r.id, a.drop_id AS dropId, r.agent_id AS agentId, r.message_id AS messageId, r.version,
      r.at, r.comment, r.question, r.claimed_at AS claimedAt,
      -- Old feedback stays readable, but only an explicit mention or reassignment can
      -- wake a different session after another publisher takes over.
      (r.recipient = r.agent_id AND EXISTS (
        SELECT 1 FROM agent_publications p WHERE p.drop_id=d.id AND p.version=d.version AND p.agent_id!=r.agent_id
      ) AND NOT EXISTS (
        SELECT 1 FROM json_tree(CASE WHEN r.comment IS NOT NULL
          THEN (SELECT mentions FROM vitehub_comment_messages WHERE id=r.message_id)
          ELSE (SELECT mentions FROM drop_pick_messages WHERE id=r.message_id) END)
        WHERE value=r.agent_id
      )) AS superseded,
      (SELECT e.seq FROM agent_events e WHERE e.delivery=r.id) AS seq, u.id AS author
    FROM agent_deliveries r JOIN agent_targets a ON a.id=r.agent_id JOIN drops d ON d.id=a.drop_id
    LEFT JOIN user u ON coalesce(u.banned, 0)=0 AND coalesce(u.is_anonymous, 0)=0 AND u.id=CASE
      WHEN r.comment IS NOT NULL THEN (SELECT m.author_id FROM vitehub_comment_messages m WHERE m.id=r.message_id)
      ELSE coalesce((SELECT m.user_id FROM drop_pick_messages m WHERE m.id=r.message_id),
        (SELECT v.user_id FROM drop_picks v WHERE v.drop_id=d.id AND v.question_id=r.question AND v.answer_id=r.message_id))
      END
    WHERE r.agent_id IN (SELECT value FROM json_each(${JSON.stringify(agentIds)})) AND r.acknowledged_at IS NULL
      ${deliveryIds ? sql`AND r.id IN (SELECT value FROM json_each(${JSON.stringify(deliveryIds)}))` : sql``}
      AND CASE WHEN r.comment IS NOT NULL THEN EXISTS (
        SELECT 1 FROM vitehub_comment_messages m JOIN vitehub_comment_threads t ON t.id=m.thread_id
          WHERE m.id=r.message_id AND t.subject_id=d.id AND t.status='open')
      ELSE (r.shared OR d.owner_id=a.user_id OR EXISTS (
        SELECT 1 FROM drop_picks v WHERE v.drop_id=d.id AND v.question_id=r.question AND v.voter=a.user_id))
        AND (EXISTS (SELECT 1 FROM drop_pick_messages m WHERE m.id=r.message_id AND m.drop_id=d.id)
          OR EXISTS (SELECT 1 FROM drop_picks v WHERE v.drop_id=d.id AND v.question_id=r.question AND v.answer_id=r.message_id))
        AND NOT EXISTS (SELECT 1 FROM drop_pick_resolutions p WHERE p.drop_id=d.id AND p.question_id=r.question
          AND p.shared=r.shared AND p.at>=r.at AND d.version=r.version)
      END
    ORDER BY r.at, r.id`)
}

async function wakers(event: H3Event, who: Identity, rows: Source[]) {
  const authors = [...new Set(rows.flatMap(({ author }) => author ?? []))]
  if (isTeamDrop(event)) return new Set(authors)
  const teams = await teamsOfPeople(authors.filter((id) => id !== who.userId))
  return new Set(
    authors.filter(
      (id) => id === who.userId || Object.keys(teams.get(id) ?? {}).some((team) => onTeam(team, who, false)),
    ),
  )
}

export async function pendingMentions(
  event: H3Event,
  who: Identity,
  dropId?: string,
  keyHash?: string,
  deliveryIds?: string[],
) {
  if (!keyHash && who.actorKind !== "browser")
    throw new HTTPError({ status: 403, message: "Open this drop in your browser." })
  const rows = await db
    .select(agentColumns)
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
  const candidates = agents.length
    ? await sources(
        agents.map(({ id }) => id),
        deliveryIds,
      )
    : []
  const trusted = await wakers(event, who, candidates)
  const pending = candidates.map(({ author, superseded, ...row }) => ({
    ...row,
    wake: !superseded && author !== null && trusted.has(author),
    claimed: row.claimedAt !== null && row.claimedAt > Date.now() - LEASE,
  }))
  return { agents, pending }
}

type EventRow = Pick<typeof agentEvents.$inferSelect, "seq" | "delivery" | "at">

export async function mentionPage(
  userId: string,
  keyHash: string,
  { cursor, limit }: { cursor?: number; limit: number },
) {
  const [last] = await db.all<{ seq: number }>(sql`SELECT seq FROM sqlite_sequence WHERE name='agent_events'`)
  const head = last?.seq ?? 0
  if (cursor === undefined || cursor >= head)
    return { rows: [], cursor: head, head, lost: cursor !== undefined && cursor > head, hasMore: false }
  const found: EventRow[] = await db
    .select({ seq: agentEvents.seq, delivery: agentEvents.delivery, at: agentEvents.at })
    .from(agentEvents)
    .innerJoin(deliveries, eq(deliveries.id, agentEvents.delivery))
    .innerJoin(targets, eq(targets.id, deliveries.agentId))
    .where(
      and(
        eq(targets.userId, userId),
        eq(targets.keyHash, keyHash),
        isNull(deliveries.acknowledgedAt),
        gt(agentEvents.seq, cursor),
      ),
    )
    .orderBy(agentEvents.seq)
    .limit(limit + 1)
  const rows = found.slice(0, limit)
  return { rows, cursor: rows.at(-1)?.seq ?? cursor, head, lost: false, hasMore: found.length > limit }
}

export async function wakingEvents(event: H3Event, who: Identity, keyHash: string, rows: EventRow[], since: number) {
  if (!rows.length) return { events: [], truncated: false }
  const deliveryIds = rows.map((row) => row.delivery)
  const { pending } = await pendingMentions(event, who, undefined, keyHash, deliveryIds)
  const open = rows.flatMap((row) => {
    const item = pending.find(({ id, wake }) => wake && id === row.delivery)
    return item ? [{ ...row, claimed: item.claimed }] : []
  })
  const events = open.filter((row) => row.at >= since)
  return { events, truncated: events.length < open.length }
}

type Delivery = Awaited<ReturnType<typeof pendingMentions>>["pending"][number]

export function publicDelivery(item: Delivery) {
  const { id, agentId, dropId, messageId, version, at, comment, question, claimed, wake, seq } = item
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
    ...(seq === null ? {} : { eventId: eventId(id, seq) }),
    ...(wake ? {} : { wake }),
  }
}

export async function takeDelivery(item: Delivery | undefined, to?: string) {
  if (!item || item.claimed) throw conflict()
  const now = Date.now()
  const set = { agentId: to ?? item.agentId, receipt: to ? null : crypto.randomUUID(), claimedAt: to ? null : now }
  const [written] = await db
    .update(deliveries)
    .set(set)
    .where(
      and(
        eq(deliveries.id, item.id),
        eq(deliveries.agentId, item.agentId),
        isNull(deliveries.acknowledgedAt),
        or(isNull(deliveries.claimedAt), lt(deliveries.claimedAt, now - LEASE)),
        to
          ? sql`NOT EXISTS (SELECT 1 FROM agent_deliveries other WHERE other.agent_id=${to} AND other.message_id=${item.messageId} AND other.acknowledged_at IS NOT 0)`
          : undefined,
      ),
    )
    .returning({ receipt: deliveries.receipt })
  if (!written) throw conflict()
  return { receipt: written.receipt, item: publicDelivery({ ...item, agentId: set.agentId, claimed: !to }) }
}

export async function acknowledgeDelivery(agents: { id: string }[], id?: string, receipt?: string) {
  if (!id || !receipt || !agents.length) throw conflict()
  const [acked] = await db
    .update(deliveries)
    .set({ acknowledgedAt: sql`coalesce(${deliveries.acknowledgedAt}, ${Date.now()})` })
    .where(
      and(
        eq(deliveries.id, id),
        sql`${deliveries.agentId} IN (SELECT value FROM json_each(${JSON.stringify(agents.map((agent) => agent.id))}))`,
        eq(deliveries.receipt, receipt),
        sql`${deliveries.acknowledgedAt} IS NOT 0`,
      ),
    )
    .returning({ id: deliveries.id })
  if (!acked) throw conflict()
  return { acknowledged: true }
}
