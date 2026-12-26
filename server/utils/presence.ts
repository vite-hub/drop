import type { H3Event } from "vite-hub/server"
import * as v from "valibot"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { siteMatches } from "#shared/review"
import { actorOf, agentOf, type DropThread } from "./comments"
import type { DropComment } from "#shared/types"
import { type DropRow, findDrop, permissions } from "./drops"
import { type Identity, identify } from "./identity"
import { logError } from "./logs"
import { isMember, membersOnly } from "./members"
import { activeReviewGrant, keyedName, openable, type ReviewClaims, reviewer, seal, unseal } from "./review"

export const PRESENCE = isRealtimeAvailable()

export const presenceRoom = (event: H3Event | undefined, drop: Pick<DropRow, "id">) =>
  keyedName(event, "presence", drop.id)

function watcher(who: Identity, harness?: string) {
  const agent = agentOf(actorOf(who, { harness }))
  return agent && { owner: who.name, ...agent }
}

type WorkingNotice = NonNullable<ReturnType<typeof watcher>> & { working: { thread: number; last: string } }

export async function noticeWorking(
  event: H3Event,
  drop: DropRow,
  who: Identity,
  harness: string | undefined,
  n: number,
  comments: DropComment[],
) {
  if (!PRESENCE) return
  const agent = watcher(who, harness)
  const comment = comments.find((item) => item.n === n && !item.resolved)
  if (agent && drop.ownerId === who.userId && comment) {
    const working = { thread: n, last: comment.replies.at(-1)?.id ?? comment.messageId }
    await notifyPresence(event, drop.id, { type: "watch", ...agent, working })
  }
}

async function notifyPresence(
  event: H3Event | undefined,
  id: string,
  body: { type: "approval" | "comments" } | { type: "board"; at: number } | ({ type: "watch" } & WorkingNotice),
) {
  try {
    const room = await presenceRoom(event, { id })
    const [error] = await useRealtime("presence").room(room).notify(body)
    if (error) throw error
  } catch (error) {
    logError(event, error, { [body.type]: { notice: "failed" } })
  }
}

export async function noticeApproval(event: H3Event, drop: Pick<DropRow, "id">) {
  if (!PRESENCE) return
  await notifyPresence(event, drop.id, { type: "approval" })
}

export async function noticeBoard(event: H3Event, drop: Pick<DropRow, "id">, at: number) {
  if (!PRESENCE) return
  await notifyPresence(event, drop.id, { type: "board", at })
}

export async function noticeComments(event: H3Event | undefined, drop: Pick<DropRow, "id">, threads: DropThread[]) {
  if (!PRESENCE) return
  const ids = new Set([drop.id])
  for (const thread of threads) {
    if (thread.subject.kind === "site") {
      ids.add(thread.subject.id)
      ids.add(thread.meta.dropId)
    }
  }
  await Promise.all([...ids].map((id) => notifyPresence(event, id, { type: "comments" })))
}

export const presenceOpen = (drop: DropRow, who: Identity | null) =>
  openable(drop, who) || Boolean(who && permissions(drop, who).comment)

const Ticket = v.object({
  d: v.string(),
  u: v.string(),
  o: v.string(),
  e: v.number(),
  x: v.optional(v.literal(1)),
  grant: v.optional(v.string()),
})

const TICKET_MS = 3_600_000

export async function presenceTicket(event: H3Event, claims: ReviewClaims, now = Date.now()) {
  if (!claims.u) return null
  const expiresAt = Math.min(now + TICKET_MS, claims.e)
  const ticket = await seal(event, "presence", {
    d: claims.d,
    u: claims.u,
    o: claims.o,
    e: expiresAt,
    ...(claims.x ? { x: claims.x, grant: claims.grant } : {}),
  })
  return { ticket, expiresAt }
}

interface Member {
  who: Identity
  drop: DropRow
  origin: string | null
  extension?: true
}

const members = new WeakMap<object, Member | null>()

async function memberOf(event: H3Event, request: Request, now = Date.now()): Promise<Member | null> {
  if (members.has(event)) return members.get(event)!
  const found = await resolve(event, request, now)
  members.set(event, found)
  return found
}

async function resolve(event: H3Event, request: Request, now: number): Promise<Member | null> {
  const params = new URL(request.url).searchParams
  const text = params.get("ticket")
  if (text !== null) {
    const ticket = await unseal(event, "presence", Ticket, text)
    if (!ticket || ticket.e <= now || (!ticket.x && request.headers.get("origin") !== ticket.o)) return null
    if (ticket.x && !(await activeReviewGrant(event, ticket, now))) return null
    const [who, drop] = await Promise.all([reviewer({ u: ticket.u }), findDrop(ticket.d, event)])
    if (!who || drop?.kind !== "site" || !drop.siteUrl || !siteMatches(drop.siteUrl, ticket.o)) return null
    return { who, drop, origin: ticket.o, ...(ticket.x ? { extension: true as const } : {}) }
  }
  const id = params.get("drop")
  if (!id) return null
  const [who, drop] = await Promise.all([identify(event), findDrop(id, event)])
  if (who?.actorKind !== "browser" || !drop) return null
  if (membersOnly() && !(await isMember(who.userId, event))) return null
  return { who, drop, origin: null }
}

export async function presenceOrigin(event: H3Event, request: Request, origin: string) {
  const member = await memberOf(event, request)
  return Boolean(member?.extension) || member?.origin === origin
}

export async function presenceIdentity(event: H3Event, request: Request) {
  const member = await memberOf(event, request)
  if (!member || !presenceOpen(member.drop, member.who)) return null
  const { userId, name, image } = member.who
  return { id: userId, name, ...(image ? { image } : {}) }
}

export async function presenceAllows(event: H3Event, request: Request, documentId: string | null, mode: string) {
  if (mode !== "read" || documentId === null) return false
  const member = await memberOf(event, request)
  return Boolean(
    member && presenceOpen(member.drop, member.who) && documentId === (await presenceRoom(event, member.drop)),
  )
}
