import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import * as v from "valibot"
import { Username } from "#shared/usernames"
import { requireIdentity } from "../../utils/identity"
import { availableUsername, claimUsername } from "../../utils/usernames"

export default defineValidatedHandler({
  validate: { body: v.strictObject({ username: Username }) },
  async handler(event) {
    const who = await requireIdentity(event)
    if (who.actorKind !== "browser")
      throw new HTTPError({ status: 403, statusText: "Only people can choose a username." })
    await requireRateLimit(event, "username-change", { key: who.userId, limit: 10, window: "1m" })
    const { username } = await event.req.json()
    const saved = await claimUsername(who.userId, username)
    if (!saved)
      throw new HTTPError({
        status: 409,
        statusText: "That username is taken.",
        data: { suggestion: await availableUsername(who.userId, username) },
      })
    return { username: saved }
  },
})
