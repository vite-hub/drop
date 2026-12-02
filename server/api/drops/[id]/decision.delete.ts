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
  if (version === null) throw new HTTPError({ status: 400, statusText: "Send ?v=<the version you are looking at>." })
  if (version !== String(drop.version))
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  const question = event.url.searchParams.get("question") ?? "0"
  if (!/^\d+$/.test(question)) throw new HTTPError({ status: 400, statusText: "Send ?question=<its place, from 0>." })
  return changePick(event, drop, who, Number(question), null, drop.version)
})
