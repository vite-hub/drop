import { defineHandler, HTTPError } from "vite-hub/server"
import { readerOf } from "../../../utils/comments"
import { findDrop, permissions } from "../../../utils/drops"
import { guestOf } from "../../../utils/guests"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { siteItems } from "../../../utils/review"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const [drop, who] = await Promise.all([findDrop(id, event), identify(event)])
  if (!drop || drop.kind !== "site" || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "No site with that id." })
  event.res.headers.set("Cache-Control", "private, no-store")
  return siteItems(drop, readerOf(who, who ? null : await guestOf(event)), event.url.origin)
})
