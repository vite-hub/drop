import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { pullDrops, requireReviewer } from "../../../utils/github-review"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const { who } = await requireReviewer(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).comment)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  return pullDrops(event, drop, who, event.url.searchParams.get("preview") ?? undefined)
})
