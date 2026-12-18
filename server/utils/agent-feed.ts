import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, type SQL, sql } from "drizzle-orm"
import { verifyMcpRequest } from "vite-hub/auth/mcp"
import { db } from "vite-hub/database"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import {
  type AgentFeedAckSchema,
  type AgentFeedEvent,
  AgentFeedQuerySchema,
  type AgentMachine,
  type AgentMachinePatchSchema,
} from "#shared/agent-feed"
import type { AgentMessageStatus } from "#shared/agent-thread"
import { agentFeedEvents, agentMachines } from "../databases/default/index"
import { notifyAgent } from "./agent-notices"
import { responsibleSession } from "./agent-sessions"
import { authError } from "./auth-errors"
import { authFor, identityOf } from "./identity"
import { queueCards } from "./inbox"
import { afterResponse, authRequest } from "./logs"
import { agentFeedResource } from "./oauth-resources"

const FEED_PAGE = 20
const RETURN_AGAIN_MS = 60_000
const ONLINE_MS = 90_000

async function feedCaller(event: H3Event, request: Request) {
  const resource = agentFeedResource(new URL(request.url).origin)
  const [error, caller] = await verifyMcpRequest(request, { auth: authFor(event), resource })
  if (error) return null
  const who = await identityOf(caller.user.id)
  return who && { who, clientId: caller.clientId }
}

export async function agentFeedOwner(event: H3Event) {
  event.res.headers.set("Cache-Control", "no-store")
  const caller = await feedCaller(event, event.req)
  if (!caller) {
    event.res.headers.set("WWW-Authenticate", 'Bearer realm="drop"')
    throw authError("SIGN_IN_REQUIRED")
  }
  if (caller.who.role !== "admin") throw authError("ADMIN_REQUIRED")
  if (isRealtimeAvailable()) event.res.headers.set("Agent-Feed-Room", caller.who.userId)
  return { ownerId: caller.who.userId, clientId: caller.clientId }
}

type MachineKey = { machineId: string | null; machine: string }

const roomUser = (ownerId: string, { machineId, machine }: MachineKey) =>
  `${ownerId}/${machineId ? `id:${machineId}` : `name:${machine}`}`

const RoomQuerySchema = v.pick(AgentFeedQuerySchema, ["machine", "id"])

export async function agentRoomUser(event: H3Event, request: Request) {
  const caller = await feedCaller(event, request)
  const query = v.safeParse(RoomQuerySchema, Object.fromEntries(new URL(request.url).searchParams))
  if (caller?.who.role !== "admin" || !query.success) return null
  const { machine, id } = query.output
  return { id: roomUser(caller.who.userId, { machine, machineId: id ?? null }) }
}

async function notifyAgentFeed(ownerId: string) {
  if (!isRealtimeAvailable()) return
  const machines = await db
    .select({ machine: agentMachines.machine, machineId: agentMachines.machineId })
    .from(agentMachines)
    .where(eq(agentMachines.ownerId, ownerId))
  if (!machines.length) return
  const users = machines.map((row) => roomUser(ownerId, row))
  const [error] = await useRealtime("agent").room(ownerId).notify({ type: "feed" }, { users })
  if (error) throw error
}

export const tellAgentFeed = (ownerId: string, event = authRequest.getStore()) =>
  afterResponse(event, notifyAgentFeed(ownerId), "agent-feed-notify")

async function socketOpen(ownerId: string, row: MachineKey) {
  const [error, open] = await useRealtime("agent")
    .room(ownerId, { user: roomUser(ownerId, row) })
    .connections()
  return !error && open > 0
}

type NewEvent = { ownerId: string } & Omit<AgentFeedEvent, "seq" | "id" | "createdAt">

const toStatus = (row: typeof agentFeedEvents.$inferSelect): AgentMessageStatus => ({
  status: row.status,
  ...(row.session ? { session: row.session } : {}),
  ...(row.via ? { via: row.via } : {}),
  at: row.ackedAt ?? row.createdAt,
})

export async function addAgentFeedEvent(event: NewEvent) {
  const [added] = await db
    .insert(agentFeedEvents)
    .values({ ...event, createdAt: Date.now() })
    .onConflictDoNothing({ target: agentFeedEvents.messageId })
    .returning()
  await tellAgentFeed(event.ownerId)
  return added && toStatus(added)
}

async function addDecisionEventOnce(event: NewEvent, questionId: string, since?: number) {
  const added = await db.all(sql`
    INSERT INTO agent_feed_events (owner_id, kind, drop_id, version, question_id, session, created_at)
    SELECT ${event.ownerId}, 'decision', ${event.dropId}, ${event.version}, ${questionId}, ${event.session ?? null}, ${Date.now()}
    WHERE NOT EXISTS (
      SELECT 1 FROM agent_feed_events
      WHERE owner_id = ${event.ownerId} AND kind = 'decision' AND drop_id = ${event.dropId}
        AND version = ${event.version} AND question_id = ${questionId}
        AND ((status = 'sent' AND returned_at IS NULL AND session IS ${event.session ?? null})
          OR created_at >= ${since ?? Number.MAX_SAFE_INTEGER})
    ) RETURNING seq`)
  if (added.length) await tellAgentFeed(event.ownerId)
}

export async function tellCardSession(
  authorId: string,
  dropId: string,
  version: number,
  about: { kind: "comment"; messageId: string } | { kind: "decision"; questionId: string; since?: number },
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
  if (!card) return
  const responsible = await responsibleSession({ id: dropId, ownerId: authorId })
  const picked = responsible && responsible.pickedBy !== "publish"
  const session = picked ? responsible.session : card.session
  if (about.kind === "decision") {
    await addDecisionEventOnce({ ownerId: authorId, dropId, version, session, ...about }, about.questionId, about.since)
    return
  }
  await addAgentFeedEvent({ ownerId: authorId, dropId, version, session, ...about })
}

export async function recordPoll(
  ownerId: string,
  machine: string,
  { id, starts, clientId }: { id?: string; starts?: boolean; clientId: string },
) {
  const seen = { lastPollAt: Date.now(), clientId, ...(starts === undefined ? {} : { starts }) }
  if (!id) {
    await db
      .insert(agentMachines)
      .values({ ownerId, machine, ...seen })
      .onConflictDoUpdate({ target: [agentMachines.ownerId, agentMachines.machine], set: seen })
    return machine
  }
  const mine = eq(agentMachines.ownerId, ownerId)
  const claim = (where?: SQL) =>
    db
      .update(agentMachines)
      .set({ ...seen, machineId: id })
      .where(and(mine, where))
      .returning({ machine: agentMachines.machine })
  for (let n = 1; ; n++) {
    const [known] = await claim(eq(agentMachines.machineId, id))
    if (known) return known.machine
    const [legacy] =
      n === 1 ? await claim(and(eq(agentMachines.machine, machine), isNull(agentMachines.machineId))) : []
    if (legacy) return legacy.machine
    const [added] = await db
      .insert(agentMachines)
      .values({ ownerId, machine: n === 1 ? machine : `${machine} (${n})`, machineId: id, ...seen })
      .onConflictDoNothing()
      .returning({ machine: agentMachines.machine })
    if (added) return added.machine
  }
}

const ownMachines = (ownerId: string) => and(eq(agentMachines.ownerId, ownerId), isNotNull(agentMachines.clientId))
const ownMachine = (ownerId: string, machine: string) => and(ownMachines(ownerId), eq(agentMachines.machine, machine))

export async function machineSwitches(ownerId: string, machine: string) {
  const [row] = await db
    .select({ enabled: agentMachines.enabled, allowStart: agentMachines.allowStart, starts: agentMachines.starts })
    .from(agentMachines)
    .where(ownMachine(ownerId, machine))
  return row && { enabled: row.enabled, mayStart: row.allowStart && row.starts !== false }
}

export async function listAgentMachines(ownerId: string): Promise<AgentMachine[]> {
  const rows = await db.select().from(agentMachines).where(ownMachines(ownerId)).orderBy(desc(agentMachines.lastPollAt))
  const sockets = isRealtimeAvailable()
    ? await Promise.all(rows.map(async (row) => row.enabled && (await socketOpen(ownerId, row))))
    : []
  const now = Date.now()
  return rows.map((row, index) => ({
    machine: row.machine,
    online: row.enabled && (sockets[index] || row.lastPollAt > now - ONLINE_MS),
    lastSeenAt: sockets[index] ? now : row.lastPollAt,
    enabled: row.enabled,
    allowStart: row.allowStart,
    starts: row.starts,
  }))
}

export async function removeAgentMachine(ownerId: string, machine: string) {
  const [row] = await db
    .delete(agentMachines)
    .where(ownMachine(ownerId, machine))
    .returning({ clientId: agentMachines.clientId })
  return row
}

export async function agentMachine(ownerId: string) {
  const rows = await listAgentMachines(ownerId)
  return {
    label: rows.find((row) => row.enabled)?.machine ?? null,
    online: rows.some((row) => row.online),
    canStart: !rows.length || rows.some((row) => row.enabled && row.allowStart && row.starts !== false),
  }
}

export async function updateAgentMachine(
  ownerId: string,
  machine: string,
  changes: v.InferOutput<typeof AgentMachinePatchSchema>,
) {
  const [row] = await db
    .update(agentMachines)
    .set(changes)
    .where(ownMachine(ownerId, machine))
    .returning({ machine: agentMachines.machine })
  if (row && (changes.enabled || changes.allowStart)) await tellAgentFeed(ownerId)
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

export async function takeAgentFeed(ownerId: string, after: number, allowStart = true) {
  const now = Date.now()
  const due = db
    .select({ seq: agentFeedEvents.seq })
    .from(agentFeedEvents)
    .where(
      and(
        eq(agentFeedEvents.ownerId, ownerId),
        eq(agentFeedEvents.status, "sent"),
        allowStart ? undefined : ne(agentFeedEvents.kind, "start"),
        or(
          and(
            isNull(agentFeedEvents.returnedAt),
            or(gt(agentFeedEvents.seq, after), eq(agentFeedEvents.kind, "start")),
          ),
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

export const pendingStart = inArray(agentFeedEvents.status, ["sent", "queued", "working"])
const closed = inArray(agentFeedEvents.status, ["replied", "cancelled"])
const answeredSince = sql`(
  EXISTS (SELECT 1 FROM drop_agent_sessions s WHERE s.drop_id = agent_feed_events.drop_id
    AND s.session = agent_feed_events.session AND s.last_published_at >= agent_feed_events.created_at)
  OR EXISTS (SELECT 1 FROM agent_feed_events m WHERE m.drop_id = agent_feed_events.drop_id
    AND m.kind <> 'start' AND m.status = 'replied'
    AND m.acked_at >= agent_feed_events.created_at)
)`

export async function ackAgentFeed(
  ownerId: string,
  { id, status, via, session }: v.InferOutput<typeof AgentFeedAckSchema>,
) {
  const owned = and(eq(agentFeedEvents.id, id), eq(agentFeedEvents.ownerId, ownerId))
  const missingSession = status === "delivered" && !session
  const changed = { status: agentFeedEvents.status, dropId: agentFeedEvents.dropId }
  const [recorded] =
    status === "ended"
      ? await db
          .update(agentFeedEvents)
          .set({
            status: sql`CASE WHEN ${agentFeedEvents.kind} = 'start' AND ${answeredSince} THEN 'replied' ELSE 'ended' END`,
            ackedAt: Date.now(),
          })
          .where(and(owned, inArray(agentFeedEvents.status, ["delivered", "queued", "working"])))
          .returning(changed)
      : await db
          .update(agentFeedEvents)
          .set({
            status: sql`CASE WHEN ${closed} THEN ${agentFeedEvents.status} ELSE ${status} END`,
            via,
            session,
            ackedAt: sql`CASE WHEN ${closed} THEN ${agentFeedEvents.ackedAt} ELSE ${Date.now()} END`,
          })
          .where(and(owned, or(ne(agentFeedEvents.kind, "start"), missingSession ? undefined : pendingStart)))
          .returning(changed)
  if (recorded) {
    await notifyAgent({ id: recorded.dropId, ownerId })
    return { recorded: true, status: recorded.status }
  }
  const [existing] = await db.select({ status: agentFeedEvents.status }).from(agentFeedEvents).where(owned)
  if (!existing) throw new HTTPError({ status: 404, statusText: "No event like that." })
  if (missingSession) throw new HTTPError({ status: 400, statusText: "A delivered start needs a session." })
  return { recorded: true, status: existing.status }
}

export async function messageStatuses(dropId: string, messageId?: string): Promise<Map<string, AgentMessageStatus>> {
  const rows = await db
    .select()
    .from(agentFeedEvents)
    .where(and(eq(agentFeedEvents.dropId, dropId), messageId ? eq(agentFeedEvents.messageId, messageId) : undefined))
  return new Map(rows.flatMap((row) => (row.messageId ? [[row.messageId, toStatus(row)]] : [])))
}

const conversationOf = { id: agentFeedEvents.dropId, ownerId: agentFeedEvents.ownerId }

export async function cancelAgentMessage(messageId: string) {
  const [cancelled] = await db
    .update(agentFeedEvents)
    .set({ status: "cancelled", ackedAt: Date.now() })
    .where(
      and(
        eq(agentFeedEvents.messageId, messageId),
        or(
          eq(agentFeedEvents.status, "sent"),
          and(eq(agentFeedEvents.status, "queued"), ne(agentFeedEvents.via, "t3")),
        ),
      ),
    )
    .returning(conversationOf)
  if (cancelled) await notifyAgent(cancelled)
  return Boolean(cancelled)
}

export async function claimAgentMessage(messageId: string) {
  const claimed = await db
    .update(agentFeedEvents)
    .set({
      status: sql`CASE WHEN status = 'sent' THEN 'working' ELSE status END`,
      ackedAt: sql`coalesce(acked_at, ${Date.now()})`,
    })
    .where(and(eq(agentFeedEvents.messageId, messageId), ne(agentFeedEvents.status, "cancelled")))
    .returning({ id: agentFeedEvents.id })
  return claimed.length > 0
}

export async function messageReplied(messageId: string) {
  const [replied] = await db
    .update(agentFeedEvents)
    .set({ status: "replied", ackedAt: Date.now() })
    .where(eq(agentFeedEvents.messageId, messageId))
    .returning(conversationOf)
  if (replied) await notifyAgent(replied)
}
