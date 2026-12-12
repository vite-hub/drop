import { AsyncLocalStorage } from "node:async_hooks"
import { and, asc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm"
import { H3Event } from "vite-hub/server"
import type { CommentAction, CommentSubject, CommentsUser, CommentUser } from "vite-hub/comments"
import { commentsRoleAllows, defineComments, defineCommentSubject } from "vite-hub/comments"
import { commentsSchema } from "vite-hub/comments/database"
import type { CommentsPluginOptions } from "vite-hub/comments/runtime"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import { consoleReaders } from "./console-authorize"
import { member, user as users } from "./databases/default/index"
import { type Identity, identify, identityOf } from "./utils/identity"
import { sharePolicy } from "./utils/share"
import { teamsEnabled } from "./utils/teams"

type DropCommentsUser = CommentsUser & { identity?: Identity; siteRoles?: string[]; consoleReader?: true }

const identityIn = (user: DropCommentsUser | null): Identity | null => (user?.guest ? null : (user?.identity ?? null))

const hasSiteVisitor = (value: unknown): value is Required<Pick<CommentsPluginOptions, "siteVisitor">> =>
  typeof value === "object" && value !== null && "siteVisitor" in value && typeof value.siteVisitor === "function"

async function siteVisitor(request: Request) {
  const pageTools: unknown = Reflect.get(globalThis, Symbol.for("vitehub.page-tools"))
  if (hasSiteVisitor(pageTools)) return pageTools.siteVisitor(request).catch(() => undefined)
}

const pageGrant = (subject: CommentSubject | undefined, user: DropCommentsUser | null, action: CommentAction) =>
  subject?.kind === "page" &&
  (action === "read" || action === "write") &&
  Boolean(user?.siteRoles && commentsRoleAllows({ id: user.id, role: user.siteRoles.join(",") }, action))

export const editing = new AsyncLocalStorage<string>()

const dropLink = (kind: string) =>
  defineCommentSubject({
    kind,
    scope: (id) => `${kind}:${id}`,
    emptyBody: ({ metadata }) => (metadata?.suggestion ?? null) !== null,
    link: (thread) => `/drops/${thread.subject.id}?comment=${thread.n}`,
  })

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

export async function circleOf(
  subject: CommentSubject | undefined,
  writer: Identity | null,
  ownerId?: string,
): Promise<Circle | null> {
  if (sharePolicy().mode === "team" || (subject && subject.kind !== "drop" && subject.kind !== "site")) return null
  const owner =
    ownerId ?? (subject ? (await import("./utils/drops").then(({ findDrop }) => findDrop(subject.id)))?.ownerId : null)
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

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

function rank(name: string, needle: string) {
  if (name.startsWith(needle)) return 0
  if (name.split(/\s+/u).some((word) => word.startsWith(needle))) return 1
  return name.includes(needle) ? 2 : -1
}

export async function searchPeople(query: string, limit: number, scope?: SQL) {
  const everyone = db
    .select({ id: users.id, name: users.name, image: users.image })
    .from(users)
    .where(and(notBanned, scope))
    .orderBy(asc(users.name), asc(users.id))
  const needle = fold(query.slice(0, 40)).trim()
  if (!needle) return (await everyone.limit(limit)).map(person)
  return (await everyone)
    .map((row) => ({ row, tier: rank(fold(row.name), needle) }))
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
  subjects: [dropLink("drop"), dropLink("site")],
  pageToolsSessionHandoff: true,

  async identify({ event }) {
    const request = event instanceof H3Event ? event : new H3Event(event["~standard"].req, event.context)
    const reader = consoleReaders.get(request.req)
    if (reader) return { ...reader, consoleReader: true }
    const who = await identify(request)
    const visitor = who?.role === "admin" ? undefined : await siteVisitor(request.req)
    const profile = who ? { ...who, id: who.userId } : visitor && { ...visitor, id: `site-access:${visitor.id}` }
    if (!profile) return null
    return {
      id: profile.id,
      name: profile.name,
      ...(profile.image ? { image: profile.image } : {}),
      ...(who ? { identity: { ...who } } : {}),
      ...(visitor ? { siteRoles: visitor.roles } : {}),
    }
  },

  async authorize({ user, action, thread, subject, console: admitted }) {
    const on = subject ?? thread?.subject
    if (admitted) {
      if (user?.consoleReader) return action === "read" && on?.kind === "page"
      if (on?.kind !== "drop" && on?.kind !== "site") return true
      if (!identityIn(user)) return false
    }
    if (pageGrant(on, user, action)) return true
    const who = identityIn(user)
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
    const [{ dropThread }, { noticeComments }, { deliverComment }] = await Promise.all([
      import("./utils/comments"),
      import("./utils/presence"),
      import("./utils/inbox"),
    ])
    const written = dropThread(thread)
    if (!written) return
    waitUntil(deliverComment(thread, message))
    await noticeComments(undefined, { id: written.subject.id }, [written])
  },

  async storeAttachment(file, { user, subject }) {
    const who = identityIn(user)
    const { storeCommentFile, storePageImage } = await import("./utils/comment-images")
    if (subject?.kind === "page" && (pageGrant(subject, user, "write") || who?.role === "admin"))
      return storePageImage(file)
    return storeCommentFile(file, subject, who)
  },

  async readAttachment(key, { user }) {
    const [{ pageImageType }, { findDrop, permissions }] = await Promise.all([
      import("./utils/comment-images"),
      import("./utils/drops"),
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
      const parent = await findDrop(row.parentId)
      if (!parent || !permissions(parent, who).view) return null
    }
    const [error, file] = await blob.get(row.blobKey)
    if (error || !file) return null
    return new Blob([file], { type: row.contentType ?? "application/octet-stream" })
  },
})
