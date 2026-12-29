import { defineHandler, HTTPError } from "vite-hub/server"
import { awaitsAgent, commentList, feedbackThreadNumber, openComments } from "#shared/feedback"
import { readerOf } from "../../utils/comments"
import { dropPageUrl } from "../../utils/drops"
import { openable, reviewApi, reviewPage, reviewSession, siteItems, sitePrompt } from "../../utils/review"

export default reviewApi(
  defineHandler(async (event) => {
    const { site, claims, who } = await reviewSession(event)
    if (claims.x !== 1 || !who || !openable(site, who))
      throw new HTTPError({ status: 403, statusText: "Copy the prompt from Drop." })
    const link = dropPageUrl(event.url.origin, site)
    const comment = feedbackThreadNumber(event.url)
    if (event.url.searchParams.has("comment") && !comment)
      throw new HTTPError({ status: 400, statusText: "Invalid comment number." })
    if (event.url.searchParams.get("format") === "markdown") {
      const prefix = reviewPage(site, claims.o, "/")
      const items = (
        await siteItems(site, readerOf(who, null), event.url.origin, { selection: comment ?? "open" })
      ).filter((item) => (prefix === "/" || item.page?.startsWith(prefix)) && awaitsAgent(item))
      const list = commentList(openComments(items), link, site.version, "site")
      return { comments: list ? `Feedback on ${claims.o}\n\n${list}` : null }
    }
    return {
      comment,
      prompt: await sitePrompt(site, who, link, claims.o, comment),
    }
  }),
)
