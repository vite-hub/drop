import { defineHandler, HTTPError } from "h3"
import * as v from "valibot"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { changePick } from "../../../utils/decisions"

const Body = v.object({ option: v.number() })

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const version = event.url.searchParams.get("v")
  if (version !== null && version !== String(drop.version))
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  const body = v.safeParse(Body, await event.req.json().catch(() => null))
  if (!body.success) throw new HTTPError({ status: 400, statusText: "Send { option: number }." })
  return changePick(event, drop, who, body.output.option)
})
