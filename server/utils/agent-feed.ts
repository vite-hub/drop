import {
  and,
  asc,
  type Column,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { type Channel, type ConnectStore, createConnectApp, type Match, type Notice } from "everyplace-connect/app"
import {
  FeedQuerySchema,
  LISTEN_MS,
  LISTENER_HEADER,
  ListenerSchema,
  type RoomNotice,
} from "everyplace-connect/protocol"
import { verifyMcpRequest } from "vite-hub/auth/mcp"
import { db } from "vite-hub/database"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { defineHandler, type H3Event } from "vite-hub/server"
import * as v from "valibot"
import type { AgentAnswerStatus, AgentMessageStatus } from "#shared/agent-thread"
import { appRole } from "#shared/roles"
import { agentFeedListeners as listeners, agentFeedEvents as events } from "../databases/default/index"
import { notifyAgent } from "./agent-notices"
import { responsibleSession } from "./agent-sessions"
import { authError } from "./auth-errors"
import { authFor, identityOf } from "./identity"
import { queueCards } from "./inbox"
import { afterResponse, authRequest, logError } from "./logs"
import type { DropRow } from "./drops"
import { agentFeedResource, everyplaceGrant } from "./oauth-resources"

type Row = typeof events.$inferSelect

const toNotice = (row: Row): Notice => ({
  seq: row.seq,
  id: row.id,
  owner: row.ownerId,
  kind: row.kind,
  dropId: row.dropId,
  version: row.version,
  ...(row.messageId ? { messageId: row.messageId } : {}),
  ...(row.questionId ? { questionId: row.questionId } : {}),
  ...(row.actionId ? { actionId: row.actionId } : {}),
  session: row.session,
  ...(row.project ? { project: row.project } : {}),
  status: row.status,
  createdAt: row.createdAt,
  ...(row.via ? { via: row.via } : {}),
  ...(row.ackedAt === null ? {} : { ackedAt: row.ackedAt }),
  takenAt: row.returnedAt,
  takenBy: row.takenBy,
  declined: row.declined,
})

const equal = (column: Column, value: unknown) => (value === undefined ? undefined : eq(column, value))
const within = (column: Column, values: readonly unknown[] | undefined) =>
  values === undefined ? undefined : inArray(column, [...values])

function matching(owner: string | null, match: Match): SQL | undefined {
  const { session, takenBefore, createdSince, createdBefore, ackedBefore } = match
  return and(
    owner === null ? undefined : eq(events.ownerId, owner),
    within(events.id, match.ids),
    within(events.status, match.status),
    within(events.kind, match.kinds),
    equal(events.dropId, match.dropId),
    equal(events.version, match.version),
    equal(events.messageId, match.messageId),
    equal(events.questionId, match.questionId),
    equal(events.actionId, match.actionId),
    equal(events.via, match.via),
    session === null ? isNull(events.session) : equal(events.session, session),
    match.untaken ? isNull(events.returnedAt) : undefined,
    takenBefore === undefined ? undefined : or(isNull(events.returnedAt), lte(events.returnedAt, takenBefore)),
    equal(events.takenBy, match.takenBy),
    createdSince === undefined ? undefined : gte(events.createdAt, createdSince),
    createdBefore === undefined ? undefined : lte(events.createdAt, createdBefore),
    ackedBefore === undefined ? undefined : lte(events.ackedAt, ackedBefore),
  )
}

const columns = Object.entries(getTableColumns(events))
const fromColumns = (raw: Record<string, unknown>) =>
  // SAFETY: raw is a whole events row from RETURNING *, and each column maps its own driver value.
  Object.fromEntries(columns.map(([key, column]) => [key, column.mapFromDriverValue(raw[column.name])])) as Row

const LISTENER_KEPT_MS = 24 * 60 * 60_000

async function listenerIds(owner: string) {
  const rows = await db
    .select({ listener: listeners.listener })
    .from(listeners)
    .where(and(eq(listeners.ownerId, owner), gt(listeners.until, Date.now() - LISTENER_KEPT_MS)))
  return rows.map((row) => row.listener)
}

export const forgetOldListeners = (now: number) =>
  db.delete(listeners).where(lt(listeners.until, now - LISTENER_KEPT_MS + LISTEN_MS))

const forgotten = new Map<string, string[]>()

export const agentFeedStore: ConnectStore = {
  async insert(row, unless = []) {
    const blocked = or(...unless.map((match) => matching(row.owner, match))) ?? sql`0`
    const [added] = await db.all(sql`
      INSERT OR IGNORE INTO agent_feed_events
        (id, owner_id, kind, drop_id, version, message_id, question_id, action_id, session, project, created_at, status, declined)
      SELECT ${row.id}, ${row.owner}, ${row.kind}, ${row.dropId}, ${row.version}, ${row.messageId ?? null},
        ${row.questionId ?? null}, ${row.actionId ?? null}, ${row.session}, ${row.project ?? null}, ${row.createdAt},
        ${row.status}, ${JSON.stringify(row.declined)}
      WHERE NOT EXISTS (SELECT 1 FROM agent_feed_events WHERE ${blocked})
      RETURNING *`)
    if (!added) return null
    return toNotice(fromColumns(added))
  },
  async find(owner, match) {
    const rows = await db.select().from(events).where(matching(owner, match)).orderBy(asc(events.seq))
    return rows.map(toNotice)
  },
  async update(owner, match, patch) {
    const rows = await db
      .update(events)
      .set({
        status: patch.status,
        via: patch.via,
        session: patch.session,
        ackedAt: patch.ackedAt,
        returnedAt: patch.takenAt,
        takenBy: patch.takenBy,
        declined: patch.declined,
      })
      .where(matching(owner, match))
      .returning()
    return rows.map(toNotice).sort((a, b) => a.seq - b.seq)
  },
  async hear(owner, { id, starts, until, projects = null }) {
    await db
      .insert(listeners)
      .values({ ownerId: owner, listener: id, starts, until, projects })
      .onConflictDoUpdate({ target: [listeners.ownerId, listeners.listener], set: { starts, until, projects } })
  },
  async heard(owner, now) {
    const rows = await db
      .select()
      .from(listeners)
      .where(and(eq(listeners.ownerId, owner), gt(listeners.until, now)))
    return rows.map(({ listener, starts, until, projects }) => ({
      id: listener,
      starts,
      until,
      ...(projects ? { projects } : {}),
    }))
  },
  async forget(owner, id) {
    const gone = await db
      .delete(listeners)
      .where(and(eq(listeners.ownerId, owner), id === undefined ? undefined : eq(listeners.listener, id)))
      .returning({ listener: listeners.listener })
    if (id === undefined)
      forgotten.set(
        owner,
        gone.map(({ listener }) => listener),
      )
  },
}

const roomUsers = async (owner: string) => (await listenerIds(owner)).map((id) => `${owner}/${id}`)

async function tellRoom(owner: string, notice: RoomNotice) {
  if (!isRealtimeAvailable()) return
  const users = await roomUsers(owner)
  if (!users.length) return
  const [error] = await useRealtime("agent").room(owner).notify(notice, { users })
  if (error) throw error
}

async function closeRoom(owner: string) {
  const ids = forgotten.get(owner) ?? []
  forgotten.delete(owner)
  if (!isRealtimeAvailable() || !ids.length) return
  const users = ids.map((id) => `${owner}/${id}`)
  const [error] = await useRealtime("agent").room(owner).close({ users })
  if (error) logError(authRequest.getStore(), error, { action: "agent-room-close" })
}

const channel: Channel = {
  async notify(owner, notice) {
    await afterResponse(authRequest.getStore(), tellRoom(owner, notice), "agent-feed-notify")
  },
  async connections(owner) {
    if (!isRealtimeAvailable()) return 0
    const counts = await Promise.all(
      (await roomUsers(owner)).map(async (user) => {
        const [error, count] = await useRealtime("agent").room(owner, { user }).connections()
        return error ? 0 : count
      }),
    )
    return counts.reduce((sum, count) => sum + count, 0)
  },
  room: (owner) => (isRealtimeAvailable() ? owner : null),
  close: closeRoom,
}

async function feedOwner(request: Request, event: H3Event) {
  const resource = agentFeedResource(new URL(request.url).origin)
  const [error, caller] = await verifyMcpRequest(request, { auth: authFor(event), resource })
  const who = error ? null : await identityOf(caller.user.id)
  if (!who) {
    event.res.headers.set("WWW-Authenticate", 'Bearer realm="drop"')
    throw authError("SIGN_IN_REQUIRED")
  }
  if (who.role !== "admin") throw authError("ADMIN_REQUIRED")
  return who.userId
}

async function answered(notice: Notice) {
  const [row] = await db.all<{ answered: number }>(sql`
    SELECT EXISTS (SELECT 1 FROM drops WHERE id = ${notice.dropId}
        AND coalesce(publisher_id, session_publisher_id) = ${notice.owner}
        AND json_extract(agent, '$.session.thread') = ${notice.session} AND updated_at >= ${notice.createdAt})
      OR EXISTS (SELECT 1 FROM drop_versions WHERE drop_id = ${notice.dropId} AND publisher_id = ${notice.owner}
        AND json_extract(agent, '$.session.thread') = ${notice.session} AND created_at >= ${notice.createdAt})
      OR EXISTS (SELECT 1 FROM agent_feed_events WHERE drop_id = ${notice.dropId} AND owner_id = ${notice.owner}
        AND kind <> 'start' AND status = 'replied' AND acked_at >= ${notice.createdAt}) AS answered`)
  return Boolean(row?.answered)
}

const tellingStore: ConnectStore = {
  ...agentFeedStore,
  async update(owner, match, patch) {
    const changed = await agentFeedStore.update(owner, match, patch)
    if (!patch.status) return changed
    const conversations = new Map(
      changed.map((notice) => [`${notice.owner}/${notice.dropId}`, { id: notice.dropId, ownerId: notice.owner }]),
    )
    for (const conversation of conversations.values()) await notifyAgent(conversation)
    return changed
  },
}

export const connectOptions = { store: tellingStore, authenticate: feedOwner, channel, answered }

export const connect = createConnectApp(connectOptions)

export const feedRoute = (route: "feed" | "ack" | "bye") => defineHandler((event) => connect[route](event.req, event))

const RoomQuerySchema = v.pick(FeedQuerySchema, ["id"])

export async function agentRoomUser(event: H3Event, request: Request) {
  const query = v.safeParse(RoomQuerySchema, Object.fromEntries(new URL(request.url).searchParams))
  if (!query.success) return null
  const header = query.output.id ?? request.headers.get(LISTENER_HEADER)
  const named = header === null ? null : v.safeParse(ListenerSchema, header)
  if (named && !named.success) return null
  const owner = await feedOwner(request, event).catch(() => null)
  return owner ? { id: `${owner}/${named?.output ?? "-"}` } : null
}

export async function closeAgentFeedOnRoleLoss(user: { id: string; role?: unknown; banned?: boolean | null }) {
  if (appRole(user.role) === "admin" && !user.banned) return
  await connect.close(user.id)
}

export async function agentComputers(owner: string) {
  const [online, heard, { signIn }] = await Promise.all([
    connect.listening(owner),
    agentFeedStore.heard(owner, Date.now()),
    everyplaceGrant(owner),
  ])
  return { online, canStart: !heard.length || heard.some((listener) => listener.starts), signIn }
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
  const session = responsible && responsible.pickedBy !== "publish" ? responsible.session : card.session
  const event = { owner: authorId, dropId, version, session }
  if (about.kind === "comment") await connect.add({ ...event, kind: "comment", messageId: about.messageId })
  else await connect.add({ ...event, kind: "decision", questionId: about.questionId }, { unchangedSince: about.since })
}

export const toStatus = (notice: Notice): AgentMessageStatus => ({
  status: notice.status,
  ...(notice.session ? { session: notice.session } : {}),
  ...(notice.via ? { via: notice.via } : {}),
  at: notice.ackedAt ?? notice.createdAt,
})

const byMessage = (notices: Notice[]) =>
  new Map(notices.flatMap((notice) => (notice.messageId ? [[notice.messageId, toStatus(notice)] as const] : [])))

export async function messageStatuses(dropId: string, messageId?: string): Promise<Map<string, AgentMessageStatus>> {
  return byMessage(await agentFeedStore.find(null, { dropId, ...(messageId ? { messageId } : {}) }))
}

export async function dropStatuses(drop: Pick<DropRow, "id" | "ownerId" | "decisions">) {
  const notices = await agentFeedStore.find(drop.ownerId, { dropId: drop.id })
  const answers = new Map(
    notices.flatMap((notice) =>
      notice.kind === "decision" && notice.questionId ? [[notice.questionId, notice] as const] : [],
    ),
  )
  return {
    messages: byMessage(notices),
    answers: [...answers].map(([questionId, notice]): AgentAnswerStatus => ({
      questionId,
      question: drop.decisions?.find(({ id }) => id === questionId)?.question ?? null,
      sentAt: notice.createdAt,
      ...toStatus(notice),
    })),
  }
}

export async function claimAgentMessage(messageId: string) {
  await agentFeedStore.update(null, { messageId, status: ["sent"] }, { status: "working", ackedAt: Date.now() })
  const [notice] = await agentFeedStore.find(null, { messageId })
  return notice !== undefined && notice.status !== "cancelled"
}
