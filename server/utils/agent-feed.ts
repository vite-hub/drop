import { and, asc, type Column, eq, getTableColumns, gte, inArray, isNull, lte, or, type SQL, sql } from "drizzle-orm"
import {
  type Channel,
  type ConnectStore,
  createConnectApp,
  type Listener,
  type Match,
  type Notice,
  type NoticeRow,
} from "everyplace-connect/app"
import { FeedQuerySchema, LISTENER_HEADER, ROOM_HEADER, type RoomNotice } from "everyplace-connect/protocol"
import { verifyMcpRequest } from "vite-hub/auth/mcp"
import { db } from "vite-hub/database"
import { kv } from "vite-hub/kv"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { defineHandler, type H3Event } from "vite-hub/server"
import * as v from "valibot"
import type { AgentMessageStatus } from "#shared/agent-thread"
import { agentFeedEvents as events } from "../databases/default/index"
import { responsibleSession } from "./agent-sessions"
import { authError } from "./auth-errors"
import { authFor, identityOf } from "./identity"
import { queueCards } from "./inbox"
import { afterResponse, authRequest } from "./logs"
import { agentFeedResource } from "./oauth-resources"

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
    session === null ? isNull(events.session) : equal(events.session, session),
    match.untaken ? isNull(events.returnedAt) : undefined,
    takenBefore === undefined ? undefined : or(isNull(events.returnedAt), lte(events.returnedAt, takenBefore)),
    equal(events.takenBy, match.takenBy),
    createdSince === undefined ? undefined : gte(events.createdAt, createdSince),
    createdBefore === undefined ? undefined : lte(events.createdAt, createdBefore),
    ackedBefore === undefined ? undefined : lte(events.ackedAt, ackedBefore),
  )
}

const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("")

type NamedRow = NoticeRow & { id?: string }

const columns = Object.entries(getTableColumns(events))
const fromColumns = (raw: Record<string, unknown>) =>
  // SAFETY: raw is a whole events row from RETURNING *, and each column maps its own driver value.
  Object.fromEntries(columns.map(([key, column]) => [key, column.mapFromDriverValue(raw[column.name])])) as Row

const LISTENERS_TTL = "1d"
const listenersKey = (owner: string) => `agent-listeners:${owner}`

async function listeners(owner: string): Promise<Record<string, Omit<Listener, "id">>> {
  const [error, stored] = await kv.get(listenersKey(owner))
  if (error) throw error
  // SAFETY: only keepListeners writes this key, always with this shape.
  return (stored ?? {}) as Record<string, Omit<Listener, "id">>
}

async function keepListeners(owner: string, all: Record<string, Omit<Listener, "id">>) {
  const [error] = Object.keys(all).length
    ? await kv.set(listenersKey(owner), all, { ttl: LISTENERS_TTL })
    : await kv.delete(listenersKey(owner))
  if (error) throw error
}

export const agentFeedStore: ConnectStore = {
  async insert(row: NamedRow, unless = []) {
    const blocked = or(...unless.map((match) => matching(row.owner, match))) ?? sql`0`
    const [added] = await db.all(sql`
      INSERT OR IGNORE INTO agent_feed_events
        (id, owner_id, kind, drop_id, version, message_id, question_id, action_id, session, project, created_at, status, declined)
      SELECT ${row.id ?? randomId()}, ${row.owner}, ${row.kind}, ${row.dropId}, ${row.version}, ${row.messageId ?? null},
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
  async hear(owner, { id, ...listener }) {
    await keepListeners(owner, { ...(await listeners(owner)), [id]: listener })
  },
  async heard(owner, now) {
    return Object.entries(await listeners(owner)).flatMap(([id, listener]) =>
      listener.until > now ? [{ id, ...listener }] : [],
    )
  },
  async forget(owner, id) {
    if (id === undefined) return keepListeners(owner, {})
    const { [id]: _, ...rest } = await listeners(owner)
    await keepListeners(owner, rest)
  },
}

const roomUser = (owner: string, listener: string) => `${owner}/${listener}`

async function tellRoom(owner: string, notice: RoomNotice) {
  if (!isRealtimeAvailable()) return
  const users = Object.keys(await listeners(owner)).map((id) => roomUser(owner, id))
  if (!users.length) return
  const [error] = await useRealtime("agent").room(owner).notify(notice, { users })
  if (error) throw error
}

const channel: Channel = {
  async notify(owner, notice) {
    await afterResponse(authRequest.getStore(), tellRoom(owner, notice), "agent-feed-notify")
  },
  async connections(owner) {
    if (!isRealtimeAvailable()) return []
    const ids = Object.keys(await listeners(owner))
    const open = await Promise.all(
      ids.map(async (id) => {
        const [error, count] = await useRealtime("agent")
          .room(owner, { user: roomUser(owner, id) })
          .connections()
        return !error && count > 0
      }),
    )
    return ids.filter((_, index) => open[index])
  },
  // Workaround: vite-hub/vitehub#7346
  close: (owner) => tellRoom(owner, { type: "feed", id: "" }),
}

async function feedOwner(request: Request) {
  const event = authRequest.getStore()!
  const resource = agentFeedResource(new URL(request.url).origin)
  const [error, caller] = await verifyMcpRequest(request, { auth: authFor(event), resource })
  const who = error ? null : await identityOf(caller.user.id)
  if (!who) {
    event.res.headers.set("WWW-Authenticate", 'Bearer realm="drop"')
    throw authError("SIGN_IN_REQUIRED")
  }
  if (who.role !== "admin") throw authError("ADMIN_REQUIRED")
  if (isRealtimeAvailable()) event.res.headers.set(ROOM_HEADER, who.userId)
  return who.userId
}

async function answered(notice: Notice) {
  const [row] = await db.all<{ answered: number }>(sql`
    SELECT EXISTS (SELECT 1 FROM drop_agent_sessions WHERE drop_id = ${notice.dropId}
        AND session = ${notice.session} AND last_published_at >= ${notice.createdAt})
      OR EXISTS (SELECT 1 FROM agent_feed_events WHERE drop_id = ${notice.dropId}
        AND kind <> 'start' AND status = 'replied' AND acked_at >= ${notice.createdAt}) AS answered`)
  return Boolean(row?.answered)
}

export const connectOptions = { store: agentFeedStore, authenticate: feedOwner, channel, answered }

export const connect = createConnectApp(connectOptions)

export const feedRoute = (route: "feed" | "ack" | "bye") =>
  defineHandler((event) => authRequest.run(event, () => connect[route](event.req)))

const RoomQuerySchema = v.pick(FeedQuerySchema, ["id"])

export async function agentRoomUser(event: H3Event, request: Request) {
  const query = v.safeParse(RoomQuerySchema, Object.fromEntries(new URL(request.url).searchParams))
  if (!query.success) return null
  const owner = await authRequest.run(event, () => feedOwner(request)).catch(() => null)
  const listener = query.output.id ?? request.headers.get(LISTENER_HEADER) ?? "-"
  return owner ? { id: roomUser(owner, listener) } : null
}

export async function agentComputers(owner: string) {
  const [online, heard] = await Promise.all([connect.listening(owner), agentFeedStore.heard(owner, Date.now())])
  return { online, canStart: !heard.length || heard.some((listener) => listener.starts) }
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

export async function messageStatuses(dropId: string, messageId?: string): Promise<Map<string, AgentMessageStatus>> {
  const notices = await agentFeedStore.find(null, { dropId, ...(messageId ? { messageId } : {}) })
  return new Map(
    notices.flatMap((notice) =>
      notice.messageId
        ? [
            [
              notice.messageId,
              {
                status: notice.status,
                ...(notice.session ? { session: notice.session } : {}),
                ...(notice.via ? { via: notice.via } : {}),
                at: notice.ackedAt ?? notice.createdAt,
              },
            ],
          ]
        : [],
    ),
  )
}

export async function claimAgentMessage(messageId: string) {
  await agentFeedStore.update(null, { messageId, status: ["sent"] }, { status: "working", ackedAt: Date.now() })
  const [notice] = await agentFeedStore.find(null, { messageId })
  return notice !== undefined && notice.status !== "cancelled"
}
