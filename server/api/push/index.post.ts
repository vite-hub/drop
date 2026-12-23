import { db } from "vite-hub/database"
import { requireRateLimit } from "vite-hub/rate-limit"
import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { pushSubscriptions } from "../../databases/default/index"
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
    const phone = { userId: who.userId, sessionId: signedIn.session.id, p256dh, auth, createdAt: Date.now() }
    await db
      .insert(pushSubscriptions)
      .values({ endpoint, ...phone })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: phone })
    return { ok: true }
  },
})
