import { buildPushPayload } from "@block65/webcrypto-web-push"
import { and, eq, gt } from "drizzle-orm"
import { db } from "vite-hub/database"
import { requireRateLimit } from "vite-hub/rate-limit"
import type { H3Event } from "vite-hub/server"
import { base64 } from "#shared/utils/bytes"
import { pushKeys, pushSubscriptions, session } from "../databases/default/index"
import type { Identity } from "./identity"
import { logError } from "./logs"

const DAY = 24 * 60 * 60
const MAX_BODY = 500

export interface PhoneAlert {
  title: string
  body: string
  url: string
}

export async function vapidKeys() {
  const [saved] = await db.select().from(pushKeys)
  if (saved) return saved
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const { d } = await crypto.subtle.exportKey("jwk", pair.privateKey)
  const raw = base64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)))
  const publicKey = raw.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
  await db.insert(pushKeys).values({ id: 1, publicKey, privateKey: d! }).onConflictDoNothing()
  const [key] = await db.select().from(pushKeys)
  return key!
}

export async function alertPhones(event: H3Event, who: Identity, alert: PhoneAlert) {
  try {
    await requireRateLimit(event, "phone-alert", { key: who.userId, limit: 5, window: "1m" })
    const phones = await db
      .select({ endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
      .from(pushSubscriptions)
      .innerJoin(session, eq(session.id, pushSubscriptions.sessionId))
      .where(and(eq(pushSubscriptions.userId, who.userId), gt(session.expiresAt, new Date())))
    if (!phones.length) return "No phone gets the user's urgent alerts yet, so this is only in Drop."
    const { publicKey, privateKey } = await vapidKeys()
    const vapid = { subject: event.url.origin, publicKey, privateKey }
    const data = { ...alert, body: alert.body.slice(0, MAX_BODY) }
    const sent = await Promise.all(
      phones.map(async ({ endpoint, p256dh, auth }) => {
        try {
          const payload = await buildPushPayload(
            { data, options: { ttl: DAY, urgency: "high" } },
            { endpoint, expirationTime: null, keys: { p256dh, auth } },
            vapid,
          )
          const response = await fetch(endpoint, { ...payload, signal: AbortSignal.timeout(10_000) })
          if (response.ok) return true
          if (response.status === 404 || response.status === 410)
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint))
          else throw new Error(`Push service answered ${response.status}`)
        } catch (error) {
          logError(event, error, { action: "phone-alert" })
        }
        return false
      }),
    )
    const reached = sent.filter(Boolean).length
    if (reached) return `Alerted ${reached} phone${reached > 1 ? "s" : ""}.`
  } catch (error) {
    logError(event, error, { action: "phone-alert" })
  }
  return "The phone alert failed. The rest is saved: do not send it again."
}
