import { defineHandler, HTTPError } from "vite-hub/server"
import { siteMatches } from "#shared/review"
import { commentFieldsFor } from "../../../utils/comment-fields"
import { siteCoversDrop } from "../../../utils/content-origin"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  event.res.headers.set("Cache-Control", "private, no-store")
  const id = await routeId(event)
  const [who, drop] = await Promise.all([identify(event), findDrop(id, event)])
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  const origin = event.url.searchParams.get("origin") ?? undefined
  if (origin && (!drop.siteUrl || !siteMatches(drop.siteUrl, origin) || siteCoversDrop(event, origin)))
    throw new HTTPError({ status: 400, statusText: "That address isn't part of this site." })
  return { schema: drop.kind === "site" ? await commentFieldsFor(drop, event, origin) : null }
})
