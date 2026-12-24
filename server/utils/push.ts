import { webPush } from "vite-hub/web-push"
import { requireRateLimit } from "vite-hub/rate-limit"
import type { H3Event } from "vite-hub/server"
import type { Identity } from "./identity"
import { logError } from "./logs"

const MAX_BODY = 500

export interface PhoneAlert {
  title: string
  body: string
  url: string
}

export async function alertPhones(event: H3Event, who: Identity, { title, body, url }: PhoneAlert) {
  try {
    await requireRateLimit(event, "phone-alert", { key: who.userId, limit: 5, window: "1m" })
    const message = { to: { user: who.userId }, title, body: body.slice(0, MAX_BODY), url }
    const [error, report] = await webPush.send(message, { event })
    if (error) throw error
    const { sent, gone, failed } = report
    if (sent) return `Alerted ${sent} phone${sent > 1 ? "s" : ""}.`
    if (!gone && !failed) return "No phone gets the user's urgent alerts yet, so this is only in Drop."
  } catch (error) {
    logError(event, error, { action: "phone-alert" })
  }
  return "The phone alert failed. The rest is saved: do not send it again."
}
