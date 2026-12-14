import { defineHandler, HTTPError } from "vite-hub/server"
import { feedbackThreadNumber } from "#shared/feedback"
import { dropPageUrl } from "../../utils/drops"
import { openable, reviewApi, reviewSession, sitePrompt } from "../../utils/review"

export default reviewApi(
  defineHandler(async (event) => {
    const { site, claims, who } = await reviewSession(event)
    if (claims.x !== 1 || !who || !openable(site, who))
      throw new HTTPError({ status: 403, statusText: "Copy the prompt from Drop." })
    const link = dropPageUrl(event.url.origin, site)
    const comment = feedbackThreadNumber(event.url)
    if (event.url.searchParams.has("comment") && !comment)
      throw new HTTPError({ status: 400, statusText: "Invalid comment number." })
    return {
      comment,
      prompt: await sitePrompt(site, who, link, claims.o, comment),
    }
  }),
)
