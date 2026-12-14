import { defineHandler, HTTPError } from "vite-hub/server"
import { dropPageUrl } from "../../utils/drops"
import { openable, reviewApi, reviewSession, sitePrompt } from "../../utils/review"

export default reviewApi(
  defineHandler(async (event) => {
    const { site, claims, who } = await reviewSession(event)
    if (claims.x !== 1 || !who || !openable(site, who))
      throw new HTTPError({ status: 403, statusText: "Copy the prompt from Drop." })
    const link = dropPageUrl(event.url.origin, site)
    return {
      prompt: await sitePrompt(site, who, event.url.origin, claims.o, link),
    }
  }),
)
