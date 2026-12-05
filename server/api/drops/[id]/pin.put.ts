import { defineHandler, HTTPError, noContent } from "vite-hub/server"
import { canPinDrop, findDrop, setPinned } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !canPinDrop(drop, who))
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  await setPinned(drop.id, who, true)
  return noContent()
})
