import { useServerEnv } from "vite-hub/env"
import type { H3Event } from "vite-hub/server"
import {
  createMemberEndpoint,
  disableMemberEndpoint,
  enableMemberEndpoint,
  removeMemberEndpoint,
} from "vite-hub/webhooks"
import { cancelWebhookDelivery, installedWebhooks, listPendingWebhookDeliveries } from "vite-hub/webhooks/runtime"
import { parseWebhookHosts } from "#shared/webhooks"

export const installationHosts = (event?: H3Event) =>
  installedWebhooks()?.endpoints ? parseWebhookHosts(useServerEnv(event).drop.webhookHosts) : []

const ADDRESS = "drop-webhook:"

const endpointAddress = (webhookId: string) => `${ADDRESS}${webhookId}`
export const webhookOfAddress = (address: string | null) =>
  address?.startsWith(ADDRESS) ? address.slice(ADDRESS.length) : null
export const ledgerName = (endpointId: string) => `@${endpointId}`

interface EndpointTarget {
  id: string
  managerId: string
  endpointId: string | null
}

export async function openEndpoint(
  row: { id: string; name: string },
  managerId: string,
  target: { url: string; secret: string; host: string },
) {
  const [error, endpoint] = await createMemberEndpoint({
    owner: managerId,
    address: endpointAddress(row.id),
    name: row.name,
    agent: "drop",
    kind: "url",
    url: target.url,
    secret: target.secret,
    hosts: [target.host],
  })
  if (error) throw error
  return endpoint.id
}

async function cancelPending(endpointId: string) {
  const dropped: number[] = []
  for (;;) {
    const [error, pending] = await listPendingWebhookDeliveries({ webhook: ledgerName(endpointId), limit: 500 })
    if (error) throw error
    let cancelled = 0
    for (const delivery of pending) {
      const [failure] = await cancelWebhookDelivery(delivery.id)
      if (!failure) {
        cancelled++
        dropped.push(delivery.createdAt)
      }
    }
    if (!cancelled || pending.length < 500) break
  }
  return dropped.length ? { dropped: dropped.length, from: Math.min(...dropped), to: Math.max(...dropped) } : null
}

export async function retireEndpoint(row: EndpointTarget, how: "disable" | "remove") {
  if (!row.endpointId) return null
  const gap = await cancelPending(row.endpointId)
  const [error] =
    how === "disable"
      ? await disableMemberEndpoint(row.endpointId, { by: "drop" })
      : await removeMemberEndpoint(row.managerId, row.endpointId)
  if (error && !error.code.endsWith("NOT_FOUND")) throw error
  return gap
}

export async function resumeEndpoint(endpointId: string) {
  const [error] = await enableMemberEndpoint(endpointId)
  return !error
}
