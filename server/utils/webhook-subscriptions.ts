import { and, eq, sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { listMemberDeliveries } from "vite-hub/webhooks"
import type { MemberAuthorization, MemberAuthorizeRequest } from "vite-hub/webhooks"
import { listPendingWebhookDeliveries } from "vite-hub/webhooks/runtime"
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
})
const Envelope = v.object({ id: v.string(), data: Activity })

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
  if (!(await reserveSend(id, Date.now()))) return { action: "defer", delayMs: MINUTE }
  return {
    action: "allow",
    url: delivery.url,
    secret: delivery.secret,
    body: { ...delivery.payload, id: envelope.output.id },
  }
}

async function pauseUnhealthy(webhookId: string, endpointId: string, now = Date.now()) {
  const [error, pending] = await listPendingWebhookDeliveries({
    webhook: ledgerName(endpointId),
    limit: WEBHOOK_LIMITS.queued,
  })
  if (error) throw error
  if (
    pending.length >= WEBHOOK_LIMITS.queued ||
    pending.some((item) => item.createdAt < now - WEBHOOK_LIMITS.backlogMs)
  ) {
    await pauseForDelivery(webhookId, "backlog")
    return "backlog" as const
  }
  return null
}

async function settledHealth(owner: string, endpointId: string) {
  const [error, ledger] = await listMemberDeliveries(owner, { endpointId, limit: WEBHOOK_LIMITS.failuresToPause })
  if (error || !ledger) return null
  const settled = ledger.deliveries.filter((item) => item.state === "sent" || item.state === "dead")
  if (settled[0]?.state === "dead" && settled[0].lastStatus === 410) return "gone" as const
  if (settled.length === WEBHOOK_LIMITS.failuresToPause && settled.every((item) => item.state === "dead"))
    return "failures" as const
  return null
}

async function checkHealth(webhook: { id: string; managerId: string; endpointId: string }) {
  const reason =
    (await pauseUnhealthy(webhook.id, webhook.endpointId)) ??
    (await settledHealth(webhook.managerId, webhook.endpointId))
  if (reason && reason !== "backlog") await pauseForDelivery(webhook.id, reason)
  return reason
}

async function endpointsFor(activity: ActivityEvent) {
  const ids: string[] = []
  for (const match of await matchingWebhooks(activity)) if (!(await checkHealth(match))) ids.push(match.endpointId)
  return ids
}

export async function endpointsOf(data: unknown) {
  const activity = v.safeParse(Activity, data)
  return activity.success ? endpointsFor(activity.output) : []
}

export async function repairWebhooks() {
  const active = await db
    .select({ id: webhooks.id, managerId: webhooks.managerId, endpointId: webhooks.endpointId })
    .from(webhooks)
    .where(eq(webhooks.state, "active"))
  let paused = 0
  for (const row of active) if (row.endpointId && (await checkHealth({ ...row, endpointId: row.endpointId }))) paused++
  return paused
}
