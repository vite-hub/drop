import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import { siteMatches } from "#shared/review"
import { ReviewTokenSchema } from "#shared/schemas"
import { clientAddress } from "../../utils/client-address"
import { siteCoversDrop } from "../../utils/content-origin"
import { findDrop, permissions } from "../../utils/drops"
import { guestOf } from "../../utils/guests"
import { identify } from "../../utils/identity"
import { openChoice, signReviewToken } from "../../utils/review"

export default defineValidatedHandler({
  validate: { body: ReviewTokenSchema },
  async handler(event) {
    const who = await identify(event)
    await requireRateLimit(event, "review-token", { key: who?.userId ?? clientAddress(event), limit: 20, window: "1m" })
    const { origin, choice, name } = await event.req.json()
    const id = await openChoice(event, choice, origin, who)
    const site = id ? await findDrop(id, event) : null
    if (
      !site ||
      site.kind !== "site" ||
      !site.siteUrl ||
      !siteMatches(site.siteUrl, origin) ||
      siteCoversDrop(event, origin) ||
      !permissions(site, who).comment
    )
      throw new HTTPError({
        status: 404,
        statusText:
          "You can't comment on this site anymore, or its review was deleted. Press Comment on the site again.",
      })
    const author = who ? who.name : name?.trim() ? `${name.trim()} (guest)` : "Guest"
    const { token, expiresAt } = await signReviewToken(event, {
      d: site.id,
      u: who?.userId ?? null,
      n: author,
      o: origin,
      ...(who?.actorKind === "agent" ? { a: 1 as const } : {}),
      ...(who ? {} : { g: await guestOf(event, { mint: true }) }),
    })
    event.res.headers.set("Cache-Control", "no-store")
    return { token, expiresAt, origin, title: site.title, name: author }
  },
})
