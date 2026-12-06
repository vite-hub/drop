import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { promptMarkdown, waitingForAnswer } from "#shared/feedback"
import { ReviewOpenSchema } from "#shared/schemas"
import { authError } from "../../utils/auth-errors"
import { readerOf } from "../../utils/comments"
import { dropPageUrl, findDrop, permissions } from "../../utils/drops"
import { identify } from "../../utils/identity"
import { openable, openDoc, readReviewToken, waitingSiteItems } from "../../utils/review"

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
    if (!claims || !site || site.kind !== "site" || !openable(site, who))
      throw new HTTPError({
        status: 404,
        statusText: "Only people the review is shared with can open it. Your comments still reach its owner.",
      })
    event.res.headers.set("Cache-Control", "no-store")
    const link = dropPageUrl(event.url.origin, site)
    if (!body.prompt) return { to: `/drops/${site.id}`, link }
    const items = await waitingSiteItems(site, readerOf(who, null), event.url.origin, claims.o)
    const waiting = waitingForAnswer(items, { me: who.userId })
    return {
      to: `/drops/${site.id}`,
      link,
      prompt: waiting.length
        ? promptMarkdown({ ...site, isOwner: permissions(site, who).manage }, link, waiting)
        : null,
    }
  },
})
