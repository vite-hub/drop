import { defineHandler, HTTPError } from "vite-hub/server"
import { feedbackThreadNumber } from "#shared/feedback"
import { reviewQuery } from "#shared/review"
import { dropPageUrl } from "../../utils/drops"
import { openable, reviewApi, reviewSession } from "../../utils/review"

export default reviewApi(
  defineHandler(async (event) => {
    const { site, claims, who } = await reviewSession(event)
    if (claims.x !== 1 || !who || !site.siteUrl || !openable(site, who))
      throw new HTTPError({ status: 403, statusText: "Copy the link from Drop." })
    const { searchParams } = event.url
    const path = searchParams.get("path") ?? "/"
    const comment = feedbackThreadNumber(event.url)
    if (!path.startsWith("/") || (searchParams.has("comment") && !comment))
      throw new HTTPError({ status: 400, statusText: "Invalid page or comment." })
    const link = new URL(dropPageUrl(event.url.origin, site))
    const query = reviewQuery(site.siteUrl, new URL(claims.o + path))
    if (comment) query.set("comment", String(comment))
    const reply = searchParams.get("reply")
    if (comment && reply) query.set("reply", reply)
    link.search = query.toString()
    return { link: link.href }
  }),
)
