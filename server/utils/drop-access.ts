import { and, eq, inArray, ne, or, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import type { AccessRole } from "#shared/inbox"
import { circleOf, searchPeople } from "../comments"
import { inboxMessages as messages, user } from "../databases/default/index"
import { actorOf } from "./comments"
import { type DropRow, findDrop, permissions } from "./drops"
import { canInvite, canManageInvitations, invitationFor } from "./drops/invitations"
import { type Identity, identityOf } from "./identity"
import { limitInbox } from "./inbox"
import { notifyInbox } from "./inbox-notices"

const accessId = v.pipe(v.string(), v.minLength(1), v.maxLength(128))
export const AccessInput = v.object({
  action: v.pipe(
    v.picklist(["people", "list", "invite", "request", "accept", "ignore", "revoke"]),
    v.description("What to do. people, list, invite and revoke need dropId; accept and ignore need itemId."),
  ),
  dropId: v.optional(v.pipe(accessId, v.description("The drop or folder the access is for."))),
  itemId: v.optional(
    v.pipe(accessId, v.regex(/^m:[\w-]+$/), v.description("The Inbox item of an invitation or comment request.")),
  ),
  query: v.optional(v.pipe(v.string(), v.maxLength(80), v.description("For people: part of a name or email."))),
  to: v.optional(
    v.pipe(v.string(), v.maxLength(254), v.email(), v.description("For invite: the exact email of a Drop account.")),
  ),
  userId: v.optional(v.pipe(accessId, v.description("For invite or revoke: the person's id, from people or list."))),
  role: v.optional(v.pipe(v.picklist(["view", "comment"]), v.description("For invite: view or comment."))),
})
type Input = v.InferOutput<typeof AccessInput>

const missing = () => new HTTPError({ status: 404, statusText: "No available drop or invitation for this account." })
const invalid = (statusText: string) => new HTTPError({ status: 400, statusText })
const active = inArray(messages.accessState, ["pending", "accepted"])
const pending = (itemId: string, who: Identity) =>
  and(eq(messages.id, itemId.slice(2)), eq(messages.recipientId, who.userId), eq(messages.accessState, "pending"))

async function invitePeople(who: Identity, drop: DropRow, query: string, id?: string) {
  const circle = await circleOf({ kind: drop.kind === "site" ? "site" : "drop", id: drop.id }, who, drop.ownerId)
  const contacts = circle
    ? or(
        circle.onDrop,
        circle.onTeam ?? undefined,
        inArray(
          user.id,
          db.select({ id: messages.senderId }).from(messages).where(eq(messages.recipientId, who.userId)),
        ),
        inArray(
          user.id,
          db.select({ id: messages.recipientId }).from(messages).where(eq(messages.senderId, who.userId)),
        ),
      )
    : undefined
  return searchPeople(query, 10, and(contacts, ne(user.id, who.userId), id ? eq(user.id, id) : undefined))
}

async function decide(event: H3Event, who: Identity, itemId: string, accept: boolean) {
  const match = pending(itemId, who)
  const [message] = await db.select().from(messages).where(match)
  if (!message?.dropId || !message.accessRole) throw missing()
  const drop = await findDrop(message.dropId, event)
  const request = message.kind === "comment_request"
  if (!drop || !canInvite(drop) || drop.ownerId !== (request ? who.userId : message.senderId)) throw missing()
  if (request && (!invitationFor(drop, message.senderId) || !(await identityOf(message.senderId)))) throw missing()
  const state = accept ? "accepted" : "ignored"
  const now = Date.now()
  const update = db
    .update(messages)
    .set({ accessState: state, readAt: now })
    .where(match)
    .returning({ id: messages.id })
  if (accept && request) {
    const notice = db.insert(messages).select((qb) =>
      qb
        .select({
          id: sql<string>`${crypto.randomUUID()}`.as("id"),
          conversationId: messages.conversationId,
          senderId: messages.recipientId,
          recipientId: messages.senderId,
          kind: sql<"share">`'share'`.as("kind"),
          accessRole: sql<null>`NULL`.as("access_role"),
          accessState: sql<null>`NULL`.as("access_state"),
          subject: messages.subject,
          body: sql<string>`${`You can now comment on “${drop.title}”.`}`.as("body"),
          dropId: messages.dropId,
          link: sql<null>`NULL`.as("link"),
          agent: sql<string | null>`${actorOf(who)?.name ?? null}`.as("agent"),
          createdAt: sql<number>`${now}`.as("created_at"),
          readAt: sql<null>`NULL`.as("read_at"),
        })
        .from(messages)
        .where(match),
    )
    const [, changed] = await db.batch([notice, update])
    if (!changed.length) throw missing()
  } else if (!(await update).length) throw missing()
  await notifyInbox([message.recipientId, message.senderId], event)
  return { state, itemId, dropId: drop.id, role: message.accessRole }
}

async function offer(event: H3Event, who: Identity, drop: DropRow, recipient: Identity, role: AccessRole) {
  const request = who.userId !== drop.ownerId
  await limitInbox(event, who, recipient)
  const messageId = crypto.randomUUID()
  const kind = request ? "comment_request" : "invitation"
  const body = request
    ? `I'd like to comment on “${drop.title}”.`
    : `You're invited to ${role === "view" ? "view" : "comment on"} “${drop.title}”.`
  const [inserted] = await db
    .insert(messages)
    .values({
      id: messageId,
      conversationId: `cv_${messageId}`,
      dropId: drop.id,
      senderId: who.userId,
      recipientId: recipient.userId,
      subject: drop.title,
      body,
      kind,
      accessRole: role,
      accessState: "pending",
      agent: actorOf(who)?.name ?? null,
      createdAt: Date.now(),
    })
    .onConflictDoNothing()
    .returning()
  const same = and(
    eq(messages.dropId, drop.id),
    eq(messages.senderId, who.userId),
    eq(messages.recipientId, recipient.userId),
    active,
  )
  const current = inserted ?? (await db.select().from(messages).where(same))[0]
  if (!current) throw missing()
  if (inserted) await notifyInbox([inserted.recipientId, inserted.senderId], event)
  return {
    itemId: `m:${current.id}`,
    state: current.accessState,
    role: current.accessRole,
    delivered: Boolean(inserted),
    recipient: { id: recipient.userId, name: recipient.name },
    dropId: drop.id,
    title: drop.title,
  }
}

export async function dropAccess(event: H3Event, who: Identity, input: Input) {
  const { action, dropId, itemId, userId, to } = input
  if (action === "accept" || action === "ignore") {
    if (!itemId) throw invalid("Choose an Inbox item.")
    return decide(event, who, itemId, action === "accept")
  }
  if (!dropId) throw invalid("Choose a drop.")
  const drop = await findDrop(dropId, event)
  const eligible = action === "list" || action === "revoke" ? canManageInvitations : canInvite
  if (!drop || !eligible(drop)) throw missing()
  const can = permissions(drop, who)
  if (action === "request" ? !can.view : !can.owner) throw missing()
  if (action === "people") return { people: await invitePeople(who, drop, input.query ?? "") }
  if (action === "list") {
    const rows = await db
      .select({
        id: user.id,
        name: user.name,
        image: user.image,
        role: messages.accessRole,
        state: messages.accessState,
      })
      .from(messages)
      .innerJoin(user, eq(user.id, messages.recipientId))
      .where(
        and(eq(messages.dropId, drop.id), eq(messages.senderId, who.userId), eq(messages.kind, "invitation"), active),
      )
    return {
      people: rows.map(({ state, role, ...person }) => ({
        ...person,
        role: invitationFor(drop, person.id)?.role ?? role,
        pending: state === "pending",
      })),
    }
  }
  if (action === "revoke") {
    if (!userId) throw invalid("Choose a person.")
    const revoked = await db
      .update(messages)
      .set({ accessState: "revoked", readAt: Date.now() })
      .where(
        and(
          eq(messages.dropId, drop.id),
          active,
          or(
            and(eq(messages.senderId, who.userId), eq(messages.recipientId, userId)),
            and(eq(messages.senderId, userId), eq(messages.recipientId, who.userId)),
          ),
        ),
      )
      .returning({ id: messages.id })
    if (revoked.length) await notifyInbox([userId, who.userId], event)
    return { state: "revoked", userId, dropId }
  }
  await limitInbox(event, who)
  if (action === "request") {
    if (can.comment || !invitationFor(drop, who.userId)) throw invalid("Only a view-only reader can request comments.")
    const owner = await identityOf(drop.ownerId)
    if (!owner) throw missing()
    return offer(event, who, drop, owner, "comment")
  }
  if (Boolean(to) === Boolean(userId)) throw invalid("Choose one account by email or user id.")
  const [person] = to
    ? await db.select({ id: user.id }).from(user).where(eq(user.email, to.toLowerCase())).limit(1)
    : await invitePeople(who, drop, "", userId)
  const recipient = person && (await identityOf(person.id))
  if (!recipient || recipient.userId === who.userId) throw invalid("Choose someone else with a Drop account.")
  return offer(event, who, drop, recipient, input.role ?? "view")
}
