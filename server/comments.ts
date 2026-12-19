import { AsyncLocalStorage } from "node:async_hooks"
import { and, asc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm"
import { H3Event } from "vite-hub/server"
import type { CommentSubject, CommentsUser, CommentUser } from "vite-hub/comments"
import { defineComments, defineCommentSubject } from "vite-hub/comments"
import { foldName, rankMentionName } from "vite-hub/comments/client"
import { commentsSchema } from "vite-hub/comments/database"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import { commentReplySessions, commentResolutionSessions, member, user as users } from "./databases/default/index"
import { type Identity, identify, identityOf } from "./utils/identity"
import { sharePolicy } from "./utils/share"
import { teamsEnabled } from "./utils/teams"

type DropCommentsUser = CommentsUser & { identity?: Identity; consoleReader?: boolean }

const identityIn = (user: DropCommentsUser | null): Identity | null => (user?.guest ? null : (user?.identity ?? null))

export const AGENT_THREAD = "agent"

export const editing = new AsyncLocalStorage<string>()

const dropLink = (kind: string) =>
  defineCommentSubject({
    kind,
    scope: (id) => `${kind}:${id}`,
    emptyBody: ({ metadata }) => (metadata?.suggestion ?? null) !== null || (metadata?.changes ?? null) !== null,
    link: (thread) => `/drops/${thread.subject.id}?comment=${thread.n}`,
  })

async function readsAgentThread(dropId: string, who: Identity | null, author: string | undefined) {
  if (who?.role !== "admin" || (author !== undefined && author !== who.userId)) return false
  const { findDrop, permissions } = await import("./utils/drops")
  const drop = await findDrop(dropId)
  return drop !== null && (permissions(drop, who).owner || permissions(drop, who).comment)
}

async function allowed(subject: CommentSubject | undefined, who: Identity | null) {
  if (!subject || (subject.kind !== "drop" && subject.kind !== "site")) {
    const admin = who?.role === "admin"
    return { view: admin, comment: admin, manage: admin }
  }
  const { findDrop, permissions } = await import("./utils/drops")
  const drop = await findDrop(subject.id)
  return drop ? permissions(drop, who) : { view: false, comment: false, manage: false }
}

const person = (row: { id: string; name: string; image: string | null }): CommentUser => ({
  id: row.id,
  name: row.name,
  ...(row.image ? { image: row.image } : {}),
})

const notBanned = or(eq(users.banned, false), isNull(users.banned))

const threads = commentsSchema.vitehubCommentThreads
const messages = commentsSchema.vitehubCommentMessages

interface Circle {
  onDrop: SQL
  onTeam: SQL | null
}

async function circleOf(subject: CommentSubject | undefined, writer: Identity | null): Promise<Circle | null> {
  if (sharePolicy().mode === "team" || (subject && subject.kind !== "drop" && subject.kind !== "site")) return null
  const owner = subject ? (await import("./utils/drops").then(({ findDrop }) => findDrop(subject.id)))?.ownerId : null
  const onDrop =
    (subject &&
      owner &&
      or(
        eq(users.id, owner),
        inArray(
          users.id,
          db
            .select({ id: messages.authorId })
            .from(messages)
            .innerJoin(threads, eq(messages.threadId, threads.id))
            .where(eq(threads.scope, `${subject.kind}:${subject.id}`)),
        ),
      )) ||
    sql`0`
  const teams = teamsEnabled() ? Object.keys(writer?.teams ?? {}) : []
  const onTeam = teams.length
    ? inArray(users.id, db.select({ id: member.userId }).from(member).where(inArray(member.organizationId, teams)))
    : null
  return { onDrop, onTeam }
}

async function inCircle(circle: Circle | null, id: string) {
  if (!circle) return true
  const [found] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, id), circle.onTeam ? or(circle.onDrop, circle.onTeam) : circle.onDrop))
    .limit(1)
  return Boolean(found)
}

async function searchPeople(query: string, limit: number, scope?: SQL) {
  const everyone = db
    .select({ id: users.id, name: users.name, image: users.image })
    .from(users)
    .where(and(notBanned, scope))
    .orderBy(asc(users.name), asc(users.id))
  const needle = foldName(query.slice(0, 40)).trim()
  if (!needle) return (await everyone.limit(limit)).map(person)
  return (await everyone)
    .map((row) => ({ row, tier: rankMentionName(row.name, needle) }))
    .filter(({ tier }) => tier >= 0)
    .sort((a, b) => a.tier - b.tier)
    .slice(0, limit)
    .map(({ row }) => person(row))
}

export async function peopleByIds(ids: readonly string[]): Promise<CommentUser[]> {
  if (!ids.length) return []
  const rows = await db
    .select({ id: users.id, name: users.name, image: users.image })
    .from(users)
    .where(and(notBanned, inArray(users.id, [...ids])))
  return rows.map(person)
}

export default defineComments({
  subjects: [
    dropLink("drop"),
    dropLink("site"),
    defineCommentSubject({ kind: AGENT_THREAD, scope: (id) => `${AGENT_THREAD}:${id}` }),
  ],
  pageToolsSessionHandoff: true,

  siteAccess: "members",
  async identify({ event, consoleUser }) {
    if (consoleUser) {
      const { consoleAccount } = await import("./utils/console-account")
      const account = await consoleAccount(consoleUser)
      return {
        id: `site-access:${consoleUser.id}`,
        name: consoleUser.name || "Member",
        ...(account ? { authorIds: [account.id] } : {}),
        consoleReader: account?.role !== "admin",
      }
    }
    const request = event instanceof H3Event ? event : new H3Event(event["~standard"].req, event.context)
    const who = await identify(request)
    if (!who) return null
    return { id: who.userId, name: who.name, ...(who.image ? { image: who.image } : {}), identity: who }
  },

  async authorize({ user, action, thread, subject, console: admitted }) {
    const on = subject ?? thread?.subject
    const who = identityIn(user)
    if (on?.kind === "page") {
      if (admitted) return !user?.consoleReader || action === "read"
      return who?.role === "admin"
    }
    if (admitted) return false
    if (on?.kind === AGENT_THREAD) return action === "read" && readsAgentThread(on.id, who, thread?.author.id)
    const can = await allowed(on, who)
    if (action === "read") return can.view
    if (action === "write") return can.comment
    if (action === "resolve") return can.manage || Boolean(who && thread?.author.id === who.userId)
    return can.manage
  },

  people: {
    async search(query, limit, { user, thread, subject }) {
      const circle = await circleOf(subject ?? thread?.subject, identityIn(user))
      const scope = circle ? (circle.onTeam ? or(circle.onDrop, circle.onTeam) : circle.onDrop) : undefined
      return searchPeople(query, limit, scope)
    },
    byIds: peopleByIds,
  },

  async canMention({ user, person: mentioned, subject, thread }) {
    if (!user || user.guest) return false
    const on = subject ?? thread?.subject
    const who = await identityOf(mentioned.id)
    if (!who || !(await allowed(on, who)).view) return false
    const edited = editing.getStore()
    if (thread?.messages.find((message) => message.id === edited)?.mentions.includes(mentioned.id)) return true
    return inCircle(await circleOf(on, identityIn(user) ?? (await identityOf(user.id))), mentioned.id)
  },

  async onAction(event) {
    const url = event.agent?.session?.thread
    if (!url) return
    const userId = event.principal.id
    if (event.action === "thread.resolved") {
      const values = { userId, resolvedAt: event.at, url }
      await db
        .insert(commentResolutionSessions)
        .values({ threadId: event.threadId, ...values })
        .onConflictDoUpdate({
          target: commentResolutionSessions.threadId,
          set: values,
          setWhere: sql`${commentResolutionSessions.resolvedAt} <= ${values.resolvedAt}`,
        })
    } else if (event.messageId && (event.action === "thread.created" || event.action === "message.replied")) {
      await db.insert(commentReplySessions).values({ messageId: event.messageId, userId, url }).onConflictDoNothing()
    }
  },

  async onMention({ thread, message, users: mentioned }) {
    if (!message.editedAt) return
    const { deliverComment } = await import("./utils/inbox")
    await deliverComment(
      thread,
      message,
      mentioned.map((one) => one.id),
    )
  },

  async onComment({ thread, message, waitUntil }) {
    const [{ dropThread }, { noticeComments }, { deliverComment }, { tellCardSession }] = await Promise.all([
      import("./utils/comments"),
      import("./utils/presence"),
      import("./utils/inbox"),
      import("./utils/agent-feed"),
    ])
    const written = dropThread(thread)
    if (!written) return
    waitUntil(deliverComment(thread, message))
    const dropId = written.subject.id
    waitUntil(noticeComments(undefined, { id: dropId }, [written]))
    if (!message.actor)
      await tellCardSession(message.author.id, dropId, written.version, { kind: "comment", messageId: message.id })
  },

  async storeAttachment(file, { user, subject }) {
    const { storeCommentFile, storePageImage } = await import("./utils/comment-images")
    if (subject?.kind === "page") return storePageImage(file)
    return storeCommentFile(file, subject, identityIn(user))
  },

  async readAttachment(key, { user }) {
    const [{ pageImageType }, { findDrop, permissions }, { parentNode }, { expiryPolicy }] = await Promise.all([
      import("./utils/comment-images"),
      import("./utils/drops"),
      import("./utils/nodes"),
      import("./utils/expiry"),
    ])
    const pageType = pageImageType(key)
    if (pageType) {
      const [error, file] = await blob.get(key)
      return error || !file ? null : new Blob([file], { type: pageType })
    }
    const row = await findDrop(key)
    if (!row?.blobKey || row.kind !== "image") return null
    const who = identityIn(user)
    if (!permissions(row, who).view) return null
    if (row.parentId) {
      const rawParent = row.ancestors?.[0]
      if (!rawParent || rawParent.id !== row.parentId) return null
      const parent =
        rawParent.ownerId === row.ownerId
          ? { ...parentNode(row, expiryPolicy().days)!, ownerBanned: row.ownerBanned }
          : await findDrop(row.parentId)
      if (!parent || !permissions(parent, who).view) return null
    }
    const [error, file] = await blob.get(row.blobKey)
    if (error || !file) return null
    return new Blob([file], { type: row.contentType ?? "application/octet-stream" })
  },
})
