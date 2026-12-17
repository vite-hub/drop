import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm"
import { verifyMcpRequest } from "vite-hub/auth/mcp"
import { db } from "vite-hub/database"
import { type H3Event, HTTPError } from "vite-hub/server"
import type * as v from "valibot"
import type { AgentFeedAckSchema, AgentFeedEvent } from "#shared/agent-feed"
import { agentFeedEvents, agentMachines } from "../databases/default/index"
import { authError } from "./auth-errors"
import { authFor, identityOf } from "./identity"
import { queueCards } from "./inbox"
import { agentFeedResource } from "./oauth-resources"

const FEED_PAGE = 20
const RETURN_AGAIN_MS = 60_000
const ONLINE_MS = 90_000

export async function agentFeedOwner(event: H3Event) {
  event.res.headers.set("Cache-Control", "no-store")
  const resource = agentFeedResource(event.url.origin)
  const [error, caller] = await verifyMcpRequest(event.req, { auth: authFor(event), resource })
  const who = error ? null : await identityOf(caller.user.id)
  if (!who) {
    event.res.headers.set("WWW-Authenticate", 'Bearer realm="drop"')
    throw authError("SIGN_IN_REQUIRED")
  }
  if (who.role !== "admin") throw authError("ADMIN_REQUIRED")
  return who.userId
}

type NewEvent = { ownerId: string } & Omit<AgentFeedEvent, "seq" | "id" | "createdAt">

export async function addAgentFeedEvent(event: NewEvent) {
  await db.insert(agentFeedEvents).values({ ...event, createdAt: Date.now() })
}

export async function tellCardSession(
  authorId: string,
  dropId: string,
  version: number,
  about: { kind: "comment"; messageId: string } | { kind: "decision"; questionId: string },
) {
  const [card] = await db.all<{ session: string | null }>(sql`
    SELECT CASE WHEN d.version = ${version} THEN
      CASE WHEN coalesce(d.publisher_id, d.session_publisher_id) = d.owner_id
        THEN json_extract(d.agent, '$.session.thread') END
    ELSE (
      SELECT json_extract(v.agent, '$.session.thread') FROM drop_versions v
      WHERE v.drop_id = d.id AND v.version = ${version} AND v.publisher_id = d.owner_id
    ) END AS session
    ${queueCards(authorId)} AND d.id = ${dropId} AND d.owner_id = f.user_id
      AND EXISTS (SELECT 1 FROM user WHERE id = f.user_id AND role = 'admin')`)
  if (card) await addAgentFeedEvent({ ownerId: authorId, dropId, version, ...card, ...about })
}

export async function recordPoll(ownerId: string, machine: string) {
  const lastPollAt = Date.now()
  await db
    .insert(agentMachines)
    .values({ ownerId, machine, lastPollAt })
    .onConflictDoUpdate({ target: [agentMachines.ownerId, agentMachines.machine], set: { lastPollAt } })
}

export async function machineOnline(ownerId: string) {
  const [row] = await db
    .select({ machine: agentMachines.machine })
    .from(agentMachines)
    .where(and(eq(agentMachines.ownerId, ownerId), gt(agentMachines.lastPollAt, Date.now() - ONLINE_MS)))
    .limit(1)
  return Boolean(row)
}

const toEvent = (row: typeof agentFeedEvents.$inferSelect): AgentFeedEvent => ({
  seq: row.seq,
  id: row.id,
  kind: row.kind,
  dropId: row.dropId,
  version: row.version,
  ...(row.messageId ? { messageId: row.messageId } : {}),
  ...(row.questionId ? { questionId: row.questionId } : {}),
  ...(row.actionId ? { actionId: row.actionId } : {}),
  session: row.session,
  ...(row.project ? { project: row.project } : {}),
  createdAt: new Date(row.createdAt).toISOString(),
})

export async function takeAgentFeed(ownerId: string, after: number) {
  const now = Date.now()
  const due = db
    .select({ seq: agentFeedEvents.seq })
    .from(agentFeedEvents)
    .where(
      and(
        eq(agentFeedEvents.ownerId, ownerId),
        eq(agentFeedEvents.status, "sent"),
        or(
          and(isNull(agentFeedEvents.returnedAt), gt(agentFeedEvents.seq, after)),
          lte(agentFeedEvents.returnedAt, now - RETURN_AGAIN_MS),
        ),
      ),
    )
    .orderBy(asc(agentFeedEvents.seq))
    .limit(FEED_PAGE)
  const rows = await db
    .update(agentFeedEvents)
    .set({ returnedAt: now })
    .where(inArray(agentFeedEvents.seq, due))
    .returning()
  return rows.map(toEvent).sort((a, b) => a.seq - b.seq)
}

export async function ackAgentFeed(
  ownerId: string,
  { id, status, via, session }: v.InferOutput<typeof AgentFeedAckSchema>,
) {
  const recorded = await db
    .update(agentFeedEvents)
    .set({ status, via, session, ackedAt: Date.now() })
    .where(and(eq(agentFeedEvents.id, id), eq(agentFeedEvents.ownerId, ownerId)))
    .returning({ id: agentFeedEvents.id })
  if (!recorded.length) throw new HTTPError({ status: 404, statusText: "No event like that." })
  return { recorded: true }
}
