import { defineHandler, HTTPError } from "h3"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { changePick } from "../../../utils/decisions"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  return changePick(event, drop, who, null)
})
