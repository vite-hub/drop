import { and, eq, sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { listMemberDeliveries } from "vite-hub/webhooks"
import type { MemberAuthorization, MemberAuthorizeRequest } from "vite-hub/webhooks"
import { type ListWebhookDeliveriesOptions, webhookDeliveries } from "vite-hub/webhooks/database"
import { listWebhookDeliveries } from "vite-hub/webhooks/runtime"
import { webhookSends, webhooks } from "../databases/default/index"
import { WEBHOOK_EVENTS, WEBHOOK_LIMITS } from "#shared/webhooks"
import type { ActivityEvent } from "#shared/webhooks"
import { ledgerName, webhookOfAddress } from "./webhook-endpoints"
import { authorizeDelivery, matchingWebhooks, pauseForDelivery } from "./webhooks"

const MINUTE = 60_000

const Activity = v.object({
  seq: v.number(),
  id: v.string(),
  type: v.picklist(WEBHOOK_EVENTS),
  occurredAt: v.number(),
  dropId: v.string(),
  version: v.optional(v.number()),
  ownerId: v.string(),
  teamId: v.nullable(v.string()),
  folderIds: v.array(v.string()),
  messageId: v.optional(v.string()),
  threadId: v.optional(v.string()),
})
const Envelope = v.object({ id: v.string(), occurredAt: v.number(), data: Activity })

async function reserveSend(webhookId: string, now: number) {
  const since = now - MINUTE
  const reserved = await db.all(sql`INSERT INTO ${webhookSends} (webhook_id, at)
    SELECT ${webhookId}, ${now}
    WHERE (SELECT count(*) FROM ${webhookSends} WHERE webhook_id = ${webhookId} AND at > ${since})
        < ${WEBHOOK_LIMITS.sendsPerMinute}
      AND (SELECT count(*) FROM ${webhookSends} WHERE at > ${since}) < ${WEBHOOK_LIMITS.installationSendsPerMinute}
    RETURNING id`)
  return reserved.length > 0
}

const cancel = (reason: string): MemberAuthorization => ({ action: "cancel", reason })

export async function authorizeMemberRequest(request: MemberAuthorizeRequest): Promise<MemberAuthorization> {
  const id = webhookOfAddress(request.endpoint.address)
  if (!id) return { action: "allow" }
  if (request.phase === "create") {
    const [row] = await db
      .select({ id: webhooks.id })
      .from(webhooks)
      .where(and(eq(webhooks.id, id), eq(webhooks.state, "active"), eq(webhooks.managerId, request.endpoint.owner)))
      .limit(1)
    return row ? { action: "allow" } : cancel("this webhook isn't active for you")
  }
  const envelope = v.safeParse(Envelope, request.body)
  if (!envelope.success) return cancel("the activity can't be read")
  const delivery = await authorizeDelivery(id, envelope.output.data)
  if (!delivery || delivery.endpointId !== request.endpoint.id || delivery.managerId !== request.endpoint.owner)
    return cancel("this webhook can't send that activity anymore")
  if (request.delivery?.key && envelope.output.occurredAt < delivery.activatedAt)
    return cancel("the activity predates the latest activation")
  if (!(await reserveSend(id, Date.now()))) return { action: "defer", delayMs: MINUTE }
  return {
    action: "allow",
    url: delivery.url,
    secret: delivery.secret,
    body: { ...delivery.payload, id: envelope.output.id },
  }
}

type Activation = Awaited<ReturnType<typeof matchingWebhooks>>[number]

async function hasBacklog({ endpointId, activatedAt }: Activation) {
  const cutoff = Date.now() - WEBHOOK_LIMITS.backlogMs
  let before: ListWebhookDeliveriesOptions["before"]
  let count = 0
  while (count < WEBHOOK_LIMITS.queued) {
    const limit = Math.min(500, WEBHOOK_LIMITS.queued - count)
    const [error, pending] = await listWebhookDeliveries({
      webhook: ledgerName(endpointId),
      state: "pending",
      limit,
      before,
    })
    if (error) throw error
    for (const item of pending) {
      if (item.createdAt < activatedAt) return false
      if (item.createdAt < cutoff) return true
    }
    if (pending.length < limit) return false
    count += pending.length
    const { id, createdAt } = pending[pending.length - 1]!
    before = { id, createdAt }
  }
  return true
}

async function settledHealth({ managerId, endpointId, activatedAt }: Activation) {
  const [error, ledger] = await listMemberDeliveries(managerId, { endpointId, limit: WEBHOOK_LIMITS.failuresToPause })
  if (error || !ledger) return null
  const settled = ledger.deliveries.filter(
    (item) => item.createdAt >= activatedAt && (item.state === "sent" || item.state === "dead"),
  )
  if (settled[0]?.state === "dead" && settled[0].lastStatus === 410) return "gone" as const
  if (settled.length === WEBHOOK_LIMITS.failuresToPause && settled.every((item) => item.state === "dead"))
    return "failures" as const
  return null
}

async function checkHealth(webhook: Activation) {
  const reason = (await hasBacklog(webhook)) ? "backlog" : await settledHealth(webhook)
  if (!reason) return "healthy"
  return (await pauseForDelivery(webhook, reason)) ? "paused" : "stale"
}

async function endpointsFor(activity: ActivityEvent) {
  const ids: string[] = []
  for (const match of await matchingWebhooks(activity))
    if ((await checkHealth(match)) === "healthy") ids.push(match.endpointId)
  return ids
}

export async function endpointsOf(data: unknown) {
  const activity = v.safeParse(Activity, data)
  return activity.success ? endpointsFor(activity.output) : []
}

export async function repairWebhooks() {
  const ledger = sql`${ledgerName("")} || ${webhooks.endpointId}`
  const needsCheck = sql`
    EXISTS (SELECT 1 FROM ${webhookDeliveries} WHERE state IN ('pending', 'dead') LIMIT 1)
    AND (
      EXISTS (SELECT 1 FROM ${webhookDeliveries} WHERE webhook = ${ledger} AND state = 'pending' LIMIT 1)
      OR (
        SELECT state FROM ${webhookDeliveries}
        WHERE webhook = ${ledger} AND created_at >= ${webhooks.activatedAt}
          AND state IN ('sent', 'dead') AND body <> ''
        ORDER BY created_at DESC, id DESC LIMIT 1
      ) = 'dead'
    )`
  const active = await db
    .select({
      id: webhooks.id,
      managerId: webhooks.managerId,
      endpointId: webhooks.endpointId,
      activatedAt: webhooks.activatedAt,
    })
    .from(webhooks)
    .where(and(eq(webhooks.state, "active"), needsCheck))
  let paused = 0
  for (const { id, managerId, endpointId, activatedAt } of active) {
    if (!endpointId || activatedAt === null) continue
    if ((await checkHealth({ id, managerId, endpointId, activatedAt })) === "paused") paused++
  }
  return paused
}
