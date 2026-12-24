import { webPush } from "vite-hub/web-push"
import { requireRateLimit } from "vite-hub/rate-limit"
import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { requireIdentity, sessionOf } from "../../utils/identity"

const Key = v.pipe(v.string(), v.regex(/^[\w-]+$/), v.maxLength(100))

export default defineValidatedHandler({
  validate: {
    body: v.strictObject({
      endpoint: v.pipe(v.string(), v.url(), v.startsWith("https://fcm.googleapis.com/"), v.maxLength(1000)),
      p256dh: Key,
      auth: Key,
    }),
  },
  async handler(event) {
    const who = await requireIdentity(event)
    const signedIn = who.actorKind === "browser" ? await sessionOf(event) : null
    if (!signedIn) throw new HTTPError({ status: 403, statusText: "Only a signed-in phone can get alerts." })
    await requireRateLimit(event, "phone-register", { key: who.userId, limit: 10, window: "1m" })
    const { endpoint, p256dh, auth } = await event.req.json()
    const [error] = await webPush.save(
      { endpoint, keys: { p256dh, auth } },
      { user: who.userId, session: signedIn.session.id },
    )
    if (error?.code === "WEB_PUSH_SUBSCRIPTION_INVALID") throw new HTTPError({ status: 400, statusText: error.message })
    if (error) throw error
    return { ok: true }
  },
})
