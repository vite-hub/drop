import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import * as v from "valibot"
import { Username } from "#shared/usernames"
import { requireIdentity } from "../../utils/identity"
import { availableUsername } from "../../utils/usernames"

export default defineValidatedHandler({
  validate: { query: v.strictObject({ username: Username }) },
  async handler(event) {
    const who = await requireIdentity(event)
    if (who.actorKind !== "browser")
      throw new HTTPError({ status: 403, statusText: "Only people can choose a username." })
    await requireRateLimit(event, "username-check", { key: who.userId, limit: 60, window: "1m" })
    const username = event.url.searchParams.get("username")!
    return { suggestion: await availableUsername(who.userId, username) }
  },
})
