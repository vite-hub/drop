import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { readPull } from "../../../utils/github-pull"
import { pullRequestFor, requireReviewer } from "../../../utils/github-review"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const { who } = await requireReviewer(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 404, statusText: "Not found" })
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).comment)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const pull = await pullRequestFor(drop, who, event, event.url.searchParams.get("preview") ?? undefined)
  if (!pull) throw new HTTPError({ status: 404, statusText: "This drop links no pull request." })
  return readPull(event, who.userId, { url: pull.url, repo: pull.repo, number: pull.number })
})
