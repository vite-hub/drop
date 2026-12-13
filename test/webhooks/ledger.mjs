import { createHash, createHmac, randomUUID } from "node:crypto"

const MINUTE = 60_000
const BACKOFF = [MINUTE, 5 * MINUTE, 30 * MINUTE]
const ATTEMPTS = 4

/** ViteHub Events' stable id of an event: `evt_` and the first 16 bytes of SHA-256 over the name, a newline and the key. */
export const eventIdOf = (name, key) =>
  `evt_${key === undefined ? randomUUID().replaceAll("-", "") : createHash("sha256").update(`${name}\n${key}`).digest("hex").slice(0, 32)}`

// A stand-in for ViteHub Events and Webhooks' member ledger, with the behavior Drop relies on (the V5 contract):
// one event per key, one delivery per endpoint and event id, `authorize` before every post (send, retry, flush,
// redeliver) that may allow with the current target and body, cancel, or defer, exact trusted hosts, a body that
// history never shows, and no redirects. The stubs in test/stubs.ts hand the app's imports to this.
export function createLedger() {
  const ledger = {
    policy: undefined,
    fetcher: async () => new Response(null, { status: 200 }),
    endpoints: new Map(),
    deliveries: [],
    events: new Set(),
    emitted: [],
    configureMemberSubscriptions: (policy) => {
      ledger.policy = policy
    },
    memberEndpointHosts: ["relay.t3.codes"],
  }
  const view = ({ target: _target, ...endpoint }) => ({ ...endpoint })
  const result = (code) => [{ code }, undefined]
  const denied = () => [{ code: "WEBHOOKS_MEMBER_DENIED" }, undefined]
  const listing = (delivery) => ({ ...delivery, body: null, claim: undefined })

  async function authorize(phase, endpoint, delivery) {
    if (!ledger.policy?.authorize) return { action: "allow" }
    try {
      return await ledger.policy.authorize({
        phase,
        endpoint: view(endpoint),
        event: delivery?.event ?? "",
        delivery: delivery && { id: delivery.id, key: delivery.key },
        body: delivery && JSON.parse(delivery.body),
      })
    } catch {
      return { action: "defer" }
    }
  }

  async function attempt(delivery, phase, now = Date.now()) {
    const endpoint = ledger.endpoints.get(delivery.webhook.slice(1))
    const settle = (set) => Object.assign(delivery, set, { updatedAt: now })
    if (!endpoint || endpoint.disabledAt !== null)
      return settle({ state: "cancelled", lastError: "the endpoint is removed or disabled" })
    delivery.state = "sending"
    const decision = await authorize(phase, endpoint, delivery)
    if (decision.action === "cancel")
      return settle({ state: "cancelled", lastError: `not authorized: ${decision.reason}` })
    if (decision.action === "defer") return settle({ state: "pending", dueAt: now + (decision.delayMs ?? MINUTE) })
    const target = decision.url ? { url: decision.url, secret: decision.secret } : endpoint.target
    const body = decision.body === undefined ? delivery.body : JSON.stringify(decision.body)
    const trusted = ledger.policy?.trustedHosts
    const host = new URL(target.url).host
    delivery.attempts++
    if (trusted && !trusted.includes(host)) return settle({ state: "dead", lastError: "the host is not trusted" })
    const response = await ledger.fetcher(target.url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": `sha256=${createHmac("sha256", target.secret).update(body).digest("hex")}`,
        "x-vitehub-event": delivery.event,
        "x-vitehub-delivery": delivery.id,
      },
      body,
    })
    const status = response.status
    if (status >= 200 && status < 300)
      return settle({ state: "sent", lastStatus: status, lastError: null, sentAt: now })
    const retry = status === 429 || status >= 500
    if (retry && delivery.attempts < ATTEMPTS) {
      const wait = Math.max(Number(response.headers.get("retry-after") ?? 0) * 1000, BACKOFF[delivery.attempts - 1])
      return settle({ state: "pending", lastStatus: status, lastError: "http", dueAt: now + wait })
    }
    return settle({ state: "dead", lastStatus: status, lastError: "http" })
  }

  function record(endpoint, event, body, key, now) {
    const webhook = `@${endpoint.id}`
    const existing = key && ledger.deliveries.find((item) => item.webhook === webhook && item.key === key)
    if (existing) return { delivery: existing, created: false }
    const delivery = {
      id: `whd_${randomUUID()}`,
      webhook,
      key: key ?? null,
      event,
      body: JSON.stringify(body),
      state: "pending",
      attempts: 0,
      lastStatus: null,
      lastError: null,
      dueAt: now,
      createdAt: now,
      updatedAt: now,
      sentAt: null,
    }
    ledger.deliveries.push(delivery)
    return { delivery, created: true }
  }

  ledger.createMemberEndpoint = async (options) => {
    const now = Date.now()
    const endpoint = {
      id: `whe_${randomUUID()}`,
      owner: options.owner,
      address: options.address ?? null,
      name: options.name,
      agent: options.agent ?? null,
      kind: options.kind,
      host: options.kind === "url" ? new URL(options.url).host : null,
      disabledAt: null,
      disabledBy: null,
      createdAt: now,
      updatedAt: now,
      target: { url: options.url, secret: options.secret },
    }
    if (options.kind === "url" && !(options.hosts ?? ledger.memberEndpointHosts).includes(endpoint.host))
      return result("WEBHOOKS_URL_REFUSED")
    if ((await authorize("create", endpoint)).action !== "allow") return denied()
    for (const [id, other] of ledger.endpoints)
      if (other.owner === endpoint.owner && other.address === endpoint.address) ledger.endpoints.delete(id)
    ledger.endpoints.set(endpoint.id, endpoint)
    return [undefined, view(endpoint)]
  }
  ledger.removeMemberEndpoint = async (owner, id) => {
    const endpoint = ledger.endpoints.get(id)
    if (endpoint?.owner !== owner) return result("WEBHOOKS_ENDPOINT_NOT_FOUND")
    ledger.endpoints.delete(id)
    return [undefined, view(endpoint)]
  }
  ledger.disableMemberEndpoint = async (id, { by } = {}) => {
    const endpoint = ledger.endpoints.get(id)
    if (!endpoint) return result("WEBHOOKS_ENDPOINT_NOT_FOUND")
    Object.assign(endpoint, { disabledAt: Date.now(), disabledBy: by ?? null })
    return [undefined, view(endpoint)]
  }
  ledger.enableMemberEndpoint = async (id) => {
    const endpoint = ledger.endpoints.get(id)
    if (!endpoint) return result("WEBHOOKS_ENDPOINT_NOT_FOUND")
    Object.assign(endpoint, { disabledAt: null, disabledBy: null })
    return [undefined, view(endpoint)]
  }
  ledger.getMemberEndpoint = async (owner, { address } = {}) => [
    undefined,
    [...ledger.endpoints.values()].find((item) => item.owner === owner && item.address === (address ?? null)) ?? null,
  ]
  ledger.listMemberDeliveries = async (owner, { endpointId, limit = 100 }) => {
    const endpoint = ledger.endpoints.get(endpointId)
    if (endpoint?.owner !== owner) return [undefined, null]
    const list = ledger.deliveries.filter((item) => item.webhook === `@${endpointId}`).reverse()
    return [undefined, { endpoint: view(endpoint), deliveries: list.slice(0, Math.min(500, limit)).map(listing) }]
  }
  ledger.listWebhookDeliveries = async ({ webhook, state, before, limit = 100 }) => [
    undefined,
    ledger.deliveries
      .filter((item) => item.webhook === webhook && item.state === state)
      .filter(
        (item) =>
          !before || item.createdAt < before.createdAt || (item.createdAt === before.createdAt && item.id < before.id),
      )
      .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
      .slice(0, Math.min(500, limit))
      .map(listing),
  ]
  ledger.listPendingWebhookDeliveries = async ({ webhook, limit = 100 } = {}) => [
    undefined,
    ledger.deliveries
      .filter((item) => item.state === "pending" && (!webhook || item.webhook === webhook))
      .slice(0, Math.min(500, limit))
      .map(listing),
  ]
  ledger.getWebhookDelivery = async (id) => {
    const delivery = ledger.deliveries.find((item) => item.id === id)
    return delivery ? [undefined, listing(delivery)] : result("WEBHOOKS_DELIVERY_NOT_FOUND")
  }
  ledger.cancelWebhookDelivery = async (id) => {
    const delivery = ledger.deliveries.find((item) => item.id === id && item.state === "pending")
    if (!delivery) return result("WEBHOOKS_DELIVERY_NOT_PENDING")
    Object.assign(delivery, { state: "cancelled" })
    return [undefined, listing(delivery)]
  }
  ledger.redeliverWebhookDelivery = async (id, { caller } = {}) => {
    const source = ledger.deliveries.find((item) => item.id === id)
    if (!source) return result("WEBHOOKS_DELIVERY_NOT_FOUND")
    const endpoint = ledger.endpoints.get(source.webhook.slice(1))
    if (!endpoint) return result("WEBHOOKS_ENDPOINT_NOT_FOUND")
    if (endpoint.owner !== caller?.id) return result("WEBHOOKS_DELIVERY_NOT_OWNER")
    if (source.state === "pending") return result("WEBHOOKS_DELIVERY_ACTIVE")
    const { delivery } = record(endpoint, source.event, JSON.parse(source.body), null, Date.now())
    await attempt(delivery, "redeliver")
    return [undefined, { id: delivery.id, status: delivery.state === "dead" ? "failed" : delivery.state }]
  }

  /** `emit()` of vite-hub/events: one event per name and key, one delivery per endpoint the policy names. */
  ledger.emit = async (name, data, { key } = {}) => {
    const policy = ledger.policy
    if (ledger.failEmitAfter !== undefined && ledger.failEmitAfter-- <= 0) throw new Error("emit failed")
    if (!policy?.events?.matches(name)) return { id: "", listeners: [], duplicate: false }
    const id = eventIdOf(name, key)
    if (key && ledger.events.has(id)) return { id, listeners: ["@webhooks"], duplicate: true }
    if (key) ledger.events.add(id)
    const event = { id, name, data, emittedAt: Date.now() }
    ledger.emitted.push(event)
    for (const endpointId of new Set(await policy.events.endpoints(event))) {
      const endpoint = ledger.endpoints.get(endpointId)
      if (!endpoint || endpoint.disabledAt !== null) continue
      // The delivery's key is the event id, so a second emit of the event is the same delivery.
      const body = { id: event.id, event: name, occurredAt: event.emittedAt, data }
      const { delivery, created } = record(endpoint, name, body, event.id, Date.now())
      if (created) await attempt(delivery, "send")
    }
    return { id: event.id, listeners: ["@webhooks"], duplicate: false }
  }
  /** What a Schedule's sweep does: the due retries, claimed once each. */
  ledger.sweep = async (now = Date.now()) => {
    for (const delivery of ledger.deliveries.filter((item) => item.state === "pending" && item.dueAt <= now))
      await attempt(delivery, "retry", now)
  }
  /** Fills an endpoint's ledger with waiting deliveries, as a receiver that stays down does. */
  ledger.seedPending = (endpointId, count, createdAt = Date.now()) => {
    for (let i = 0; i < count; i++)
      ledger.deliveries.push({
        id: `seed_${randomUUID()}`,
        webhook: `@${endpointId}`,
        key: `seed-${i}`,
        event: "drop.comment.created",
        body: "{}",
        state: "pending",
        attempts: 0,
        lastStatus: null,
        lastError: null,
        dueAt: createdAt + 3_600_000,
        createdAt: createdAt - i,
        updatedAt: createdAt,
        sentAt: null,
      })
  }
  return ledger
}
