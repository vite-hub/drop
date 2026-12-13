import { and, eq, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { listMemberDeliveries } from "vite-hub/webhooks"
import type { WebhookDelivery } from "vite-hub/webhooks/database"
import { getWebhookDelivery, redeliverWebhookDelivery } from "vite-hub/webhooks/runtime"
import { type H3Event, HTTPError } from "vite-hub/server"
import { activityTypeOf, type WebhookDeliveryStatus, type WebhookDeliveryView } from "#shared/webhooks"
import { webhookAudit } from "../databases/default/index"
import type { Identity } from "./identity"
import { ledgerName } from "./webhook-endpoints"
import { audit, managed } from "./webhooks"

const HISTORY = 100

const fail = (status: number, code: string, message: string) =>
  new HTTPError({ status, statusText: message, data: { code } })

const STATUS: Record<WebhookDelivery["state"], WebhookDeliveryStatus> = {
  pending: "pending",
  sending: "pending",
  sent: "sent",
  dead: "failed",
  cancelled: "cancelled",
}

async function replayEvents(webhookId: string, deliveries: WebhookDelivery[]) {
  const replays = deliveries.filter((delivery) => !delivery.key).map((delivery) => delivery.id)
  if (!replays.length) return new Map<string, string>()
  const rows = await db
    .select({
      id: sql<string>`json_extract(${webhookAudit.detail}, '$.replay')`,
      eventId: sql<string>`json_extract(${webhookAudit.detail}, '$.eventId')`,
    })
    .from(webhookAudit)
    .where(
      and(
        eq(webhookAudit.webhookId, webhookId),
        eq(webhookAudit.action, "replayed"),
        sql`json_extract(${webhookAudit.detail}, '$.replay') IN (SELECT value FROM json_each(${JSON.stringify(replays)}))`,
      ),
    )
  return new Map(rows.map(({ id, eventId }) => [id, eventId]))
}

const toView = (row: WebhookDelivery, eventId: string): WebhookDeliveryView => ({
  id: row.id,
  eventId,
  type: activityTypeOf(row.event) ?? row.event,
  occurredAt: row.createdAt,
  attempts: row.attempts,
  status: STATUS[row.state],
  httpStatus: row.lastStatus,
  durationMs: null,
})

export async function listDeliveries(event: H3Event, who: Identity, webhookId: string) {
  const { row } = await managed(event, who, webhookId, { leads: true })
  if (!row.endpointId) return { deliveries: [] }
  const [error, ledger] = await listMemberDeliveries(row.managerId, { endpointId: row.endpointId, limit: HISTORY })
  if (error) throw fail(502, "WEBHOOK_UNAVAILABLE", "Drop couldn't read this webhook's deliveries.")
  const items = ledger?.deliveries ?? []
  const replayed = await replayEvents(row.id, items)
  return { deliveries: items.map((item) => toView(item, item.key ?? replayed.get(item.id) ?? item.id)) }
}

export async function replayDelivery(event: H3Event, who: Identity, webhookId: string, deliveryId: string) {
  const { row } = await managed(event, who, webhookId)
  const [missing, original] = row.endpointId ? await getWebhookDelivery(deliveryId) : [true as const, undefined]
  if (missing || original.webhook !== ledgerName(row.endpointId!))
    throw fail(404, "WEBHOOK_DELIVERY_NOT_FOUND", "No such delivery.")
  if (original.state === "pending" || original.state === "sending")
    throw fail(409, "WEBHOOK_DELIVERY_PENDING", "This delivery is still on its way.")
  const [error, queued] = await redeliverWebhookDelivery(deliveryId, { caller: { id: row.managerId } })
  if (error || queued.status === "cancelled")
    throw fail(409, "WEBHOOK_REPLAY_NOT_ALLOWED", "This webhook can't send that event anymore.")
  const eventId = original.key ?? (await replayEvents(row.id, [original])).get(original.id) ?? original.id
  await audit(event, who, row, "replayed", { delivery: original.id, replay: queued.id, eventId })
  const [, replayed] = await getWebhookDelivery(queued.id)
  return {
    delivery: toView(
      replayed ?? { ...original, id: queued.id, state: "pending", attempts: 0, lastStatus: null },
      eventId,
    ),
  }
}
