import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { deliveryKey } from "../../../utils/delivery"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { changePick } from "../../../utils/decisions"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  deliveryKey(event, who)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const version = event.url.searchParams.get("v")
  const question = event.url.searchParams.get("question")
  if (version === null || !question)
    throw new HTTPError({
      status: 400,
      statusText: "Send ?v=<the version you are looking at>&question=<the poll's id>.",
    })
  if (version !== String(drop.version))
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  return changePick(event, drop, who, question, null)
})
