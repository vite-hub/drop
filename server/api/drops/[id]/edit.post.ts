import { defineHandler, HTTPError } from "vite-hub/server"
import { draftPath } from "#shared/draft-paths"
import { findDrop, liveEditable } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { liveRoom } from "../../../utils/drops/revision"
import { logDrop } from "../../../utils/logs"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const [drop, who] = await Promise.all([findDrop(id, event), identify(event)])
  if (!drop || !drop.blobKey || !liveEditable(drop, who))
    throw new HTTPError({ status: 404, statusText: "You can't edit this drop." })
  const documentId = drop.publishToken ? liveRoom(drop.publishToken) : draftPath(id, drop.version)
  logDrop(event, drop, { change: "draft" })
  return { documentId, version: drop.version }
})
