import { defineHandler, HTTPError } from "vite-hub/server"
import { promptMarkdown, waitingForAnswer } from "#shared/feedback"
import { readerOf } from "../../utils/comments"
import { dropPageUrl, permissions } from "../../utils/drops"
import { openable, reviewApi, reviewSession, waitingSiteItems } from "../../utils/review"

export default reviewApi(
  defineHandler(async (event) => {
    const { site, claims, who } = await reviewSession(event)
    if (claims.x !== 1 || !who || !openable(site, who))
      throw new HTTPError({ status: 403, statusText: "Copy the prompt from Drop." })
    const link = dropPageUrl(event.url.origin, site)
    const items = await waitingSiteItems(site, readerOf(who, null), event.url.origin, claims.o)
    const waiting = waitingForAnswer(items, { me: who.userId })
    return {
      prompt: waiting.length
        ? promptMarkdown({ ...site, isOwner: permissions(site, who).manage }, link, waiting)
        : null,
    }
  }),
)
