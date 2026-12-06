import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { folderDecisions } from "../../../utils/folder-decisions"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const folder = await findDrop(await routeId(event), event)
  if (!folder || folder.kind !== "folder" || !permissions(folder, who).view)
    throw new HTTPError({ status: 404, statusText: "No folder with that id." })
  event.res.headers.set("Cache-Control", "private, no-store")
  return folderDecisions(folder, who, event)
})
