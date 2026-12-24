import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { PRESENCE, presenceOpen, presenceRoom } from "../../../utils/presence"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const [drop, who] = await Promise.all([findDrop(id, event), identify(event)])
  if (!PRESENCE || !drop || who?.actorKind !== "browser" || !presenceOpen(drop, who))
    throw new HTTPError({ status: 404, statusText: "No presence for this drop." })
  event.res.headers.set("Cache-Control", "private, no-store")
  return { room: await presenceRoom(event, drop) }
})
