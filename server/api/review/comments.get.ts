import { MAX_REVIEW_PAGE } from "#shared/review"
import { ReviewCommentsQuerySchema } from "#shared/schemas"
import { defineValidatedHandler } from "vite-hub/server"
import { readerOf } from "../../utils/comments"
import { onPage, onPreview, reviewApi, reviewPage, reviewSession, reviewThreads, siteItems, waitingIn } from "../../utils/review"
import { unseenOn } from "../../utils/seen"

export default reviewApi(
  defineValidatedHandler({
    validate: { query: ReviewCommentsQuerySchema },
    async handler(event) {
      const { site, claims, who, guest } = await reviewSession(event)
      const page = event.url.searchParams.get("page")?.slice(0, MAX_REVIEW_PAGE)
      const [all, unseen] = await Promise.all([
        siteItems(site, readerOf(who, guest), event.url.origin),
        claims.a ? undefined : unseenOn([site.id], who),
      ])
      const at = page ? reviewPage(site, claims.o, page) : undefined
      const items = at ? all.filter((item) => onPage(item, at)) : all
      return {
        open: items.filter((item) => !item.resolved).length,
        waiting: waitingIn(all.filter((item) => onPreview(site, claims.o, item))),
        threads: reviewThreads(site, who, items),
        ...(unseen?.has(site.id) ? { unseen: unseen.get(site.id) } : {}),
      }
    },
  }),
)
