import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { matchesRevision } from "../../../utils/drops/revision"
import { changeApproval } from "../../../utils/approvals"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const version = event.url.searchParams.get("v")
  if (
    (version !== null && version !== String(drop.version)) ||
    !matchesRevision(drop, event.url.searchParams.get("revision") ?? undefined)
  )
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before approving." })
  return changeApproval(event, drop, who, true)
})
