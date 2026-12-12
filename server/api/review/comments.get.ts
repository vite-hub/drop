import { MAX_REVIEW_PAGE } from "#shared/review"
import { ReviewCommentsQuerySchema } from "#shared/schemas"
import { defineValidatedHandler } from "vite-hub/server"
import { readerOf } from "../../utils/comments"
import { reviewApi, reviewPage, reviewSession, reviewThreads, siteItems, waitingSiteItems } from "../../utils/review"
import { unseenOn } from "../../utils/seen"

export default reviewApi(
  defineValidatedHandler({
    validate: { query: ReviewCommentsQuerySchema },
    async handler(event) {
      const { site, claims, who, guest } = await reviewSession(event)
      const page = event.url.searchParams.get("page")?.slice(0, MAX_REVIEW_PAGE)
      const reader = readerOf(who, guest)
      const [items, waiting, unseen] = await Promise.all([
        siteItems(site, reader, event.url.origin, { page: page ? reviewPage(site, claims.o, page) : undefined }),
        waitingSiteItems(site, reader, event.url.origin, claims.o),
        claims.a ? undefined : unseenOn([site.id], who, true),
      ])
      return {
        open: items.filter((item) => !item.resolved).length,
        waiting: waiting.length,
        threads: reviewThreads(site, who, items),
        ...(unseen?.has(site.id) ? { unseen: unseen.get(site.id) } : {}),
      }
    },
  }),
)
