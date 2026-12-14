import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { reviewQuery, siteMatches } from "#shared/review"
import { ReviewOpenSchema } from "#shared/schemas"
import { authError } from "../../utils/auth-errors"
import { dropPageUrl, findDrop } from "../../utils/drops"
import { identify } from "../../utils/identity"
import { openable, openDoc, readReviewToken, sitePrompt } from "../../utils/review"

export default defineValidatedHandler({
  validate: { body: ReviewOpenSchema },
  async handler(event) {
    const who = await identify(event)
    const body = await event.req.json()
    if ("doc" in body) {
      if (!who) throw authError("DOCUMENT_SIGN_IN_REQUIRED")
      const opened = await openDoc(event, body.doc, who)
      if (!opened)
        throw new HTTPError({
          status: 404,
          statusText:
            "Only people the document is shared with can open it. If it is shared with you, open it from the site again.",
        })
      event.res.headers.set("Cache-Control", "no-store")
      return { to: `/drops/${opened.doc.id}${opened.in ? `?in=${opened.in}` : ""}` }
    }
    const claims = await readReviewToken(event, body.token)
    const site = claims ? await findDrop(claims.d, event) : null
    if (!who) throw authError("REVIEW_SIGN_IN_REQUIRED")
    if (
      !claims ||
      !site ||
      site.kind !== "site" ||
      !site.siteUrl ||
      !siteMatches(site.siteUrl, claims.o) ||
      !openable(site, who)
    )
      throw new HTTPError({
        status: 404,
        statusText: "Only people the review is shared with can open it. Your comments still reach its owner.",
      })
    event.res.headers.set("Cache-Control", "no-store")
    const link = dropPageUrl(event.url.origin, site)
    if (!body.prompt) {
      const query = reviewQuery(site.siteUrl, new URL(claims.o + (body.path ?? "/")))
      if (body.comment) query.set("comment", String(body.comment))
      const search = query.size ? `?${query}` : ""
      return { to: `/drops/${site.id}${search}`, link: link + search }
    }
    return {
      to: `/drops/${site.id}`,
      link,
      prompt: await sitePrompt(site, who, event.url.origin, claims.o, link),
    }
  },
})
