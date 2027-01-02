import { and, eq, inArray, ne, sql, type SQL } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import * as v from "valibot"
import type { CommentMessage, CommentThread } from "vite-hub/comments"
import { chunkParameters, db } from "vite-hub/database"
import {
  inboxSummary,
  INBOX_MAX_BODY,
  INBOX_MAX_IDS,
  INBOX_MAX_SUBJECT,
  INBOX_PAGE,
  type InboxItem,
  type InboxKind,
  type InboxPage,
  type InboxSend,
  type InboxListView,
} from "#shared/inbox"
import type { InboxFollowSchema } from "#shared/schemas"
import type { AgentMetadata } from "#shared/agent"
import { declaredAgent, knownAgent } from "#shared/agents"
import { dropPath } from "#shared/links"
import { isSitePattern, siteCovers, siteHost } from "#shared/review"
import {
  dropSeen,
  inboxDeliveries,
  inboxFollows,
  inboxMessages,
  inboxPickMentions,
  user as users,
} from "../databases/default/index"
import { agentStates } from "./agent-states"
import { actorOf, dropThread } from "./comments"
import { type DropRow, findDrop, findDrops, permissions, privateNote, toSummary } from "./drops"
import { type Identity, identityOf } from "./identity"
import { appRole } from "#shared/roles"
import { nextInboxWake, notifyInbox, scheduleInboxWake } from "./inbox-notices"
import { deliveryHash, deliveryKey } from "./delivery"
import { labelId } from "./labels"
import { isMember, membersOnly } from "./members"
import { teamsOfPeople } from "./teams"

const rankOf = (column: string) => sql.raw(`(CASE ${column} WHEN 'mention' THEN 2 WHEN 'reply' THEN 1 ELSE 0 END)`)

const unknownConversation = () => new HTTPError({ status: 404, statusText: "No conversation like that." })

const readable = (drop: DropRow | null | undefined, who: Identity | null): drop is DropRow =>
  Boolean(drop && !drop.expired && !privateNote(drop) && permissions(drop, who).view)

type Reach = { kind: "mention" | "reply" | "comment"; folderId: string | null }

function reaches(thread: CommentThread, message: CommentMessage, only?: readonly string[]) {
  const found = new Map<string, Reach>()
  const add = (id: string | undefined, kind: Reach["kind"], folderId: string | null = null) => {
    const agentToUser = kind === "mention" && message.actor && !message.editedAt
    if (!id || (id === message.author.id && !agentToUser) || id.includes(":")) return
    const known = found.get(id)
    if (!known || (kind === "mention" && known.kind !== "mention") || (kind === "reply" && known.kind === "comment"))
      found.set(id, { kind, folderId })
  }
  for (const id of message.mentions) if (!only || only.includes(id)) add(id, "mention")
  if (only) return found
  const at = thread.messages.findIndex((item) => item.id === message.id)
  if (at > 0) {
    add(thread.messages[0]?.author.id, "reply")
    add(thread.messages[at - 1]?.author.id, "reply")
  }
  return found
}

export async function deliverComment(thread: CommentThread, message: CommentMessage, only?: readonly string[]) {
  const written = dropThread(thread)
  if (!written) return
  const drop = await findDrop(written.subject.id)
  if (!drop || drop.expired || privateNote(drop)) return
  const found = reaches(written, message, only)
  if (!only) {
    const folders = [drop, ...(drop.ancestors ?? [])].filter((node) => node.kind === "folder").map((node) => node.id)
    const targets = drop.kind === "site" ? [...folders, drop.id] : folders
    if (targets.length) {
      const followers = await db
        .select({ userId: inboxFollows.userId, target: inboxFollows.dropId })
        .from(inboxFollows)
        .where(
          and(
            eq(inboxFollows.queue, false),
            inArray(inboxFollows.dropId, targets),
            sql`${inboxFollows.at} <= ${message.createdAt}`,
          ),
        )
      for (const { userId, target } of followers.sort(
        (a, b) => targets.indexOf(a.target) - targets.indexOf(b.target),
      )) {
        if (userId !== message.author.id && !found.has(userId))
          found.set(userId, { kind: "comment", folderId: target === drop.id && drop.kind === "site" ? null : target })
      }
    }
  }
  if (!found.size) return
  const ids = [...found.keys()]
  const [accounts, teams] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, email: users.email, role: users.role })
      .from(users)
      .where(
        and(
          inArray(users.id, sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`),
          sql`coalesce(${users.banned}, 0) = 0`,
        ),
      ),
    teamsOfPeople(ids),
  ])
  const restricted = membersOnly()
  const rows = []
  const at = only && message.editedAt ? message.editedAt : message.createdAt
  for (const account of accounts) {
    const userId = account.id
    if (
      !permissions(drop, {
        ...account,
        userId,
        role: appRole(account.role),
        actorKind: "browser",
        actorName: account.name,
        image: null,
        teams: teams.get(userId),
      }).view
    )
      continue
    if (restricted && !(await isMember(userId))) continue
    const { kind, folderId } = found.get(userId)!
    rows.push({ userId, messageId: message.id, dropId: drop.id, kind, folderId, at })
  }
  const recipients: string[] = []
  for (const values of chunkParameters(rows, { per: 6 })) {
    const delivery = db
      .insert(inboxDeliveries)
      .values(values)
      .onConflictDoUpdate({
        target: [inboxDeliveries.userId, inboxDeliveries.messageId],
        set: {
          kind: sql`excluded.kind`,
          folderId: sql`excluded.folder_id`,
          at: sql`excluded.at`,
          readAt: null,
          done: null,
          doneBy: null,
          snoozedUntil: null,
        },
        setWhere: sql`${rankOf("excluded.kind")} > ${rankOf("inbox_deliveries.kind")}
          OR (excluded.kind = 'mention' AND inbox_deliveries.kind = 'mention' AND excluded.at > inbox_deliveries.at)`,
      })
    const refreshed = await delivery.returning({ userId: inboxDeliveries.userId })
    const changed = refreshed.map(({ userId }) => userId)
    if (only && changed.length)
      await db.delete(dropSeen).where(and(eq(dropSeen.messageId, message.id), inArray(dropSeen.userId, changed)))
    recipients.push(...changed)
  }
  await notifyInbox(recipients)
}

type Row = {
  id: string
  kind: InboxKind
  at: number
  created_at: number
  read: number
  drop_id: string | null
  body: string
  author_id: string
  author_name: string | null
  author_image: string | null
  agent: string | null
  session?: string | null
  via?: string | null
  model?: string | null
  harness?: string | null
  through?: string | null
  subject: string | null
  thread_id: string | null
  n: number | null
  page: string | null
  folder_id: string | null
  link: string | null
  conversation_id: string | null
  done_by?: string | null
  conversation_done?: number | null
  recipient_name?: string | null
  version?: number
  question?: string
  snoozed_until?: number | null
}

const CURSOR = /^(\d{1,16})\.([cmpq]:[\w-]{1,128})$/

function cursorFrom(cursor: string | undefined) {
  if (cursor === undefined || cursor === "") return null
  const found = CURSOR.exec(cursor)
  if (!found) throw new HTTPError({ status: 400, statusText: "That page cursor isn't one Drop gave you." })
  return { at: Number(found[1]), id: found[2]! }
}

const before = (alias: string, after: { at: number; id: string } | null) =>
  after
    ? sql`AND ${sql.raw(alias)}.at <= ${after.at} AND (${sql.raw(alias)}.at < ${after.at} OR ${sql.raw(alias)}.id < ${after.id})`
    : sql``

const commentColumns = sql`m.body AS body, m.author_id AS author_id, m.author_name AS author_name,
  m.author_image AS author_image, coalesce(json_extract(m.actor, '$.name'), json_extract(m.actor, '$.id')) AS agent,
  json_extract(m.actor, '$.id') AS session, json_extract(m.actor, '$.via') AS via,
  json_extract(m.actor, '$.model') AS model, NULL AS subject, t.id AS thread_id, t.n AS n,
  json_extract(t.metadata, '$.page') AS page, NULL AS link, NULL AS conversation_id`

const messageAgent = sql`coalesce(json_extract(i.actor, '$.name'), i.agent) AS agent,
  json_extract(i.actor, '$.via') AS via, json_extract(i.actor, '$.model') AS model`

const messageKey = sql`CASE WHEN i.kind = 'review' THEN i.id || '_' || i.created_at ELSE i.id END`

const taskKey = sql`d.id || '_' || d.version`
const taskDropId = (id: string) => id.slice(2, id.lastIndexOf("_"))
const queueCards = (userId: string) => sql`
  FROM inbox_follows f
  JOIN drops folder ON folder.id = f.folder_id AND folder.owner_id = f.user_id AND folder.trashed_at IS NULL
  JOIN drops d ON d.parent_id = folder.id AND (folder.team_folder = 1 OR d.owner_id = f.user_id)
    AND d.kind <> 'folder' AND d.trashed_at IS NULL AND d.draft_image = 0
    AND (d.role IS NULL OR d.role <> 'notes')
  WHERE f.user_id = ${userId} AND f.queue = 1`

function newest(
  userId: string,
  after: { at: number; id: string } | null,
  limit: number,
  includeSent: boolean,
  hasQueue: boolean,
  now: number,
  view?: InboxListView,
) {
  const snoozed = view === "snoozed"
  const shown = (column: string) =>
    snoozed
      ? sql`${sql.raw(column)} > ${now}`
      : sql`(${sql.raw(column)} IS NULL
          OR ${sql.raw(column)} <= ${now})`
  const filter = view && !snoozed ? sql`AND x.done = ${view === "done" ? 1 : 0}` : sql``
  const taskBefore = !after
    ? sql``
    : after.id.startsWith("q:")
      ? sql`AND (x.at < ${after.at} OR (x.at = ${after.at} AND x.drop_id > ${taskDropId(after.id)}))`
      : before("x", after)
  const sources: Promise<Row[]>[] = []
  if (hasQueue)
    sources.push(
      db.all<Row>(sql`
      SELECT * FROM (
        SELECT 'q:' || card.receipt AS id, 'task' AS kind, coalesce(r.snoozed_until, card.placed_at) AS at,
          card.created_at, r.snoozed_until, card.id AS drop_id, card.version,
          coalesce(r.is_read, 0) AND r.snoozed_until IS NULL AS read, r.done_by IS NOT NULL AS done, r.done_by,
          card.title AS body, card.owner_id AS author_id, owner.name AS author_name, owner.image AS author_image,
          CASE WHEN card.actor_kind = 'agent' THEN card.actor_name END AS agent,
          json_extract(card.agent, '$.harness') AS harness, json_extract(card.agent, '$.through') AS through,
          json_extract(card.agent, '$.model') AS model,
          card.parent_id AS folder_id
        FROM (SELECT f.user_id, d.id, d.owner_id, d.actor_kind, d.actor_name, d.agent, d.title, d.parent_id,
          d.placed_at, CASE WHEN d.kind = 'app' THEN d.updated_at ELSE d.created_at END AS created_at,
          d.version, ${taskKey} AS receipt ${queueCards(userId)}) card
        LEFT JOIN user owner ON owner.id = card.owner_id
        LEFT JOIN inbox_task_receipts r ON r.user_id = card.user_id AND r.drop_id = card.id AND r.version = card.version
        WHERE ${shown("r.snoozed_until")}
      ) x WHERE 1 = 1 ${filter} ${taskBefore} ORDER BY x.at DESC, x.drop_id ASC LIMIT ${limit}`),
    )
  if (view === "queue") return Promise.all(sources)
  const messageFilter = view === "pending" ? sql`AND x.done IS NOT 1` : filter
  const sent = includeSent && !snoozed
  const pendingConversation =
    view === "pending"
      ? sql`AND (i.sender_done = 0 OR coalesce((
        SELECT min(coalesce(incoming.snoozed_until > ${now}, 0)
          OR coalesce(incoming.done, incoming.kind = 'share' AND incoming.snoozed_until IS NULL AND incoming.read_at IS NOT NULL))
        FROM inbox_messages incoming
        WHERE incoming.conversation_id = i.conversation_id AND incoming.recipient_id = ${userId}
      ), 0) = 0)`
      : sql``
  const split = (alias: string, date: string) =>
    snoozed
      ? [{ at: sql.raw(`${alias}.snoozed_until`), where: sql`${sql.raw(alias)}.snoozed_until > ${now}` }]
      : [
          { at: sql.raw(date), where: sql`${sql.raw(alias)}.snoozed_until IS NULL` },
          { at: sql.raw(`${alias}.snoozed_until`), where: sql`${sql.raw(alias)}.snoozed_until <= ${now}` },
        ]
  const newestOf = (queries: SQL[]) =>
    db.all<Row>(
      sql`${sql.join(
        queries.map((query) => sql`SELECT * FROM (${query})`),
        sql` UNION ALL `,
      )} ORDER BY at DESC, id DESC LIMIT ${limit}`,
    )
  const comments = newestOf(
    split("d", "d.at").map(
      ({ at, where }) => sql`
    SELECT * FROM (
      SELECT 'c:' || d.message_id AS id, d.kind AS kind, ${at} AS at, d.at AS created_at, d.snoozed_until, d.drop_id AS drop_id,
        (d.snoozed_until IS NULL AND (d.read_at IS NOT NULL OR s.message_id IS NOT NULL)) AS read, ${commentColumns},
        coalesce(d.done, (t.status = 'resolved' AND t.resolved_at >= d.at)
          OR (d.kind = 'comment' AND d.snoozed_until IS NULL AND (d.read_at IS NOT NULL OR s.message_id IS NOT NULL))) AS done,
        d.done_by, d.folder_id AS folder_id
      FROM inbox_deliveries d
      JOIN vitehub_comment_messages m ON m.id = d.message_id
      JOIN vitehub_comment_threads t ON t.id = m.thread_id
      LEFT JOIN drop_seen s ON s.message_id = d.message_id AND s.user_id = d.user_id
      WHERE d.user_id = ${userId} AND ${where}
    ) x WHERE 1 = 1 ${filter} ${before("x", after)} ORDER BY x.at DESC, x.id DESC LIMIT ${limit}`,
    ),
  )
  const questions = db.all<Row>(sql`
    SELECT * FROM (
      SELECT 'p:' || m.id AS id, 'mention' AS kind, coalesce(d.snoozed_until, m.at) AS at, m.at AS created_at,
        d.snoozed_until, m.drop_id, m.question_id AS question, m.version, m.body, d.done_by,
        (d.snoozed_until IS NULL AND d.read_at IS NOT NULL) AS read,
        coalesce(d.done, r.at >= m.at, 0) AS done,
        coalesce(m.user_id, '') AS author_id, u.name AS author_name, u.image AS author_image,
        coalesce(json_extract(m.agent, '$.name'), json_extract(m.agent, '$.id')) AS agent,
        json_extract(m.agent, '$.id') AS session, json_extract(m.agent, '$.via') AS via,
        json_extract(m.agent, '$.model') AS model
      FROM inbox_pick_mentions d
      JOIN drop_pick_messages m ON m.id = d.message_id
      JOIN drops parent ON parent.id = m.drop_id
      LEFT JOIN user u ON u.id = m.user_id
      LEFT JOIN drop_pick_resolutions r ON r.drop_id = m.drop_id AND r.question_id = m.question_id AND r.shared = m.shared
      WHERE d.user_id = ${userId} AND ${shown("d.snoozed_until")}
        AND (m.shared OR parent.owner_id = d.user_id OR EXISTS (
          SELECT 1 FROM drop_picks v WHERE v.drop_id = m.drop_id AND v.question_id = m.question_id AND v.voter = d.user_id
        ))
    ) x WHERE 1 = 1 ${filter} ${before("x", after)} ORDER BY x.at DESC, x.id DESC LIMIT ${limit}`)
  const messages = newestOf(
    [
      ...split("i", "i.created_at").map(({ at, where }) => ({
        at,
        where: sql`i.recipient_id = ${userId} AND ${where}`,
      })),
      ...(sent
        ? [
            {
              at: sql.raw("i.created_at"),
              where: sql`i.sender_id = ${userId} AND i.recipient_id <> ${userId} ${pendingConversation}`,
            },
          ]
        : []),
    ].map(
      ({ at, where }) => sql`
    SELECT * FROM (
      SELECT 'm:' || ${messageKey} AS id, i.kind AS kind, ${at} AS at, i.created_at,
        CASE WHEN i.recipient_id = ${userId} THEN i.snoozed_until END AS snoozed_until, i.drop_id AS drop_id,
        (i.recipient_id <> ${userId} OR (i.snoozed_until IS NULL AND i.read_at IS NOT NULL)) AS read,
        CASE WHEN i.recipient_id = ${userId} THEN coalesce(i.done, i.kind = 'share' AND i.snoozed_until IS NULL AND i.read_at IS NOT NULL) ELSE i.sender_done END AS done,
        CASE WHEN i.recipient_id = ${userId} THEN i.done_by END AS done_by,
        i.body AS body, i.sender_id AS author_id, u.name AS author_name,
        u.image AS author_image, ${messageAgent}, i.subject AS subject, NULL AS thread_id, NULL AS n,
        i.link AS link, i.conversation_id AS conversation_id, NULL AS folder_id, NULL AS page,
        CASE WHEN i.recipient_id <> ${userId} THEN coalesce(nullif(trim(recipient.name), ''), 'Guest') END AS recipient_name
      FROM inbox_messages i JOIN user u ON u.id = i.sender_id
      LEFT JOIN user recipient ON recipient.id = i.recipient_id AND i.sender_id = ${userId}
      WHERE ${where}
    ) x WHERE 1 = 1 ${messageFilter} ${before("x", after)} ORDER BY x.at DESC, x.id DESC LIMIT ${limit}`,
    ),
  )
  return Promise.all([...sources, comments, questions, messages])
}

function dropOf(drop: DropRow, row?: Row) {
  const { n, page, version, question } = row ?? {}
  const label = drop.siteUrl
    ? siteHost(
        isSitePattern(drop.siteUrl) && typeof page === "string" && siteCovers(drop.siteUrl, page) ? page : drop.siteUrl,
      )
    : drop.labelKey && drop.labelNumber != null
      ? labelId(drop.labelKey, drop.labelNumber)
      : null
  const focus = question ? `question=${encodeURIComponent(question)}` : n ? `comment=${n}` : ""
  return {
    id: drop.id,
    title: drop.title,
    url: `${dropPath(toSummary(drop), version)}${focus && row ? `${version ? "&" : "?"}${focus}&reply=${encodeURIComponent(row.id.slice(2))}` : ""}`,
    label,
  }
}

function toItem(
  row: Row,
  drops: Map<string, DropRow>,
  who: Identity,
  now: number,
  sites?: Map<string, number>,
): InboxItem | null {
  const drop = row.drop_id ? drops.get(row.drop_id) : undefined
  const visible = readable(drop, who) ? drop : undefined
  const writer =
    row.agent && row.harness !== undefined
      ? declaredAgent(knownAgent(row.agent)?.label ?? row.agent, row.harness, row.through)
      : null
  const via = writer ? writer.via : row.via
  const author = {
    id: row.author_id,
    name: row.author_name?.trim() || "Guest",
    image: row.author_image,
    agent: writer?.label ?? row.agent,
    ...(via ? { via } : {}),
    ...(row.agent && row.model ? { model: row.model } : {}),
  }
  const base = {
    id: row.id,
    kind: row.kind,
    createdAt: row.created_at,
    read: Boolean(row.read),
    ...(row.conversation_done != null ? { done: Boolean(row.conversation_done) } : {}),
    author,
    body: row.body,
    ...(row.done_by ? { doneBy: row.done_by } : {}),
    ...(row.recipient_name ? { recipientName: row.recipient_name } : {}),
    ...(row.snoozed_until != null && row.snoozed_until > now ? { snoozedUntil: row.snoozed_until } : {}),
  }
  if (row.id.startsWith("m:"))
    return {
      ...base,
      subject: row.subject || inboxSummary(row.body),
      ...(visible ? { drop: dropOf(visible) } : {}),
      ...(row.conversation_id ? { conversationId: row.conversation_id } : {}),
      ...(row.link ? { link: row.link } : {}),
    }
  if (!visible) return null
  const folder =
    row.folder_id && readable(drops.get(row.folder_id), who)
      ? visible.ancestors?.find((node) => node.id === row.folder_id)
      : undefined
  if (!folder && row.kind === "task") return null
  if (!folder && row.kind === "comment") {
    const since = sites?.get(visible.id)
    if (since === undefined || since > row.at) return null
  }
  return {
    ...base,
    subject: visible.title,
    drop: dropOf(visible, row),
    ...(row.question ? { question: row.question } : {}),
    ...(folder ? { folder: { id: folder.id, title: folder.title } } : {}),
    ...(row.thread_id ? { threadId: row.thread_id } : {}),
    ...(row.n ? { comment: row.n } : {}),
  }
}

const agentKey = (name: string) => knownAgent(name)?.key ?? name

async function markAgents(items: InboxItem[], userId: string, sessions: Map<InboxItem, string>) {
  const byAgent = items.filter(({ author, drop }) => author.agent && author.id === userId && drop)
  const states = await agentStates(userId, [...new Set(byAgent.map((item) => item.drop!.id))])
  const ends: number[] = []
  for (const item of byAgent) {
    const found =
      states.find(({ id }) => id === sessions.get(item)) ??
      states.find(
        ({ publisher, dropId, name }) =>
          publisher && dropId === item.drop!.id && agentKey(name) === agentKey(item.author.agent!),
      )
    if (!found || found.state === "closed") continue
    item.author.state = found.state
    ends.push(found.endsIn)
  }
  return ends
}

export async function listInbox(
  event: H3Event,
  who: Identity,
  cursor?: string,
  includeSent = false,
  view?: InboxListView,
  folderId?: string,
): Promise<InboxPage> {
  const now = Date.now()
  const [followed, wake] = await Promise.all([
    db
      .select({ id: inboxFollows.dropId, queue: inboxFollows.queue, at: inboxFollows.at })
      .from(inboxFollows)
      .where(eq(inboxFollows.userId, who.userId))
      .orderBy(inboxFollows.at, inboxFollows.dropId),
    includeSent && view === "pending" && !cursor && !folderId ? nextInboxWake(who.userId, now + 1) : null,
  ])

  const items: InboxItem[] = []
  const sessions = new Map<InboxItem, string>()
  const known = await findDrops(
    followed.map(({ id }) => id),
    event,
  )
  const sites = new Map<string, number>()
  const following: string[] = []
  const followedFolders: InboxPage["followedFolders"] = []
  for (const { id, queue, at } of followed) {
    const drop = known.get(id)
    if (!readable(drop, who)) continue
    if (drop.kind === "site") sites.set(id, at)
    following.push(id)
    if (drop.kind === "folder")
      followedFolders.push({ id, title: drop.title, updatedAt: drop.updatedAt, ...(queue ? { queue } : {}) })
  }
  const hasQueue = followedFolders.some((folder) => folder.queue)
  const fetched = INBOX_PAGE * 2
  let from = cursorFrom(cursor)
  let drained = false
  for (let round = 0; round < 4 && !drained && items.length <= INBOX_PAGE; round++) {
    const sources = await newest(who.userId, from, fetched, includeSent, hasQueue, now, view)
    const merged = sources.flat().sort((a, b) => {
      if (a.at !== b.at) return b.at - a.at
      if (a.kind === "task" && b.kind === "task") return a.drop_id === b.drop_id ? 0 : a.drop_id! < b.drop_id! ? -1 : 1
      return a.id < b.id ? 1 : -1
    })
    drained = merged.length <= fetched && sources.every((rows) => rows.length < fetched)
    const rows = merged.slice(0, fetched)
    const wanted = [...new Set(rows.flatMap((row) => (row.drop_id && !known.has(row.drop_id) ? [row.drop_id] : [])))]
    for (const [id, drop] of await findDrops(wanted, event)) known.set(id, drop)
    const inFolder = (row: Row) =>
      row.folder_id === folderId ||
      row.drop_id === folderId ||
      Boolean(row.drop_id && known.get(row.drop_id)?.ancestors?.some((node) => node.id === folderId))
    for (const row of rows) {
      const item = !folderId || inFolder(row) ? toItem(row, known, who, now, sites) : null
      if (item && view === "done") item.done = true
      if (item) items.push(item)
      if (item && row.session) sessions.set(item, row.session)
      if (items.length > INBOX_PAGE) break
      from = { at: row.at, id: row.id }
    }
  }
  const page = items.slice(0, INBOX_PAGE)
  const ends = await markAgents(page, who.userId, sessions)
  const wakes = [...(wake === null ? [] : [wake - Date.now()]), ...(includeSent ? ends : [])]
  const next = items.length > INBOX_PAGE || !drained ? from : null
  return {
    items: page,
    following,
    followedFolders,
    ...(wakes.length ? { nextWakeIn: Math.max(0, Math.min(...wakes)) } : {}),
    ...(next ? { next: `${next.at}.${next.id}` } : {}),
  }
}

const ReadIds = v.pipe(
  v.array(v.pipe(v.string(), v.regex(/^[cmpq]:[\w-]{1,128}$/))),
  v.maxLength(INBOX_MAX_IDS, `Mark up to ${INBOX_MAX_IDS} items at a time.`),
)

export async function readInbox(
  event: H3Event,
  who: Identity,
  ids: string[],
  done?: boolean,
  snoozeUntil?: number | null,
) {
  const parsed = v.safeParse(ReadIds, ids)
  if (!parsed.success)
    throw new HTTPError({ status: 400, statusText: parsed.issues[0]?.message ?? "Name items to mark." })
  const now = Date.now()
  const part = (prefix: string) => [
    ...new Set(parsed.output.filter((id) => id.startsWith(prefix)).map((id) => id.slice(2))),
  ]
  const comments = part("c:")
  const questions = part("p:")
  const messages = part("m:")
  const tasks = part("q:")
  const validTasks = tasks.filter((id) => /^.+_\d+$/.test(id)).map((id) => `q:${id}`)
  const taskDrops = await findDrops([...new Set(validTasks.map(taskDropId))], event)
  const folders = await findDrops([...new Set([...taskDrops.values()].flatMap((drop) => drop.parentId ?? []))], event)
  const readableTasks = validTasks.flatMap((id) => {
    const drop = taskDrops.get(taskDropId(id))
    const folder = drop?.parentId ? folders.get(drop.parentId) : undefined
    return readable(drop, who) && readable(folder, who) ? [id.slice(2)] : []
  })
  const doneBy = done ? (actorOf(who)?.name ?? who.name) : null
  const reminder = snoozeUntil !== undefined
  const markRead = !reminder && done === undefined
  const receipt = reminder
    ? { snoozedUntil: snoozeUntil }
    : { readAt: now, done, doneBy: markRead ? undefined : doneBy, snoozedUntil: null }
  const updates: Promise<unknown[]>[] = []
  if (readableTasks.length) {
    const targets = sql`${queueCards(who.userId)}
      AND ${taskKey} IN (SELECT value FROM json_each(${JSON.stringify(readableTasks)}))`
    if (snoozeUntil === null) {
      updates.push(
        db.all(sql`
        UPDATE inbox_task_receipts SET snoozed_until = NULL
        WHERE user_id = ${who.userId} AND (drop_id, version) IN (SELECT d.id, d.version ${targets})
        RETURNING drop_id`),
      )
    } else {
      const refresh = markRead
        ? sql`WHERE inbox_task_receipts.version <> excluded.version OR inbox_task_receipts.snoozed_until <= ${now}
          OR (inbox_task_receipts.snoozed_until IS NULL AND NOT inbox_task_receipts.is_read)`
        : sql``
      const sameVersion = sql`inbox_task_receipts.version = excluded.version`
      const taskDone =
        reminder || markRead
          ? sql`CASE WHEN ${sameVersion} THEN inbox_task_receipts.done_by ELSE excluded.done_by END`
          : sql`excluded.done_by`
      const taskRead = reminder
        ? sql`CASE WHEN ${sameVersion} THEN inbox_task_receipts.is_read ELSE excluded.is_read END`
        : sql`excluded.is_read`
      updates.push(
        db.all(sql`
        INSERT INTO inbox_task_receipts (user_id, drop_id, version, done_by, is_read, snoozed_until)
        SELECT f.user_id, d.id, d.version, ${doneBy}, ${reminder ? 0 : 1}, ${snoozeUntil ?? null} ${targets}
        ON CONFLICT(user_id, drop_id) DO UPDATE SET version = excluded.version, done_by = ${taskDone},
          is_read = ${taskRead}, snoozed_until = excluded.snoozed_until ${refresh}
        RETURNING drop_id`),
      )
    }
  }
  for (const [table, receipts] of [
    [inboxDeliveries, comments],
    [inboxPickMentions, questions],
  ] as const) {
    if (!receipts.length) continue
    updates.push(
      db
        .update(table)
        .set(receipt)
        .where(
          and(
            eq(table.userId, who.userId),
            markRead
              ? sql`(${table.snoozedUntil} <= ${now} OR (${table.snoozedUntil} IS NULL AND ${table.readAt} IS NULL))`
              : undefined,
            sql`${table.messageId} IN (SELECT value FROM json_each(${JSON.stringify(receipts)}))`,
          ),
        )
        .returning({ id: table.messageId }),
    )
  }
  if (messages.length) {
    const update = db
      .update(inboxMessages)
      .set(receipt)
      .where(
        and(
          eq(inboxMessages.recipientId, who.userId),
          markRead
            ? sql`(${inboxMessages.snoozedUntil} <= ${now} OR (${inboxMessages.snoozedUntil} IS NULL AND ${inboxMessages.readAt} IS NULL))`
            : undefined,
          sql`${inboxMessages.id} IN (SELECT i.id FROM inbox_messages i
              WHERE ${messageKey} IN (SELECT value FROM json_each(${JSON.stringify(messages)}))
              AND i.recipient_id = ${who.userId})`,
        ),
      )
    updates.push(update.returning({ id: inboxMessages.id }))
    // Explicit restores override conversation visibility until the next Done or Snooze.
    if (done || snoozeUntil)
      await db.run(sql`UPDATE inbox_messages SET sender_done = NULL
        WHERE sender_id = ${who.userId} AND sender_done = 0 AND conversation_id IN (
          SELECT i.conversation_id FROM inbox_messages i WHERE i.recipient_id = ${who.userId}
          AND ${messageKey} IN (SELECT value FROM json_each(${JSON.stringify(messages)}))
        )`)
    if (done !== undefined)
      updates.push(
        db
          .update(inboxMessages)
          .set({ senderDone: done })
          .where(
            and(
              eq(inboxMessages.senderId, who.userId),
              ne(inboxMessages.recipientId, who.userId),
              sql`${inboxMessages.id} IN (SELECT i.id FROM inbox_messages i
                WHERE ${messageKey} IN (SELECT value FROM json_each(${JSON.stringify(messages)}))
                AND i.sender_id = ${who.userId})`,
            ),
          )
          .returning({ id: inboxMessages.id }),
      )
  }
  const changed = await Promise.all(updates)
  if (changed.some((rows) => rows.length)) {
    if (snoozeUntil) await scheduleInboxWake(event, who.userId, snoozeUntil)
    await notifyInbox([who.userId], event)
  }
  if (!markRead && changed.flat().length !== tasks.length + comments.length + questions.length + messages.length)
    throw new HTTPError({ status: 409, statusText: "Inbox changed. Refresh before updating the remaining items." })
  return { ok: true as const }
}

export async function followInbox(event: H3Event, who: Identity, input: v.InferOutput<typeof InboxFollowSchema>) {
  const { follow, queue } = input
  const dropId = input.dropId ?? input.folderId
  if (!dropId || (input.dropId && input.folderId))
    throw new HTTPError({ status: 400, statusText: "Name one folder or site." })
  if (!follow) {
    const mine = eq(inboxDeliveries.userId, who.userId)
    const alsoFollowedSite = sql`EXISTS (
      SELECT 1 FROM inbox_follows f WHERE f.user_id = inbox_deliveries.user_id
        AND f.folder_id = inbox_deliveries.drop_id AND f.at <= inbox_deliveries.at AND f.queue = 0
    )`
    await db.batch([
      db.delete(inboxFollows).where(and(eq(inboxFollows.userId, who.userId), eq(inboxFollows.dropId, dropId))),
      db
        .update(inboxDeliveries)
        .set({ folderId: null })
        .where(and(mine, eq(inboxDeliveries.folderId, dropId), alsoFollowedSite)),
      db
        .delete(inboxDeliveries)
        .where(
          and(
            mine,
            eq(inboxDeliveries.kind, "comment"),
            sql`coalesce(${inboxDeliveries.folderId}, ${inboxDeliveries.dropId}) = ${dropId}`,
          ),
        ),
    ])
    await notifyInbox([who.userId], event)
    return { ok: true as const }
  }
  const drop = await findDrop(dropId, event)
  if (
    !readable(drop, who) ||
    (drop.kind !== "folder" && drop.kind !== "site") ||
    (queue && (drop.kind !== "folder" || drop.ownerId !== who.userId))
  )
    throw new HTTPError({ status: 404, statusText: "No folder or site you can follow with that id." })
  const [subscription] = await db
    .insert(inboxFollows)
    .values({ userId: who.userId, dropId, at: Date.now(), queue })
    .onConflictDoUpdate({
      target: [inboxFollows.userId, inboxFollows.dropId],
      set: { queue: queue ?? sql`inbox_follows.queue` },
    })
    .returning({ queue: inboxFollows.queue })
  await notifyInbox([who.userId], event)
  return { ok: true as const, ...(subscription?.queue && { queue: true }) }
}

const httpLink = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(2048),
  v.url(),
  v.check((link) => {
    const { protocol, username, password } = new URL(link)
    return (protocol === "https:" || protocol === "http:") && !username && !password
  }, "Link to a public http or https address."),
)

const SendSchema = v.object({
  to: v.optional(v.pipe(v.string(), v.trim(), v.toLowerCase(), v.maxLength(254), v.email("Write an email address."))),
  subject: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(INBOX_MAX_SUBJECT))),
  body: v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1, "Write a message."),
    v.maxLength(INBOX_MAX_BODY, `Keep a message under ${INBOX_MAX_BODY} characters.`),
  ),
  conversationId: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(80))),
  dropId: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
  link: v.optional(httpLink),
  kind: v.optional(v.picklist(["message", "share", "review"])),
})

const TOO_MANY_MESSAGES = "Too many messages in a minute. Wait a moment and send again."

function limitInbox(event: H3Event, who: Identity, recipient?: Identity) {
  if (!recipient)
    return requireRateLimit(event, "inbox-send", {
      key: who.userId,
      limit: 20,
      window: "1m",
      message: TOO_MANY_MESSAGES,
    })
  return requireRateLimit(event, "inbox-send-to", {
    key: `${who.userId}:${recipient.userId}`,
    limit: 6,
    window: "1m",
    message: TOO_MANY_MESSAGES,
  })
}

function checked(input: InboxSend) {
  const parsed = v.safeParse(SendSchema, input)
  if (!parsed.success)
    throw new HTTPError({ status: 400, statusText: parsed.issues[0]?.message ?? "Check the message." })
  return parsed.output
}

async function counterpart(who: Identity, input: v.InferOutput<typeof SendSchema>) {
  if (input.conversationId) {
    const [first] = await db
      .select({ sender: inboxMessages.senderId, recipient: inboxMessages.recipientId })
      .from(inboxMessages)
      .where(
        and(
          eq(inboxMessages.conversationId, input.conversationId),
          sql`(${inboxMessages.senderId} = ${who.userId} OR ${inboxMessages.recipientId} = ${who.userId})`,
        ),
      )
      .limit(1)
    if (!first) throw unknownConversation()
    return first.sender === who.userId ? first.recipient : first.sender
  }
  const email = input.to
  if (!email) return who.userId
  const [found] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
  return found?.id ?? null
}

export async function sendInbox(event: H3Event, who: Identity, raw: InboxSend, declared?: AgentMetadata) {
  const input = checked(raw)
  const requestId = deliveryKey(event, who)
  const kind = input.kind ?? "message"
  if (input.to && input.conversationId)
    throw new HTTPError({ status: 400, statusText: "Write to an email address or reply to a conversation, not both." })
  if (!input.to && !input.conversationId && !(kind === "review" && who.actorKind === "agent"))
    throw new HTTPError({ status: 400, statusText: "Say who the message is for." })
  if (kind === "share" && !input.dropId && !input.link)
    throw new HTTPError({ status: 400, statusText: "Name the drop or link to share." })
  const [drop] = await Promise.all([input.dropId ? findDrop(input.dropId, event) : null, limitInbox(event, who)])
  if (input.dropId && !readable(drop, who))
    throw new HTTPError({ status: 404, statusText: "No drop you can open with that id." })
  const recipientId = await counterpart(who, input)
  if (recipientId === who.userId && input.to && kind !== "review")
    throw new HTTPError({ status: 400, statusText: "Write to someone else." })
  const recipient = recipientId === null ? null : recipientId === who.userId ? who : await identityOf(recipientId)
  if (!recipient || (drop && !readable(drop, recipient)))
    throw new HTTPError({
      status: 404,
      statusText: "Could not deliver the message. Check the email address and access to the Drop.",
    })
  await limitInbox(event, who, recipient)
  const actor = actorOf(who, declared) ?? null
  const agent = actor?.name ?? null
  const review = kind === "review" && recipient.userId === who.userId && !input.conversationId
  const id =
    review && drop
      ? `review_${who.userId}_${drop.id}`
      : requestId
        ? `send_${await deliveryHash([who.userId, requestId])}`
        : crypto.randomUUID()
  const conversationId = input.conversationId ?? `cv_${id}`
  const message = {
    id,
    conversationId,
    senderId: who.userId,
    recipientId: recipient.userId,
    kind,
    subject: input.subject || inboxSummary(input.body),
    body: input.body,
    dropId: drop?.id ?? null,
    link: input.link ?? null,
    agent,
    actor,
    createdAt: Date.now(),
  }
  if (requestId && !review) {
    const inserted = await db
      .insert(inboxMessages)
      .values(message)
      .onConflictDoNothing({ target: inboxMessages.id })
      .returning({ id: inboxMessages.id })
    if (!inserted.length) {
      const [saved] = await db.select().from(inboxMessages).where(eq(inboxMessages.id, id))
      if (!saved) throw new HTTPError({ status: 503, statusText: "Waiting for delivery confirmation." })
      if (
        saved.senderId !== who.userId ||
        saved.recipientId !== recipient.userId ||
        saved.conversationId !== conversationId ||
        saved.kind !== kind ||
        saved.subject !== message.subject ||
        saved.body !== message.body ||
        saved.dropId !== message.dropId ||
        saved.link !== message.link
      )
        throw new HTTPError({ status: 409, statusText: "This delivery key already belongs to a different message." })
      return { id, conversationId }
    }
  } else
    await db
      .insert(inboxMessages)
      .values(message)
      .onConflictDoUpdate({
        target: inboxMessages.id,
        set: {
          body: message.body,
          subject: message.subject,
          link: message.link,
          agent,
          actor,
          createdAt: sql`max(excluded.created_at, inbox_messages.created_at + 1)`,
          readAt: null,
          done: null,
          doneBy: null,
          snoozedUntil: null,
        },
      })
  await notifyInbox([message.recipientId, message.senderId], event)
  return { id, conversationId }
}

export async function inboxConversation(event: H3Event, who: Identity, id: string): Promise<{ items: InboxItem[] }> {
  if (!id || id.length > 80) throw unknownConversation()
  const rows = await db.all<Row>(sql`
    SELECT 'm:' || ${messageKey} AS id, i.kind AS kind, i.created_at AS at, i.created_at, i.drop_id AS drop_id,
      (i.sender_id = ${who.userId} OR (i.snoozed_until IS NULL AND i.read_at IS NOT NULL)) AS read, i.body AS body, i.sender_id AS author_id,
      CASE WHEN i.recipient_id = ${who.userId} THEN i.snoozed_until END AS snoozed_until,
      CASE WHEN i.recipient_id = ${who.userId} THEN coalesce(i.done, i.kind = 'share' AND i.snoozed_until IS NULL AND i.read_at IS NOT NULL) ELSE i.sender_done END AS conversation_done,
      u.name AS author_name, u.image AS author_image, ${messageAgent}, i.subject AS subject, NULL AS thread_id,
      NULL AS n, i.link AS link, i.conversation_id AS conversation_id, NULL AS folder_id,
      CASE WHEN i.recipient_id <> ${who.userId} THEN coalesce(nullif(trim(recipient.name), ''), 'Guest') END AS recipient_name
    FROM inbox_messages i JOIN user u ON u.id = i.sender_id
    LEFT JOIN user recipient ON recipient.id = i.recipient_id
    WHERE i.conversation_id = ${id} AND (i.sender_id = ${who.userId} OR i.recipient_id = ${who.userId})
    ORDER BY i.created_at, i.id`)
  if (!rows.length) throw unknownConversation()
  const drops = await findDrops([...new Set(rows.flatMap((row) => (row.drop_id ? [row.drop_id] : [])))], event)
  const now = Date.now()
  return { items: rows.flatMap((row) => toItem(row, drops, who, now) ?? []) }
}
