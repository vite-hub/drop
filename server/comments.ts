import { AsyncLocalStorage } from "node:async_hooks"
import { and, asc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm"
import { H3Event } from "h3"
import type { CommentMessage, CommentSubject, CommentsUser, CommentThread, CommentUser } from "vite-hub/comments"
import { defineComments, defineCommentSubject } from "vite-hub/comments"
import { commentsSchema } from "vite-hub/comments/database"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import { email } from "vite-hub/email"
import { useServerEnv } from "vite-hub/env"
import { member, user as users } from "./databases/default/index"
import { pageImageType, storeCommentFile, storePageImage } from "./utils/comment-images"
import { findDrop, permissions } from "./utils/drops"
import { type Identity, identify, identityOf } from "./utils/identity"
import { authRequest, background } from "./utils/logs"
import { sharePolicy } from "./utils/share"
import { teamsEnabled } from "./utils/teams"

type DropCommentsUser = CommentsUser & { identity?: Identity }

const identityIn = (user: DropCommentsUser | null): Identity | null => (user?.guest ? null : (user?.identity ?? null))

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
  const drop = subject ? await findDrop(subject.id) : null
  const onDrop =
    (subject &&
      drop &&
      or(
        eq(users.id, drop.ownerId),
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

  async identify({ event }) {
    const request = event instanceof H3Event ? event : new H3Event(event["~standard"].req, event.context)
    const who = await identify(request)
    if (!who) return null
    return { id: who.userId, name: who.name, ...(who.image ? { image: who.image } : {}), identity: { ...who } }
  },

  async authorize({ user, action, thread, subject, console: admitted }) {
    const on = subject ?? thread?.subject
    if (admitted === true && on?.kind !== "drop" && on?.kind !== "site") return true
    const who = identityIn(user)
    const can = await allowed(on, who)
    if (action === "read") return can.view
    if (action === "write") return can.comment
    if (action === "resolve") return can.manage || Boolean(who && thread?.author.id === who.userId)
    return can.manage
  },

  people: {
    // Workaround: vite-hub/vitehub#6074
    async search(query, limit, { user, thread, subject }) {
      const circle = await circleOf(subject ?? thread?.subject, identityIn(user))
      const scope = circle ? (circle.onTeam ? or(circle.onDrop, circle.onTeam) : circle.onDrop) : undefined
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

  async onMention({ message, thread, users: mentioned, link }) {
    await mentionEmails(message, thread, mentioned, link)
  },

  async onComment({ thread }) {
    const [{ dropThread }, { noticeComments }] = await Promise.all([
      import("./utils/comments"),
      import("./utils/presence"),
    ])
    const written = dropThread(thread)
    if (!written) return
    await noticeComments(undefined, { id: written.subject.id }, [written])
  },

  async storeAttachment(file, { user, subject }) {
    const who = identityIn(user)
    if (subject?.kind === "page" && (await allowed(subject, who)).comment) return storePageImage(file)
    return storeCommentFile(file, subject, who)
  },

  async readAttachment(key) {
    const pageType = pageImageType(key)
    if (pageType) {
      const [error, file] = await blob.get(key)
      return error || !file ? null : new Blob([file], { type: pageType })
    }
    const row = await findDrop(key)
    if (!row?.blobKey || row.kind !== "image") return null
    const [error, file] = await blob.get(row.blobKey)
    if (error || !file) return null
    return new Blob([file], { type: row.contentType ?? "application/octet-stream" })
  },
})

export const mentionEmail = () => email.canSend && Boolean(useServerEnv().drop.emailFrom)

async function mentionEmails(message: CommentMessage, thread: CommentThread, mentioned: CommentUser[], link?: string) {
  const origin = authRequest.getStore()?.url.origin
  if (message.actor || !link || !origin || !mentionEmail()) return
  const drop = await findDrop(thread.subject.id)
  if (!drop) return
  const from = useServerEnv().drop.emailFrom
  const url = new URL(link, origin).href
  for (const { id } of mentioned) {
    if (id === message.author.id) continue
    try {
      const who = await identityOf(id)
      if (!who?.emailVerified || !permissions(drop, who).view) continue
      const [error] = await email.send({
        from,
        to: who.email,
        subject: `${message.author.name} mentioned you in "${drop.title}"`,
        text: `${message.body}\n\n${url}`,
      })
      if (error) throw error
    } catch (error) {
      background.warn({ action: "mention-email", thread: thread.id, error: String(error) })
    }
  }
}
