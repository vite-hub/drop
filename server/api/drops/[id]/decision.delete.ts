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
  const version = event.url.searchParams.get("v")
  const asked = event.url.searchParams.get("question")
  const question = asked && /^\d+$/.test(asked) ? Number(asked) : -1
  if (version === null || question < 0)
    throw new HTTPError({
      status: 400,
      statusText: "Send ?v=<the version you are looking at>&question=<the question's index>.",
    })
  if (version !== String(drop.version))
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  return changePick(event, drop, who, question, null)
})
